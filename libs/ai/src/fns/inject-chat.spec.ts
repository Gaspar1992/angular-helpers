import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  createMockAiProvider,
  createMockAiSession,
  type MockAiSession,
} from '@angular-helpers/ai/testing';
import type {
  AiChatMessage,
  AiChatPersistenceAdapter,
  AiChatStatus,
  AiProvider,
  AiSessionOptions,
  AnyAiToolDescriptor,
} from '../models/ai.types';
import {
  provideAi,
  withBuiltInPrompt,
  withChatPersistence,
  withFallbackProvider,
  withProvider,
  withRoutingPolicy,
  withToolRegistry,
} from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { defineAiTool } from '../utils/define-ai-tool';
import { injectChat } from './inject-chat';

@Injectable({ providedIn: 'root' })
class ChatInventoryService {
  getStock(sku: string): number {
    return sku === 'CHAT-1' ? 17 : 0;
  }
}

describe('injectChat', () => {
  it('stays unavailable during SSR without invoking providers', async () => {
    const session = createMockAiSession();
    const fallback = createMockAiProvider({ session });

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
    expect(fallback.availabilityCalls).toHaveLength(0);

    await expect(chat.sendMessage('hi')).rejects.toThrow(/No AI provider/);
    expect(chat.status()).toBe('error');
    expect(chat.error()).toBeInstanceOf(Error);
  });

  it('does not auto-create a session until prepare() or sendMessage() is called', async () => {
    const session = createMockAiSession();
    const fallback = createMockAiProvider({
      availability: 'downloadable',
      session,
      downloadProgressSteps: [50, 100],
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat({ systemPrompt: 'Helpful bot' }));
    await Promise.resolve();
    await Promise.resolve();

    expect(chat.providerKind()).toBe('fallback');
    expect(chat.availability()).toBe('downloadable');
    expect(fallback.createSessionCalls).toHaveLength(0);

    await chat.prepare();
    expect(fallback.createSessionCalls[0]).toEqual(
      expect.objectContaining({ systemPrompt: 'Helpful bot' }),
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
    const session = createMockAiSession({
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
    const fallback = createMockAiProvider({ session });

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

    const session = createMockAiSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        yield 'Part 1 ';
        await secondChunkGate;
        yield 'Part 2';
      }),
    });
    const fallback = createMockAiProvider({ session });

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
    const session = createMockAiSession({
      promptStreaming: vi.fn().mockImplementation(async function* (_input, opts) {
        capturedSignal = opts?.signal;
        yield 'Partial ';
        await secondChunkGate;
        yield 'Ignored';
      }),
    });
    const fallback = createMockAiProvider({ session });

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
    const session = createMockAiSession({ promptStreaming: promptStreamingSpy });
    const fallback = createMockAiProvider({ session });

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
    const session = createMockAiSession({ promptStreaming: promptStreamingSpy });
    const fallback = createMockAiProvider({ session });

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
    const session = createMockAiSession();
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    await expect(chat.regenerate()).resolves.toBeNull();
    expect(chat.status()).toBe('ready');
  });

  it('clears messages, error, and session state on clear(), and cleans up on DestroyRef', async () => {
    const session = createMockAiSession();
    const fallback = createMockAiProvider({ session });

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
    expect(session.destroyCount).toBe(1);

    await chat.sendMessage('Fresh start');
    TestBed.resetTestingModule();
    expect(session.destroyCount).toBe(2);
  });

  it('rejects calls after explicit destroy()', async () => {
    const session = createMockAiSession();
    const fallback = createMockAiProvider({ session });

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
    const session = createMockAiSession({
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
    const fallback = createMockAiProvider({ session });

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
    const session = createMockAiSession();
    const fallback = createMockAiProvider({ session });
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

    expect(fallback.availabilityCalls[0]).toEqual({
      samplingMode: 'predictable',
      expectedInputs,
      expectedOutputs,
    });
    expect(fallback.createSessionCalls[0]).toEqual(
      expect.objectContaining({
        systemPrompt: 'Vision assistant',
        initialPrompts,
        samplingMode: 'predictable',
        expectedInputs,
        expectedOutputs,
      }),
    );
  });

  it('accepts multimodal AiPromptInput in sendMessage(), stores parts alongside string content, and replays parts on regenerate()', async () => {
    let turn = 0;
    const promptStreamingSpy = vi.fn().mockImplementation(async function* () {
      turn += 1;
      yield turn === 1 ? 'First caption' : 'Regenerated caption';
    });
    const session = createMockAiSession({ promptStreaming: promptStreamingSpy });
    const fallback = createMockAiProvider({ session });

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

  it('executes registered tools calling inject() through AiToolRegistry.execute() without NG0203', async () => {
    interface NativeTool {
      name: string;
      execute: (args: unknown) => Promise<unknown> | unknown;
    }

    let registeredNativeTools: NativeTool[] = [];

    Object.defineProperty(globalThis, 'LanguageModel', {
      value: {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockImplementation(async (opts: { tools?: NativeTool[] }) => {
          registeredNativeTools = opts.tools ?? [];
          return {
            prompt: vi.fn().mockResolvedValue('unused'),
            promptStreaming: vi.fn().mockImplementation(async function* () {
              const stockTool = registeredNativeTools.find((t) => t.name === 'check_chat_stock');
              const count = await stockTool?.execute({ sku: 'CHAT-1' });
              yield `Chat stock: ${String(count)}`;
            }),
            destroy: vi.fn(),
          };
        }),
      },
      configurable: true,
      writable: true,
    });

    const checkStockTool = defineAiTool({
      name: 'check_chat_stock',
      description: 'Checks inventory stock from chat',
      inputSchema: {
        type: 'object',
        properties: { sku: { type: 'string' } },
        required: ['sku'],
      } as const,
      execute: ({ sku }) => inject(ChatInventoryService).getStock(sku),
    }) as unknown as AnyAiToolDescriptor;

    TestBed.configureTestingModule({
      providers: [provideAi(withBuiltInPrompt(), withToolRegistry([checkStockTool]))],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const executeSpy = vi.spyOn(registry, 'execute');

    const chat = TestBed.runInInjectionContext(() => injectChat({ tools: 'registered' }));
    const reply = await chat.sendMessage('Check CHAT-1');

    expect(reply?.content).toBe('Chat stock: 17');
    expect(executeSpy).toHaveBeenCalledWith('check_chat_stock', { sku: 'CHAT-1' }, undefined);
  });

  it('forwards initialMessages as initialPrompts on first session and does not re-send them after clear()', async () => {
    const initial = [
      { id: 'm1', role: 'user' as const, content: 'My name is Ada', createdAt: new Date() },
      {
        id: 'm2',
        role: 'assistant' as const,
        content: 'Nice to meet you, Ada!',
        createdAt: new Date(),
      },
    ];
    const capturedOptions: AiSessionOptions[] = [];
    const session1 = createMockAiSession();
    const session2 = createMockAiSession();
    const createSession = vi.fn().mockImplementation(async (opts: AiSessionOptions) => {
      capturedOptions.push(opts);
      return capturedOptions.length === 1 ? session1 : session2;
    });
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat({ initialMessages: initial }));
    await chat.prepare();

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(capturedOptions[0]?.initialPrompts).toEqual([
      { role: 'user', content: 'My name is Ada' },
      { role: 'assistant', content: 'Nice to meet you, Ada!' },
    ]);

    chat.clear();
    expect(session1.destroyCount).toBe(1);
    expect(chat.messages()).toEqual([]);

    await chat.sendMessage('Fresh start');
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(capturedOptions[1]?.initialPrompts).toBeUndefined();
  });

  it('does not include the newly sent user prompt inside initialPrompts on lazy session creation', async () => {
    const initial = [
      { id: 'm1', role: 'user' as const, content: 'Earlier question', createdAt: new Date() },
      { id: 'm2', role: 'assistant' as const, content: 'Earlier answer', createdAt: new Date() },
    ];
    const capturedOptions: AiSessionOptions[] = [];
    const session = createMockAiSession();
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockImplementation(async (opts: AiSessionOptions) => {
        capturedOptions.push(opts);
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat({ initialMessages: initial }));
    await chat.sendMessage('Brand new prompt');

    expect(capturedOptions).toHaveLength(1);
    expect(capturedOptions[0]?.initialPrompts).toEqual([
      { role: 'user', content: 'Earlier question' },
      { role: 'assistant', content: 'Earlier answer' },
    ]);
    expect(session.calls.find((c) => c.method === 'promptStreaming')?.input).toBe(
      'Brand new prompt',
    );
  });

  it('does not duplicate a leading system prompt when combining systemPrompt with initialMessages in built-in provider', async () => {
    const nativeCreate = vi.fn().mockResolvedValue({
      prompt: vi.fn().mockResolvedValue('ok'),
      promptStreaming: async function* () {
        yield 'ok';
      },
      destroy: vi.fn(),
    });

    Object.defineProperty(globalThis, 'LanguageModel', {
      value: {
        availability: vi.fn().mockResolvedValue('available'),
        create: nativeCreate,
      },
      configurable: true,
      writable: true,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withBuiltInPrompt())],
    });

    const chat = TestBed.runInInjectionContext(() =>
      injectChat({
        systemPrompt: 'Default system prompt',
        initialMessages: [
          { id: 'sys', role: 'system', content: 'Saved system prompt', createdAt: new Date() },
          { id: 'u1', role: 'user', content: 'Hello', createdAt: new Date() },
        ],
      }),
    );

    await chat.prepare();
    expect(nativeCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        initialPrompts: [
          { role: 'system', content: 'Saved system prompt' },
          { role: 'user', content: 'Hello' },
        ],
      }),
    );
  });

  it('destroys previous session and replays only prior history on regenerate()', async () => {
    const capturedOptions: AiSessionOptions[] = [];
    const session1PromptStreaming = vi
      .fn()
      .mockImplementationOnce(async function* () {
        yield 'Answer 1';
      })
      .mockImplementationOnce(async function* () {
        yield 'Bad answer 2';
      });
    const session1 = createMockAiSession({ promptStreaming: session1PromptStreaming });

    const session2PromptStreaming = vi.fn().mockImplementation(async function* () {
      yield 'Better answer 2';
    });
    const session2 = createMockAiSession({ promptStreaming: session2PromptStreaming });

    const createSession = vi.fn().mockImplementation(async (opts: AiSessionOptions) => {
      capturedOptions.push(opts);
      return capturedOptions.length === 1 ? session1 : session2;
    });
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat({ systemPrompt: 'Be concise' }));
    await chat.sendMessage('First question');
    await chat.sendMessage('Second question');

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(capturedOptions[0]?.initialPrompts).toBeUndefined();

    const regenerated = await chat.regenerate();

    expect(session1.destroyCount).toBe(1);
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(capturedOptions[1]).toEqual(
      expect.objectContaining({
        systemPrompt: 'Be concise',
        initialPrompts: [
          { role: 'user', content: 'First question' },
          { role: 'assistant', content: 'Answer 1' },
        ],
      }),
    );
    expect(session2PromptStreaming).toHaveBeenCalledWith('Second question', expect.any(Object));
    expect(regenerated?.content).toBe('Better answer 2');
    expect(chat.messages().map((m) => [m.role, m.content])).toEqual([
      ['user', 'First question'],
      ['assistant', 'Answer 1'],
      ['user', 'Second question'],
      ['assistant', 'Better answer 2'],
    ]);
  });

  it('deduplicates overlapping cold-start prepare() and sendMessage() calls without leaking sessions', async () => {
    let releaseAvailability!: (status: 'available') => void;
    const availabilityGate = new Promise<'available'>((resolve) => {
      releaseAvailability = resolve;
    });
    let releaseSession!: () => void;
    const sessionGate = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });

    const createdSessions: MockAiSession[] = [];
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn(() => availabilityGate),
      createSession: vi.fn(async () => {
        const session = createMockAiSession();
        createdSessions.push(session);
        await sessionGate;
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    const preparePromise = chat.prepare();
    const sendPromise = chat.sendMessage('Hello');

    releaseAvailability('available');
    await Promise.resolve();
    await Promise.resolve();
    releaseSession();

    const [, reply] = await Promise.all([preparePromise, sendPromise]);
    expect(reply?.content).toBe('Hello world');
    expect(fallback.availability).toHaveBeenCalledTimes(1);
    expect(fallback.createSession).toHaveBeenCalledTimes(1);
    expect(createdSessions).toHaveLength(1);

    chat.destroy();
    expect(createdSessions[0].destroyCount).toBe(1);
  });

  it('destroys late-resolving session when clear() is called during cold-start creation', async () => {
    let releaseSession!: () => void;
    const sessionGate = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });

    const createdSessions: MockAiSession[] = [];
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async () => {
        const session = createMockAiSession();
        createdSessions.push(session);
        await sessionGate;
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    const sendPromise = chat.sendMessage('Cold start');
    await Promise.resolve();
    await Promise.resolve();
    expect(fallback.createSession).toHaveBeenCalledTimes(1);

    chat.clear();
    releaseSession();

    await expect(sendPromise).resolves.toBeNull();
    expect(createdSessions).toHaveLength(1);
    expect(createdSessions[0].destroyCount).toBe(1);
    expect(chat.error()).toBeNull();
    expect(chat.status()).toBe('ready');
  });

  it('tracks contextUsage, contextWindow, and contextUtilization across prepare(), sendMessage(), and clear()', async () => {
    const session = createMockAiSession({
      contextUsage: 100,
      contextWindow: 1000,
      promptStreaming: async function* () {
        yield 'Hello ';
        session.contextUsage = 250;
        yield 'world';
      },
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    expect(chat.contextUsage()).toBeNull();
    expect(chat.contextWindow()).toBeNull();
    expect(chat.contextUtilization()).toBeNull();

    await chat.prepare();
    expect(chat.contextUsage()).toBe(100);
    expect(chat.contextWindow()).toBe(1000);
    expect(chat.contextUtilization()).toBeCloseTo(0.1, 4);

    await chat.sendMessage('Hi');
    expect(chat.contextUsage()).toBe(250);
    expect(chat.contextWindow()).toBe(1000);
    expect(chat.contextUtilization()).toBeCloseTo(0.25, 4);

    chat.clear();
    expect(chat.contextUsage()).toBeNull();
    expect(chat.contextWindow()).toBeNull();
    expect(chat.contextUtilization()).toBeNull();
  });

  it('supports named multi-provider routing, model forwarding, createSession failover, and clear() re-probing', async () => {
    let primaryStatus: 'available' | 'unavailable' = 'unavailable';
    const primarySession = createMockAiSession({
      streamChunks: ['Primary chat reply'],
    });
    const backupSession = createMockAiSession({
      streamChunks: ['Backup chat reply'],
    });

    const primaryProvider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn(async () => primaryStatus),
      createSession: vi.fn().mockResolvedValue(primarySession),
    };
    const failingPrimary: AiProvider = {
      kind: 'built-in',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockRejectedValue(new Error('Device busy')),
    };
    const backupProvider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue(backupSession),
    };

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withProvider('local', () => failingPrimary),
          withProvider('cloud-primary', () => primaryProvider),
          withProvider('cloud-backup', () => backupProvider),
          withRoutingPolicy(['local', 'cloud-primary', 'cloud-backup']),
        ),
      ],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat({ model: 'gpt-4o-mini' }));

    const firstReply = await chat.sendMessage('Hello');
    expect(firstReply?.content).toBe('Backup chat reply');
    expect(chat.providerKind()).toBe('fallback');
    expect(chat.activeProviderId?.()).toBe('cloud-backup');
    expect(backupProvider.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gpt-4o-mini' }),
      expect.any(Function),
    );

    // Primary cloud comes online; clear() clears activeProvider and re-probes
    primaryStatus = 'available';
    (failingPrimary.availability as ReturnType<typeof vi.fn>).mockResolvedValue('unavailable');
    chat.clear();
    await Promise.resolve();
    await Promise.resolve();

    expect(chat.activeProviderId?.()).toBe('cloud-primary');
    const secondReply = await chat.sendMessage('After clear');
    expect(secondReply?.content).toBe('Primary chat reply');
  });

  it('coalesces rapid multi-chunk bursts into minimal signal writes while preserving exact final content', async () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
    const cancelRafSpy = vi
      .spyOn(globalThis, 'cancelAnimationFrame')
      .mockImplementation(() => undefined);

    try {
      const totalChunks = 100;
      const chunks = Array.from({ length: totalChunks }, (_, i) => `tok${i} `);
      const session = createMockAiSession({
        promptStreaming: vi.fn().mockImplementation(async function* () {
          for (const chunk of chunks) {
            yield chunk;
          }
        }),
      });
      const fallback = createMockAiProvider({ session });

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => fallback))],
      });

      const chat = TestBed.runInInjectionContext(() => injectChat());
      let derivedReads = 0;
      const lastMessageContent = computed(() => {
        derivedReads += 1;
        const list = chat.messages();
        return list[list.length - 1]?.content ?? '';
      });

      // Seed initial read
      expect(lastMessageContent()).toBe('');
      derivedReads = 0;

      const reply = await chat.sendMessage('Burst test');
      const expectedContent = chunks.join('');

      expect(reply?.content).toBe(expectedContent);
      expect(lastMessageContent()).toBe(expectedContent);
      // 100 chunks in a single burst must coalesce into far fewer signal writes than 100
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(cancelRafSpy).toHaveBeenCalledTimes(1);
      expect(derivedReads).toBe(1);
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  it('flushes buffered chunks synchronously and cancels scheduled frames on stop() and stream error', async () => {
    const cancelRafSpy = vi
      .spyOn(globalThis, 'cancelAnimationFrame')
      .mockImplementation(() => undefined);
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(99);

    try {
      let releaseGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });

      const session = createMockAiSession({
        promptStreaming: vi.fn().mockImplementation(async function* () {
          yield 'First ';
          yield 'buffered ';
          await gate;
          yield 'unreachable';
        }),
      });
      const fallback = createMockAiProvider({ session });

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => fallback))],
      });

      const chat = TestBed.runInInjectionContext(() => injectChat());
      const pending = chat.sendMessage('Stop mid-burst');

      // Wait for first two chunks to be processed (second chunk is buffered in rAF)
      await new Promise((r) => setTimeout(r, 0));
      expect(chat.status()).toBe('streaming');
      expect(chat.messages()[1]?.content).toBe('First ');
      expect(rafSpy).toHaveBeenCalledTimes(1);

      // stop() must flush the buffered chunk synchronously and cancel the pending rAF
      chat.stop();
      expect(cancelRafSpy).toHaveBeenCalledWith(99);
      expect(chat.messages()[1]?.content).toBe('First buffered ');

      releaseGate();
      const stoppedResult = await pending;
      expect(stoppedResult?.content).toBe('First buffered ');

      // Error mid-stream must also flush buffered text synchronously
      const failingSession = createMockAiSession({
        promptStreaming: vi.fn().mockImplementation(async function* () {
          yield 'Before ';
          yield 'crash';
          throw new Error('Stream interrupted');
        }),
      });
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideAi(withFallbackProvider(() => createMockAiProvider({ session: failingSession }))),
        ],
      });

      const failingChat = TestBed.runInInjectionContext(() => injectChat());
      await expect(failingChat.sendMessage('Fail mid-burst')).rejects.toThrow('Stream interrupted');
      expect(failingChat.messages()[1]?.content).toBe('Before crash');
      expect(failingChat.status()).toBe('error');
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  describe('thread hydration and persistence', () => {
    it('setMessages() aborts active streaming, resets session/metrics/error, and re-seeds initialPrompts', async () => {
      let releaseStream!: () => void;
      const streamGate = new Promise<void>((resolve) => {
        releaseStream = resolve;
      });

      const session1 = createMockAiSession({
        contextUsage: 120,
        contextWindow: 1000,
        promptStreaming: vi.fn().mockImplementation(async function* () {
          yield 'Partial';
          await streamGate;
          yield ' ignored';
        }),
      });
      const destroySpy = vi.spyOn(session1, 'destroy');
      const session2 = createMockAiSession({
        promptStreaming: vi.fn().mockImplementation(async function* () {
          yield 'Follow-up reply';
        }),
      });

      let createCount = 0;
      const fallback = createMockAiProvider({
        session: session1,
        createSession: vi.fn().mockImplementation(async () => {
          createCount += 1;
          return createCount === 1 ? session1 : session2;
        }),
      });

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => fallback))],
      });

      const chat = TestBed.runInInjectionContext(() =>
        injectChat({
          initialPrompts: [{ role: 'user', content: 'Original config prompt' }],
        }),
      );

      const pendingTurn = chat.sendMessage('First question');
      await new Promise((r) => setTimeout(r, 0));
      expect(chat.status()).toBe('streaming');
      expect(chat.contextUsage()).toBe(120);

      const hydratedHistory: readonly AiChatMessage[] = [
        {
          id: 'h1',
          role: 'user',
          content: 'Hydrated question',
          createdAt: new Date('2026-06-01T10:00:00.000Z'),
        },
        {
          id: 'h2',
          role: 'assistant',
          content: 'Hydrated answer',
          createdAt: new Date('2026-06-01T10:00:05.000Z'),
        },
      ];

      chat.setMessages(hydratedHistory);
      expect(chat.status()).toBe('ready');
      expect(chat.error()).toBeNull();
      expect(chat.contextUsage()).toBeNull();
      expect(chat.contextWindow()).toBeNull();
      expect(chat.messages()).toEqual(hydratedHistory);
      expect(destroySpy).toHaveBeenCalledTimes(1);

      releaseStream();
      await pendingTurn;

      await chat.sendMessage('Next turn');
      expect(fallback.createSessionCalls[1]).toEqual(
        expect.objectContaining({
          initialPrompts: [
            { role: 'user', content: 'Hydrated question' },
            { role: 'assistant', content: 'Hydrated answer' },
          ],
        }),
      );

      // Hydrating an empty thread preserves hasCleared so stale options.initialPrompts are not re-injected
      chat.setMessages([]);
      await chat.prepare();
      expect(fallback.createSessionCalls[2]?.initialPrompts).toBeUndefined();
    });

    it('switches reactive threadId via withChatPersistence(), saves completed turns, and ignores stale async loads', async () => {
      const savedByThread = new Map<string, readonly AiChatMessage[]>();
      const resolvers = new Map<string, (msgs: readonly AiChatMessage[] | null) => void>();

      const adapter: AiChatPersistenceAdapter = {
        load: vi.fn((id: string) => {
          return new Promise<readonly AiChatMessage[] | null>((resolve) => {
            resolvers.set(id, resolve);
          });
        }),
        save: vi.fn(async (id: string, msgs: readonly AiChatMessage[]) => {
          savedByThread.set(id, msgs);
        }),
      };

      const session = createMockAiSession({
        promptStreaming: vi.fn().mockImplementation(async function* () {
          yield 'Persisted reply';
        }),
      });
      const fallback = createMockAiProvider({
        availability: 'downloadable',
        session,
      });

      TestBed.configureTestingModule({
        providers: [
          provideAi(
            withFallbackProvider(() => fallback),
            withChatPersistence(adapter),
          ),
        ],
      });

      const activeThread = signal<string | null>('thread-1');
      const chat = TestBed.runInInjectionContext(() => injectChat({ threadId: activeThread }));

      TestBed.tick();
      expect(adapter.load).toHaveBeenCalledWith('thread-1');
      // Chrome user-gesture guardrail: switching/loading threads must never auto-create sessions
      expect(fallback.createSessionCalls).toHaveLength(0);

      // Rapidly switch to thread-2 before thread-1 resolves
      activeThread.set('thread-2');
      TestBed.tick();
      expect(adapter.load).toHaveBeenCalledWith('thread-2');

      const thread2Messages: readonly AiChatMessage[] = [
        {
          id: 't2-1',
          role: 'user',
          content: 'Thread 2 history',
          createdAt: new Date('2026-06-02T00:00:00.000Z'),
        },
      ];
      const thread1Messages: readonly AiChatMessage[] = [
        {
          id: 't1-1',
          role: 'user',
          content: 'Stale thread 1 history',
          createdAt: new Date('2026-06-01T00:00:00.000Z'),
        },
      ];

      // Resolve thread-2 first, then stale thread-1 out-of-order
      resolvers.get('thread-2')?.(thread2Messages);
      await Promise.resolve();
      await Promise.resolve();
      expect(chat.messages()).toEqual(thread2Messages);

      resolvers.get('thread-1')?.(thread1Messages);
      await Promise.resolve();
      await Promise.resolve();
      // Stale thread-1 response must be ignored
      expect(chat.messages()).toEqual(thread2Messages);
      expect(fallback.createSessionCalls).toHaveLength(0);

      // Completing a turn saves under the active thread ID
      await chat.sendMessage('Continue thread 2');
      expect(savedByThread.get('thread-2')).toHaveLength(3);
      expect(savedByThread.get('thread-2')?.[2].content).toBe('Persisted reply');
      expect(savedByThread.has('thread-1')).toBe(false);
    });

    it('surfaces storage write errors non-fatally via persistenceError signal and onError hook', async () => {
      const quotaError = new DOMException('Quota exceeded', 'QuotaExceededError');
      const onError = vi.fn();
      const adapter: AiChatPersistenceAdapter = {
        load: vi.fn().mockResolvedValue(null),
        save: vi.fn().mockRejectedValue(quotaError),
      };

      const session = createMockAiSession({
        promptStreaming: vi.fn().mockImplementation(async function* () {
          yield 'Still succeeds';
        }),
      });
      const fallback = createMockAiProvider({ session });

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => fallback))],
      });

      const chat = TestBed.runInInjectionContext(() =>
        injectChat({
          threadId: 'quota-thread',
          persistence: { adapter, onError },
        }),
      );

      const reply = await chat.sendMessage('Hello');
      expect(reply?.content).toBe('Still succeeds');
      expect(chat.status()).toBe('ready');
      expect(chat.error()).toBeNull();
      expect(chat.persistenceError()).toBe(quotaError);
      expect(onError).toHaveBeenCalledWith(quotaError, {
        operation: 'save',
        threadId: 'quota-thread',
      });
    });

    it('is SSR-safe with withChatPersistence() when PLATFORM_ID is server', async () => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withChatPersistence({ storage: 'localStorage' })),
        ],
      });

      const threadId = signal('ssr-thread');
      const chat = TestBed.runInInjectionContext(() => injectChat({ threadId }));
      TestBed.tick();
      await Promise.resolve();

      expect(chat.messages()).toEqual([]);
      expect(chat.persistenceError()).toBeNull();
    });
  });

  it('aborts pending session creation when stop() is called during prepare() or sendMessage() without entering error state', async () => {
    let seenSignal: AbortSignal | undefined;
    let releaseSession!: () => void;
    const sessionGate = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });

    const createdSessions: MockAiSession[] = [];
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async (options) => {
        seenSignal = options.signal;
        const session = createMockAiSession();
        createdSessions.push(session);
        await sessionGate;
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    const preparePromise = chat.prepare();
    await Promise.resolve();
    await Promise.resolve();

    expect(seenSignal?.aborted).toBe(false);
    chat.stop();
    expect(seenSignal?.aborted).toBe(true);

    releaseSession();
    await expect(preparePromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(createdSessions[0].destroyCount).toBe(1);
    expect(chat.status()).toBe('ready');
    expect(chat.error()).toBeNull();
  });

  it('updates history via setMessages (direct array and updater), aborts active streams, resets session, and does not auto-create downloadable sessions', async () => {
    let releaseSecondChunk!: () => void;
    const secondChunkGate = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve;
    });

    const capturedOptions: AiSessionOptions[] = [];
    const session1 = createMockAiSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        yield 'Stale ';
        await secondChunkGate;
        yield 'ignored';
      }),
    });
    const session2 = createMockAiSession({
      streamChunks: ['Fresh answer'],
    });

    const onFinish = vi.fn();
    const createSession = vi.fn().mockImplementation(async (opts: AiSessionOptions) => {
      capturedOptions.push(opts);
      return capturedOptions.length === 1 ? session1 : session2;
    });
    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('downloadable'),
      createSession,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat({ onFinish }));
    await Promise.resolve();
    await Promise.resolve();

    // setMessages before any turn must NOT auto-create a session on a downloadable model
    chat.setMessages([
      { id: 'u-init', role: 'user', content: 'Seeded prompt', createdAt: new Date() },
    ]);
    expect(createSession).toHaveBeenCalledTimes(0);
    expect(chat.messages().map((m) => m.content)).toEqual(['Seeded prompt']);

    // Start streaming, then call setMessages with functional updater mid-stream
    const pending = chat.sendMessage('Trigger stream');
    await new Promise((r) => setTimeout(r, 0));
    expect(chat.status()).toBe('streaming');

    chat.setMessages((prev) => [
      prev[0],
      { id: 'a-manual', role: 'assistant', content: 'Manual reply', createdAt: new Date() },
    ]);

    expect(chat.status()).toBe('ready');
    expect(session1.destroyCount).toBe(1);

    releaseSecondChunk();
    await pending;

    // Stale stream must not mutate messages or fire onFinish
    expect(onFinish).not.toHaveBeenCalled();
    expect(chat.messages().map((m) => [m.id, m.content])).toEqual([
      ['u-init', 'Seeded prompt'],
      ['a-manual', 'Manual reply'],
    ]);

    // Next turn sends the updated history as initialPrompts
    const reply = await chat.sendMessage('Next question');
    expect(reply?.content).toBe('Fresh answer');
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(capturedOptions[1]?.initialPrompts).toEqual([
      { role: 'user', content: 'Seeded prompt' },
      { role: 'assistant', content: 'Manual reply' },
    ]);
    expect(onFinish).toHaveBeenCalledTimes(1);

    // Clearing via setMessages([]) prevents resurrecting options.initialPrompts
    chat.setMessages([]);
    expect(chat.messages()).toEqual([]);
  });

  it('edits an earlier user message via editMessage() and sendMessage(input, { messageId }), branching history and preserving multimodal prior parts', async () => {
    const capturedOptions: AiSessionOptions[] = [];
    let sessionIdx = 0;
    const promptStreamingSpies = [
      vi.fn().mockImplementation(async function* () {
        yield 'Caption 1';
      }),
      vi.fn().mockImplementation(async function* () {
        yield 'Branch A';
      }),
      vi.fn().mockImplementation(async function* () {
        yield 'Branch B';
      }),
    ];
    const sessions = promptStreamingSpies.map((spy) =>
      createMockAiSession({ promptStreaming: spy }),
    );
    const createSession = vi.fn().mockImplementation(async (opts: AiSessionOptions) => {
      capturedOptions.push(opts);
      const s = sessions[Math.min(sessionIdx, sessions.length - 1)];
      sessionIdx += 1;
      return s;
    });
    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    let seq = 0;
    const chat = TestBed.runInInjectionContext(() =>
      injectChat({ generateId: () => `m-${++seq}` }),
    );

    const imageBytes = new Uint8Array([7, 8, 9]);
    const multimodalPrompt = {
      role: 'user' as const,
      content: [
        { type: 'text' as const, value: 'Describe image' },
        { type: 'image' as const, value: imageBytes },
      ],
    };

    // Turn 1 (multimodal) + Turn 2 + Turn 3
    await chat.sendMessage(multimodalPrompt);
    await chat.sendMessage('Original second question');
    await chat.sendMessage('Third question');

    const secondUserId = chat.messages()[2]?.id as string;
    const firstAssistantId = chat.messages()[1]?.id as string;

    // Editing a non-existent or non-user message rejects without mutating history
    await expect(chat.editMessage('missing-id', 'Nope')).rejects.toThrow(/was not found/);
    await expect(chat.editMessage(firstAssistantId, 'Nope')).rejects.toThrow(
      /only user messages can be edited/,
    );
    expect(chat.messages()).toHaveLength(6);

    // Edit turn 2 via editMessage(): drops turn 3, resets session with multimodal turn 1 in initialPrompts
    const branchA = await chat.editMessage(secondUserId, 'Edited second question');
    expect(branchA?.content).toBe('Branch A');
    expect(sessions[0].destroyCount).toBe(1);
    expect(capturedOptions[1]?.initialPrompts).toEqual([
      { role: 'user', content: multimodalPrompt.content },
      { role: 'assistant', content: 'Caption 1' },
    ]);
    expect(chat.messages().map((m) => [m.id, m.role, m.content])).toEqual([
      ['m-1', 'user', 'Describe image'],
      ['m-2', 'assistant', 'Caption 1'],
      [secondUserId, 'user', 'Edited second question'],
      [branchA?.id, 'assistant', 'Branch A'],
    ]);

    // Edit turn 2 again via sendMessage(input, { messageId })
    const branchB = await chat.sendMessage('Second edit via sendMessage', {
      messageId: secondUserId,
    });
    expect(branchB?.content).toBe('Branch B');
    expect(sessions[1].destroyCount).toBe(1);
    expect(chat.messages().map((m) => [m.id, m.role, m.content])).toEqual([
      ['m-1', 'user', 'Describe image'],
      ['m-2', 'assistant', 'Caption 1'],
      [secondUserId, 'user', 'Second edit via sendMessage'],
      [branchB?.id, 'assistant', 'Branch B'],
    ]);
  });

  it('regenerates from any earlier assistant or user messageId and preserves prior multimodal parts', async () => {
    const capturedOptions: AiSessionOptions[] = [];
    let callIdx = 0;
    const responses = ['Reply 1', 'Reply 2', 'Reply 3', 'Regen 2', 'Regen 1'];
    const createSession = vi.fn().mockImplementation(async (opts: AiSessionOptions) => {
      capturedOptions.push(opts);
      return createMockAiSession({
        promptStreaming: vi.fn().mockImplementation(async function* () {
          yield responses[callIdx++];
        }),
      });
    });
    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    let seq = 0;
    const chat = TestBed.runInInjectionContext(() =>
      injectChat({ generateId: () => `id-${++seq}` }),
    );

    const imageBytes = new Uint8Array([4, 5, 6]);
    const turn1Input = {
      role: 'user' as const,
      content: [
        { type: 'text' as const, value: 'First prompt' },
        { type: 'image' as const, value: imageBytes },
      ],
    };

    await chat.sendMessage(turn1Input);
    await chat.sendMessage('Second prompt');
    await chat.sendMessage('Third prompt');

    const firstUserId = chat.messages()[0]?.id as string;
    const secondAssistantId = chat.messages()[3]?.id as string;

    // Missing messageId rejects
    await expect(chat.regenerate({ messageId: 'unknown' })).rejects.toThrow(/was not found/);

    // Regenerate from second assistant messageId: drops turn 3 & old reply 2, preserves multimodal turn 1
    const regen2 = await chat.regenerate({ messageId: secondAssistantId });
    expect(regen2?.content).toBe('Regen 2');
    expect(capturedOptions[1]?.initialPrompts).toEqual([
      { role: 'user', content: turn1Input.content },
      { role: 'assistant', content: 'Reply 1' },
    ]);
    expect(chat.messages().map((m) => [m.role, m.content])).toEqual([
      ['user', 'First prompt'],
      ['assistant', 'Reply 1'],
      ['user', 'Second prompt'],
      ['assistant', 'Regen 2'],
    ]);

    // Regenerate from first user messageId: drops everything after turn 1 and replays multimodal parts
    const regen1 = await chat.regenerate({ messageId: firstUserId });
    expect(regen1?.content).toBe('Regen 1');
    expect(capturedOptions[2]?.initialPrompts).toBeUndefined();
    expect(chat.messages().map((m) => [m.role, m.content])).toEqual([
      ['user', 'First prompt'],
      ['assistant', 'Regen 1'],
    ]);
  });

  it('clears error state via clearError() without erasing messages or auto-creating sessions', async () => {
    let shouldFail = false;
    const session = createMockAiSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        if (shouldFail) {
          throw new Error('Temporary outage');
        }
        yield 'Initial ok';
      }),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    await chat.sendMessage('Turn 1');
    expect(chat.messages()).toHaveLength(2);

    shouldFail = true;
    await expect(chat.sendMessage('Turn 2')).rejects.toThrow(/Temporary outage/);
    expect(chat.status()).toBe('error');
    expect(chat.error()).toBeInstanceOf(Error);
    expect(chat.messages()).toHaveLength(3);

    chat.clearError();
    expect(chat.error()).toBeNull();
    expect(chat.status()).toBe('ready');
    expect(chat.messages()).toHaveLength(3);
    expect(fallback.createSessionCalls).toHaveLength(1);
  });

  it('invokes onFinish and onError accurately (including non-streaming fallback), isolates callback errors, and skips callbacks on stop()', async () => {
    const finishEvents: unknown[] = [];
    const errorEvents: unknown[] = [];

    // 1. Streaming success + callback error isolation
    const throwingOnFinish = vi.fn(async (event: unknown) => {
      finishEvents.push(event);
      throw new Error('User callback bug');
    });
    const throwingOnError = vi.fn(async (err: unknown) => {
      errorEvents.push(err);
      throw new Error('User error handler bug');
    });

    let mode: 'ok' | 'fail' | 'abort' = 'ok';
    let releaseAbort!: () => void;
    const abortGate = new Promise<void>((resolve) => {
      releaseAbort = resolve;
    });

    const streamingSession = createMockAiSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        if (mode === 'fail') {
          throw new Error('Network error');
        }
        if (mode === 'abort') {
          yield 'Partial';
          await abortGate;
          yield 'Ignored';
          return;
        }
        yield 'Completed reply';
      }),
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(withFallbackProvider(() => createMockAiProvider({ session: streamingSession }))),
      ],
    });

    const chat = TestBed.runInInjectionContext(() =>
      injectChat({
        onFinish: throwingOnFinish,
        onError: throwingOnError,
      }),
    );

    // Normal completion: onFinish throws, but status is still 'ready' and message resolves
    const reply = await chat.sendMessage('Hello');
    expect(reply?.content).toBe('Completed reply');
    expect(chat.status()).toBe('ready');
    expect(throwingOnFinish).toHaveBeenCalledTimes(1);
    expect(finishEvents[0]).toEqual({
      message: reply,
      messages: chat.messages(),
      isAbort: false,
    });
    expect(throwingOnError).not.toHaveBeenCalled();

    // Non-abort failure: onError throws, but status is 'error' and original error rethrows
    mode = 'fail';
    await expect(chat.sendMessage('Fail me')).rejects.toThrow('Network error');
    expect(chat.status()).toBe('error');
    expect(throwingOnError).toHaveBeenCalledTimes(1);
    expect((errorEvents[0] as Error).message).toBe('Network error');

    // Intentional stop(): neither onFinish nor onError fires
    mode = 'abort';
    const pending = chat.sendMessage('Stop me');
    await new Promise((r) => setTimeout(r, 0));
    chat.stop();
    releaseAbort();
    await pending;
    expect(throwingOnFinish).toHaveBeenCalledTimes(1);
    expect(throwingOnError).toHaveBeenCalledTimes(1);
    expect(chat.status()).toBe('ready');

    // 2. Non-streaming session fallback (promptStreaming omitted at runtime)
    TestBed.resetTestingModule();
    const nonStreamFinish = vi.fn();
    const nonStreamSession = {
      prompt: vi.fn().mockResolvedValue('Non-streaming reply'),
      promptStructured: vi.fn(),
      destroy: vi.fn(),
    } as unknown as MockAiSession;

    TestBed.configureTestingModule({
      providers: [
        provideAi(withFallbackProvider(() => createMockAiProvider({ session: nonStreamSession }))),
      ],
    });

    const nonStreamChat = TestBed.runInInjectionContext(() =>
      injectChat({ onFinish: nonStreamFinish }),
    );
    const nonStreamReply = await nonStreamChat.sendMessage('Fallback');
    expect(nonStreamReply?.content).toBe('Non-streaming reply');
    expect(nonStreamFinish).toHaveBeenCalledWith({
      message: nonStreamReply,
      messages: nonStreamChat.messages(),
      isAbort: false,
    });
  });

  it('exposes live streamingReasoning and streamingCitations signals and attaches finalized metadata to assistant messages', async () => {
    let releaseMidTurn!: () => void;
    const midTurnGate = new Promise<void>((resolve) => {
      releaseMidTurn = resolve;
    });

    const citationA = { id: 'c1', title: 'Angular Docs', url: 'https://angular.dev' };
    const citationB = {
      id: 'c2',
      title: 'Signals Guide',
      url: 'https://angular.dev/guide/signals',
    };

    const session = createMockAiSession({
      promptStreaming: vi.fn().mockImplementation(async function* (_input, options) {
        options?.onReasoningDelta?.('Checking docs... ');
        options?.onCitation?.(citationA);
        yield 'Visible ';
        await midTurnGate;
        options?.onReasoningDelta?.('Done.');
        options?.onCitation?.(citationA); // duplicate should be ignored
        options?.onCitation?.(citationB);
        yield 'answer.';
      }),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const chat = TestBed.runInInjectionContext(() => injectChat());
    expect(chat.streamingReasoning()).toBe('');
    expect(chat.streamingCitations()).toEqual([]);

    const pending = chat.sendMessage('Explain signals');
    await new Promise((r) => setTimeout(r, 0));

    expect(chat.status()).toBe('streaming');
    expect(chat.streamingReasoning()).toBe('Checking docs... ');
    expect(chat.streamingCitations()).toEqual([citationA]);

    releaseMidTurn();
    const reply = await pending;

    expect(reply?.content).toBe('Visible answer.');
    expect(reply?.reasoning).toBe('Checking docs... Done.');
    expect(reply?.citations).toEqual([citationA, citationB]);

    // Live streaming signals reset after completion while finalized message preserves them
    expect(chat.streamingReasoning()).toBe('');
    expect(chat.streamingCitations()).toEqual([]);
    const lastMsg = chat.messages()[chat.messages().length - 1];
    expect(lastMsg?.reasoning).toBe('Checking docs... Done.');
    expect(lastMsg?.citations).toEqual([citationA, citationB]);
  });

  it('persists setMessages() array and functional updater updates and respects load-token staleness guards', async () => {
    const savedByThread = new Map<string, readonly AiChatMessage[]>();
    const pendingSaveResolvers: (() => void)[] = [];
    const pendingSaveRejectors: ((err: unknown) => void)[] = [];
    let holdNextSave = false;

    const adapter: AiChatPersistenceAdapter = {
      load: vi.fn(async (id: string) => savedByThread.get(id) ?? null),
      save: vi.fn((id: string, msgs: readonly AiChatMessage[]) => {
        if (holdNextSave) {
          holdNextSave = false;
          return new Promise<void>((resolve, reject) => {
            pendingSaveResolvers.push(() => {
              savedByThread.set(id, [...msgs]);
              resolve();
            });
            pendingSaveRejectors.push(reject);
          });
        }
        savedByThread.set(id, [...msgs]);
        return Promise.resolve();
      }),
      delete: vi.fn(async (id: string) => {
        savedByThread.delete(id);
      }),
    };

    const threadId = signal<string | null>('thread-a');
    const onPersistenceError = vi.fn();

    TestBed.configureTestingModule({
      providers: [provideAi(withChatPersistence(adapter))],
    });

    const chat = TestBed.runInInjectionContext(() =>
      injectChat({
        threadId,
        persistence: { onError: onPersistenceError },
      }),
    );
    TestBed.tick();
    await Promise.resolve();

    const imported: readonly AiChatMessage[] = [
      { id: 'imp-1', role: 'user', content: 'Imported question', createdAt: new Date() },
    ];
    chat.setMessages(imported);
    await vi.waitFor(() => {
      expect(savedByThread.get('thread-a')).toEqual(imported);
    });

    // Functional updater also persists updated history
    chat.setMessages((prev) => [
      ...prev,
      { id: 'imp-2', role: 'assistant', content: 'Imported answer', createdAt: new Date() },
    ]);
    await vi.waitFor(() => {
      expect(savedByThread.get('thread-a')).toHaveLength(2);
    });

    // Staleness guard: if thread switches while a setMessages() save is in flight and rejects,
    // the stale save error must not pollute the new thread's persistenceError signal
    holdNextSave = true;
    chat.setMessages([
      { id: 'stale-1', role: 'user', content: 'Stale write', createdAt: new Date() },
    ]);
    threadId.set('thread-b');
    TestBed.tick();

    pendingSaveRejectors[0]?.(new Error('Stale save failed'));
    await Promise.resolve();
    await Promise.resolve();

    expect(chat.persistenceError()).toBeNull();
    expect(onPersistenceError).not.toHaveBeenCalled();

    // Switching back to thread-a restores the persisted history
    threadId.set('thread-a');
    TestBed.tick();
    await vi.waitFor(() => {
      expect(chat.messages().map((m) => m.id)).toEqual(['imp-1', 'imp-2']);
    });
  });

  it('coalesces streamingReasoning bursts per animation frame, attaches complete finalized reasoning, and cancels pending frames on stop()', async () => {
    const queuedFrames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 1;
    const rafSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        const id = nextFrameId++;
        queuedFrames.set(id, cb);
        return id;
      });
    const cancelRafSpy = vi
      .spyOn(globalThis, 'cancelAnimationFrame')
      .mockImplementation((id: number) => {
        queuedFrames.delete(id);
      });

    const flushAnimationFrames = (): void => {
      const entries = Array.from(queuedFrames.entries());
      queuedFrames.clear();
      for (const [, cb] of entries) {
        cb(16);
      }
    };

    try {
      let releaseMidBurst!: () => void;
      const midBurstGate = new Promise<void>((resolve) => {
        releaseMidBurst = resolve;
      });
      let releaseStopTurn!: () => void;
      const stopTurnGate = new Promise<void>((resolve) => {
        releaseStopTurn = resolve;
      });

      let callIndex = 0;
      const session = createMockAiSession({
        promptStreaming: vi.fn().mockImplementation(async function* (_input, options) {
          callIndex += 1;
          if (callIndex === 1) {
            options?.onReasoningDelta?.('Step 0');
            for (let i = 1; i <= 40; i += 1) {
              options?.onReasoningDelta?.(` ${i}`);
            }
            yield 'Answer ';
            await midBurstGate;
            // Tail reasoning deltas arrive right before completion without another rAF firing
            options?.onReasoningDelta?.(' tail-1');
            options?.onReasoningDelta?.(' tail-2');
            yield 'done.';
            return;
          }
          options?.onReasoningDelta?.('Abortable start');
          options?.onReasoningDelta?.(' pending-after-stop');
          await stopTurnGate;
        }),
      });
      const fallback = createMockAiProvider({ session });

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => fallback))],
      });

      const chat = TestBed.runInInjectionContext(() => injectChat());

      const pendingTurn = chat.sendMessage('Reason deeply');
      await new Promise((r) => setTimeout(r, 0));

      // First delta is immediately visible and subsequent 40 deltas are coalesced to one frame
      expect(chat.status()).toBe('streaming');
      expect(chat.streamingReasoning()).toBe('Step 0');
      expect(rafSpy).toHaveBeenCalledTimes(1);

      flushAnimationFrames();
      const midExpected = `Step 0${Array.from({ length: 40 }, (_, i) => ` ${i + 1}`).join('')}`;
      expect(chat.streamingReasoning()).toBe(midExpected);

      // Complete turn without flushing the tail reasoning frame
      releaseMidBurst();
      const reply = await pendingTurn;

      expect(reply?.content).toBe('Answer done.');
      expect(reply?.reasoning).toBe(`${midExpected} tail-1 tail-2`);
      expect(chat.streamingReasoning()).toBe('');

      // Flushing any remaining frames must never overwrite the reset '' value
      flushAnimationFrames();
      expect(chat.streamingReasoning()).toBe('');

      // Second turn: stop() while a reasoning frame is scheduled cancels it cleanly
      const pendingAbort = chat.sendMessage('Abort me');
      await new Promise((r) => setTimeout(r, 0));

      expect(chat.streamingReasoning()).toBe('Abortable start');
      const queuedBeforeStop = Array.from(queuedFrames.values());
      expect(queuedBeforeStop.length).toBeGreaterThan(0);

      chat.stop();
      expect(cancelRafSpy).toHaveBeenCalled();
      expect(chat.streamingReasoning()).toBe('');

      // Even if a stale frame callback were invoked externally, it must not overwrite ''
      for (const staleCb of queuedBeforeStop) {
        staleCb(32);
      }
      expect(chat.streamingReasoning()).toBe('');

      releaseStopTurn();
      await pendingAbort;
      expect(chat.streamingReasoning()).toBe('');
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });
});
