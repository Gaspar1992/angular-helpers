import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { AiChatStatus, AiProvider, AiSession } from '../models/ai.types';
import { provideAi, withBuiltInPrompt, withFallbackProvider } from '../providers/ai.providers';
import { injectChat } from './inject-chat';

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

  it('forwards expectedInputs, expectedOutputs, samplingMode, and initialPrompts to availability() and createSession()', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);
    const initialPrompts = [{ role: 'user' as const, content: 'My name is Ada' }];
    const expectedInputs = [
      { type: 'image' as const },
      { type: 'text' as const, languages: ['en'] },
    ];
    const expectedOutputs = [{ type: 'text' as const, languages: ['en'] }];

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() =>
      injectChat({
        systemPrompt: 'Vision assistant',
        initialPrompts,
        samplingMode: 'predictable',
        expectedInputs,
        expectedOutputs,
      }),
    );

    await chat.prepare();

    expect(fallback.availability).toHaveBeenCalledWith({
      samplingMode: 'predictable',
      expectedInputs,
      expectedOutputs,
    });
    expect(fallback.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        systemPrompt: 'Vision assistant',
        initialPrompts,
        samplingMode: 'predictable',
        expectedInputs,
        expectedOutputs,
      }),
      expect.any(Function),
    );
  });

  it('accepts multimodal AiPromptInput in sendMessage(), stores parts alongside string content, and replays parts on regenerate()', async () => {
    let turn = 0;
    const promptStreamingSpy = vi.fn().mockImplementation(async function* () {
      turn += 1;
      yield turn === 1 ? 'First caption' : 'Regenerated caption';
    });
    const session = makeMockSession({ promptStreaming: promptStreamingSpy });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    const imageBytes = new Uint8Array([1, 2, 3]);
    const audioBlob = new Blob(['voice'], { type: 'audio/wav' });
    const multimodalMessage = {
      role: 'user' as const,
      content: [
        { type: 'text' as const, value: 'Describe this media' },
        { type: 'image' as const, value: imageBytes },
        { type: 'audio' as const, value: audioBlob },
      ],
    };

    const reply = await chat.sendMessage(multimodalMessage);
    expect(reply?.content).toBe('First caption');
    expect(promptStreamingSpy).toHaveBeenNthCalledWith(
      1,
      multimodalMessage,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    const storedUserMessage = chat.messages()[0];
    expect(storedUserMessage?.role).toBe('user');
    expect(storedUserMessage?.content).toBe('Describe this media');
    expect(storedUserMessage?.parts).toEqual(multimodalMessage.content);

    const regenerated = await chat.regenerate();
    expect(regenerated?.content).toBe('Regenerated caption');
    expect(promptStreamingSpy).toHaveBeenNthCalledWith(
      2,
      [{ role: 'user', content: multimodalMessage.content }],
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});
