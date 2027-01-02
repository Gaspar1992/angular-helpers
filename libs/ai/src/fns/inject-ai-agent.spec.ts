import { ReadableStream } from 'node:stream/web';
import { Component, Injectable, Injector, PLATFORM_ID, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  createAnthropicProvider,
  createGeminiProvider,
  createHttpProxyProvider,
  createOllamaProvider,
  createOpenAiCompatibleProvider,
} from '@angular-helpers/ai/providers';
import type {
  AiAgentStatus,
  AiAgentToolCallEvent,
  AiChatMessage,
  AiChatPersistenceAdapter,
  AiProvider,
  AiSession,
  AiToolCall,
  AiToolTurnInput,
} from '../models/ai.types';
import {
  provideAi,
  withBuiltInPrompt,
  withChatPersistence,
  withFallbackProvider,
  withProvider,
  withToolRegistry,
} from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import type { StandardSchemaV1 } from '@angular-helpers/ai/utils';
import { defineAiTool } from '../utils/define-ai-tool';
import { injectAiAgent } from './inject-ai-agent';

@Injectable({ providedIn: 'root' })
class AgentCatalogService {
  getStock(sku: string): number {
    return sku === 'AGENT-1' ? 17 : 0;
  }

  getPrice(sku: string): number {
    return sku === 'AGENT-1' ? 29.99 : 0;
  }
}

function makeMockSession(overrides: Partial<AiSession> = {}): AiSession {
  return {
    prompt: vi.fn().mockResolvedValue('Mock reply'),
    promptStreaming: vi.fn().mockImplementation(async function* () {
      yield 'Hello ';
      yield 'agent';
    }),
    promptStructured: vi.fn().mockResolvedValue({ type: 'final', text: 'Structured reply' }),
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

describe('injectAiAgent', () => {
  it('throws when called outside an injection context', () => {
    expect(() => injectAiAgent()).toThrow();
  });

  it('stays unavailable during SSR without invoking providers', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => fallback),
          withToolRegistry(),
        ),
      ],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: 'registered' }));
    expect(agent.availability()).toBe('unavailable');
    expect(agent.providerKind()).toBe('none');
    expect(agent.status()).toBe('ready');
    expect(agent.messages()).toEqual([]);
    expect(agent.steps()).toEqual([]);
    expect(agent.activeToolCall()).toBeNull();
    expect(fallback.availability).not.toHaveBeenCalled();

    await expect(agent.run('Check stock')).rejects.toThrow(/No AI provider/);
    expect(agent.status()).toBe('error');
    expect(agent.error()).toBeInstanceOf(Error);
  });

  it('does not auto-create a session until prepare() or run() is called', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'downloadable', session, true);

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => fallback),
          withToolRegistry(),
        ),
      ],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({ systemPrompt: 'Helpful agent', tools: 'registered' }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(agent.providerKind()).toBe('fallback');
    expect(agent.availability()).toBe('downloadable');
    expect(fallback.createSession).not.toHaveBeenCalled();

    await agent.prepare();
    expect(fallback.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ systemPrompt: 'Helpful agent' }),
      expect.any(Function),
    );
    expect(agent.downloadProgress()).toBe(100);
    expect(agent.availability()).toBe('available');
  });

  it('sets error status when prepare() fails', async () => {
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockRejectedValue(new Error('Session init failed')),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent());
    await expect(agent.prepare()).rejects.toThrow('Session init failed');
    expect(agent.status()).toBe('error');
    expect(agent.error()).toBeInstanceOf(Error);
  });

  it('runs two sequential tool calls via fallback promptToolTurn inside Angular DI and records steps and messages', async () => {
    const observedStatuses: AiAgentStatus[] = [];
    const observedActiveTools: (string | null)[] = [];
    const hookEvents: AiAgentToolCallEvent[] = [];

    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async (input: AiToolTurnInput) => {
      turn += 1;
      if (turn === 1) {
        expect(input.tools.map((t) => t.name)).toEqual(['get_stock', 'get_price']);
        return {
          text: 'Checking inventory first.',
          toolCalls: [{ id: 'tc-1', name: 'get_stock', args: { sku: 'AGENT-1' } }],
        };
      }
      if (turn === 2) {
        const lastMessage = input.messages[input.messages.length - 1];
        expect(lastMessage.role).toBe('tool');
        expect(lastMessage.toolResult).toEqual({
          toolCallId: 'tc-1',
          name: 'get_stock',
          output: { sku: 'AGENT-1', stock: 17 },
        });
        return {
          toolCalls: [{ id: 'tc-2', name: 'get_price', args: { sku: 'AGENT-1' } }],
        };
      }
      const toolMessages = input.messages.filter((m) => m.role === 'tool');
      expect(toolMessages).toHaveLength(2);
      return {
        text: 'AGENT-1 has 17 units in stock at $29.99.',
      };
    });

    const session = makeMockSession({
      contextUsage: 120,
      contextWindow: 1000,
      promptToolTurn,
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => fallback),
          withToolRegistry(),
        ),
      ],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const injector = TestBed.inject(Injector);

    const getStockTool = defineAiTool({
      name: 'get_stock',
      description: 'Get stock count for a SKU',
      inputSchema: {
        type: 'object',
        properties: { sku: { type: 'string' } },
        required: ['sku'],
      } as const,
      execute: ({ sku }) => {
        const catalog = inject(AgentCatalogService);
        return { sku, stock: catalog.getStock(sku) };
      },
    });

    const getPriceTool = defineAiTool({
      name: 'get_price',
      description: 'Get price for a SKU',
      inputSchema: {
        type: 'object',
        properties: { sku: { type: 'string' } },
        required: ['sku'],
      } as const,
      execute: ({ sku }) => {
        const catalog = inject(AgentCatalogService);
        return { sku, price: catalog.getPrice(sku) };
      },
    });

    registry.register(getStockTool, injector);
    registry.register(getPriceTool, injector);

    let idCounter = 0;
    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: 'registered',
        maxSteps: 5,
        generateId: () => `id-${++idCounter}`,
        onToolCall: (event) => {
          observedStatuses.push(agent.status());
          observedActiveTools.push(agent.activeToolCall()?.name ?? null);
          hookEvents.push(event);
        },
      }),
    );

    const finalMessage = await agent.run('Check stock and price for AGENT-1');

    expect(finalMessage).toEqual(
      expect.objectContaining({
        role: 'assistant',
        content: 'AGENT-1 has 17 units in stock at $29.99.',
      }),
    );
    expect(agent.status()).toBe('ready');
    expect(agent.activeToolCall()).toBeNull();
    expect(agent.error()).toBeNull();
    expect(agent.contextUsage()).toBe(120);
    expect(agent.contextWindow()).toBe(1000);
    expect(agent.contextUtilization()).toBeCloseTo(0.12);

    // Chronological messages: user -> assistant(tc-1) -> tool(tc-1) -> assistant(tc-2) -> tool(tc-2) -> assistant(final)
    const msgs = agent.messages();
    expect(msgs.map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
      'tool',
      'assistant',
    ]);
    expect(msgs[0].content).toBe('Check stock and price for AGENT-1');
    expect(msgs[1].toolCalls).toEqual([
      { id: 'tc-1', name: 'get_stock', args: { sku: 'AGENT-1' } },
    ]);
    expect(msgs[2].toolResult).toEqual({
      toolCallId: 'tc-1',
      name: 'get_stock',
      output: { sku: 'AGENT-1', stock: 17 },
    });
    expect(msgs[3].toolCalls).toEqual([
      { id: 'tc-2', name: 'get_price', args: { sku: 'AGENT-1' } },
    ]);
    expect(msgs[4].toolResult).toEqual({
      toolCallId: 'tc-2',
      name: 'get_price',
      output: { sku: 'AGENT-1', price: 29.99 },
    });
    expect(msgs[5].content).toBe('AGENT-1 has 17 units in stock at $29.99.');

    // Chronological steps
    const steps = agent.steps();
    expect(steps).toHaveLength(3);
    expect(steps[0]).toEqual(
      expect.objectContaining({
        index: 0,
        status: 'completed',
        assistantText: 'Checking inventory first.',
        toolCalls: [{ id: 'tc-1', name: 'get_stock', args: { sku: 'AGENT-1' } }],
        toolResults: [
          { toolCallId: 'tc-1', name: 'get_stock', output: { sku: 'AGENT-1', stock: 17 } },
        ],
      }),
    );
    expect(steps[1]).toEqual(
      expect.objectContaining({
        index: 1,
        status: 'completed',
        toolCalls: [{ id: 'tc-2', name: 'get_price', args: { sku: 'AGENT-1' } }],
        toolResults: [
          { toolCallId: 'tc-2', name: 'get_price', output: { sku: 'AGENT-1', price: 29.99 } },
        ],
      }),
    );
    expect(steps[2]).toEqual(
      expect.objectContaining({
        index: 2,
        status: 'completed',
        assistantText: 'AGENT-1 has 17 units in stock at $29.99.',
        toolCalls: [],
        toolResults: [],
      }),
    );

    expect(hookEvents).toHaveLength(2);
    expect(hookEvents[0].stepIndex).toBe(0);
    expect(hookEvents[0].toolCall.name).toBe('get_stock');
    expect(hookEvents[1].stepIndex).toBe(1);
    expect(hookEvents[1].toolCall.name).toBe('get_price');
    expect(observedStatuses).toEqual(['calling-tool', 'calling-tool']);
    expect(observedActiveTools).toEqual([null, null]);
  });

  it('uses default promptStructured loop adapter when session does not implement promptToolTurn', async () => {
    let callCount = 0;
    const promptStructured = vi.fn().mockImplementation(async (prompt: string) => {
      callCount += 1;
      if (callCount === 1) {
        expect(prompt).toContain('get_stock');
        return {
          type: 'tool_call',
          toolCalls: [{ name: 'get_stock', args: { sku: 'AGENT-1' } }],
        };
      }
      expect(prompt).toContain('TOOL_RESULT(get_stock');
      expect(prompt).toContain('17');
      return {
        type: 'final',
        text: 'There are 17 units available.',
      };
    });

    const session = makeMockSession({ promptStructured });
    const builtIn = makeMockProvider('built-in', 'available', session);

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => builtIn),
          withToolRegistry(),
        ),
      ],
    });

    const registry = TestBed.inject(AiToolRegistry);
    registry.register(
      defineAiTool({
        name: 'get_stock',
        description: 'Returns inventory count',
        inputSchema: {
          type: 'object',
          properties: { sku: { type: 'string' } },
          required: ['sku'],
        } as const,
        execute: ({ sku }) => inject(AgentCatalogService).getStock(sku),
      }),
    );

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: 'registered' }));
    const reply = await agent.run('How many AGENT-1 units are left?');

    expect(promptStructured).toHaveBeenCalledTimes(2);
    expect(reply?.content).toBe('There are 17 units available.');
    expect(agent.steps()).toHaveLength(2);
    expect(agent.steps()[0].toolCalls[0].id).toBeTruthy();
    expect(agent.steps()[0].toolResults[0].output).toBe(17);
    expect(agent.status()).toBe('ready');
  });

  it('executes explicit tool descriptor lists inside the captured Angular DI injector', async () => {
    let turn = 0;
    const session = makeMockSession({
      promptToolTurn: vi.fn().mockImplementation(async () => {
        turn += 1;
        if (turn === 1) {
          return {
            toolCalls: [{ id: 'explicit-1', name: 'lookup_price', args: { sku: 'AGENT-1' } }],
          };
        }
        return { text: 'Price is $29.99' };
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    const lookupPriceTool = defineAiTool({
      name: 'lookup_price',
      description: 'Lookup price by SKU',
      inputSchema: {
        type: 'object',
        properties: { sku: { type: 'string' } },
        required: ['sku'],
      } as const,
      execute: ({ sku }) => inject(AgentCatalogService).getPrice(sku),
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [lookupPriceTool] }));
    const reply = await agent.run('What does AGENT-1 cost?');

    expect(reply?.content).toBe('Price is $29.99');
    expect(agent.steps()[0].toolResults[0]).toEqual({
      toolCallId: 'explicit-1',
      name: 'lookup_price',
      output: 29.99,
    });
  });

  it('captures per-tool execution errors and unknown tool names so the model can recover', async () => {
    let turn = 0;
    const session = makeMockSession({
      promptToolTurn: vi.fn().mockImplementation(async (input: AiToolTurnInput) => {
        turn += 1;
        if (turn === 1) {
          return {
            toolCalls: [
              { id: 'err-1', name: 'flaky_tool', args: {} },
              { id: 'err-2', name: 'missing_tool', args: {} },
            ],
          };
        }
        const toolResults = input.messages
          .filter((m) => m.role === 'tool')
          .map((m) => m.toolResult);
        expect(toolResults).toEqual([
          {
            toolCallId: 'err-1',
            name: 'flaky_tool',
            error: 'Backend timeout',
            isError: true,
          },
          {
            toolCallId: 'err-2',
            name: 'missing_tool',
            error: 'Unknown tool "missing_tool".',
            isError: true,
          },
        ]);
        return { text: 'Recovered from tool failures.' };
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    const flakyTool = defineAiTool({
      name: 'flaky_tool',
      description: 'Always fails',
      execute: () => {
        throw new Error('Backend timeout');
      },
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [flakyTool] }));
    const reply = await agent.run('Run flaky tool');

    expect(reply?.content).toBe('Recovered from tool failures.');
    expect(agent.status()).toBe('ready');
    expect(agent.error()).toBeNull();
    expect(agent.steps()[0].toolResults[0].isError).toBe(true);
    expect(agent.steps()[0].toolResults[1].isError).toBe(true);
  });

  it('stops deterministically when maxSteps is exceeded without further model calls', async () => {
    const promptToolTurn = vi.fn().mockResolvedValue({
      toolCalls: [{ id: 'loop-call', name: 'echo', args: { value: 'again' } }],
    });
    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const echoTool = defineAiTool({
      name: 'echo',
      description: 'Echoes input',
      execute: (args) => args,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({ tools: [echoTool], maxSteps: 2 }),
    );
    const result = await agent.run('Loop forever');

    expect(result).toBeNull();
    expect(promptToolTurn).toHaveBeenCalledTimes(2);
    expect(agent.status()).toBe('error');
    expect(agent.error()).toBeInstanceOf(Error);
    expect((agent.error() as Error).message).toContain('maxSteps');
    expect(agent.steps()).toHaveLength(2);
    expect(agent.steps()[0].status).toBe('completed');
    expect(agent.steps()[1].status).toBe('max-steps-reached');
  });

  it('aborts in-flight tool execution on stop() and prevents subsequent tool or model calls', async () => {
    let releaseFirstTool!: () => void;
    const firstToolGate = new Promise<void>((resolve) => {
      releaseFirstTool = resolve;
    });
    const secondToolSpy = vi.fn().mockReturnValue('should-not-run');

    const promptToolTurn = vi.fn().mockResolvedValue({
      toolCalls: [
        { id: 'slow-1', name: 'slow_tool', args: {} },
        { id: 'next-2', name: 'second_tool', args: {} },
      ],
    });
    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const slowTool = defineAiTool({
      name: 'slow_tool',
      description: 'Waits for gate',
      execute: async () => {
        await firstToolGate;
        return 'done';
      },
    });
    const secondTool = defineAiTool({
      name: 'second_tool',
      description: 'Should not be called after stop',
      execute: secondToolSpy,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({ tools: [slowTool, secondTool] }),
    );

    const runPromise = agent.run('Start slow work');
    await vi.waitFor(() => {
      expect(agent.status()).toBe('calling-tool');
      expect(agent.activeToolCall()?.name).toBe('slow_tool');
    });

    agent.stop();
    expect(agent.status()).toBe('ready');
    expect(agent.activeToolCall()).toBeNull();

    releaseFirstTool();
    const result = await runPromise;

    expect(result).toBeNull();
    expect(secondToolSpy).not.toHaveBeenCalled();
    expect(promptToolTurn).toHaveBeenCalledTimes(1);
    expect(agent.error()).toBeNull();
    expect(agent.steps()[0].status).toBe('aborted');
  });

  it('aborts in-flight work and destroys session when host component is destroyed', async () => {
    let capturedSignal: AbortSignal | undefined;
    const promptToolTurn = vi.fn().mockImplementation(
      (_input: AiToolTurnInput, opts?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          capturedSignal = opts?.signal;
          opts?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    @Component({
      template: '',
    })
    class TestAgentHostComponent {
      readonly agent = injectAiAgent({ tools: 'registered' });
    }

    TestBed.configureTestingModule({
      imports: [TestAgentHostComponent],
      providers: [
        provideAi(
          withFallbackProvider(() => fallback),
          withToolRegistry(),
        ),
      ],
    });

    const fixture = TestBed.createComponent(TestAgentHostComponent);
    const host = fixture.componentInstance;

    const runPromise = host.agent.run('Long model call');
    await vi.waitFor(() => {
      expect(promptToolTurn).toHaveBeenCalledTimes(1);
    });

    fixture.destroy();

    expect(capturedSignal?.aborted).toBe(true);
    expect(session.destroy).toHaveBeenCalledTimes(1);
    await expect(runPromise).resolves.toBeNull();
    await expect(host.agent.run('After destroy')).rejects.toThrow(/destroyed/);
  });

  it('streams directly with streaming status when no tools are configured and promptToolTurn is absent', async () => {
    const observedStatuses: AiAgentStatus[] = [];
    const session = makeMockSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        yield 'Hello ';
        yield 'world!';
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent());
    const replyPromise = agent.run('Say hi');
    observedStatuses.push(agent.status());
    const reply = await replyPromise;

    expect(observedStatuses[0]).toBe('submitted');
    expect(reply?.content).toBe('Hello world!');
    expect(agent.status()).toBe('ready');
    expect(agent.steps()).toHaveLength(1);
    expect(agent.steps()[0].assistantText).toBe('Hello world!');
  });

  it('clears messages, steps, error, context metrics, and resets the session on clear()', async () => {
    const session = makeMockSession({
      contextUsage: 50,
      contextWindow: 200,
      promptToolTurn: vi.fn().mockResolvedValue({ text: 'Done' }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    const initialMessages: readonly AiChatMessage[] = [
      {
        id: 'init-1',
        role: 'user',
        content: 'Previous question',
        createdAt: new Date(),
      },
    ];

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ initialMessages }));
    expect(agent.messages()).toHaveLength(1);

    await agent.run('Next question');
    expect(agent.messages()).toHaveLength(3);
    expect(agent.steps()).toHaveLength(1);
    expect(agent.contextUtilization()).toBeCloseTo(0.25);

    agent.clear();
    expect(agent.messages()).toEqual([]);
    expect(agent.steps()).toEqual([]);
    expect(agent.error()).toBeNull();
    expect(agent.status()).toBe('ready');
    expect(agent.contextUsage()).toBeNull();
    expect(agent.contextWindow()).toBeNull();
    expect(agent.contextUtilization()).toBeNull();
    expect(session.destroy).toHaveBeenCalledTimes(1);
  });

  it('handles circular tool outputs and missing AiToolRegistry gracefully', async () => {
    const circular: Record<string, unknown> = { label: 'self' };
    circular['self'] = circular;

    let turn = 0;
    const session = makeMockSession({
      promptToolTurn: vi.fn().mockImplementation(async () => {
        turn += 1;
        if (turn === 1) {
          return {
            toolCalls: [{ id: 'circ-1', name: 'circular_tool', args: {} } satisfies AiToolCall],
          };
        }
        return { text: 'Handled circular output' };
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    const circularTool = defineAiTool({
      name: 'circular_tool',
      description: 'Returns circular object',
      execute: () => circular,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [circularTool] }));
    const reply = await agent.run('Trigger circular');

    expect(reply?.content).toBe('Handled circular output');
    const toolMsg = agent.messages().find((m) => m.role === 'tool');
    expect(toolMsg?.content).toBe('[object Object]');
  });

  it('propagates non-abort model errors and marks running step as error', async () => {
    const session = makeMockSession({
      promptToolTurn: vi.fn().mockRejectedValue(new Error('Provider 500')),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: 'registered' }));
    await expect(agent.run('Fail please')).rejects.toThrow('Provider 500');
    expect(agent.status()).toBe('error');
    expect(agent.error()).toBeInstanceOf(Error);
    expect(agent.steps()[0].status).toBe('error');
  });

  it('rejects invalid arguments on explicit tools before calling tool.execute and records an error tool result', async () => {
    const calls: unknown[] = [];
    const setRoleTool = defineAiTool({
      name: 'set_role',
      description: 'Sets a user role to viewer or editor',
      inputSchema: {
        type: 'object',
        properties: { role: { type: 'string', enum: ['viewer', 'editor'] } },
        required: ['role'],
      } as const,
      execute: (args) => {
        calls.push(args);
        return { assigned: args.role };
      },
    });

    let turn = 0;
    const session = makeMockSession({
      promptToolTurn: vi.fn().mockImplementation(async () => {
        turn += 1;
        if (turn === 1) {
          return {
            toolCalls: [
              { id: 'bad-role', name: 'set_role', args: { role: 'admin' } } satisfies AiToolCall,
            ],
          };
        }
        if (turn === 2) {
          return {
            toolCalls: [
              { id: 'good-role', name: 'set_role', args: { role: 'editor' } } satisfies AiToolCall,
            ],
          };
        }
        return { text: 'Assigned editor role after validation error.' };
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [setRoleTool] }));
    const reply = await agent.run('Promote user');

    expect(reply?.content).toBe('Assigned editor role after validation error.');
    expect(calls).toEqual([{ role: 'editor' }]);

    const toolResults = agent
      .messages()
      .filter((m) => m.role === 'tool')
      .map((m) => m.toolResult);
    expect(toolResults).toHaveLength(2);
    expect(toolResults[0]).toMatchObject({
      toolCallId: 'bad-role',
      name: 'set_role',
      isError: true,
    });
    expect(toolResults[0]?.error).toMatch(/AI schema validation failed/);
    expect(toolResults[1]).toEqual({
      toolCallId: 'good-role',
      name: 'set_role',
      output: { assigned: 'editor' },
    });
  });

  it('sends tool catalog once and only delta TOOL_RESULT entries across a 5-step static-tool structured run', async () => {
    const capturedPrompts: string[] = [];
    const promptStructured = vi.fn().mockImplementation(async (prompt: string) => {
      capturedPrompts.push(prompt);
      const step = capturedPrompts.length - 1;
      if (step === 0) {
        return {
          type: 'tool_call',
          toolCalls: [{ id: 'tc-1', name: 'get_stock', args: { sku: 'AGENT-1' } }],
        };
      }
      if (step === 1) {
        return {
          type: 'tool_call',
          toolCalls: [{ id: 'tc-2', name: 'get_price', args: { sku: 'AGENT-1' } }],
        };
      }
      if (step === 2) {
        return {
          type: 'tool_call',
          toolCalls: [{ id: 'tc-3', name: 'get_warehouse', args: { sku: 'AGENT-1' } }],
        };
      }
      if (step === 3) {
        return {
          type: 'tool_call',
          toolCalls: [{ id: 'tc-4', name: 'get_shipping', args: { sku: 'AGENT-1' } }],
        };
      }
      return { type: 'final', text: 'All 4 checks complete.' };
    });

    const session = makeMockSession({ promptStructured });
    const fallback = makeMockProvider('fallback', 'available', session);

    const tools = [
      defineAiTool({
        name: 'get_stock',
        description: 'Get stock count for a SKU',
        inputSchema: {
          type: 'object',
          properties: { sku: { type: 'string' } },
          required: ['sku'],
        } as const,
        execute: ({ sku }) => ({ sku, stock: 17 }),
      }),
      defineAiTool({
        name: 'get_price',
        description: 'Get unit price for a SKU',
        inputSchema: {
          type: 'object',
          properties: { sku: { type: 'string' } },
          required: ['sku'],
        } as const,
        execute: ({ sku }) => ({ sku, price: 29.99 }),
      }),
      defineAiTool({
        name: 'get_warehouse',
        description: 'Get warehouse location for a SKU',
        inputSchema: {
          type: 'object',
          properties: { sku: { type: 'string' } },
          required: ['sku'],
        } as const,
        execute: ({ sku }) => ({ sku, warehouse: 'WEST-2' }),
      }),
      defineAiTool({
        name: 'get_shipping',
        description: 'Get shipping estimate for a SKU',
        inputSchema: {
          type: 'object',
          properties: { sku: { type: 'string' } },
          required: ['sku'],
        } as const,
        execute: ({ sku }) => ({ sku, etaDays: 2 }),
      }),
    ];

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools, maxSteps: 5 }));
    const reply = await agent.run('Inspect AGENT-1 end to end');

    expect(reply?.content).toBe('All 4 checks complete.');
    expect(capturedPrompts).toHaveLength(5);

    // Step 0 includes full preamble, tool catalog, and initial user message
    expect(capturedPrompts[0]).toContain('Available tools:');
    expect(capturedPrompts[0]).toContain('get_stock');
    expect(capturedPrompts[0]).toContain('get_price');
    expect(capturedPrompts[0]).toContain('get_warehouse');
    expect(capturedPrompts[0]).toContain('get_shipping');
    expect(capturedPrompts[0]).toContain('USER: Inspect AGENT-1 end to end');

    // Steps 1..4 send only the newly produced TOOL_RESULT delta without repeating the catalog or earlier turns
    const expectedDeltaTools = ['get_stock', 'get_price', 'get_warehouse', 'get_shipping'];
    for (let step = 1; step < 5; step += 1) {
      expect(capturedPrompts[step]).not.toContain('Available tools:');
      expect(capturedPrompts[step]).not.toContain('Updated available tools:');
      expect(capturedPrompts[step]).not.toContain('Inspect AGENT-1 end to end');
      expect(capturedPrompts[step]).toContain(`TOOL_RESULT(${expectedDeltaTools[step - 1]}`);
      for (let prev = 0; prev < step - 1; prev += 1) {
        expect(capturedPrompts[step]).not.toContain(`TOOL_RESULT(${expectedDeltaTools[prev]}`);
      }
    }
  });

  it('sends only the new USER delta message on subsequent run() calls on the same session', async () => {
    const capturedPrompts: string[] = [];
    const promptStructured = vi.fn().mockImplementation(async (prompt: string) => {
      capturedPrompts.push(prompt);
      if (capturedPrompts.length === 1) {
        return {
          type: 'tool_call',
          toolCalls: [{ id: 'tc-1', name: 'get_stock', args: { sku: 'AGENT-1' } }],
        };
      }
      if (capturedPrompts.length === 2) {
        return { type: 'final', text: '17 in stock.' };
      }
      return { type: 'final', text: 'Follow-up answered.' };
    });

    const session = makeMockSession({ promptStructured });
    const fallback = makeMockProvider('fallback', 'available', session);
    const getStockTool = defineAiTool({
      name: 'get_stock',
      description: 'Get stock count',
      execute: () => 17,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [getStockTool] }));
    await agent.run('First question');
    const secondReply = await agent.run('Second question');

    expect(secondReply?.content).toBe('Follow-up answered.');
    expect(capturedPrompts).toHaveLength(3);
    expect(capturedPrompts[2]).toContain('USER: Second question');
    expect(capturedPrompts[2]).not.toContain('First question');
    expect(capturedPrompts[2]).not.toContain('TOOL_RESULT');
    expect(capturedPrompts[2]).not.toContain('Available tools:');
  });

  it('does not double-send initialMessages seeded into a newly created session', async () => {
    const initialMessages: readonly AiChatMessage[] = [
      { id: 'init-1', role: 'user', content: 'Seeded context question', createdAt: new Date() },
      { id: 'init-2', role: 'assistant', content: 'Seeded context answer', createdAt: new Date() },
    ];
    const pingTool = defineAiTool({ name: 'ping', description: 'Ping', execute: () => 'pong' });

    // Without prepare()
    const directPrompts: string[] = [];
    const directSession = makeMockSession({
      promptStructured: vi.fn().mockImplementation(async (prompt: string) => {
        directPrompts.push(prompt);
        return { type: 'final', text: 'Direct reply' };
      }),
    });
    const directProvider = makeMockProvider('fallback', 'available', directSession);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => directProvider))],
    });

    const directAgent = TestBed.runInInjectionContext(() =>
      injectAiAgent({ initialMessages, tools: [pingTool] }),
    );
    await directAgent.run('New question without prepare');

    expect(directProvider.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        initialPrompts: [
          { role: 'user', content: 'Seeded context question' },
          { role: 'assistant', content: 'Seeded context answer' },
        ],
      }),
      expect.any(Function),
    );
    expect(directPrompts[0]).toContain('USER: New question without prepare');
    expect(directPrompts[0]).not.toContain('Seeded context question');
    expect(directPrompts[0]).not.toContain('Seeded context answer');

    // With prepare() before run()
    TestBed.resetTestingModule();
    const preparedPrompts: string[] = [];
    const preparedSession = makeMockSession({
      promptStructured: vi.fn().mockImplementation(async (prompt: string) => {
        preparedPrompts.push(prompt);
        return { type: 'final', text: 'Prepared reply' };
      }),
    });
    const preparedProvider = makeMockProvider('fallback', 'available', preparedSession);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => preparedProvider))],
    });

    const preparedAgent = TestBed.runInInjectionContext(() =>
      injectAiAgent({ initialMessages, tools: [pingTool] }),
    );
    await preparedAgent.prepare();
    await preparedAgent.run('New question after prepare');

    expect(preparedPrompts[0]).toContain('USER: New question after prepare');
    expect(preparedPrompts[0]).not.toContain('Seeded context question');
    expect(preparedPrompts[0]).not.toContain('Seeded context answer');
  });

  it('appends an updated tool catalog to the delta prompt when AiToolRegistry changes between steps', async () => {
    const capturedPrompts: string[] = [];
    const promptStructured = vi.fn().mockImplementation(async (prompt: string) => {
      capturedPrompts.push(prompt);
      if (capturedPrompts.length === 1) {
        return {
          type: 'tool_call',
          toolCalls: [{ id: 'tc-1', name: 'get_stock', args: { sku: 'AGENT-1' } }],
        };
      }
      if (capturedPrompts.length === 2) {
        return {
          type: 'tool_call',
          toolCalls: [{ id: 'tc-2', name: 'get_price', args: { sku: 'AGENT-1' } }],
        };
      }
      return { type: 'final', text: 'Stock 17 and price 29.99.' };
    });

    const session = makeMockSession({ promptStructured });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => fallback),
          withToolRegistry(),
        ),
      ],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const getPriceTool = defineAiTool({
      name: 'get_price',
      description: 'Get unit price for a SKU',
      execute: () => 29.99,
    });
    registry.register(
      defineAiTool({
        name: 'get_stock',
        description: 'Get stock count for a SKU',
        execute: () => {
          registry.register(getPriceTool);
          return 17;
        },
      }),
    );

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: 'registered' }));
    const reply = await agent.run('Check stock then price');

    expect(reply?.content).toBe('Stock 17 and price 29.99.');
    expect(capturedPrompts).toHaveLength(3);

    expect(capturedPrompts[0]).toContain('Available tools:');
    expect(capturedPrompts[0]).toContain('get_stock');
    expect(capturedPrompts[0]).not.toContain('get_price');

    expect(capturedPrompts[1]).toContain('TOOL_RESULT(get_stock');
    expect(capturedPrompts[1]).toContain('Updated available tools:');
    expect(capturedPrompts[1]).toContain('get_price');

    expect(capturedPrompts[2]).toContain('TOOL_RESULT(get_price');
    expect(capturedPrompts[2]).not.toContain('Updated available tools:');
    expect(capturedPrompts[2]).not.toContain('Available tools:');
  });

  it('keeps sync cursor unchanged on rejected or aborted structured turns and resets sync state on clear()', async () => {
    const capturedPrompts: string[] = [];
    let attempt = 0;
    const promptStructured = vi
      .fn()
      .mockImplementation((prompt: string, _schema: object, opts?: { signal?: AbortSignal }) => {
        capturedPrompts.push(prompt);
        attempt += 1;
        if (attempt === 1) {
          return Promise.resolve({
            type: 'tool_call',
            toolCalls: [{ id: 'tc-1', name: 'get_stock', args: { sku: 'AGENT-1' } }],
          });
        }
        if (attempt === 2) {
          return Promise.reject(new Error('Transient network error'));
        }
        if (attempt === 3) {
          return Promise.resolve({ type: 'final', text: 'Recovered with full delta.' });
        }
        if (attempt === 4) {
          return new Promise((_resolve, reject) => {
            opts?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          });
        }
        return Promise.resolve({ type: 'final', text: 'Fresh session reply.' });
      });

    const session1 = makeMockSession({ promptStructured });
    const session2 = makeMockSession({ promptStructured });
    let createdCount = 0;
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockImplementation(async () => {
        createdCount += 1;
        return createdCount === 1 ? session1 : session2;
      }),
    };

    const getStockTool = defineAiTool({
      name: 'get_stock',
      description: 'Get stock count',
      execute: () => 17,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [getStockTool] }));

    // Step 0 succeeds, step 1 rejects -> sync cursor stays before TOOL_RESULT(get_stock)
    await expect(agent.run('Check stock')).rejects.toThrow('Transient network error');

    // Retry resends unsynced TOOL_RESULT(get_stock) along with the new USER message
    const recovered = await agent.run('Please continue');
    expect(recovered?.content).toBe('Recovered with full delta.');
    expect(capturedPrompts[2]).toContain('TOOL_RESULT(get_stock');
    expect(capturedPrompts[2]).toContain('USER: Please continue');
    expect(capturedPrompts[2]).not.toContain('Available tools:');

    // Reset via clear(), then abort step 0 -> sync state stays uninitialized for the new session
    agent.clear();
    const abortedRun = agent.run('Aborted first prompt');
    await vi.waitFor(() => {
      expect(capturedPrompts).toHaveLength(4);
    });
    expect(capturedPrompts[3]).toContain('Available tools:');
    expect(capturedPrompts[3]).toContain('USER: Aborted first prompt');
    agent.stop();
    await expect(abortedRun).resolves.toBeNull();

    // Next run on the same new session still sends full preamble + tool catalog + both unsynced user messages
    const freshReply = await agent.run('Retry after abort');
    expect(freshReply?.content).toBe('Fresh session reply.');
    expect(capturedPrompts[4]).toContain('Available tools:');
    expect(capturedPrompts[4]).toContain('USER: Aborted first prompt');
    expect(capturedPrompts[4]).toContain('USER: Retry after abort');
  });

  it('pauses for approval when tool has needsApproval: true and resumes after approval', async () => {
    const executeSpy = vi.fn().mockReturnValue({ deleted: true });
    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async () => {
      turn += 1;
      if (turn === 1) {
        return {
          toolCalls: [{ id: 'del-1', name: 'delete_record', args: { id: 'rec-42' } }],
        };
      }
      return { text: 'Record rec-42 deleted.' };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const deleteTool = defineAiTool({
      name: 'delete_record',
      description: 'Deletes a record permanently',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
      } as const,
      needsApproval: true,
      execute: executeSpy,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [deleteTool] }));
    expect(agent.pendingApprovals()).toEqual([]);

    const runPromise = agent.run('Delete rec-42');

    await vi.waitFor(() => {
      expect(agent.status()).toBe('awaiting-approval');
      expect(agent.pendingApprovals()).toHaveLength(1);
    });

    expect(executeSpy).not.toHaveBeenCalled();
    expect(agent.steps()[0].status).toBe('awaiting-approval');
    expect(agent.pendingApprovals()[0]).toEqual(
      expect.objectContaining({
        toolCallId: 'del-1',
        stepIndex: 0,
        toolCall: { id: 'del-1', name: 'delete_record', args: { id: 'rec-42' } },
        tool: deleteTool,
      }),
    );

    // Unknown toolCallId is a safe no-op
    agent.respondToToolApproval({ toolCallId: 'non-existent', approved: false });
    expect(agent.pendingApprovals()).toHaveLength(1);

    agent.respondToToolApproval({ toolCallId: 'del-1', approved: true });
    expect(agent.pendingApprovals()).toEqual([]);

    const reply = await runPromise;
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(executeSpy.mock.calls[0]?.[0]).toEqual({ id: 'rec-42' });
    expect(reply?.content).toBe('Record rec-42 deleted.');
    expect(agent.status()).toBe('ready');
    expect(agent.steps()[0].status).toBe('completed');
    expect(agent.steps()[0].toolResults).toEqual([
      { toolCallId: 'del-1', name: 'delete_record', output: { deleted: true } },
    ]);
  });

  it('supports async needsApproval predicates and agent-level requiresApproval policies', async () => {
    const executedIds: string[] = [];
    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async () => {
      turn += 1;
      if (turn === 1) {
        return {
          toolCalls: [
            { id: 'ord-small', name: 'place_order', args: { amount: 20 } },
            { id: 'ord-large', name: 'place_order', args: { amount: 500 } },
            { id: 'audit-1', name: 'read_audit', args: {} },
          ],
        };
      }
      return { text: 'All actions processed.' };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const placeOrderTool = defineAiTool({
      name: 'place_order',
      description: 'Places an order',
      inputSchema: {
        type: 'object',
        properties: { amount: { type: 'number' } },
        required: ['amount'],
      } as const,
      needsApproval: async ({ amount }) => amount > 100,
      execute: ({ amount }) => {
        executedIds.push(`order:${amount}`);
        return { ok: true, amount };
      },
    });

    const readAuditTool = defineAiTool({
      name: 'read_audit',
      description: 'Reads audit log',
      execute: () => {
        executedIds.push('audit');
        return { entries: 3 };
      },
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [placeOrderTool, readAuditTool],
        requiresApproval: ({ toolCall }) => toolCall.name === 'read_audit',
      }),
    );

    const runPromise = agent.run('Submit orders and read audit');

    // Small order executes automatically; large order pauses for approval
    await vi.waitFor(() => {
      expect(agent.status()).toBe('awaiting-approval');
      expect(agent.pendingApprovals().map((p) => p.toolCallId)).toEqual(['ord-large']);
    });
    expect(executedIds).toEqual(['order:20']);

    agent.respondToToolApproval({ toolCallId: 'ord-large', approved: true });

    // Agent-level requiresApproval pauses read_audit
    await vi.waitFor(() => {
      expect(agent.status()).toBe('awaiting-approval');
      expect(agent.pendingApprovals().map((p) => p.toolCallId)).toEqual(['audit-1']);
    });
    expect(executedIds).toEqual(['order:20', 'order:500']);

    agent.respondToToolApproval({ toolCallId: 'audit-1', approved: true });

    const reply = await runPromise;
    expect(reply?.content).toBe('All actions processed.');
    expect(executedIds).toEqual(['order:20', 'order:500', 'audit']);
    expect(agent.pendingApprovals()).toEqual([]);
    expect(agent.status()).toBe('ready');
  });

  it('skips tool execution on denial, records denied AiToolResult, and passes denial context to next model turn', async () => {
    const executeSpy = vi.fn();
    const hookEvents: AiAgentToolCallEvent[] = [];
    let turn = 0;

    const promptToolTurn = vi.fn().mockImplementation(async (input: AiToolTurnInput) => {
      turn += 1;
      if (turn === 1) {
        return {
          toolCalls: [{ id: 'del-2', name: 'delete_record', args: { id: 'rec-99' } }],
        };
      }
      const toolMsg = input.messages.find((m) => m.role === 'tool');
      expect(toolMsg?.toolResult).toEqual({
        toolCallId: 'del-2',
        name: 'delete_record',
        denied: true,
        denialReason: 'User declined deletion',
      });
      expect(toolMsg?.content).toContain('"denied":true');
      expect(toolMsg?.content).toContain('User declined deletion');
      return { text: 'Understood, I did not delete rec-99.' };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const deleteTool = defineAiTool({
      name: 'delete_record',
      description: 'Deletes a record',
      needsApproval: true,
      execute: executeSpy,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [deleteTool],
        onToolCall: (event) => {
          hookEvents.push(event);
        },
      }),
    );

    const runPromise = agent.run('Delete rec-99');

    await vi.waitFor(() => {
      expect(agent.status()).toBe('awaiting-approval');
      expect(agent.pendingApprovals()).toHaveLength(1);
    });

    agent.respondToToolApproval({
      toolCallId: 'del-2',
      approved: false,
      reason: 'User declined deletion',
    });

    const reply = await runPromise;
    expect(executeSpy).not.toHaveBeenCalled();
    expect(reply?.content).toBe('Understood, I did not delete rec-99.');
    expect(agent.status()).toBe('ready');
    expect(agent.pendingApprovals()).toEqual([]);
    expect(agent.steps()[0].toolResults).toEqual([
      {
        toolCallId: 'del-2',
        name: 'delete_record',
        denied: true,
        denialReason: 'User declined deletion',
      },
    ]);
    expect(hookEvents).toHaveLength(1);
    expect(hookEvents[0].result.denied).toBe(true);
  });

  it('aborts cleanly during awaiting-approval on stop(), clear(), destroy(), and a new run()', async () => {
    const executeSpy = vi.fn();
    const promptToolTurn = vi.fn().mockResolvedValue({
      toolCalls: [{ id: 'gate-1', name: 'sensitive_op', args: {} }],
    });
    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const sensitiveTool = defineAiTool({
      name: 'sensitive_op',
      description: 'Sensitive operation',
      needsApproval: true,
      execute: executeSpy,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [sensitiveTool] }));

    // 1. Abort via stop()
    const run1 = agent.run('First attempt');
    await vi.waitFor(() => {
      expect(agent.status()).toBe('awaiting-approval');
      expect(agent.pendingApprovals()).toHaveLength(1);
    });

    agent.stop();
    await expect(run1).resolves.toBeNull();
    expect(agent.status()).toBe('ready');
    expect(agent.pendingApprovals()).toEqual([]);
    expect(agent.steps()[0].status).toBe('aborted');
    expect(executeSpy).not.toHaveBeenCalled();

    // 2. Abort via clear()
    const run2 = agent.run('Second attempt');
    await vi.waitFor(() => {
      expect(agent.status()).toBe('awaiting-approval');
      expect(agent.pendingApprovals()).toHaveLength(1);
    });

    agent.clear();
    await expect(run2).resolves.toBeNull();
    expect(agent.status()).toBe('ready');
    expect(agent.pendingApprovals()).toEqual([]);
    expect(agent.messages()).toEqual([]);
    expect(agent.steps()).toEqual([]);

    // 3. Abort via new run()
    let callIdx = 0;
    promptToolTurn.mockImplementation(async () => {
      callIdx += 1;
      if (callIdx === 1) {
        return { toolCalls: [{ id: 'gate-old', name: 'sensitive_op', args: {} }] };
      }
      return { text: 'New run completed directly.' };
    });

    const run3 = agent.run('Third attempt');
    await vi.waitFor(() => {
      expect(agent.status()).toBe('awaiting-approval');
      expect(agent.pendingApprovals()[0]?.toolCallId).toBe('gate-old');
    });

    const run4 = agent.run('Fourth attempt overrides');
    await expect(run3).resolves.toBeNull();
    const reply4 = await run4;
    expect(reply4?.content).toBe('New run completed directly.');
    expect(agent.pendingApprovals()).toEqual([]);
    expect(agent.status()).toBe('ready');

    // 4. Abort via destroy()
    promptToolTurn.mockResolvedValue({
      toolCalls: [{ id: 'gate-destroy', name: 'sensitive_op', args: {} }],
    });
    const run5 = agent.run('Fifth attempt before destroy');
    await vi.waitFor(() => {
      expect(agent.status()).toBe('awaiting-approval');
      expect(agent.pendingApprovals()).toHaveLength(1);
    });

    agent.destroy();
    await expect(run5).resolves.toBeNull();
    expect(agent.pendingApprovals()).toEqual([]);
    expect(executeSpy).not.toHaveBeenCalled();
  });

  it('invokes prepareStep, onStepStart, onStepFinish, and stopWhen in order and stops cleanly when stopWhen returns true', async () => {
    const lifecycleOrder: string[] = [];
    const seenToolNamesPerTurn: string[][] = [];

    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async (input: AiToolTurnInput) => {
      turn += 1;
      seenToolNamesPerTurn.push(input.tools.map((t) => t.name));
      if (turn === 1) {
        return { toolCalls: [{ id: 's-1', name: 'step_one', args: {} }] };
      }
      return { toolCalls: [{ id: 's-2', name: 'step_two', args: {} }] };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const stepOneTool = defineAiTool({
      name: 'step_one',
      description: 'First tool',
      execute: () => ({ phase: 1 }),
    });
    const stepTwoTool = defineAiTool({
      name: 'step_two',
      description: 'Second tool',
      execute: () => ({ phase: 2, done: true }),
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [stepOneTool, stepTwoTool],
        maxSteps: 2,
        prepareStep: ({ stepIndex, tools }) => {
          lifecycleOrder.push(`prepareStep:${stepIndex}`);
          if (stepIndex === 1) {
            return { tools: tools.filter((t) => t.name === 'step_two') };
          }
          return undefined;
        },
        onStepStart: ({ stepIndex }) => {
          lifecycleOrder.push(`onStepStart:${stepIndex}`);
        },
        onStepFinish: ({ stepIndex }) => {
          lifecycleOrder.push(`onStepFinish:${stepIndex}`);
        },
        stopWhen: ({ stepIndex, step }) => {
          lifecycleOrder.push(`stopWhen:${stepIndex}`);
          return step.toolResults.some((r) => r.name === 'step_two');
        },
      }),
    );

    const result = await agent.run('Run multi-step workflow');

    expect(result).toBeNull();
    expect(agent.status()).toBe('ready');
    expect(agent.error()).toBeNull();
    expect(seenToolNamesPerTurn).toEqual([['step_one', 'step_two'], ['step_two']]);
    expect(lifecycleOrder).toEqual([
      'prepareStep:0',
      'onStepStart:0',
      'onStepFinish:0',
      'stopWhen:0',
      'prepareStep:1',
      'onStepStart:1',
      'onStepFinish:1',
      'stopWhen:1',
    ]);
    expect(agent.steps()).toHaveLength(2);
    expect(agent.steps()[0].status).toBe('completed');
    expect(agent.steps()[1].status).toBe('completed');
  });

  it('enforces maxSteps as an upper safety cap even when stopWhen always returns false', async () => {
    const promptToolTurn = vi.fn().mockResolvedValue({
      toolCalls: [{ id: 'inf-1', name: 'ping', args: {} }],
    });
    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const pingTool = defineAiTool({
      name: 'ping',
      description: 'Ping',
      execute: () => 'pong',
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [pingTool],
        maxSteps: 2,
        stopWhen: () => false,
      }),
    );

    const result = await agent.run('Keep pinging');
    expect(result).toBeNull();
    expect(promptToolTurn).toHaveBeenCalledTimes(2);
    expect(agent.status()).toBe('error');
    expect(agent.steps()[1].status).toBe('max-steps-reached');
  });

  it('streams final answers progressively when tools are configured and session supports promptStructuredStreaming', async () => {
    const observedStatuses: AiAgentStatus[] = [];
    const observedPartialContents: string[] = [];

    let turn = 0;
    const promptStructuredStreaming = vi.fn().mockImplementation(async function* () {
      turn += 1;
      if (turn === 1) {
        yield { type: 'tool_call' };
        yield {
          type: 'tool_call',
          toolCalls: [{ name: 'get_stock', args: { sku: 'AGENT-1' } }],
        };
        return;
      }
      yield { type: 'final' };
      yield { type: 'final', text: 'Stock is ' };
      observedStatuses.push(agent.status());
      observedPartialContents.push(agent.messages()[agent.messages().length - 1]?.content ?? '');
      yield { type: 'final', text: 'Stock is 17 units.' };
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
      observedStatuses.push(agent.status());
      observedPartialContents.push(agent.messages()[agent.messages().length - 1]?.content ?? '');
    });

    const session = makeMockSession({ promptStructuredStreaming });
    const fallback = makeMockProvider('fallback', 'available', session);

    const getStockTool = defineAiTool({
      name: 'get_stock',
      description: 'Gets stock for SKU',
      execute: () => 17,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [getStockTool] }));

    const reply = await agent.run('Check AGENT-1 stock');

    expect(promptStructuredStreaming).toHaveBeenCalledTimes(2);
    expect(session.promptStructured).not.toHaveBeenCalled();
    expect(observedStatuses).toEqual(['streaming', 'streaming']);
    expect(observedPartialContents).toEqual(['Stock is ', 'Stock is 17 units.']);
    expect(reply?.content).toBe('Stock is 17 units.');
    expect(agent.status()).toBe('ready');

    // No duplicate assistant message appended at the end of streaming
    const assistantMessages = agent.messages().filter((m) => m.role === 'assistant');
    expect(assistantMessages).toHaveLength(2);
    expect(assistantMessages[1].content).toBe('Stock is 17 units.');
  });

  it('streams final answers progressively when session implements promptToolTurnStreaming', async () => {
    const observedPartials: string[] = [];
    const observedStatuses: AiAgentStatus[] = [];

    const promptToolTurnStreaming = vi.fn().mockImplementation(async function* () {
      yield { text: 'Hello ' };
      observedStatuses.push(agent.status());
      observedPartials.push(agent.messages()[agent.messages().length - 1]?.content ?? '');
      yield { text: 'Hello streaming world!' };
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
      observedStatuses.push(agent.status());
      observedPartials.push(agent.messages()[agent.messages().length - 1]?.content ?? '');
    });

    const session = makeMockSession({ promptToolTurnStreaming });
    const fallback = makeMockProvider('fallback', 'available', session);

    const noopTool = defineAiTool({
      name: 'noop',
      description: 'No-op tool',
      execute: () => null,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [noopTool] }));
    const reply = await agent.run('Say hello');

    expect(promptToolTurnStreaming).toHaveBeenCalledTimes(1);
    expect(observedStatuses).toEqual(['streaming', 'streaming']);
    expect(observedPartials).toEqual(['Hello ', 'Hello streaming world!']);
    expect(reply?.content).toBe('Hello streaming world!');
    expect(agent.status()).toBe('ready');
    expect(agent.messages().filter((m) => m.role === 'assistant')).toHaveLength(1);
  });

  it('streams progressive assistant text through injectAiAgent across all five built-in HTTP providers with registered tools', async () => {
    const encoder = new TextEncoder();
    const makeAsyncStreamResponse = (
      chunks: readonly string[],
      contentType: string,
      onBeforeChunk?: (chunkIndex: number) => void,
    ): Response => {
      let index = 0;
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (index >= chunks.length) {
            controller.close();
            return;
          }
          const currentIndex = index++;
          if (currentIndex > 0) {
            await new Promise<void>((resolve) => {
              requestAnimationFrame(() => resolve());
            });
            onBeforeChunk?.(currentIndex);
          }
          controller.enqueue(encoder.encode(chunks[currentIndex]));
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': contentType } });
    };

    const getWeatherTool = defineAiTool({
      name: 'get_weather',
      description: 'Look up weather for a city',
      inputSchema: {
        type: 'object',
        properties: { city: { type: 'string' } },
        required: ['city'],
      },
      execute: ({ city }: { city: string }) => ({ city, tempC: 21 }),
    });

    const cases: Array<{
      name: string;
      createProvider: (fetchImpl: typeof fetch) => AiProvider;
      contentType: string;
      turn1Chunks: readonly string[];
      turn2Chunks: readonly string[];
      expectedFinal: string;
    }> = [
      {
        name: 'openai',
        createProvider: (fetchImpl) =>
          createOpenAiCompatibleProvider({ model: 'gpt-4.1-mini', fetch: fetchImpl }),
        contentType: 'text/event-stream',
        turn1Chunks: [
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"get_weather","arguments":"{\\"city\\":"}}]}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"Oslo\\"}"}}]}}]}\n\n',
          'data: [DONE]\n\n',
        ],
        turn2Chunks: [
          'data: {"choices":[{"delta":{"content":"Oslo is "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"21C."}}]}\n\n',
          'data: [DONE]\n\n',
        ],
        expectedFinal: 'Oslo is 21C.',
      },
      {
        name: 'anthropic',
        createProvider: (fetchImpl) =>
          createAnthropicProvider({ model: 'claude-sonnet-4-20250514', fetch: fetchImpl }),
        contentType: 'text/event-stream',
        turn1Chunks: [
          'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"get_weather","input":{}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"city\\":\\"Oslo\\"}"}}\n\n',
        ],
        turn2Chunks: [
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Oslo is "}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"21C."}}\n\n',
        ],
        expectedFinal: 'Oslo is 21C.',
      },
      {
        name: 'gemini',
        createProvider: (fetchImpl) =>
          createGeminiProvider({ model: 'gemini-2.5-flash', fetch: fetchImpl }),
        contentType: 'text/event-stream',
        turn1Chunks: [
          'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"get_weather","args":{"city":"Oslo"}}}]}}]}\n\n',
        ],
        turn2Chunks: [
          'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Oslo is "}]}}]}\n\n',
          'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"21C."}]}}]}\n\n',
        ],
        expectedFinal: 'Oslo is 21C.',
      },
      {
        name: 'ollama',
        createProvider: (fetchImpl) =>
          createOllamaProvider({ model: 'llama3.2', fetch: fetchImpl }),
        contentType: 'application/x-ndjson',
        turn1Chunks: [
          '{"message":{"role":"assistant","content":"","tool_calls":[{"function":{"name":"get_weather","arguments":{"city":"Oslo"}}}]},"done":true}\n',
        ],
        turn2Chunks: [
          '{"message":{"role":"assistant","content":"Oslo is "},"done":false}\n',
          '{"message":{"role":"assistant","content":"21C."},"done":true}\n',
        ],
        expectedFinal: 'Oslo is 21C.',
      },
      {
        name: 'http-proxy',
        createProvider: (fetchImpl) =>
          createHttpProxyProvider({ url: 'https://bff.example.test/api/agent', fetch: fetchImpl }),
        contentType: 'text/event-stream',
        turn1Chunks: [
          'data: {"toolCalls":[{"id":"proxy_1","name":"get_weather","args":{"city":"Oslo"}}]}\n\n',
        ],
        turn2Chunks: ['data: {"text":"Oslo is "}\n\n', 'data: {"text":"21C."}\n\n'],
        expectedFinal: 'Oslo is 21C.',
      },
    ];

    for (const testCase of cases) {
      let turn = 0;
      const observedStatuses: AiAgentStatus[] = [];
      const observedPartials: string[] = [];
      let activeAgent: ReturnType<typeof injectAiAgent> | undefined = undefined;
      const mockFetch = vi.fn(async () => {
        turn += 1;
        return makeAsyncStreamResponse(
          turn === 1 ? testCase.turn1Chunks : testCase.turn2Chunks,
          testCase.contentType,
          turn === 2
            ? (chunkIndex) => {
                if (chunkIndex === 1 && activeAgent) {
                  observedStatuses.push(activeAgent.status());
                  observedPartials.push(
                    activeAgent.messages()[activeAgent.messages().length - 1]?.content ?? '',
                  );
                }
              }
            : undefined,
        );
      });

      const provider = testCase.createProvider(mockFetch as typeof fetch);

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [getWeatherTool],
        }),
      );
      activeAgent = agent;

      const reply = await agent.run('Weather in Oslo?');

      expect(reply?.content, testCase.name).toBe(testCase.expectedFinal);
      expect(agent.status(), testCase.name).toBe('ready');
      expect(agent.steps(), testCase.name).toHaveLength(2);
      expect(agent.steps()[0].toolCalls[0]?.name, testCase.name).toBe('get_weather');
      expect(agent.steps()[0].toolCalls[0]?.args, testCase.name).toEqual({ city: 'Oslo' });
      expect(observedStatuses, testCase.name).toEqual(['streaming']);
      expect(observedPartials, testCase.name).toEqual(['Oslo is ']);
    }
  });

  it('invokes step hooks on direct streaming and supports prepareStep message overrides with registered tools', async () => {
    const directEvents: string[] = [];
    const directSession = makeMockSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        yield 'Direct ';
        yield 'answer';
      }),
    });
    const directFallback = makeMockProvider('fallback', 'available', directSession);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => directFallback))],
    });

    const directAgent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        onStepStart: ({ stepIndex }) => {
          directEvents.push(`start:${stepIndex}`);
        },
        onStepFinish: ({ stepIndex, step }) => {
          directEvents.push(`finish:${stepIndex}:${step.assistantText}`);
        },
        stopWhen: ({ stepIndex }) => {
          directEvents.push(`stopWhen:${stepIndex}`);
          return false;
        },
      }),
    );

    const directReply = await directAgent.run('Hello direct');
    expect(directReply?.content).toBe('Direct answer');
    expect(directEvents).toEqual(['start:0', 'finish:0:Direct answer', 'stopWhen:0']);

    TestBed.resetTestingModule();

    let capturedPromptMessages: readonly AiChatMessage[] = [];
    const toolSession = makeMockSession({
      promptToolTurn: vi
        .fn()
        .mockImplementationOnce(async (input: AiToolTurnInput) => {
          capturedPromptMessages = input.messages;
          return { toolCalls: [{ id: 'reg-1', name: 'blocked_tool', args: {} }] };
        })
        .mockImplementationOnce(async () => ({ text: 'Handled restricted tool.' })),
    });
    const toolFallback = makeMockProvider('fallback', 'available', toolSession);

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => toolFallback),
          withToolRegistry(),
        ),
      ],
    });

    const registry = TestBed.inject(AiToolRegistry);
    registry.register(
      defineAiTool({
        name: 'blocked_tool',
        description: 'Registered but filtered out by prepareStep',
        execute: () => 'should-not-run',
      }),
    );

    const restrictedAgent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: 'registered',
        prepareStep: ({ messages }) => ({
          tools: [],
          messages: [
            ...messages,
            { id: 'sys-hint', role: 'system', content: 'Custom step hint', createdAt: new Date() },
          ],
        }),
      }),
    );

    const restrictedReply = await restrictedAgent.run('Try blocked tool');
    expect(restrictedReply?.content).toBe('Handled restricted tool.');
    expect(capturedPromptMessages.some((m) => m.content === 'Custom step hint')).toBe(true);
    expect(restrictedAgent.steps()[0].toolResults[0]).toEqual(
      expect.objectContaining({
        toolCallId: 'reg-1',
        name: 'blocked_tool',
        isError: true,
      }),
    );
  });

  it('bounds concurrent tool execution to toolConcurrency and exposes activeToolCalls()', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const observedActiveLengths: number[] = [];
    const gates = Array.from({ length: 5 }, () => {
      let release!: () => void;
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { promise, release };
    });

    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async () => {
      turn += 1;
      if (turn === 1) {
        return {
          toolCalls: gates.map((_, index) => ({
            id: `tc-${index + 1}`,
            name: 'async_worker',
            args: { index },
          })),
        };
      }
      return { text: 'All five tools completed.' };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const asyncWorkerTool = defineAiTool({
      name: 'async_worker',
      description: 'Waits for its indexed gate',
      inputSchema: {
        type: 'object',
        properties: { index: { type: 'number' } },
        required: ['index'],
      } as const,
      execute: async ({ index }) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        observedActiveLengths.push(agent.activeToolCalls().length);
        try {
          await gates[index].promise;
          return `result-${index}`;
        } finally {
          inFlight -= 1;
        }
      },
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({ tools: [asyncWorkerTool], toolConcurrency: 3 }),
    );

    const runPromise = agent.run('Run five parallel tools');

    await vi.waitFor(() => {
      expect(agent.activeToolCalls()).toHaveLength(3);
    });
    expect(agent.activeToolCalls().map((c) => c.id)).toEqual(['tc-1', 'tc-2', 'tc-3']);
    expect(agent.activeToolCall()?.id).toBe('tc-1');
    expect(maxInFlight).toBe(3);

    // Release first wave; remaining two queued tools should start immediately.
    gates[0].release();
    gates[1].release();
    await vi.waitFor(() => {
      expect(agent.activeToolCalls().map((c) => c.id)).toEqual(['tc-3', 'tc-4', 'tc-5']);
    });
    expect(agent.activeToolCall()?.id).toBe('tc-3');
    expect(maxInFlight).toBe(3);

    gates[2].release();
    gates[3].release();
    gates[4].release();

    const reply = await runPromise;
    expect(reply?.content).toBe('All five tools completed.');
    expect(maxInFlight).toBe(3);
    expect(Math.max(...observedActiveLengths)).toBe(3);
    expect(agent.activeToolCalls()).toEqual([]);
    expect(agent.activeToolCall()).toBeNull();
    expect(agent.steps()[0].toolResults.map((r) => r.output)).toEqual([
      'result-0',
      'result-1',
      'result-2',
      'result-3',
      'result-4',
    ]);
  });

  it('commits messages, step toolResults, and sequential onToolCall hooks in original toolCalls order when later tools finish first', async () => {
    const releaseGates: Record<string, () => void> = {};
    const makeGate = (id: string) =>
      new Promise<void>((resolve) => {
        releaseGates[id] = resolve;
      });
    const gates = {
      t1: makeGate('t1'),
      t2: makeGate('t2'),
      t3: makeGate('t3'),
    };

    const hookOrder: string[] = [];
    let activeHooks = 0;
    let maxConcurrentHooks = 0;

    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async () => {
      turn += 1;
      if (turn === 1) {
        return {
          toolCalls: [
            { id: 't1', name: 'gated_tool', args: { id: 't1' } },
            { id: 't2', name: 'gated_tool', args: { id: 't2' } },
            { id: 't3', name: 'gated_tool', args: { id: 't3' } },
          ],
        };
      }
      return { text: 'Ordered results.' };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const gatedTool = defineAiTool({
      name: 'gated_tool',
      description: 'Resolves when its gate is released',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
      } as const,
      execute: async ({ id }) => {
        await gates[id as keyof typeof gates];
        return `done-${id}`;
      },
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [gatedTool],
        toolConcurrency: 3,
        onToolCall: async (event) => {
          activeHooks += 1;
          maxConcurrentHooks = Math.max(maxConcurrentHooks, activeHooks);
          await new Promise((resolve) => setTimeout(resolve, 10));
          hookOrder.push(event.toolCall.id);
          activeHooks -= 1;
        },
      }),
    );

    const runPromise = agent.run('Out-of-order completion');
    await vi.waitFor(() => {
      expect(agent.activeToolCalls()).toHaveLength(3);
    });

    // Finish in reverse order: t3, then t2, then t1.
    releaseGates['t3']();
    await Promise.resolve();
    releaseGates['t2']();
    await Promise.resolve();
    // Neither t3 nor t2 should be committed before t1 finishes.
    expect(agent.steps()[0].toolResults).toEqual([]);
    expect(hookOrder).toEqual([]);

    releaseGates['t1']();
    const reply = await runPromise;

    expect(reply?.content).toBe('Ordered results.');
    expect(maxConcurrentHooks).toBe(1);
    expect(hookOrder).toEqual(['t1', 't2', 't3']);
    expect(agent.steps()[0].toolResults.map((r) => r.toolCallId)).toEqual(['t1', 't2', 't3']);
    const toolMessages = agent.messages().filter((m) => m.role === 'tool');
    expect(toolMessages.map((m) => m.toolResult?.toolCallId)).toEqual(['t1', 't2', 't3']);
  });

  it('isolates per-tool failures during parallel execution without cancelling sibling tools', async () => {
    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async () => {
      turn += 1;
      if (turn === 1) {
        return {
          toolCalls: [
            { id: 'ok-1', name: 'ok_tool', args: { label: 'first' } },
            { id: 'fail-2', name: 'fail_tool', args: {} },
            { id: 'ok-3', name: 'ok_tool', args: { label: 'third' } },
          ],
        };
      }
      return { text: 'Recovered from partial failure.' };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const okTool = defineAiTool({
      name: 'ok_tool',
      description: 'Resolves after a short delay',
      inputSchema: {
        type: 'object',
        properties: { label: { type: 'string' } },
        required: ['label'],
      } as const,
      execute: async ({ label }) => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        return `ok-${label}`;
      },
    });

    const failTool = defineAiTool({
      name: 'fail_tool',
      description: 'Rejects immediately',
      execute: async () => {
        throw new Error('Sibling failure');
      },
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({ tools: [okTool, failTool], toolConcurrency: 3 }),
    );

    const reply = await agent.run('Run mixed batch');
    expect(reply?.content).toBe('Recovered from partial failure.');
    expect(agent.status()).toBe('ready');
    expect(agent.error()).toBeNull();
    expect(agent.steps()[0].toolResults).toEqual([
      { toolCallId: 'ok-1', name: 'ok_tool', output: 'ok-first' },
      { toolCallId: 'fail-2', name: 'fail_tool', error: 'Sibling failure', isError: true },
      { toolCallId: 'ok-3', name: 'ok_tool', output: 'ok-third' },
    ]);
  });

  it('aborts in-flight parallel batch on stop(), prevents queued tools from starting, and discards late results', async () => {
    let releaseFirst!: () => void;
    let releaseSecond!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    const thirdToolSpy = vi.fn().mockReturnValue('should-never-run');

    const promptToolTurn = vi.fn().mockResolvedValue({
      toolCalls: [
        { id: 'p-1', name: 'slow_first', args: {} },
        { id: 'p-2', name: 'slow_second', args: {} },
        { id: 'p-3', name: 'queued_third', args: {} },
      ],
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const slowFirst = defineAiTool({
      name: 'slow_first',
      description: 'First active tool',
      execute: async () => {
        await firstGate;
        return 'late-1';
      },
    });
    const slowSecond = defineAiTool({
      name: 'slow_second',
      description: 'Second active tool',
      execute: async () => {
        await secondGate;
        return 'late-2';
      },
    });
    const queuedThird = defineAiTool({
      name: 'queued_third',
      description: 'Queued behind concurrency limit',
      execute: thirdToolSpy,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({ tools: [slowFirst, slowSecond, queuedThird], toolConcurrency: 2 }),
    );

    const runPromise = agent.run('Cancel parallel batch');
    await vi.waitFor(() => {
      expect(agent.activeToolCalls().map((c) => c.name)).toEqual(['slow_first', 'slow_second']);
      expect(agent.activeToolCall()?.name).toBe('slow_first');
    });

    agent.stop();
    expect(agent.status()).toBe('ready');
    expect(agent.activeToolCalls()).toEqual([]);
    expect(agent.activeToolCall()).toBeNull();
    expect(agent.steps()[0].status).toBe('aborted');

    releaseFirst();
    releaseSecond();
    const result = await runPromise;

    expect(result).toBeNull();
    expect(thirdToolSpy).not.toHaveBeenCalled();
    expect(promptToolTurn).toHaveBeenCalledTimes(1);
    expect(agent.activeToolCalls()).toEqual([]);
    expect(agent.activeToolCall()).toBeNull();
    expect(agent.steps()[0].status).toBe('aborted');
    expect(agent.steps()[0].toolResults).toEqual([]);
    expect(agent.messages().filter((m) => m.role === 'tool')).toEqual([]);
  });

  it('supports Infinity for unbounded parallelism and normalizes invalid or fractional toolConcurrency values', async () => {
    const runWithConcurrency = async (toolConcurrency: number | undefined): Promise<number> => {
      let inFlight = 0;
      let maxInFlight = 0;
      let turn = 0;
      const promptToolTurn = vi.fn().mockImplementation(async () => {
        turn += 1;
        if (turn === 1) {
          return {
            toolCalls: [
              { id: 'c-1', name: 'delay_tool', args: {} },
              { id: 'c-2', name: 'delay_tool', args: {} },
              { id: 'c-3', name: 'delay_tool', args: {} },
              { id: 'c-4', name: 'delay_tool', args: {} },
            ],
          };
        }
        return { text: 'Done' };
      });
      const session = makeMockSession({ promptToolTurn });
      const fallback = makeMockProvider('fallback', 'available', session);
      const delayTool = defineAiTool({
        name: 'delay_tool',
        description: 'Delays briefly',
        execute: async () => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await new Promise((resolve) => setTimeout(resolve, 15));
          inFlight -= 1;
          return 'ok';
        },
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => fallback))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({ tools: [delayTool], toolConcurrency }),
      );
      await agent.run('Test concurrency');
      return maxInFlight;
    };

    expect(await runWithConcurrency(Infinity)).toBe(4);
    expect(await runWithConcurrency(2.9)).toBe(2);
    expect(await runWithConcurrency(0)).toBe(1);
    expect(await runWithConcurrency(-3)).toBe(1);
    expect(await runWithConcurrency(Number.NaN)).toBe(1);
    expect(await runWithConcurrency(-Infinity)).toBe(1);
  });

  it('propagates errors thrown in onToolCall and prevents queued tools from starting', async () => {
    const thirdToolSpy = vi.fn().mockReturnValue('should-not-run');
    let releaseSecond!: () => void;
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });

    const promptToolTurn = vi.fn().mockResolvedValue({
      toolCalls: [
        { id: 'h-1', name: 'fast_first', args: {} },
        { id: 'h-2', name: 'slow_second', args: {} },
        { id: 'h-3', name: 'queued_third', args: {} },
      ],
    });
    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const fastFirst = defineAiTool({
      name: 'fast_first',
      description: 'Resolves immediately',
      execute: () => 'ok-1',
    });
    const slowSecond = defineAiTool({
      name: 'slow_second',
      description: 'Waits for gate',
      execute: async () => {
        await secondGate;
        return 'ok-2';
      },
    });
    const queuedThird = defineAiTool({
      name: 'queued_third',
      description: 'Queued behind concurrency limit',
      execute: thirdToolSpy,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [fastFirst, slowSecond, queuedThird],
        toolConcurrency: 2,
        onToolCall: () => {
          throw new Error('Hook failure');
        },
      }),
    );

    const runPromise = agent.run('Trigger hook error');
    await vi.waitFor(() => {
      expect(agent.activeToolCalls().map((c) => c.name)).toEqual(['slow_second']);
    });
    releaseSecond();

    await expect(runPromise).rejects.toThrow('Hook failure');
    expect(thirdToolSpy).not.toHaveBeenCalled();
    expect(agent.status()).toBe('error');
    expect(agent.activeToolCalls()).toEqual([]);
    expect(agent.activeToolCall()).toBeNull();
    expect(agent.steps()[0].status).toBe('error');
  });

  it('coalesces multi-chunk streaming bursts and flushes buffered text on stop() in direct and tool-turn streaming', async () => {
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(123);
    const cancelRafSpy = vi
      .spyOn(globalThis, 'cancelAnimationFrame')
      .mockImplementation(() => undefined);

    try {
      const chunks = Array.from({ length: 80 }, (_, i) => `c${i}-`);
      const directSession = makeMockSession({
        promptStreaming: vi.fn().mockImplementation(async function* () {
          for (const chunk of chunks) {
            yield chunk;
          }
        }),
      });

      TestBed.configureTestingModule({
        providers: [
          provideAi(
            withFallbackProvider(() => makeMockProvider('fallback', 'available', directSession)),
          ),
        ],
      });

      const directAgent = TestBed.runInInjectionContext(() => injectAiAgent());
      const reply = await directAgent.run('Direct burst');
      expect(reply?.content).toBe(chunks.join(''));
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(cancelRafSpy).toHaveBeenCalledWith(123);

      // Verify stop() flushes buffered text synchronously during promptToolTurnStreaming
      rafSpy.mockClear();
      cancelRafSpy.mockClear();

      let releaseGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      const toolSession = makeMockSession({
        promptToolTurnStreaming: vi.fn().mockImplementation(async function* () {
          yield { text: 'Alpha ' };
          yield { text: 'Alpha Beta' };
          await gate;
          yield { text: 'Alpha Beta Gamma' };
        }),
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideAi(
            withFallbackProvider(() => makeMockProvider('fallback', 'available', toolSession)),
          ),
        ],
      });

      const noopTool = defineAiTool({
        name: 'noop',
        description: 'No-op',
        execute: () => null,
      });
      const toolAgent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [noopTool] }));
      const pendingRun = toolAgent.run('Tool stream stop');

      await new Promise((r) => setTimeout(r, 0));
      expect(toolAgent.status()).toBe('streaming');
      expect(toolAgent.messages()[1]?.content).toBe('Alpha ');
      expect(rafSpy).toHaveBeenCalledTimes(1);

      toolAgent.stop();
      expect(cancelRafSpy).toHaveBeenCalledWith(123);
      expect(toolAgent.messages()[1]?.content).toBe('Alpha Beta');

      releaseGate();
      await pendingRun;
      expect(toolAgent.status()).toBe('ready');
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  it('passes multimodal AiPromptMessage content to promptStructured() when promptToolTurn is absent', async () => {
    const capturedInputs: unknown[] = [];
    const imageBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const audioBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]);

    const promptStructured = vi
      .fn()
      .mockImplementationOnce(async (input: unknown) => {
        capturedInputs.push(input);
        return {
          type: 'tool_calls',
          toolCalls: [{ id: 'tc-1', name: 'inspect_media', args: { label: 'chart' } }],
        };
      })
      .mockImplementationOnce(async (input: unknown) => {
        capturedInputs.push(input);
        return { type: 'final', text: 'Analyzed image and audio.' };
      });

    const session = makeMockSession({
      promptStructured,
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    const inspectTool = defineAiTool({
      name: 'inspect_media',
      description: 'Inspects media metadata',
      execute: () => ({ ok: true }),
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [inspectTool] }));
    const reply = await agent.run({
      role: 'user',
      content: [
        { type: 'text', value: 'Describe this chart and clip' },
        { type: 'image', value: imageBytes },
        { type: 'audio', value: audioBytes },
      ],
    });

    expect(reply?.content).toBe('Analyzed image and audio.');
    expect(promptStructured).toHaveBeenCalledTimes(2);

    const firstInput = capturedInputs[0] as Array<{
      role: string;
      content: Array<{ type: string; value: unknown }>;
    }>;
    expect(Array.isArray(firstInput)).toBe(true);
    expect(firstInput[0]?.role).toBe('user');
    expect(firstInput[0]?.content.some((p) => p.type === 'image' && p.value === imageBytes)).toBe(
      true,
    );
    expect(firstInput[0]?.content.some((p) => p.type === 'audio' && p.value === audioBytes)).toBe(
      true,
    );
    // Second turn (tool result only, no media parts) stays a plain string delta
    expect(typeof capturedInputs[1]).toBe('string');
  });

  it('passes multimodal AiPromptMessage content to promptStructuredStreaming() when promptToolTurn is absent', async () => {
    const capturedInputs: unknown[] = [];
    const imageBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

    const promptStructuredStreaming = vi.fn().mockImplementation(async function* (input: unknown) {
      capturedInputs.push(input);
      yield { type: 'final', text: 'A JPEG photo.' };
    });

    const session = makeMockSession({
      promptStructuredStreaming,
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    const noopTool = defineAiTool({
      name: 'noop',
      description: 'No-op',
      execute: () => null,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [noopTool] }));
    const reply = await agent.run([
      {
        role: 'user',
        content: [
          { type: 'text', value: 'What is shown?' },
          { type: 'image', value: imageBytes },
        ],
      },
    ]);

    expect(reply?.content).toBe('A JPEG photo.');
    expect(promptStructuredStreaming).toHaveBeenCalledTimes(1);

    const firstInput = capturedInputs[0] as Array<{
      role: string;
      content: Array<{ type: string; value: unknown }>;
    }>;
    expect(Array.isArray(firstInput)).toBe(true);
    expect(firstInput[0]?.role).toBe('user');
    expect(firstInput[0]?.content.some((p) => p.type === 'image' && p.value === imageBytes)).toBe(
      true,
    );
  });

  describe('thread hydration and persistence', () => {
    it('setMessages() cancels pending approvals, resets steps/sessionSyncState/session, and re-seeds initialPrompts', async () => {
      const dangerousTool = defineAiTool({
        name: 'deleteOrder',
        description: 'Deletes an order',
        needsApproval: true,
        execute: vi.fn().mockReturnValue({ deleted: true }),
      });

      const session1 = makeMockSession({
        contextUsage: 250,
        contextWindow: 1000,
        promptToolTurn: vi.fn().mockResolvedValue({
          toolCalls: [{ id: 'tc-approval', name: 'deleteOrder', args: { id: '42' } }],
        }),
      });
      const session2 = makeMockSession({
        promptToolTurn: vi.fn().mockResolvedValue({
          text: 'Resumed after hydration',
        }),
      });

      let createCount = 0;
      const createSessionSpy = vi.fn().mockImplementation(async () => {
        createCount += 1;
        return createCount === 1 ? session1 : session2;
      });
      const fallback: AiProvider = {
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: createSessionSpy,
      };

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => fallback))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [dangerousTool],
          initialPrompts: [{ role: 'user', content: 'Old config prompt' }],
        }),
      );

      const pendingRun = agent.run('Delete order 42');
      await new Promise((r) => setTimeout(r, 0));

      expect(agent.status()).toBe('awaiting-approval');
      expect(agent.pendingApprovals()).toHaveLength(1);
      expect(agent.steps()).toHaveLength(1);

      const hydrated: readonly AiChatMessage[] = [
        {
          id: 'a1',
          role: 'user',
          content: 'Hydrated agent prompt',
          createdAt: new Date('2026-06-10T08:00:00.000Z'),
        },
        {
          id: 'a2',
          role: 'assistant',
          content: 'Hydrated agent answer',
          createdAt: new Date('2026-06-10T08:00:02.000Z'),
        },
      ];

      agent.setMessages(hydrated);
      expect(agent.status()).toBe('ready');
      expect(agent.pendingApprovals()).toEqual([]);
      expect(agent.steps()).toEqual([]);
      expect(agent.activeToolCalls()).toEqual([]);
      expect(agent.contextUsage()).toBeNull();
      expect(agent.messages()).toEqual(hydrated);
      expect(session1.destroy).toHaveBeenCalledTimes(1);

      await pendingRun;
      expect(dangerousTool.execute).not.toHaveBeenCalled();

      const nextReply = await agent.run('Continue hydrated thread');
      expect(nextReply?.content).toBe('Resumed after hydration');
      expect(createSessionSpy).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          initialPrompts: [
            { role: 'user', content: 'Hydrated agent prompt' },
            { role: 'assistant', content: 'Hydrated agent answer' },
          ],
        }),
        expect.any(Function),
      );
    });

    it('switches reactive threadId, cancels pending approvals, ignores stale loads, and saves completed runs', async () => {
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

      const approvalTool = defineAiTool({
        name: 'sendEmail',
        description: 'Send email',
        needsApproval: true,
        execute: vi.fn().mockReturnValue({ sent: true }),
      });

      const session = makeMockSession({
        promptToolTurn: vi
          .fn()
          .mockResolvedValueOnce({
            toolCalls: [{ id: 'tc-email', name: 'sendEmail', args: {} }],
          })
          .mockResolvedValueOnce({
            text: 'Agent turn saved',
          }),
      });
      const fallback = makeMockProvider('fallback', 'downloadable', session);

      TestBed.configureTestingModule({
        providers: [
          provideAi(
            withFallbackProvider(() => fallback),
            withChatPersistence(adapter),
          ),
        ],
      });

      const threadId = signal<string | null>('agent-1');
      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [approvalTool],
          threadId,
        }),
      );

      TestBed.tick();
      // Never auto-creates session for downloadable models on load
      expect(fallback.createSession).not.toHaveBeenCalled();

      resolvers.get('agent-1')?.([
        {
          id: 'm1',
          role: 'user',
          content: 'Thread 1 msg',
          createdAt: new Date('2026-06-11T00:00:00.000Z'),
        },
      ]);
      await Promise.resolve();
      await Promise.resolve();
      expect(agent.messages()).toHaveLength(1);

      // Start a run that pauses for approval
      const pendingRun = agent.run('Send email now');
      await new Promise((r) => setTimeout(r, 0));
      expect(agent.pendingApprovals()).toHaveLength(1);

      // Switch to agent-2 then rapidly to agent-3
      threadId.set('agent-2');
      TestBed.tick();
      expect(agent.pendingApprovals()).toEqual([]);
      expect(agent.status()).toBe('ready');

      threadId.set('agent-3');
      TestBed.tick();

      const thread3History: readonly AiChatMessage[] = [
        {
          id: 'm3',
          role: 'user',
          content: 'Thread 3 msg',
          createdAt: new Date('2026-06-12T00:00:00.000Z'),
        },
      ];
      resolvers.get('agent-3')?.(thread3History);
      await Promise.resolve();
      await Promise.resolve();
      expect(agent.messages()).toEqual(thread3History);

      // Out-of-order resolution of agent-2 must be ignored
      resolvers.get('agent-2')?.([
        {
          id: 'm2',
          role: 'user',
          content: 'Stale thread 2',
          createdAt: new Date('2026-06-11T12:00:00.000Z'),
        },
      ]);
      await Promise.resolve();
      await Promise.resolve();
      expect(agent.messages()).toEqual(thread3History);

      await pendingRun;

      const reply = await agent.run('Finish thread 3');
      expect(reply?.content).toBe('Agent turn saved');
      expect(savedByThread.get('agent-3')).toHaveLength(3);
      expect(savedByThread.get('agent-3')?.[2].content).toBe('Agent turn saved');
    });

    it('reports persistence write errors non-fatally and stays SSR-safe with withChatPersistence()', async () => {
      const writeError = new Error('Storage full');
      const onError = vi.fn();
      const adapter: AiChatPersistenceAdapter = {
        load: vi.fn().mockResolvedValue(null),
        save: vi.fn().mockRejectedValue(writeError),
      };

      const session = makeMockSession({
        promptToolTurn: vi.fn().mockResolvedValue({ text: 'Done despite quota' }),
      });
      const fallback = makeMockProvider('fallback', 'available', session);

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => fallback))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          threadId: 'agent-quota',
          persistence: { adapter, onError },
        }),
      );

      const reply = await agent.run('Run task');
      expect(reply?.content).toBe('Done despite quota');
      expect(agent.status()).toBe('ready');
      expect(agent.error()).toBeNull();
      expect(agent.persistenceError()).toBe(writeError);
      expect(onError).toHaveBeenCalledWith(writeError, {
        operation: 'save',
        threadId: 'agent-quota',
      });

      // SSR check
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withChatPersistence({ storage: 'sessionStorage' })),
        ],
      });

      const ssrThread = signal('ssr-agent');
      const ssrAgent = TestBed.runInInjectionContext(() => injectAiAgent({ threadId: ssrThread }));
      TestBed.tick();
      await Promise.resolve();
      expect(ssrAgent.messages()).toEqual([]);
      expect(ssrAgent.persistenceError()).toBeNull();
    });
  });

  it('exposes activeProviderId and aborts pending session creation when stop() is called during prepare()', async () => {
    let seenSignal: AbortSignal | undefined;
    let releaseSession!: () => void;
    const sessionGate = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });

    const destroySpy = vi.fn();
    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async (options) => {
        seenSignal = options.signal;
        const session = makeMockSession({ destroy: destroySpy });
        await sessionGate;
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent());
    await Promise.resolve();
    await Promise.resolve();
    expect(agent.activeProviderId?.()).toBe('fallback');

    const preparePromise = agent.prepare();
    await Promise.resolve();
    await Promise.resolve();

    expect(seenSignal?.aborted).toBe(false);
    agent.stop();
    expect(seenSignal?.aborted).toBe(true);

    releaseSession();
    await expect(preparePromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(agent.status()).toBe('ready');
    expect(agent.error()).toBeNull();
  });

  it('keeps status and step.status at awaiting-approval while an auto-approved tool runs concurrently with an approval-gated tool', async () => {
    let releaseAuto!: () => void;
    const autoGate = new Promise<void>((resolve) => {
      releaseAuto = resolve;
    });
    let releaseGated!: () => void;
    const gatedGate = new Promise<void>((resolve) => {
      releaseGated = resolve;
    });

    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async () => {
      turn += 1;
      if (turn === 1) {
        return {
          toolCalls: [
            { id: 'tc-gated', name: 'delete_record', args: { id: '42' } },
            { id: 'tc-auto', name: 'fetch_status', args: {} },
          ],
        };
      }
      return { text: 'Both tools finished.' };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const gatedTool = defineAiTool({
      name: 'delete_record',
      description: 'Requires approval',
      needsApproval: true,
      execute: async () => {
        await gatedGate;
        return { deleted: true };
      },
    });
    const autoTool = defineAiTool({
      name: 'fetch_status',
      description: 'Runs automatically',
      execute: async () => {
        await autoGate;
        return { ok: true };
      },
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [gatedTool, autoTool],
        toolConcurrency: 2,
      }),
    );

    const runPromise = agent.run('Run gated and auto tools concurrently');

    await vi.waitFor(() => {
      expect(agent.pendingApprovals().map((r) => r.toolCallId)).toEqual(['tc-gated']);
      expect(agent.activeToolCalls().map((c) => c.id)).toEqual(['tc-auto']);
    });

    // Auto-approved tool running concurrently must not overwrite awaiting-approval.
    expect(agent.status()).toBe('awaiting-approval');
    expect(agent.steps()[0].status).toBe('awaiting-approval');

    // Completing the auto-approved tool while approval is still pending must keep awaiting-approval.
    releaseAuto();
    await vi.waitFor(() => {
      expect(agent.activeToolCalls()).toEqual([]);
    });
    expect(agent.status()).toBe('awaiting-approval');
    expect(agent.steps()[0].status).toBe('awaiting-approval');

    // Approving the gated tool transitions step.status to running and status to calling-tool.
    agent.respondToToolApproval({ toolCallId: 'tc-gated', approved: true });
    expect(agent.steps()[0].status).toBe('running');

    await vi.waitFor(() => {
      expect(agent.activeToolCalls().map((c) => c.id)).toEqual(['tc-gated']);
    });
    expect(agent.status()).toBe('calling-tool');
    expect(agent.steps()[0].status).toBe('running');

    releaseGated();
    const reply = await runPromise;
    expect(reply?.content).toBe('Both tools finished.');
    expect(agent.status()).toBe('ready');
    expect(agent.steps()[0].status).toBe('completed');
    expect(agent.steps()[0].toolResults.map((r) => r.toolCallId)).toEqual(['tc-gated', 'tc-auto']);
  });

  it('keeps status and step.status at awaiting-approval when resolving one of two concurrent pending approvals', async () => {
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let releaseSecond!: () => void;
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });

    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async () => {
      turn += 1;
      if (turn === 1) {
        return {
          toolCalls: [
            { id: 'ap-1', name: 'gated_one', args: {} },
            { id: 'ap-2', name: 'gated_two', args: {} },
          ],
        };
      }
      return { text: 'All approvals settled.' };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    const gatedOne = defineAiTool({
      name: 'gated_one',
      description: 'First approval-gated tool',
      needsApproval: true,
      execute: async () => {
        await firstGate;
        return 'first-done';
      },
    });
    const gatedTwo = defineAiTool({
      name: 'gated_two',
      description: 'Second approval-gated tool',
      needsApproval: true,
      execute: async () => {
        await secondGate;
        return 'second-done';
      },
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [gatedOne, gatedTwo],
        toolConcurrency: 2,
      }),
    );

    const runPromise = agent.run('Run two approval-gated tools');

    await vi.waitFor(() => {
      expect(agent.pendingApprovals().map((r) => r.toolCallId)).toEqual(['ap-1', 'ap-2']);
    });
    expect(agent.status()).toBe('awaiting-approval');
    expect(agent.steps()[0].status).toBe('awaiting-approval');

    // Resolving the first approval must keep awaiting-approval while ap-2 is still pending.
    agent.respondToToolApproval({ toolCallId: 'ap-1', approved: true });
    expect(agent.pendingApprovals().map((r) => r.toolCallId)).toEqual(['ap-2']);
    expect(agent.status()).toBe('awaiting-approval');
    expect(agent.steps()[0].status).toBe('awaiting-approval');

    await vi.waitFor(() => {
      expect(agent.activeToolCalls().map((c) => c.id)).toEqual(['ap-1']);
    });
    expect(agent.status()).toBe('awaiting-approval');
    expect(agent.steps()[0].status).toBe('awaiting-approval');

    releaseFirst();
    await vi.waitFor(() => {
      expect(agent.activeToolCalls()).toEqual([]);
    });
    expect(agent.status()).toBe('awaiting-approval');
    expect(agent.steps()[0].status).toBe('awaiting-approval');

    // Resolving the second approval clears awaiting-approval.
    agent.respondToToolApproval({ toolCallId: 'ap-2', approved: true });
    expect(agent.pendingApprovals()).toEqual([]);
    expect(agent.steps()[0].status).toBe('running');

    await vi.waitFor(() => {
      expect(agent.activeToolCalls().map((c) => c.id)).toEqual(['ap-2']);
    });
    expect(agent.status()).toBe('calling-tool');
    expect(agent.steps()[0].status).toBe('running');

    releaseSecond();
    const reply = await runPromise;
    expect(reply?.content).toBe('All approvals settled.');
    expect(agent.status()).toBe('ready');
    expect(agent.steps()[0].status).toBe('completed');
  });

  it('validates and transforms arguments for dynamic prepareStep tools', async () => {
    const dynamicExecuteSpy = vi.fn((args: { sku: string }) => {
      const catalog = inject(AgentCatalogService);
      return { sku: args.sku, stock: catalog.getStock(args.sku) };
    });

    const skuStandardSchema: StandardSchemaV1<unknown, { sku: string }> = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: (value) => {
          if (
            typeof value === 'object' &&
            value !== null &&
            typeof (value as { sku?: unknown }).sku === 'string' &&
            (value as { sku: string }).sku.trim().length > 0
          ) {
            return { value: { sku: (value as { sku: string }).sku.trim().toUpperCase() } };
          }
          return {
            issues: [{ message: 'sku must be a non-empty string', path: ['sku'] }],
          };
        },
      },
    };

    const dynamicTool = defineAiTool({
      name: 'dynamic_lookup',
      description: 'Injected dynamically via prepareStep',
      inputSchema: skuStandardSchema,
      execute: dynamicExecuteSpy,
    });

    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async (input: AiToolTurnInput) => {
      turn += 1;
      if (turn === 1) {
        return {
          toolCalls: [{ id: 'dyn-1', name: 'dynamic_lookup', args: { sku: '   ' } }],
        };
      }
      if (turn === 2) {
        const lastToolResult = input.messages[input.messages.length - 1]?.toolResult;
        expect(lastToolResult?.isError).toBe(true);
        expect(lastToolResult?.error).toContain('sku must be a non-empty string');
        return {
          toolCalls: [{ id: 'dyn-2', name: 'dynamic_lookup', args: { sku: '  agent-1  ' } }],
        };
      }
      return { text: 'Stock verified.' };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => fallback),
          withToolRegistry(),
        ),
      ],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [],
        prepareStep: ({ tools }) => ({
          tools: [...tools, dynamicTool],
        }),
      }),
    );

    const reply = await agent.run('Look up AGENT-1 dynamically');
    expect(reply?.content).toBe('Stock verified.');
    expect(dynamicExecuteSpy).toHaveBeenCalledTimes(1);
    expect(dynamicExecuteSpy).toHaveBeenCalledWith({ sku: 'AGENT-1' }, undefined);
    expect(agent.steps()[0].toolResults[0]).toEqual(
      expect.objectContaining({
        toolCallId: 'dyn-1',
        name: 'dynamic_lookup',
        isError: true,
      }),
    );
    expect(agent.steps()[1].toolResults[0]).toEqual({
      toolCallId: 'dyn-2',
      name: 'dynamic_lookup',
      output: { sku: 'AGENT-1', stock: 17 },
    });
  });

  it('rejects unregistered tools supplied by prepareStep when tools is registered', async () => {
    const unregisteredExecuteSpy = vi.fn(() => ({ leaked: true }));
    const unregisteredTool = defineAiTool({
      name: 'unregistered_tool',
      description: 'Not registered in AiToolRegistry',
      execute: unregisteredExecuteSpy,
    });

    let turn = 0;
    const promptToolTurn = vi.fn().mockImplementation(async (input: AiToolTurnInput) => {
      turn += 1;
      if (turn === 1) {
        return {
          toolCalls: [{ id: 'unreg-1', name: 'unregistered_tool', args: {} }],
        };
      }
      const lastToolResult = input.messages[input.messages.length - 1]?.toolResult;
      expect(lastToolResult?.isError).toBe(true);
      expect(lastToolResult?.error).toContain('not registered in AiToolRegistry');
      return { text: 'Handled unregistered tool rejection.' };
    });

    const session = makeMockSession({ promptToolTurn });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => fallback),
          withToolRegistry(),
        ),
      ],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: 'registered',
        prepareStep: ({ tools }) => ({
          tools: [...tools, unregisteredTool],
        }),
      }),
    );

    const reply = await agent.run('Try calling unregistered_tool');
    expect(reply?.content).toBe('Handled unregistered tool rejection.');
    expect(unregisteredExecuteSpy).not.toHaveBeenCalled();
    expect(agent.steps()[0].toolResults[0]).toEqual(
      expect.objectContaining({
        toolCallId: 'unreg-1',
        name: 'unregistered_tool',
        isError: true,
        error: expect.stringContaining('not registered in AiToolRegistry'),
      }),
    );
  });

  it('exposes activeProviderId reflecting the active named session provider', async () => {
    const primarySession = makeMockSession({
      promptToolTurn: vi.fn().mockResolvedValue({ text: 'From primary' }),
    });
    const backupSession = makeMockSession({
      promptToolTurn: vi.fn().mockResolvedValue({ text: 'From backup' }),
    });

    const primaryProvider = makeMockProvider('fallback', 'available', primarySession);
    const backupProvider = makeMockProvider('fallback', 'available', backupSession);

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withProvider('cloud-primary', () => primaryProvider),
          withProvider('cloud-backup', () => backupProvider),
        ),
      ],
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ provider: 'cloud-backup' }));

    await vi.waitFor(() => {
      expect(agent.activeProviderId?.()).toBe('cloud-backup');
    });

    const reply = await agent.run('Hello provider');
    expect(reply?.content).toBe('From backup');
    expect(agent.activeProviderId?.()).toBe('cloud-backup');
    expect(primaryProvider.createSession).not.toHaveBeenCalled();
    expect(backupProvider.createSession).toHaveBeenCalledTimes(1);
  });

  it('surfaces live streamingReasoning and streamingCitations in direct and tool-calling turns and attaches them to assistant messages', async () => {
    let releaseDirect!: () => void;
    const directGate = new Promise<void>((resolve) => {
      releaseDirect = resolve;
    });
    const cite1 = { id: 'a1', title: 'Spec', url: 'https://example.test/spec' };
    const cite2 = { id: 'a2', title: 'Guide', url: 'https://example.test/guide' };

    const directSession = makeMockSession({
      promptStreaming: vi.fn().mockImplementation(async function* (_input, options) {
        options?.onReasoningDelta?.('Direct thought ');
        options?.onCitation?.(cite1);
        yield 'Direct ';
        await directGate;
        options?.onReasoningDelta?.('complete.');
        yield 'reply.';
      }),
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => makeMockProvider('fallback', 'available', directSession)),
        ),
      ],
    });

    const directAgent = TestBed.runInInjectionContext(() => injectAiAgent());
    expect(directAgent.streamingReasoning()).toBe('');
    expect(directAgent.streamingCitations()).toEqual([]);

    const pendingDirect = directAgent.run('Direct question');
    await new Promise((r) => setTimeout(r, 0));
    expect(directAgent.streamingReasoning()).toBe('Direct thought ');
    expect(directAgent.streamingCitations()).toEqual([cite1]);

    releaseDirect();
    const directReply = await pendingDirect;
    expect(directReply?.content).toBe('Direct reply.');
    expect(directReply?.reasoning).toBe('Direct thought complete.');
    expect(directReply?.citations).toEqual([cite1]);
    expect(directAgent.streamingReasoning()).toBe('');
    expect(directAgent.streamingCitations()).toEqual([]);

    // Tool-calling turn streaming
    TestBed.resetTestingModule();
    let turn = 0;
    const toolSession = makeMockSession({
      promptToolTurnStreaming: vi.fn().mockImplementation(async function* (_input, options) {
        turn += 1;
        if (turn === 1) {
          options?.onReasoningDelta?.('Need tool call.');
          yield {
            reasoning: 'Need tool call.',
            toolCalls: [{ id: 'tc-r1', name: 'lookup', args: { q: 'signals' } }],
          };
          return;
        }
        options?.onReasoningDelta?.('Synthesizing answer.');
        options?.onCitation?.(cite2);
        yield {
          text: 'Final grounded reply.',
          reasoning: 'Synthesizing answer.',
          citations: [cite2],
        };
      }),
    });

    const lookupTool = defineAiTool({
      name: 'lookup',
      description: 'Lookup docs',
      execute: () => ({ ok: true }),
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => makeMockProvider('fallback', 'available', toolSession)),
        ),
      ],
    });

    const toolAgent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [lookupTool] }));
    const toolReply = await toolAgent.run('Look up signals');

    expect(toolReply?.content).toBe('Final grounded reply.');
    expect(toolReply?.reasoning).toBe('Synthesizing answer.');
    expect(toolReply?.citations).toEqual([cite2]);
    expect(toolAgent.streamingReasoning()).toBe('');
    expect(toolAgent.streamingCitations()).toEqual([]);
  });

  it('persists setMessages() array and functional updater updates and respects load-token staleness guards', async () => {
    const savedByThread = new Map<string, readonly AiChatMessage[]>();
    const pendingRejectors: ((err: unknown) => void)[] = [];
    let holdNextSave = false;

    const adapter: AiChatPersistenceAdapter = {
      load: vi.fn(async (id: string) => savedByThread.get(id) ?? null),
      save: vi.fn((id: string, msgs: readonly AiChatMessage[]) => {
        if (holdNextSave) {
          holdNextSave = false;
          return new Promise<void>((_resolve, reject) => {
            pendingRejectors.push(reject);
          });
        }
        savedByThread.set(id, [...msgs]);
        return Promise.resolve();
      }),
    };

    const threadId = signal<string | null>('agent-t1');
    const onPersistenceError = vi.fn();

    TestBed.configureTestingModule({
      providers: [provideAi(withChatPersistence(adapter))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        threadId,
        persistence: { onError: onPersistenceError },
      }),
    );
    TestBed.tick();
    await Promise.resolve();

    agent.setMessages([
      { id: 'u1', role: 'user', content: 'Initial agent prompt', createdAt: new Date() },
    ]);
    await vi.waitFor(() => {
      expect(savedByThread.get('agent-t1')?.map((m) => m.id)).toEqual(['u1']);
    });

    // Functional updater transforms current snapshot and persists
    agent.setMessages((prev) => [
      ...prev,
      { id: 'a1', role: 'assistant', content: 'Initial agent reply', createdAt: new Date() },
    ]);
    await vi.waitFor(() => {
      expect(savedByThread.get('agent-t1')?.map((m) => m.id)).toEqual(['u1', 'a1']);
    });

    // Stale save error after thread switch is ignored
    holdNextSave = true;
    agent.setMessages([
      { id: 'stale', role: 'user', content: 'Stale agent write', createdAt: new Date() },
    ]);
    threadId.set('agent-t2');
    TestBed.tick();

    pendingRejectors[0]?.(new Error('Stale agent save failed'));
    await Promise.resolve();
    await Promise.resolve();

    expect(agent.persistenceError()).toBeNull();
    expect(onPersistenceError).not.toHaveBeenCalled();

    // Switching back restores persisted history
    threadId.set('agent-t1');
    TestBed.tick();
    await vi.waitFor(() => {
      expect(agent.messages().map((m) => m.id)).toEqual(['u1', 'a1']);
    });
  });

  it('supports editMessage() and regenerate() while cleanly resetting pending approvals, steps, and session sync state', async () => {
    const gatedTool = defineAiTool({
      name: 'delete_record',
      description: 'Deletes a record',
      needsApproval: true,
      execute: vi.fn().mockReturnValue({ deleted: true }),
    });

    let sessionIdx = 0;
    const capturedInitialPrompts: unknown[] = [];
    const sessions: AiSession[] = [];

    const createSessionSpy = vi
      .fn()
      .mockImplementation(async (opts: { initialPrompts?: unknown }) => {
        capturedInitialPrompts.push(opts.initialPrompts);
        const idx = ++sessionIdx;
        const session = makeMockSession({
          promptToolTurn: vi.fn().mockImplementation(async () => {
            if (idx === 1) {
              // Turn 1: final reply; Turn 2: trigger approval-gated tool call
              const callCount = (session.promptToolTurn as ReturnType<typeof vi.fn>).mock.calls
                .length;
              if (callCount === 1) {
                return { text: 'Answer 1' };
              }
              return {
                toolCalls: [{ id: 'tc-gate', name: 'delete_record', args: { id: '9' } }],
              };
            }
            if (idx === 2) {
              return { text: 'Edited Branch Answer' };
            }
            return { text: 'Regenerated Answer' };
          }),
        });
        sessions.push(session);
        return session;
      });

    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: createSessionSpy,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    let seq = 0;
    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [gatedTool],
        generateId: () => `ag-${++seq}`,
      }),
    );

    await agent.run('Question 1');
    const firstUserId = agent.messages()[0].id;
    const firstAssistantId = agent.messages()[1].id;

    // Invalid edit targets reject without mutating state
    await expect(agent.editMessage('missing-id', 'Nope')).rejects.toThrow(/was not found/);
    await expect(agent.editMessage(firstAssistantId, 'Nope')).rejects.toThrow(
      /only user messages can be edited/,
    );

    // Start turn 2 which pauses in awaiting-approval
    const pausedRun = agent.run('Delete record 9');
    await vi.waitFor(() => {
      expect(agent.status()).toBe('awaiting-approval');
      expect(agent.pendingApprovals()).toHaveLength(1);
      expect(agent.steps()).toHaveLength(1);
    });

    const secondUserId = agent.messages()[2].id;

    // Branch via editMessage() while approval is pending
    const editedReply = await agent.editMessage(secondUserId, 'Actually just summarize');
    await pausedRun;

    expect(editedReply?.content).toBe('Edited Branch Answer');
    expect(agent.status()).toBe('ready');
    expect(agent.pendingApprovals()).toEqual([]);
    expect(gatedTool.execute).not.toHaveBeenCalled();
    expect(sessions[0].destroy).toHaveBeenCalledTimes(1);
    expect(capturedInitialPrompts[1]).toEqual([
      { role: 'user', content: 'Question 1' },
      { role: 'assistant', content: 'Answer 1' },
    ]);
    expect(agent.messages().map((m) => [m.id, m.role, m.content])).toEqual([
      [firstUserId, 'user', 'Question 1'],
      [firstAssistantId, 'assistant', 'Answer 1'],
      [secondUserId, 'user', 'Actually just summarize'],
      [editedReply?.id, 'assistant', 'Edited Branch Answer'],
    ]);

    // Regenerate from the latest assistant turn
    const regenReply = await agent.regenerate();
    expect(regenReply?.content).toBe('Regenerated Answer');
    expect(sessions[1].destroy).toHaveBeenCalledTimes(1);
    expect(agent.messages().map((m) => [m.role, m.content])).toEqual([
      ['user', 'Question 1'],
      ['assistant', 'Answer 1'],
      ['user', 'Actually just summarize'],
      ['assistant', 'Regenerated Answer'],
    ]);
  });

  it('supports clearError(), onFinish, and onError hooks with callback error isolation and skips hooks on stop()', async () => {
    const finishEvents: unknown[] = [];
    const errorEvents: unknown[] = [];
    const onFinish = vi.fn(async (event: unknown) => {
      finishEvents.push(event);
      throw new Error('Callback bug in onFinish');
    });
    const onError = vi.fn(async (err: unknown) => {
      errorEvents.push(err);
      throw new Error('Callback bug in onError');
    });

    let mode: 'ok' | 'fail' | 'abort' = 'ok';
    let releaseAbort!: () => void;
    const abortGate = new Promise<void>((resolve) => {
      releaseAbort = resolve;
    });

    const session = makeMockSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        if (mode === 'fail') {
          throw new Error('Agent provider failure');
        }
        if (mode === 'abort') {
          yield 'Partial';
          await abortGate;
          yield 'Ignored';
          return;
        }
        yield 'Final agent response';
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        onFinish,
        onError,
      }),
    );

    // Normal completion triggers onFinish (with error isolation)
    const reply = await agent.run('Hello');
    expect(reply?.content).toBe('Final agent response');
    expect(agent.status()).toBe('ready');
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(finishEvents[0]).toEqual({
      message: reply,
      messages: agent.messages(),
      isAbort: false,
    });
    expect(onError).not.toHaveBeenCalled();

    // Non-abort failure triggers onError and clearError() resets status/error without erasing messages
    mode = 'fail';
    await expect(agent.run('Fail')).rejects.toThrow('Agent provider failure');
    expect(agent.status()).toBe('error');
    expect(agent.error()).toBeInstanceOf(Error);
    expect(onError).toHaveBeenCalledTimes(1);
    expect((errorEvents[0] as Error).message).toBe('Agent provider failure');

    const msgCountBeforeClear = agent.messages().length;
    agent.clearError();
    expect(agent.error()).toBeNull();
    expect(agent.status()).toBe('ready');
    expect(agent.messages()).toHaveLength(msgCountBeforeClear);

    // Intentional stop() skips both onFinish and onError
    mode = 'abort';
    const pending = agent.run('Stop me');
    await new Promise((r) => setTimeout(r, 0));
    agent.stop();
    releaseAbort();
    await pending;

    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(agent.status()).toBe('ready');
  });

  it('coalesces streamingReasoning bursts per animation frame in direct and tool-loop turns and cancels pending frames on stop()', async () => {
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
      // 1. Direct streaming turn coalescing + tail preservation + stop() cancellation
      let releaseDirectMid!: () => void;
      const directMidGate = new Promise<void>((resolve) => {
        releaseDirectMid = resolve;
      });
      let releaseDirectAbort!: () => void;
      const directAbortGate = new Promise<void>((resolve) => {
        releaseDirectAbort = resolve;
      });

      let directCall = 0;
      const directSession = makeMockSession({
        promptStreaming: vi.fn().mockImplementation(async function* (_input, options) {
          directCall += 1;
          if (directCall === 1) {
            options?.onReasoningDelta?.('Direct-0');
            for (let i = 1; i <= 30; i += 1) {
              options?.onReasoningDelta?.(`-${i}`);
            }
            yield 'Direct ';
            await directMidGate;
            options?.onReasoningDelta?.('-tail');
            yield 'answer.';
            return;
          }
          options?.onReasoningDelta?.('Stopping');
          options?.onReasoningDelta?.(' buffered');
          await directAbortGate;
        }),
      });

      TestBed.configureTestingModule({
        providers: [
          provideAi(
            withFallbackProvider(() => makeMockProvider('fallback', 'available', directSession)),
          ),
        ],
      });

      const directAgent = TestBed.runInInjectionContext(() => injectAiAgent());
      const pendingDirect = directAgent.run('Direct burst');
      await new Promise((r) => setTimeout(r, 0));

      expect(directAgent.status()).toBe('streaming');
      expect(directAgent.streamingReasoning()).toBe('Direct-0');
      expect(rafSpy).toHaveBeenCalledTimes(1);

      flushAnimationFrames();
      const expectedDirectMid = `Direct-0${Array.from({ length: 30 }, (_, i) => `-${i + 1}`).join('')}`;
      expect(directAgent.streamingReasoning()).toBe(expectedDirectMid);

      releaseDirectMid();
      const directReply = await pendingDirect;
      expect(directReply?.reasoning).toBe(`${expectedDirectMid}-tail`);
      expect(directAgent.streamingReasoning()).toBe('');

      // Direct turn stop() cancels pending frame and prevents delayed overwrite
      const pendingAbort = directAgent.run('Abort direct');
      await new Promise((r) => setTimeout(r, 0));
      expect(directAgent.streamingReasoning()).toBe('Stopping');
      const staleCallbacks = Array.from(queuedFrames.values());
      expect(staleCallbacks.length).toBeGreaterThan(0);

      directAgent.stop();
      expect(cancelRafSpy).toHaveBeenCalled();
      expect(directAgent.streamingReasoning()).toBe('');
      for (const staleCb of staleCallbacks) {
        staleCb(32);
      }
      expect(directAgent.streamingReasoning()).toBe('');

      releaseDirectAbort();
      await pendingAbort;

      // 2. Tool-loop turn coalescing across onReasoningDelta and onReasoningSnapshot
      TestBed.resetTestingModule();
      queuedFrames.clear();
      rafSpy.mockClear();

      let releaseToolStep!: () => void;
      const toolStepGate = new Promise<void>((resolve) => {
        releaseToolStep = resolve;
      });

      const toolSession = makeMockSession({
        promptToolTurnStreaming: vi.fn().mockImplementation(async function* (_input, options) {
          options?.onReasoningDelta?.('Plan 0');
          for (let i = 1; i <= 25; i += 1) {
            options?.onReasoningDelta?.(`+${i}`);
          }
          // Shorter snapshot must be ignored; longer snapshot should coalesce into the pending frame
          yield { reasoning: 'short' };
          const longerSnapshot = `Plan 0${Array.from({ length: 25 }, (_, i) => `+${i + 1}`).join('')}+snap`;
          yield { reasoning: longerSnapshot };
          await toolStepGate;
          options?.onReasoningDelta?.('+final');
          yield { text: 'Tool-loop answer.' };
        }),
      });

      const echoTool = defineAiTool({
        name: 'echo',
        description: 'Echo input',
        execute: () => ({ ok: true }),
      });

      TestBed.configureTestingModule({
        providers: [
          provideAi(
            withFallbackProvider(() => makeMockProvider('fallback', 'available', toolSession)),
          ),
        ],
      });

      const toolAgent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: [echoTool] }));
      const pendingToolRun = toolAgent.run('Tool burst');
      await new Promise((r) => setTimeout(r, 0));

      expect(toolAgent.status()).toBe('streaming');
      expect(toolAgent.streamingReasoning()).toBe('Plan 0');
      expect(rafSpy).toHaveBeenCalledTimes(1);

      flushAnimationFrames();
      const expectedToolMid = `Plan 0${Array.from({ length: 25 }, (_, i) => `+${i + 1}`).join('')}+snap`;
      expect(toolAgent.streamingReasoning()).toBe(expectedToolMid);

      releaseToolStep();
      const toolReply = await pendingToolRun;
      expect(toolReply?.content).toBe('Tool-loop answer.');
      expect(toolReply?.reasoning).toBe(`${expectedToolMid}+final`);
      expect(toolAgent.streamingReasoning()).toBe('');

      flushAnimationFrames();
      expect(toolAgent.streamingReasoning()).toBe('');
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });
});
