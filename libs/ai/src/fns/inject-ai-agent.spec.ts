import { Component, Injectable, Injector, PLATFORM_ID, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type {
  AiAgentStatus,
  AiAgentToolCallEvent,
  AiChatMessage,
  AiProvider,
  AiSession,
  AiToolCall,
  AiToolTurnInput,
} from '../models/ai.types';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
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
});
