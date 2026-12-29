import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type {
  AiAvailability,
  AiChatStatus,
  AiProvider,
  AiSession,
  AiSessionOptions,
} from '../models/ai.types';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { defineAiTool } from '../utils/define-ai-tool';
import { injectChat } from './inject-chat';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeMockSession(overrides: Partial<AiSession> = {}): AiSession {
  return {
    prompt: vi.fn().mockResolvedValue('Mock reply'),
    promptStreaming: vi.fn().mockImplementation(async function* () {
      yield 'Hello ';
      yield 'world';
    }),
    promptStructured: vi.fn().mockResolvedValue({ ok: true }),
    destroy: vi.fn(),
    ...overrides,
  };
}

function makeMockProvider(
  kind: 'built-in' | 'fallback',
  status: 'available' | 'downloadable' | 'unavailable',
  session: AiSession,
  emitProgress = false,
): AiProvider {
  return {
    kind,
    availability: vi.fn().mockResolvedValue(status),
    createSession: vi.fn().mockImplementation(async (_opts, onProgress) => {
      if (emitProgress && onProgress) {
        onProgress(50);
        onProgress(100);
      }
      return session;
    }),
  };
}

describe('injectChat', () => {
  it('stays unavailable during SSR without invoking providers', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => fallback),
        ),
      ],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    expect(chat.availability()).toBe('unavailable');
    expect(chat.providerKind()).toBe('none');
    expect(chat.status()).toBe('ready');
    expect(chat.messages()).toEqual([]);
    expect(fallback.availability).not.toHaveBeenCalled();

    await expect(chat.sendMessage('hi')).rejects.toThrow(/No AI provider/);
    expect(chat.status()).toBe('error');
    expect(chat.error()).toBeInstanceOf(Error);
  });

  it('does not auto-create a session until prepare() or sendMessage() is called', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'downloadable', session, true);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat({ systemPrompt: 'Helpful bot' }));
    await Promise.resolve();
    await Promise.resolve();

    expect(chat.providerKind()).toBe('fallback');
    expect(chat.availability()).toBe('downloadable');
    expect(fallback.createSession).not.toHaveBeenCalled();

    await chat.prepare();
    expect(fallback.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ systemPrompt: 'Helpful bot' }),
      expect.any(Function),
    );
    expect(chat.downloadProgress()).toBe(100);
    expect(chat.availability()).toBe('available');
  });

  it('streams multi-turn messages and tracks ready -> submitted -> streaming -> ready transitions', async () => {
    const observedStatuses: AiChatStatus[] = [];
    let releaseFirstChunk!: () => void;
    const firstChunkGate = new Promise<void>((resolve) => {
      releaseFirstChunk = resolve;
    });

    let turn = 0;
    const session = makeMockSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        turn += 1;
        if (turn === 1) {
          await firstChunkGate;
          yield 'Hi ';
          yield 'there!';
        } else {
          yield 'Second reply';
        }
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    let idSeq = 0;
    const chat = TestBed.runInInjectionContext(() =>
      injectChat({ generateId: () => `msg-${++idSeq}` }),
    );
    observedStatuses.push(chat.status());

    const firstPromise = chat.sendMessage('Hello');
    observedStatuses.push(chat.status());
    expect(chat.messages().map((m) => ({ role: m.role, content: m.content }))).toEqual([
      { role: 'user', content: 'Hello' },
    ]);

    releaseFirstChunk();
    const firstReply = await firstPromise;
    observedStatuses.push(chat.status());

    expect(observedStatuses).toEqual(['ready', 'submitted', 'ready']);
    expect(firstReply?.role).toBe('assistant');
    expect(firstReply?.content).toBe('Hi there!');
    expect(firstReply?.createdAt).toBeInstanceOf(Date);

    await chat.sendMessage('Follow up');
    expect(chat.messages().map((m) => ({ id: m.id, role: m.role, content: m.content }))).toEqual([
      { id: 'msg-1', role: 'user', content: 'Hello' },
      { id: 'msg-2', role: 'assistant', content: 'Hi there!' },
      { id: 'msg-3', role: 'user', content: 'Follow up' },
      { id: 'msg-4', role: 'assistant', content: 'Second reply' },
    ]);
  });

  it('transitions to streaming status while chunks are arriving', async () => {
    let releaseSecondChunk!: () => void;
    const secondChunkGate = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve;
    });

    const session = makeMockSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        yield 'Part 1 ';
        await secondChunkGate;
        yield 'Part 2';
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    const pending = chat.sendMessage('Stream test');

    // Wait for first chunk to be processed
    await new Promise((r) => setTimeout(r, 0));
    expect(chat.status()).toBe('streaming');
    expect(chat.messages()[1]?.content).toBe('Part 1 ');

    releaseSecondChunk();
    await pending;

    expect(chat.status()).toBe('ready');
    expect(chat.messages()[1]?.content).toBe('Part 1 Part 2');
  });

  it('cancels streaming cleanly via stop() without setting error', async () => {
    let releaseSecondChunk!: () => void;
    const secondChunkGate = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve;
    });

    let capturedSignal: AbortSignal | undefined;
    const session = makeMockSession({
      promptStreaming: vi.fn().mockImplementation(async function* (_input, opts) {
        capturedSignal = opts?.signal;
        yield 'Partial ';
        await secondChunkGate;
        yield 'Ignored';
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    const pending = chat.sendMessage('Long answer');

    await new Promise((r) => setTimeout(r, 0));
    expect(chat.status()).toBe('streaming');

    chat.stop();
    expect(capturedSignal?.aborted).toBe(true);
    expect(chat.status()).toBe('ready');

    releaseSecondChunk();
    const result = await pending;

    expect(result?.content).toBe('Partial ');
    expect(chat.error()).toBeNull();
    expect(chat.status()).toBe('ready');
    expect(chat.messages()).toHaveLength(2);
    expect(chat.messages()[1]?.content).toBe('Partial ');
  });

  it('regenerates the last assistant response after success without duplicating the user message', async () => {
    let callCount = 0;
    const promptStreamingSpy = vi.fn().mockImplementation(async function* () {
      callCount += 1;
      yield callCount === 1 ? 'First attempt' : 'Second attempt';
    });
    const session = makeMockSession({ promptStreaming: promptStreamingSpy });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    await chat.sendMessage('Explain signals');
    expect(chat.messages().map((m) => [m.role, m.content])).toEqual([
      ['user', 'Explain signals'],
      ['assistant', 'First attempt'],
    ]);

    const regenerated = await chat.regenerate();
    expect(regenerated?.content).toBe('Second attempt');
    expect(promptStreamingSpy).toHaveBeenLastCalledWith('Explain signals', expect.any(Object));
    expect(chat.messages().map((m) => [m.role, m.content])).toEqual([
      ['user', 'Explain signals'],
      ['assistant', 'Second attempt'],
    ]);
  });

  it('regenerates after an error without duplicating the user message', async () => {
    let callCount = 0;
    const promptStreamingSpy = vi.fn().mockImplementation(async function* () {
      callCount += 1;
      if (callCount === 1) {
        throw new Error('Transient failure');
      }
      yield 'Recovered reply';
    });
    const session = makeMockSession({ promptStreaming: promptStreamingSpy });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    await expect(chat.sendMessage('Retry me')).rejects.toThrow(/Transient failure/);
    expect(chat.status()).toBe('error');
    expect(chat.error()).toBeInstanceOf(Error);
    expect(chat.messages().map((m) => [m.role, m.content])).toEqual([['user', 'Retry me']]);

    const recovered = await chat.regenerate();
    expect(recovered?.content).toBe('Recovered reply');
    expect(chat.status()).toBe('ready');
    expect(chat.error()).toBeNull();
    expect(chat.messages().map((m) => [m.role, m.content])).toEqual([
      ['user', 'Retry me'],
      ['assistant', 'Recovered reply'],
    ]);
  });

  it('returns null from regenerate() when there is no user message', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    await expect(chat.regenerate()).resolves.toBeNull();
    expect(chat.status()).toBe('ready');
  });

  it('clears messages, error, and session state on clear(), and cleans up on DestroyRef', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    await chat.sendMessage('Hello');
    expect(chat.messages()).toHaveLength(2);

    chat.clear();
    expect(chat.messages()).toEqual([]);
    expect(chat.error()).toBeNull();
    expect(chat.status()).toBe('ready');
    expect(session.destroy).toHaveBeenCalledTimes(1);

    await chat.sendMessage('Fresh start');
    TestBed.resetTestingModule();
    expect(session.destroy).toHaveBeenCalledTimes(2);
  });

  it('rejects calls after explicit destroy()', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    chat.destroy();

    await expect(chat.prepare()).rejects.toThrow(/destroyed/);
    await expect(chat.sendMessage('hi')).rejects.toThrow(/destroyed/);
    await expect(chat.regenerate()).rejects.toThrow(/destroyed/);
  });

  it('supports initialMessages, empty streams, and ignores AbortError thrown on stop()', async () => {
    const initial = [
      { id: 'sys-1', role: 'system' as const, content: 'Be helpful', createdAt: new Date() },
    ];
    let turn = 0;
    const session = makeMockSession({
      promptStreaming: vi.fn().mockImplementation(async function* (_input, opts) {
        turn += 1;
        if (turn === 1) {
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (opts?.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        yield 'Never reached';
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat({ initialMessages: initial }));
    expect(chat.messages()).toHaveLength(1);

    const emptyReply = await chat.sendMessage('Silent');
    expect(emptyReply?.content).toBe('');
    expect(chat.status()).toBe('ready');

    const pending = chat.sendMessage('Abort me');
    chat.stop();
    await expect(pending).resolves.toBeNull();
    expect(chat.error()).toBeNull();
    expect(chat.status()).toBe('ready');
  });

  it('deduplicates concurrent prepare() and sendMessage() calls into a single createSession() call', async () => {
    const sessionDeferred = createDeferred<AiSession>();
    const session = makeMockSession({
      promptStreaming: vi.fn().mockImplementation(async function* (input: string) {
        yield `Reply: ${input}`;
      }),
    });
    const createSession = vi.fn().mockImplementation(() => sessionDeferred.promise);
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('downloadable'),
      createSession,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());

    const preparePromise = chat.prepare();
    const firstTurn = chat.sendMessage('first');
    const secondTurn = chat.sendMessage('second');

    await Promise.resolve();
    await Promise.resolve();

    expect(createSession).toHaveBeenCalledTimes(1);

    sessionDeferred.resolve(session);
    const [, firstReply, secondReply] = await Promise.all([preparePromise, firstTurn, secondTurn]);

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(firstReply).toBeNull();
    expect(secondReply?.content).toBe('Reply: second');
    expect(session.promptStreaming).toHaveBeenCalledTimes(1);
    expect(session.promptStreaming).toHaveBeenCalledWith(
      'second',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(chat.status()).toBe('ready');
    expect(chat.error()).toBeNull();
  });

  it('does not mutate signals when destroyed during passive availability probing or session creation', async () => {
    const availDeferred = createDeferred<AiAvailability>();
    const fallbackProbe: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockImplementation(() => availDeferred.promise),
      createSession: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallbackProbe))],
    });

    const probingChat = TestBed.runInInjectionContext(() => injectChat());
    probingChat.destroy();

    availDeferred.resolve('available');
    await Promise.resolve();
    await Promise.resolve();

    expect(probingChat.availability()).toBe('unavailable');
    expect(probingChat.providerKind()).toBe('none');

    TestBed.resetTestingModule();

    const sessionDeferred = createDeferred<AiSession>();
    const lateSession = makeMockSession();
    let capturedSignal: AbortSignal | undefined;
    let capturedOnProgress: ((percent: number) => void) | undefined;
    const fallbackCreate: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('downloadable'),
      createSession: vi
        .fn()
        .mockImplementation((opts: AiSessionOptions, onProgress?: (percent: number) => void) => {
          capturedSignal = opts.signal;
          capturedOnProgress = onProgress;
          return sessionDeferred.promise;
        }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallbackCreate))],
    });

    const creatingChat = TestBed.runInInjectionContext(() => injectChat());
    await Promise.resolve();
    await Promise.resolve();

    const pending = creatingChat.sendMessage('hello');
    await Promise.resolve();

    creatingChat.destroy();
    expect(capturedSignal?.aborted).toBe(true);

    capturedOnProgress?.(60);
    expect(creatingChat.downloadProgress()).toBeNull();
    expect(creatingChat.availability()).toBe('downloadable');

    sessionDeferred.resolve(lateSession);
    await expect(pending).resolves.toBeNull();
    expect(lateSession.destroy).toHaveBeenCalledTimes(1);
    expect(creatingChat.error()).toBeNull();
  });

  it('executes registered tools through AiToolRegistry.execute when tools is "registered"', async () => {
    let capturedOptions: AiSessionOptions | undefined;
    const session = makeMockSession();
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockImplementation(async (opts: AiSessionOptions) => {
        capturedOptions = opts;
        return session;
      }),
    };

    const echoTool = defineAiTool({
      name: 'echo',
      description: 'Echo text',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      } as const,
      execute: ({ text }) => `echo:${text}`,
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => fallback),
          withToolRegistry([echoTool]),
        ),
      ],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const executeSpy = vi.spyOn(registry, 'execute');

    const chat = TestBed.runInInjectionContext(() => injectChat({ tools: 'registered' }));
    await chat.prepare();

    expect(Array.isArray(capturedOptions?.tools)).toBe(true);
    const tools = capturedOptions?.tools;
    if (!Array.isArray(tools)) {
      throw new Error('Expected resolved tools array');
    }

    const result = await tools[0].execute({ text: 'hi' } as never);
    expect(result).toBe('echo:hi');
    expect(executeSpy).toHaveBeenCalledWith('echo', { text: 'hi' }, undefined);
  });
});
