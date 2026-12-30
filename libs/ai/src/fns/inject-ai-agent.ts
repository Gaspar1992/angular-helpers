import {
  Injector,
  assertInInjectionContext,
  computed,
  inject,
  runInInjectionContext,
  signal,
} from '@angular/core';
import type {
  AiAgentHandle,
  AiAgentOptions,
  AiAgentStatus,
  AiAgentStep,
  AiAgentStepStatus,
  AiAgentTurnResult,
  AiChatMessage,
  AiPromptInput,
  AiPromptMessage,
  AiSession,
  AiToolCall,
  AiToolResult,
  AnyAiToolDescriptor,
} from '../models/ai.types';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { createAiSessionController } from '../utils/ai-session-controller';
import { extractPromptContentParts, promptInputToText } from '../utils/prompt-input';

const DEFAULT_MAX_STEPS = 5;
const DEFAULT_TOOL_CONCURRENCY = 1;

function resolveToolConcurrency(value: number | undefined): number {
  if (value === Infinity) {
    return Infinity;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  return DEFAULT_TOOL_CONCURRENCY;
}

const AGENT_TURN_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['tool_call', 'final'] },
    toolCalls: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          args: { type: 'object' },
        },
        required: ['name'],
      },
    },
    text: { type: 'string' },
  },
  required: ['type'],
} as const;

interface StructuredAgentTurnResponse {
  readonly type?: string;
  readonly toolCalls?: readonly {
    readonly id?: unknown;
    readonly name?: unknown;
    readonly args?: unknown;
  }[];
  readonly text?: unknown;
}

let fallbackAgentIdCounter = 0;

function defaultGenerateId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  fallbackAgentIdCounter += 1;
  return `ai-agent-${fallbackAgentIdCounter}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function serializeValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value === undefined) {
    return 'null';
  }
  try {
    return JSON.stringify(value) ?? 'null';
  } catch {
    return String(value);
  }
}

function serializeToolResult(result: AiToolResult): string {
  if (result.isError) {
    return serializeValue({ error: result.error ?? 'Unknown tool error' });
  }
  return serializeValue(result.output);
}

function toPromptMessages(chatMessages: readonly AiChatMessage[]): readonly AiPromptMessage[] {
  return chatMessages.map((msg) => ({
    role: msg.role === 'tool' ? 'user' : msg.role,
    content: msg.content,
  }));
}

function formatStructuredTurnPrompt(
  messages: readonly AiChatMessage[],
  tools: readonly AnyAiToolDescriptor[],
): string {
  const toolCatalog = tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
  }));

  const transcript = messages.map((msg) => {
    if (msg.role === 'tool' && msg.toolResult) {
      return `TOOL_RESULT(${msg.toolResult.name}, id=${msg.toolResult.toolCallId}): ${msg.content}`;
    }
    if (msg.toolCalls && msg.toolCalls.length > 0) {
      const callsText = msg.toolCalls
        .map((call) => `${call.name}(${serializeValue(call.args)})`)
        .join(', ');
      return msg.content
        ? `ASSISTANT: ${msg.content}\nTOOL_CALLS: ${callsText}`
        : `ASSISTANT_TOOL_CALLS: ${callsText}`;
    }
    return `${msg.role.toUpperCase()}: ${msg.content}`;
  });

  return [
    'You are a tool-using assistant. Decide whether to call one or more available tools or provide a final answer.',
    `Available tools: ${serializeValue(toolCatalog)}`,
    'Conversation:',
    ...transcript,
    'Respond with JSON matching the schema: either {"type":"tool_call","toolCalls":[{"name":"...","args":{}}]} or {"type":"final","text":"..."}.',
  ].join('\n');
}

function normalizeToolCalls(
  rawCalls: readonly { readonly id?: unknown; readonly name?: unknown; readonly args?: unknown }[],
  generateId: () => string,
): readonly AiToolCall[] {
  const normalized: AiToolCall[] = [];
  for (const call of rawCalls) {
    if (typeof call.name !== 'string' || call.name.length === 0) {
      continue;
    }
    normalized.push({
      id: typeof call.id === 'string' && call.id.length > 0 ? call.id : generateId(),
      name: call.name,
      args: isPlainRecord(call.args) ? call.args : {},
    });
  }
  return normalized;
}

function normalizeStructuredTurnResponse(
  response: StructuredAgentTurnResponse | null | undefined,
  generateId: () => string,
): AiAgentTurnResult {
  if (!response || typeof response !== 'object') {
    return { text: '' };
  }

  const text = typeof response.text === 'string' ? response.text : undefined;
  const rawCalls = Array.isArray(response.toolCalls) ? response.toolCalls : [];

  if (response.type !== 'final' && rawCalls.length > 0) {
    const toolCalls = normalizeToolCalls(rawCalls, generateId);
    if (toolCalls.length > 0) {
      return {
        ...(text !== undefined ? { text } : {}),
        toolCalls,
      };
    }
  }

  return { text: text ?? '' };
}

/**
 * Signal-first multi-step tool-calling agent primitive backed by either the browser's
 * built-in Prompt API or a configured fallback provider.
 *
 * Orchestrates tool calls through `AiToolRegistry.execute()` (or an explicit tool list)
 * inside the captured Angular DI injector, records chronological `messages()` and `steps()`,
 * and enforces configurable `maxSteps`, per-tool error capture, and `AbortController` cleanup.
 *
 * Sessions are never auto-created in the constructor or an `effect()` so Chrome's
 * user-gesture requirement for `'downloadable'` models is always respected.
 */
export function injectAiAgent(options: AiAgentOptions = {}): AiAgentHandle {
  assertInInjectionContext(injectAiAgent);

  const injector = inject(Injector);
  const toolRegistry = inject(AiToolRegistry, { optional: true });
  const generateId = options.generateId ?? defaultGenerateId;
  const maxSteps =
    typeof options.maxSteps === 'number' &&
    Number.isFinite(options.maxSteps) &&
    options.maxSteps >= 1
      ? Math.floor(options.maxSteps)
      : DEFAULT_MAX_STEPS;
  const toolConcurrency = resolveToolConcurrency(options.toolConcurrency);

  const messages = signal<readonly AiChatMessage[]>(
    options.initialMessages ? [...options.initialMessages] : [],
  );
  const steps = signal<readonly AiAgentStep[]>([]);
  const status = signal<AiAgentStatus>('ready');
  const activeToolCalls = signal<readonly AiToolCall[]>([]);
  const activeToolCall = computed<AiToolCall | null>(() => activeToolCalls()[0] ?? null);
  const error = signal<unknown>(null);
  const contextUsage = signal<number | null>(null);
  const contextWindow = signal<number | null>(null);
  const contextUtilization = computed<number | null>(() => {
    const usage = contextUsage();
    const windowSize = contextWindow();
    if (usage === null || windowSize === null || windowSize <= 0) {
      return null;
    }
    return Math.min(1, Math.max(0, usage / windowSize));
  });

  function syncContextMetrics(session: AiSession | null): void {
    if (!session) {
      contextUsage.set(null);
      contextWindow.set(null);
      return;
    }
    contextUsage.set(typeof session.contextUsage === 'number' ? session.contextUsage : null);
    contextWindow.set(typeof session.contextWindow === 'number' ? session.contextWindow : null);
  }

  let activeAbortController: AbortController | null = null;
  let hasCleared = false;

  function resolveInitialPrompts(
    priorMessages: readonly AiChatMessage[],
  ): readonly AiPromptMessage[] | undefined {
    if (priorMessages.length > 0) {
      return toPromptMessages(priorMessages);
    }
    return hasCleared ? [] : undefined;
  }

  function resolveAvailableTools(): readonly AnyAiToolDescriptor[] {
    if (options.tools === 'registered') {
      return toolRegistry ? toolRegistry.tools() : [];
    }
    return options.tools ? [...options.tools] : [];
  }

  async function executeToolCall(
    toolCall: AiToolCall,
    availableTools: readonly AnyAiToolDescriptor[],
  ): Promise<AiToolResult> {
    try {
      let output: unknown;
      if (options.tools === 'registered') {
        if (!toolRegistry) {
          throw new Error(
            `AiToolRegistry is not provided; cannot execute tool "${toolCall.name}".`,
          );
        }
        output = await runInInjectionContext(injector, () =>
          toolRegistry.execute(toolCall.name, toolCall.args),
        );
      } else {
        const descriptor = availableTools.find((tool) => tool.name === toolCall.name);
        if (!descriptor) {
          throw new Error(`Unknown tool "${toolCall.name}".`);
        }
        output = await runInInjectionContext(injector, () =>
          descriptor.execute(toolCall.args as never),
        );
      }

      return {
        toolCallId: toolCall.id,
        name: toolCall.name,
        output,
      };
    } catch (err) {
      return {
        toolCallId: toolCall.id,
        name: toolCall.name,
        error: err instanceof Error ? err.message : String(err),
        isError: true,
      };
    }
  }

  function updateStep(index: number, updater: (step: AiAgentStep) => AiAgentStep): void {
    steps.update((current) => current.map((step) => (step.index === index ? updater(step) : step)));
  }

  function markRunningStep(targetStatus: AiAgentStepStatus): void {
    steps.update((current) => {
      const last = current[current.length - 1];
      if (!last || last.status !== 'running') {
        return current;
      }
      return [...current.slice(0, -1), { ...last, status: targetStatus, finishedAt: new Date() }];
    });
  }

  function stop(): void {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    activeToolCalls.set([]);
    markRunningStep('aborted');
    const currentStatus = status();
    if (
      currentStatus === 'submitted' ||
      currentStatus === 'calling-tool' ||
      currentStatus === 'streaming'
    ) {
      status.set('ready');
    }
  }

  const controller = createAiSessionController('injectAiAgent', options, stop);

  function destroy(): void {
    syncContextMetrics(null);
    controller.destroy();
  }

  function clear(): void {
    stop();
    hasCleared = true;
    messages.set([]);
    steps.set([]);
    activeToolCalls.set([]);
    error.set(null);
    status.set('ready');
    syncContextMetrics(null);
    controller.resetSession();
  }

  async function prepare(): Promise<void> {
    error.set(null);
    try {
      const session = await controller.ensureSession(resolveInitialPrompts(messages()));
      syncContextMetrics(session);
    } catch (err) {
      error.set(err);
      status.set('error');
      throw err;
    }
  }

  async function runStreamingDirect(
    session: AiSession,
    input: AiPromptInput,
    stepIndex: number,
    abortController: AbortController,
  ): Promise<AiChatMessage | null> {
    const assistantId = generateId();
    let accumulated = '';
    let assistantMessage: AiChatMessage | null = null;

    for await (const chunk of session.promptStreaming(input, {
      signal: abortController.signal,
    })) {
      if (abortController.signal.aborted) {
        return assistantMessage;
      }
      accumulated += chunk;
      if (!assistantMessage) {
        status.set('streaming');
        assistantMessage = {
          id: assistantId,
          role: 'assistant',
          content: accumulated,
          createdAt: new Date(),
        };
        messages.update((current) => [...current, assistantMessage as AiChatMessage]);
      } else {
        const updated: AiChatMessage = {
          ...assistantMessage,
          content: accumulated,
        };
        assistantMessage = updated;
        messages.update((current) =>
          current.map((msg) => (msg.id === assistantId ? updated : msg)),
        );
      }
      syncContextMetrics(session);
    }

    if (abortController.signal.aborted) {
      return assistantMessage;
    }

    if (!assistantMessage) {
      assistantMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt: new Date(),
      };
      messages.update((current) => [...current, assistantMessage as AiChatMessage]);
    }

    updateStep(stepIndex, (step) => ({
      ...step,
      status: 'completed',
      assistantText: accumulated,
      finishedAt: new Date(),
    }));
    syncContextMetrics(session);
    status.set('ready');
    return assistantMessage;
  }

  async function executeModelTurn(
    session: AiSession,
    availableTools: readonly AnyAiToolDescriptor[],
    signal: AbortSignal,
  ): Promise<AiAgentTurnResult> {
    if (typeof session.promptToolTurn === 'function') {
      const result = await session.promptToolTurn(
        { messages: messages(), tools: availableTools },
        { signal },
      );
      const rawCalls = result.toolCalls ?? [];
      const normalizedCalls = rawCalls.length > 0 ? normalizeToolCalls(rawCalls, generateId) : [];
      return {
        ...(result.text !== undefined ? { text: result.text } : {}),
        ...(normalizedCalls.length > 0 ? { toolCalls: normalizedCalls } : {}),
      };
    }

    const structuredPrompt = formatStructuredTurnPrompt(messages(), availableTools);
    const structuredResponse = await session.promptStructured<StructuredAgentTurnResponse>(
      structuredPrompt,
      AGENT_TURN_RESPONSE_SCHEMA,
      { signal },
    );
    return normalizeStructuredTurnResponse(structuredResponse, generateId);
  }

  async function executeToolBatch(
    toolCalls: readonly AiToolCall[],
    currentTools: readonly AnyAiToolDescriptor[],
    stepIndex: number,
    abortController: AbortController,
  ): Promise<boolean> {
    const stepResults: AiToolResult[] = [];
    const completedResults = Array.from<AiToolResult | undefined>({ length: toolCalls.length });
    let nextDispatchIndex = 0;
    let nextCommitIndex = 0;
    let commitError: unknown;
    let hasCommitError = false;
    let isDraining = false;
    let drainPromise: Promise<void> = Promise.resolve();

    const triggerDrain = (): Promise<void> => {
      if (isDraining) {
        return drainPromise;
      }
      isDraining = true;
      drainPromise = (async () => {
        try {
          while (
            !abortController.signal.aborted &&
            !hasCommitError &&
            nextCommitIndex < toolCalls.length &&
            completedResults[nextCommitIndex] !== undefined
          ) {
            const currentIndex = nextCommitIndex;
            const toolCall = toolCalls[currentIndex];
            const result = completedResults[currentIndex] as AiToolResult;
            nextCommitIndex += 1;

            stepResults.push(result);
            const toolMessage: AiChatMessage = {
              id: generateId(),
              role: 'tool',
              content: serializeToolResult(result),
              toolResult: result,
              createdAt: new Date(),
            };
            messages.update((current) => [...current, toolMessage]);
            updateStep(stepIndex, (step) => ({
              ...step,
              toolResults: [...stepResults],
            }));

            if (options.onToolCall) {
              try {
                await options.onToolCall({ stepIndex, toolCall, result });
              } catch (err) {
                hasCommitError = true;
                commitError = err;
                return;
              }
            }
          }
        } finally {
          isDraining = false;
        }
      })();
      return drainPromise;
    };

    const workerCount = Math.min(toolCalls.length, toolConcurrency);

    const runWorker = async (): Promise<void> => {
      while (!abortController.signal.aborted && !hasCommitError) {
        const currentIndex = nextDispatchIndex;
        if (currentIndex >= toolCalls.length) {
          return;
        }
        nextDispatchIndex += 1;

        const toolCall = toolCalls[currentIndex];
        activeToolCalls.update((current) => [...current, toolCall]);
        status.set('calling-tool');

        const result = await executeToolCall(toolCall, currentTools);

        if (activeAbortController === abortController) {
          activeToolCalls.update((current) => current.filter((call) => call !== toolCall));
        }

        if (abortController.signal.aborted || hasCommitError) {
          return;
        }

        completedResults[currentIndex] = result;
        const pendingDrain = triggerDrain();
        if (toolConcurrency === 1) {
          await pendingDrain;
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    await triggerDrain();

    if (hasCommitError) {
      throw commitError;
    }

    if (abortController.signal.aborted) {
      if (activeAbortController === abortController) {
        activeToolCalls.set([]);
      }
      if (activeAbortController === abortController || activeAbortController === null) {
        updateStep(stepIndex, (step) => ({
          ...step,
          status: 'aborted',
          toolResults: stepResults,
          finishedAt: new Date(),
        }));
      }
      return false;
    }

    return true;
  }

  async function run(input: AiPromptInput): Promise<AiChatMessage | null> {
    if (controller.isDestroyed()) {
      const destroyedError = new Error('injectAiAgent: handle has been destroyed.');
      error.set(destroyedError);
      status.set('error');
      throw destroyedError;
    }

    const priorMessages = messages();
    const parts = extractPromptContentParts(input);
    const userMessage: AiChatMessage = {
      id: generateId(),
      role: 'user',
      content: promptInputToText(input),
      ...(parts ? { parts } : {}),
      createdAt: new Date(),
    };
    messages.update((current) => [...current, userMessage]);

    error.set(null);
    activeAbortController?.abort();
    const abortController = new AbortController();
    activeAbortController = abortController;
    activeToolCalls.set([]);
    steps.set([]);
    status.set('submitted');

    try {
      const session = await controller.ensureSession(resolveInitialPrompts(priorMessages));
      syncContextMetrics(session);
      if (abortController.signal.aborted) {
        return null;
      }

      const availableTools = resolveAvailableTools();
      if (availableTools.length === 0 && typeof session.promptToolTurn !== 'function') {
        steps.set([
          {
            index: 0,
            status: 'running',
            toolCalls: [],
            toolResults: [],
            startedAt: new Date(),
          },
        ]);
        return await runStreamingDirect(session, input, 0, abortController);
      }

      for (let stepIndex = 0; stepIndex < maxSteps; stepIndex += 1) {
        if (abortController.signal.aborted) {
          return null;
        }

        const currentTools = resolveAvailableTools();
        const stepEntry: AiAgentStep = {
          index: stepIndex,
          status: 'running',
          toolCalls: [],
          toolResults: [],
          startedAt: new Date(),
        };
        steps.update((current) => [...current, stepEntry]);
        status.set('submitted');

        const turnResult = await executeModelTurn(session, currentTools, abortController.signal);
        syncContextMetrics(session);

        if (abortController.signal.aborted) {
          updateStep(stepIndex, (step) => ({
            ...step,
            status: 'aborted',
            finishedAt: new Date(),
          }));
          return null;
        }

        const toolCalls = turnResult.toolCalls ?? [];
        if (toolCalls.length === 0) {
          const finalText = turnResult.text ?? '';
          const assistantMessage: AiChatMessage = {
            id: generateId(),
            role: 'assistant',
            content: finalText,
            createdAt: new Date(),
          };
          messages.update((current) => [...current, assistantMessage]);
          updateStep(stepIndex, (step) => ({
            ...step,
            status: 'completed',
            assistantText: finalText,
            finishedAt: new Date(),
          }));
          status.set('ready');
          return assistantMessage;
        }

        const assistantToolCallMessage: AiChatMessage = {
          id: generateId(),
          role: 'assistant',
          content: turnResult.text ?? '',
          toolCalls,
          createdAt: new Date(),
        };
        messages.update((current) => [...current, assistantToolCallMessage]);
        updateStep(stepIndex, (step) => ({
          ...step,
          ...(turnResult.text !== undefined ? { assistantText: turnResult.text } : {}),
          toolCalls,
        }));

        const batchCompleted = await executeToolBatch(
          toolCalls,
          currentTools,
          stepIndex,
          abortController,
        );
        if (!batchCompleted) {
          return null;
        }

        const isLastAllowedStep = stepIndex === maxSteps - 1;
        if (isLastAllowedStep) {
          updateStep(stepIndex, (step) => ({
            ...step,
            status: 'max-steps-reached',
            finishedAt: new Date(),
          }));
          const limitError = new Error(
            `injectAiAgent: reached maxSteps limit (${maxSteps}) without a final response.`,
          );
          error.set(limitError);
          status.set('error');
          return null;
        }

        updateStep(stepIndex, (step) => ({
          ...step,
          status: 'completed',
          finishedAt: new Date(),
        }));
      }

      return null;
    } catch (err) {
      if (abortController.signal.aborted) {
        if (activeAbortController === abortController) {
          activeToolCalls.set([]);
          markRunningStep('aborted');
          status.set('ready');
        }
        return null;
      }
      if (activeAbortController === abortController) {
        activeToolCalls.set([]);
      }
      markRunningStep('error');
      error.set(err);
      status.set('error');
      throw err;
    } finally {
      if (activeAbortController === abortController) {
        activeToolCalls.set([]);
        activeAbortController = null;
      }
    }
  }

  return {
    messages: messages.asReadonly(),
    steps: steps.asReadonly(),
    status: status.asReadonly(),
    activeToolCall,
    activeToolCalls: activeToolCalls.asReadonly(),
    error: error.asReadonly(),
    availability: controller.availability,
    providerKind: controller.providerKind,
    downloadProgress: controller.downloadProgress,
    contextUsage: contextUsage.asReadonly(),
    contextWindow: contextWindow.asReadonly(),
    contextUtilization,
    prepare,
    run,
    stop,
    clear,
    destroy,
  };
}
