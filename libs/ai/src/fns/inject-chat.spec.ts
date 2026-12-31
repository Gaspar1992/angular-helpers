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
});
