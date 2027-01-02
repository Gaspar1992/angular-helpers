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
  AiChatMessagesUpdater,
  AiChatRegenerateOptions,
  AiCitation,
  AiPromptContentPart,
  AiPromptInput,
  AiPromptMessage,
  AiPromptOptions,
  AiSession,
  AiToolApprovalRequest,
  AiToolApprovalResponse,
  AiToolCall,
  AiToolResult,
  AnyAiToolDescriptor,
} from '../models/ai.types';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import {
  type StreamingMessageUpdater,
  type StreamingTextUpdater,
  createContextMetrics,
  createFallbackIdGenerator,
  createStreamingMessageUpdater,
  createStreamingTextUpdater,
  invokeLifecycleCallback,
  mergeUniqueCitations,
  resolveInitialPrompts,
} from '../utils/ai-chat-helpers';
import { createAiChatPersistenceController } from '../utils/ai-chat-persistence-controller';
import { isAbortError } from '../utils/abort-utils';
import { createAiSessionController } from '../utils/ai-session-controller';
import { executeAiTool } from '../utils/ai-tool-execution';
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

type AiAgentPhase = 'ready' | 'submitted' | 'calling-tool' | 'streaming' | 'error';

type ApprovalDecision =
  | { readonly kind: 'responded'; readonly response: AiToolApprovalResponse }
  | { readonly kind: 'aborted' };

const defaultGenerateId = createFallbackIdGenerator('ai-agent-');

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
  if (result.denied) {
    return serializeValue({
      denied: true,
      ...(result.denialReason ? { reason: result.denialReason } : {}),
    });
  }
  if (result.isError) {
    return serializeValue({ error: result.error ?? 'Unknown tool error' });
  }
  return serializeValue(result.output);
}

const STRUCTURED_TURN_PREAMBLE =
  'You are a tool-using assistant. Decide whether to call one or more available tools or provide a final answer.';

const STRUCTURED_TURN_SCHEMA_INSTRUCTION =
  'Respond with JSON matching the schema: either {"type":"tool_call","toolCalls":[{"name":"...","args":{}}]} or {"type":"final","text":"..."}.';

const STRUCTURED_DELTA_SCHEMA_REMINDER =
  'Respond with JSON matching the schema ({"type":"tool_call",...} or {"type":"final","text":"..."}).';

interface StructuredSessionSyncState {
  session: AiSession | null;
  syncedMessageCount: number;
  lastToolCatalogFingerprint: string | null;
  hasSentStructuredPreamble: boolean;
}

interface ExecutedModelTurn {
  readonly result: AiAgentTurnResult;
  readonly structuredToolCatalogFingerprint?: string;
}

function serializeToolCatalog(tools: readonly AnyAiToolDescriptor[]): string {
  const toolCatalog = tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
  }));
  return serializeValue(toolCatalog);
}

function formatTranscriptMessage(msg: AiChatMessage): string {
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
}

function formatTranscriptMessages(messages: readonly AiChatMessage[]): readonly string[] {
  return messages.map(formatTranscriptMessage);
}

function hasMediaParts(messages: readonly AiChatMessage[]): boolean {
  return messages.some(
    (msg) =>
      msg.parts !== undefined &&
      msg.parts.some((part) => part.type === 'image' || part.type === 'audio'),
  );
}

function pushTextPart(parts: AiPromptContentPart[], text: string): void {
  if (text.length === 0) {
    return;
  }
  const last = parts[parts.length - 1];
  if (last && last.type === 'text') {
    parts[parts.length - 1] = { type: 'text', value: `${last.value}\n${text}` };
  } else {
    parts.push({ type: 'text', value: text });
  }
}

function appendTranscriptParts(
  parts: AiPromptContentPart[],
  messages: readonly AiChatMessage[],
): void {
  for (const msg of messages) {
    const mediaParts = msg.parts?.filter((part) => part.type !== 'text') ?? [];
    if (mediaParts.length === 0) {
      pushTextPart(parts, formatTranscriptMessage(msg));
      continue;
    }

    if ((msg.role === 'tool' && msg.toolResult) || (msg.toolCalls && msg.toolCalls.length > 0)) {
      pushTextPart(parts, formatTranscriptMessage(msg));
      parts.push(...mediaParts);
      continue;
    }

    pushTextPart(parts, `${msg.role.toUpperCase()}:`);
    for (const part of msg.parts ?? []) {
      if (part.type === 'text') {
        pushTextPart(parts, part.value);
      } else {
        parts.push(part);
      }
    }
  }
}

function formatInitialStructuredTurnPrompt(
  deltaMessages: readonly AiChatMessage[],
  serializedToolCatalog: string,
): AiPromptInput {
  if (!hasMediaParts(deltaMessages)) {
    return [
      STRUCTURED_TURN_PREAMBLE,
      `Available tools: ${serializedToolCatalog}`,
      'Conversation:',
      ...formatTranscriptMessages(deltaMessages),
      STRUCTURED_TURN_SCHEMA_INSTRUCTION,
    ].join('\n');
  }

  const parts: AiPromptContentPart[] = [];
  pushTextPart(
    parts,
    [STRUCTURED_TURN_PREAMBLE, `Available tools: ${serializedToolCatalog}`, 'Conversation:'].join(
      '\n',
    ),
  );
  appendTranscriptParts(parts, deltaMessages);
  pushTextPart(parts, STRUCTURED_TURN_SCHEMA_INSTRUCTION);
  return [{ role: 'user', content: parts }] as readonly AiPromptMessage[];
}

function formatDeltaStructuredTurnPrompt(
  deltaMessages: readonly AiChatMessage[],
  updatedToolCatalog?: string,
): AiPromptInput {
  if (!hasMediaParts(deltaMessages)) {
    const lines = [...formatTranscriptMessages(deltaMessages)];
    if (updatedToolCatalog !== undefined) {
      lines.push(`Updated available tools: ${updatedToolCatalog}`);
    }
    lines.push(STRUCTURED_DELTA_SCHEMA_REMINDER);
    return lines.join('\n');
  }

  const parts: AiPromptContentPart[] = [];
  appendTranscriptParts(parts, deltaMessages);
  if (updatedToolCatalog !== undefined) {
    pushTextPart(parts, `Updated available tools: ${updatedToolCatalog}`);
  }
  pushTextPart(parts, STRUCTURED_DELTA_SCHEMA_REMINDER);
  return [{ role: 'user', content: parts }] as readonly AiPromptMessage[];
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
  const phase = signal<AiAgentPhase>('ready');
  const streamingReasoning = signal<string>('');
  const streamingCitations = signal<readonly AiCitation[]>([]);
  const activeToolCalls = signal<readonly AiToolCall[]>([]);
  const activeToolCall = computed<AiToolCall | null>(() => activeToolCalls()[0] ?? null);
  const pendingApprovals = signal<readonly AiToolApprovalRequest[]>([]);
  const status = computed<AiAgentStatus>(() => {
    if (pendingApprovals().length > 0) {
      return 'awaiting-approval';
    }
    if (activeToolCalls().length > 0) {
      return 'calling-tool';
    }
    return phase();
  });
  const error = signal<unknown>(null);
  const {
    contextUsage,
    contextWindow,
    contextUtilization,
    lastTurnUsage,
    cumulativeUsage,
    syncContextMetrics,
  } = createContextMetrics();

  let activeAbortController: AbortController | null = null;
  let activeStreamUpdater: StreamingMessageUpdater | null = null;
  let activeReasoningUpdater: StreamingTextUpdater | null = null;
  let activeRunId = 0;
  let hasCleared = false;
  const sessionSyncState: StructuredSessionSyncState = {
    session: null,
    syncedMessageCount: 0,
    lastToolCatalogFingerprint: null,
    hasSentStructuredPreamble: false,
  };
  const pendingApprovalResolvers = new Map<string, (decision: ApprovalDecision) => void>();

  function cancelPendingApprovals(): void {
    if (pendingApprovalResolvers.size === 0 && pendingApprovals().length === 0) {
      return;
    }
    const resolvers = Array.from(pendingApprovalResolvers.values());
    pendingApprovalResolvers.clear();
    pendingApprovals.set([]);
    for (const resolve of resolvers) {
      resolve({ kind: 'aborted' });
    }
  }

  function respondToToolApproval(response: AiToolApprovalResponse): void {
    const resolver = pendingApprovalResolvers.get(response.toolCallId);
    if (!resolver) {
      return;
    }
    const pendingRequest = pendingApprovals().find(
      (request) => request.toolCallId === response.toolCallId,
    );
    pendingApprovalResolvers.delete(response.toolCallId);
    pendingApprovals.update((current) =>
      current.filter((request) => request.toolCallId !== response.toolCallId),
    );
    if (pendingRequest) {
      syncStepApprovalStatus(pendingRequest.stepIndex);
    }
    resolver({ kind: 'responded', response });
  }

  function requestToolApproval(
    request: AiToolApprovalRequest,
    signal: AbortSignal,
  ): Promise<ApprovalDecision> {
    if (signal.aborted) {
      return Promise.resolve({ kind: 'aborted' });
    }
    return new Promise<ApprovalDecision>((resolve) => {
      let settled = false;
      const finish = (decision: ApprovalDecision): void => {
        if (settled) {
          return;
        }
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(decision);
      };
      const onAbort = (): void => {
        pendingApprovalResolvers.delete(request.toolCallId);
        pendingApprovals.update((current) =>
          current.filter((item) => item.toolCallId !== request.toolCallId),
        );
        finish({ kind: 'aborted' });
      };

      pendingApprovalResolvers.set(request.toolCallId, finish);
      pendingApprovals.update((current) => [...current, request]);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  function resetSessionSyncState(): void {
    sessionSyncState.session = null;
    sessionSyncState.syncedMessageCount = 0;
    sessionSyncState.lastToolCatalogFingerprint = null;
    sessionSyncState.hasSentStructuredPreamble = false;
  }

  function ensureSessionSyncState(session: AiSession, seededMessageCount: number): void {
    if (sessionSyncState.session === session) {
      return;
    }
    sessionSyncState.session = session;
    sessionSyncState.syncedMessageCount = seededMessageCount;
    sessionSyncState.lastToolCatalogFingerprint = null;
    sessionSyncState.hasSentStructuredPreamble = false;
  }

  function commitStructuredTurnSync(
    session: AiSession,
    toolCatalogFingerprint: string | undefined,
  ): void {
    if (toolCatalogFingerprint === undefined || sessionSyncState.session !== session) {
      return;
    }
    sessionSyncState.syncedMessageCount = messages().length;
    sessionSyncState.lastToolCatalogFingerprint = toolCatalogFingerprint;
    sessionSyncState.hasSentStructuredPreamble = true;
  }

  function resolveAvailableTools(): readonly AnyAiToolDescriptor[] {
    if (options.tools === 'registered') {
      return toolRegistry ? toolRegistry.tools() : [];
    }
    return options.tools ? [...options.tools] : [];
  }

  function resolveToolDescriptor(
    toolName: string,
    availableTools: readonly AnyAiToolDescriptor[],
    usedPreparedTools: boolean,
  ): AnyAiToolDescriptor | undefined {
    const matched = availableTools.find((tool) => tool.name === toolName);
    if (matched) {
      return matched;
    }
    if (options.tools === 'registered' && !usedPreparedTools) {
      return toolRegistry?.get(toolName);
    }
    return undefined;
  }

  async function checkApprovalRequired(
    stepIndex: number,
    toolCall: AiToolCall,
    descriptor: AnyAiToolDescriptor | undefined,
  ): Promise<boolean> {
    if (descriptor?.needsApproval !== undefined) {
      const toolNeedsApproval =
        typeof descriptor.needsApproval === 'function'
          ? await runInInjectionContext(injector, () =>
              (descriptor.needsApproval as (args: never) => boolean | Promise<boolean>)(
                toolCall.args as never,
              ),
            )
          : descriptor.needsApproval;
      if (toolNeedsApproval) {
        return true;
      }
    }
    if (options.requiresApproval) {
      return Boolean(
        await options.requiresApproval({
          stepIndex,
          toolCall,
          ...(descriptor ? { tool: descriptor } : {}),
          messages: messages(),
          steps: steps(),
        }),
      );
    }
    return false;
  }

  async function executeToolCall(
    toolCall: AiToolCall,
    availableTools: readonly AnyAiToolDescriptor[],
    usedPreparedTools: boolean,
  ): Promise<AiToolResult> {
    try {
      let output: unknown;
      const descriptor = availableTools.find((tool) => tool.name === toolCall.name);
      if (options.tools === 'registered') {
        if (!toolRegistry) {
          throw new Error(
            `AiToolRegistry is not provided; cannot execute tool "${toolCall.name}".`,
          );
        }
        if (usedPreparedTools && !descriptor) {
          throw new Error(`Tool "${toolCall.name}" is not available in this step.`);
        }
        if (toolRegistry.has(toolCall.name)) {
          output = await runInInjectionContext(injector, () =>
            toolRegistry.execute(toolCall.name, toolCall.args),
          );
        } else if (descriptor) {
          throw new Error(
            `Tool "${toolCall.name}" is not registered in AiToolRegistry and cannot be executed when tools is 'registered'.`,
          );
        } else {
          throw new Error(`Unknown tool "${toolCall.name}".`);
        }
      } else {
        if (!descriptor) {
          throw new Error(`Unknown tool "${toolCall.name}".`);
        }
        output = await runInInjectionContext(injector, () =>
          executeAiTool(descriptor, toolCall.args),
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

  function syncStepApprovalStatus(stepIndex: number): void {
    const hasPendingApprovals = pendingApprovals().some(
      (request) => request.stepIndex === stepIndex,
    );
    updateStep(stepIndex, (step) => {
      if (step.status !== 'running' && step.status !== 'awaiting-approval') {
        return step;
      }
      const nextStatus: AiAgentStepStatus = hasPendingApprovals ? 'awaiting-approval' : 'running';
      return step.status === nextStatus ? step : { ...step, status: nextStatus };
    });
  }

  function markActiveStep(targetStatus: AiAgentStepStatus): void {
    steps.update((current) => {
      const last = current[current.length - 1];
      if (!last || (last.status !== 'running' && last.status !== 'awaiting-approval')) {
        return current;
      }
      return [...current.slice(0, -1), { ...last, status: targetStatus, finishedAt: new Date() }];
    });
  }

  function resetStreamingMetadata(): void {
    if (activeReasoningUpdater) {
      activeReasoningUpdater.cancel();
      activeReasoningUpdater = null;
    }
    streamingReasoning.set('');
    streamingCitations.set([]);
  }

  function stop(): void {
    cancelPendingApprovals();
    if (activeStreamUpdater) {
      activeStreamUpdater.flush();
      activeStreamUpdater = null;
    }
    resetStreamingMetadata();
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    if (controller.hasPendingSession()) {
      controller.abortPendingSession();
    }
    activeToolCalls.set([]);
    markActiveStep('aborted');
    const currentPhase = phase();
    if (
      currentPhase === 'submitted' ||
      currentPhase === 'calling-tool' ||
      currentPhase === 'streaming'
    ) {
      phase.set('ready');
    }
  }

  const controller = createAiSessionController('injectAiAgent', options, stop);

  function hydrateMessages(nextMessages: readonly AiChatMessage[]): void {
    activeRunId += 1;
    if (activeStreamUpdater) {
      activeStreamUpdater.cancel();
      activeStreamUpdater = null;
    }
    stop();
    hasCleared = true;
    resetSessionSyncState();
    messages.set([...nextMessages]);
    steps.set([]);
    activeToolCalls.set([]);
    pendingApprovals.set([]);
    error.set(null);
    phase.set('ready');
    syncContextMetrics(null);
    controller.resetSession();
  }

  const persistence = createAiChatPersistenceController({
    threadId: options.threadId,
    persistence: options.persistence,
    onHydrate: hydrateMessages,
    isDestroyed: () => controller.isDestroyed(),
  });

  function setMessages(next: AiChatMessagesUpdater): void {
    const turnThreadId = persistence.getActiveThreadId();
    const turnLoadToken = persistence.invalidatePendingLoads();
    persistence.clearError();
    const resolved = typeof next === 'function' ? next(messages()) : next;
    hydrateMessages(resolved);
    void persistence.saveIfCurrent(turnThreadId, turnLoadToken, messages());
  }

  function destroy(): void {
    persistence.destroy();
    stop();
    resetSessionSyncState();
    syncContextMetrics(null);
    controller.destroy();
  }

  function clearError(): void {
    error.set(null);
    if (phase() === 'error') {
      phase.set('ready');
    }
  }

  function clear(): void {
    persistence.invalidatePendingLoads();
    hydrateMessages([]);
    void persistence.clearThread();
  }

  async function prepare(): Promise<void> {
    error.set(null);
    try {
      const initialMessagesSnapshot = messages();
      const session = await controller.ensureSession(
        resolveInitialPrompts(initialMessagesSnapshot, hasCleared),
      );
      ensureSessionSyncState(session, initialMessagesSnapshot.length);
      syncContextMetrics(session);
    } catch (err) {
      if (!isAbortError(err)) {
        error.set(err);
        phase.set('error');
        await invokeLifecycleCallback(options.onError, err);
      }
      throw err;
    }
  }

  async function runStreamingDirect(
    session: AiSession,
    input: AiPromptInput,
    stepIndex: number,
    abortController: AbortController,
    runId: number,
  ): Promise<AiChatMessage | null> {
    const isCurrentRun = () => runId === activeRunId;
    if (options.onStepStart) {
      await options.onStepStart({
        stepIndex,
        messages: messages(),
        steps: steps(),
        tools: [],
      });
      if (abortController.signal.aborted) {
        if (isCurrentRun()) {
          updateStep(stepIndex, (step) => ({
            ...step,
            status: 'aborted',
            finishedAt: new Date(),
          }));
        }
        return null;
      }
    }

    const assistantId = generateId();
    let turnCitations: readonly AiCitation[] = [];
    resetStreamingMetadata();

    const streamUpdater = createStreamingMessageUpdater({
      messages,
      messageId: assistantId,
      onFirstChunk: () => {
        phase.set('streaming');
      },
      onFlush: () => {
        syncContextMetrics(session);
      },
      canWrite: () => !abortController.signal.aborted && isCurrentRun(),
    });
    activeStreamUpdater = streamUpdater;

    const reasoningUpdater = createStreamingTextUpdater({
      target: streamingReasoning,
      onFirstChunk: () => {
        if (phase() === 'submitted') {
          phase.set('streaming');
        }
      },
      canWrite: () => !abortController.signal.aborted && isCurrentRun(),
    });
    activeReasoningUpdater = reasoningUpdater;

    const promptOptions: AiPromptOptions = {
      signal: abortController.signal,
      onReasoningDelta: (delta) => {
        if (abortController.signal.aborted || !isCurrentRun() || delta.length === 0) {
          return;
        }
        reasoningUpdater.appendDelta(delta);
      },
      onCitation: (citation) => {
        if (abortController.signal.aborted || !isCurrentRun()) {
          return;
        }
        const nextCitations = mergeUniqueCitations(turnCitations, [citation]);
        if (nextCitations !== turnCitations) {
          turnCitations = nextCitations;
          streamingCitations.set(turnCitations);
        }
      },
    };

    try {
      for await (const chunk of session.promptStreaming(input, promptOptions)) {
        if (abortController.signal.aborted) {
          return streamUpdater.flush();
        }
        streamUpdater.appendChunk(chunk);
      }

      if (abortController.signal.aborted) {
        return streamUpdater.flush();
      }

      const turnReasoning = reasoningUpdater.getText();
      const finalReasoning =
        turnReasoning.length > 0
          ? turnReasoning
          : typeof session.lastTurnReasoning === 'string' && session.lastTurnReasoning.length > 0
            ? session.lastTurnReasoning
            : undefined;
      const finalCitations =
        session.lastTurnCitations && session.lastTurnCitations.length > 0
          ? mergeUniqueCitations(turnCitations, session.lastTurnCitations)
          : turnCitations;
      const turnMetadata = {
        ...(finalReasoning !== undefined ? { reasoning: finalReasoning } : {}),
        ...(finalCitations.length > 0 ? { citations: finalCitations } : {}),
      };

      let assistantMessage = streamUpdater.flush();
      if (!assistantMessage) {
        assistantMessage = {
          id: assistantId,
          role: 'assistant',
          content: '',
          ...turnMetadata,
          createdAt: new Date(),
        };
        messages.update((current) => [...current, assistantMessage as AiChatMessage]);
      } else if (turnMetadata.reasoning !== undefined || turnMetadata.citations !== undefined) {
        assistantMessage = streamUpdater.replaceMessage({
          ...assistantMessage,
          ...turnMetadata,
        });
      }

      resetStreamingMetadata();

      if (sessionSyncState.session === session) {
        sessionSyncState.syncedMessageCount = messages().length;
      }
      updateStep(stepIndex, (step) => ({
        ...step,
        status: 'completed',
        assistantText: assistantMessage.content,
        finishedAt: new Date(),
      }));
      syncContextMetrics(session);

      const finishedStep = steps().find((step) => step.index === stepIndex);
      if (finishedStep && options.onStepFinish) {
        await options.onStepFinish({
          stepIndex,
          step: finishedStep,
          messages: messages(),
          steps: steps(),
        });
        if (abortController.signal.aborted) {
          return null;
        }
      }
      if (finishedStep && options.stopWhen) {
        await options.stopWhen({
          stepIndex,
          step: finishedStep,
          messages: messages(),
          steps: steps(),
        });
        if (abortController.signal.aborted) {
          return null;
        }
      }

      phase.set('ready');
      return assistantMessage;
    } catch (streamErr) {
      streamUpdater.flush();
      throw streamErr;
    } finally {
      streamUpdater.cancel();
      if (activeStreamUpdater === streamUpdater) {
        activeStreamUpdater = null;
      }
      reasoningUpdater.cancel();
      if (activeReasoningUpdater === reasoningUpdater) {
        activeReasoningUpdater = null;
      }
    }
  }

  async function executeModelTurn(
    session: AiSession,
    turnMessages: readonly AiChatMessage[],
    availableTools: readonly AnyAiToolDescriptor[],
    promptOptions: AiPromptOptions,
    onFinalTextUpdate: (text: string) => void,
    onReasoningSnapshot: (reasoning: string) => void,
    onCitationsSnapshot: (citations: readonly AiCitation[]) => void,
  ): Promise<ExecutedModelTurn> {
    const signal = promptOptions.signal!;
    if (typeof session.promptToolTurnStreaming === 'function') {
      let lastResult: AiAgentTurnResult = {};
      let lastStreamedText: string | undefined;
      for await (const partial of session.promptToolTurnStreaming(
        { messages: turnMessages, tools: availableTools },
        promptOptions,
      )) {
        if (signal.aborted) {
          break;
        }
        lastResult = partial;
        if (typeof partial.reasoning === 'string' && partial.reasoning.length > 0) {
          onReasoningSnapshot(partial.reasoning);
        }
        if (partial.citations && partial.citations.length > 0) {
          onCitationsSnapshot(partial.citations);
        }
        const hasToolCalls = Array.isArray(partial.toolCalls) && partial.toolCalls.length > 0;
        if (
          !hasToolCalls &&
          typeof partial.text === 'string' &&
          partial.text !== lastStreamedText
        ) {
          lastStreamedText = partial.text;
          onFinalTextUpdate(partial.text);
        }
      }
      const rawCalls = lastResult.toolCalls ?? [];
      const normalizedCalls = rawCalls.length > 0 ? normalizeToolCalls(rawCalls, generateId) : [];
      return {
        result: {
          ...(lastResult.text !== undefined ? { text: lastResult.text } : {}),
          ...(normalizedCalls.length > 0 ? { toolCalls: normalizedCalls } : {}),
          ...(typeof lastResult.reasoning === 'string' && lastResult.reasoning.length > 0
            ? { reasoning: lastResult.reasoning }
            : {}),
          ...(lastResult.citations && lastResult.citations.length > 0
            ? { citations: lastResult.citations }
            : {}),
        },
      };
    }
    if (typeof session.promptToolTurn === 'function') {
      const result = await session.promptToolTurn(
        { messages: turnMessages, tools: availableTools },
        promptOptions,
      );
      const rawCalls = result.toolCalls ?? [];
      const normalizedCalls = rawCalls.length > 0 ? normalizeToolCalls(rawCalls, generateId) : [];
      return {
        result: {
          ...(result.text !== undefined ? { text: result.text } : {}),
          ...(normalizedCalls.length > 0 ? { toolCalls: normalizedCalls } : {}),
          ...(typeof result.reasoning === 'string' && result.reasoning.length > 0
            ? { reasoning: result.reasoning }
            : {}),
          ...(result.citations && result.citations.length > 0
            ? { citations: result.citations }
            : {}),
        },
      };
    }

    const currentMessages = messages();
    const isMessagesOverridden = turnMessages !== currentMessages;
    const toolCatalogFingerprint = serializeToolCatalog(availableTools);
    const structuredPrompt = isMessagesOverridden
      ? formatInitialStructuredTurnPrompt(turnMessages, toolCatalogFingerprint)
      : sessionSyncState.hasSentStructuredPreamble
        ? formatDeltaStructuredTurnPrompt(
            currentMessages.slice(sessionSyncState.syncedMessageCount),
            toolCatalogFingerprint !== sessionSyncState.lastToolCatalogFingerprint
              ? toolCatalogFingerprint
              : undefined,
          )
        : formatInitialStructuredTurnPrompt(
            currentMessages.slice(sessionSyncState.syncedMessageCount),
            toolCatalogFingerprint,
          );
    const nextFingerprint = isMessagesOverridden ? undefined : toolCatalogFingerprint;

    if (typeof session.promptStructuredStreaming === 'function') {
      let lastSnapshot: StructuredAgentTurnResponse | undefined;
      let lastStreamedText: string | undefined;

      for await (const partial of session.promptStructuredStreaming<StructuredAgentTurnResponse>(
        structuredPrompt,
        AGENT_TURN_RESPONSE_SCHEMA,
        promptOptions,
      )) {
        if (signal.aborted) {
          break;
        }
        lastSnapshot = partial;
        if (
          partial &&
          partial.type === 'final' &&
          typeof partial.text === 'string' &&
          partial.text !== lastStreamedText
        ) {
          lastStreamedText = partial.text;
          onFinalTextUpdate(partial.text);
        }
      }

      return {
        result: normalizeStructuredTurnResponse(lastSnapshot, generateId),
        structuredToolCatalogFingerprint: nextFingerprint,
      };
    }
    const structuredResponse = await session.promptStructured<StructuredAgentTurnResponse>(
      structuredPrompt,
      AGENT_TURN_RESPONSE_SCHEMA,
      promptOptions,
    );
    return {
      result: normalizeStructuredTurnResponse(structuredResponse, generateId),
      structuredToolCatalogFingerprint: nextFingerprint,
    };
  }

  async function executeToolBatch(
    toolCalls: readonly AiToolCall[],
    currentTools: readonly AnyAiToolDescriptor[],
    usedPreparedTools: boolean,
    stepIndex: number,
    abortController: AbortController,
    isCurrentRun: () => boolean,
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
        const descriptor = resolveToolDescriptor(toolCall.name, currentTools, usedPreparedTools);
        const needsApproval = await checkApprovalRequired(stepIndex, toolCall, descriptor);

        if (abortController.signal.aborted || hasCommitError) {
          return;
        }

        let result: AiToolResult;
        if (needsApproval) {
          const approvalPromise = requestToolApproval(
            {
              toolCallId: toolCall.id,
              stepIndex,
              toolCall,
              ...(descriptor ? { tool: descriptor } : {}),
              requestedAt: new Date(),
            },
            abortController.signal,
          );
          syncStepApprovalStatus(stepIndex);

          const decision = await approvalPromise;

          if (decision.kind === 'aborted' || abortController.signal.aborted || hasCommitError) {
            return;
          }

          syncStepApprovalStatus(stepIndex);

          if (!decision.response.approved) {
            const denialReason = decision.response.reason?.trim() || undefined;
            result = {
              toolCallId: toolCall.id,
              name: toolCall.name,
              denied: true,
              ...(denialReason ? { denialReason } : {}),
            };
          } else {
            activeToolCalls.update((current) => [...current, toolCall]);
            phase.set('calling-tool');
            result = await executeToolCall(toolCall, currentTools, usedPreparedTools);
          }
        } else {
          activeToolCalls.update((current) => [...current, toolCall]);
          phase.set('calling-tool');
          result = await executeToolCall(toolCall, currentTools, usedPreparedTools);
        }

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
      if (isCurrentRun()) {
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

  function resetForBranch(): void {
    activeRunId += 1;
    cancelPendingApprovals();
    if (activeStreamUpdater) {
      activeStreamUpdater.cancel();
      activeStreamUpdater = null;
    }
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    if (controller.hasPendingSession()) {
      controller.abortPendingSession();
    }
    activeToolCalls.set([]);
    steps.set([]);
    resetSessionSyncState();
    syncContextMetrics(null);
    controller.resetSession();
  }

  async function executeAgentTurn(
    input: AiPromptInput,
    priorMessages: readonly AiChatMessage[],
    turnThreadId: string | null,
    turnLoadToken: number,
  ): Promise<AiChatMessage | null> {
    error.set(null);
    cancelPendingApprovals();
    if (activeStreamUpdater) {
      activeStreamUpdater.flush();
      activeStreamUpdater = null;
    }
    activeAbortController?.abort();
    const runId = ++activeRunId;
    const isCurrentRun = () => runId === activeRunId;
    const abortController = new AbortController();
    activeAbortController = abortController;
    activeToolCalls.set([]);
    steps.set([]);
    phase.set('submitted');

    try {
      const session = await controller.ensureSession(
        resolveInitialPrompts(priorMessages, hasCleared),
      );
      ensureSessionSyncState(session, priorMessages.length);
      syncContextMetrics(session);
      if (abortController.signal.aborted) {
        return null;
      }

      const availableTools = resolveAvailableTools();
      if (
        availableTools.length === 0 &&
        !options.prepareStep &&
        typeof session.promptToolTurn !== 'function' &&
        typeof session.promptToolTurnStreaming !== 'function'
      ) {
        steps.set([
          {
            index: 0,
            status: 'running',
            toolCalls: [],
            toolResults: [],
            startedAt: new Date(),
          },
        ]);
        const directResult = await runStreamingDirect(session, input, 0, abortController, runId);
        if (!abortController.signal.aborted && isCurrentRun()) {
          await persistence.saveIfCurrent(turnThreadId, turnLoadToken, messages());
          if (directResult !== null) {
            await invokeLifecycleCallback(options.onFinish, {
              message: directResult,
              messages: messages(),
              isAbort: false,
            });
          }
        }
        return directResult;
      }

      for (let stepIndex = 0; stepIndex < maxSteps; stepIndex += 1) {
        if (abortController.signal.aborted) {
          return null;
        }

        let currentTools = resolveAvailableTools();
        let stepMessages = messages();
        let usedPreparedTools = false;

        if (options.prepareStep) {
          const prepared = await options.prepareStep({
            stepIndex,
            messages: stepMessages,
            steps: steps(),
            tools: currentTools,
          });
          if (abortController.signal.aborted) {
            return null;
          }
          if (prepared?.tools !== undefined) {
            currentTools = [...prepared.tools];
            usedPreparedTools = true;
          }
          if (prepared?.messages !== undefined) {
            stepMessages = [...prepared.messages];
          }
        }

        const stepEntry: AiAgentStep = {
          index: stepIndex,
          status: 'running',
          toolCalls: [],
          toolResults: [],
          startedAt: new Date(),
        };
        steps.update((current) => [...current, stepEntry]);
        phase.set('submitted');

        if (options.onStepStart) {
          await options.onStepStart({
            stepIndex,
            messages: stepMessages,
            steps: steps(),
            tools: currentTools,
          });
          if (abortController.signal.aborted) {
            if (isCurrentRun()) {
              updateStep(stepIndex, (step) => ({
                ...step,
                status: 'aborted',
                finishedAt: new Date(),
              }));
            }
            return null;
          }
        }

        const streamUpdater = createStreamingMessageUpdater({
          messages,
          messageId: generateId,
          onFirstChunk: () => {
            phase.set('streaming');
          },
          onFlush: () => {
            syncContextMetrics(session);
          },
          canWrite: () => !abortController.signal.aborted && isCurrentRun(),
        });
        activeStreamUpdater = streamUpdater;
        const onFinalTextUpdate = (nextText: string): void => {
          streamUpdater.setContent(nextText);
        };

        let stepCitations: readonly AiCitation[] = [];
        resetStreamingMetadata();

        const reasoningUpdater = createStreamingTextUpdater({
          target: streamingReasoning,
          onFirstChunk: () => {
            if (phase() === 'submitted') {
              phase.set('streaming');
            }
          },
          canWrite: () => !abortController.signal.aborted && isCurrentRun(),
        });
        activeReasoningUpdater = reasoningUpdater;

        const stepPromptOptions: AiPromptOptions = {
          signal: abortController.signal,
          onReasoningDelta: (delta) => {
            if (abortController.signal.aborted || !isCurrentRun() || delta.length === 0) {
              return;
            }
            reasoningUpdater.appendDelta(delta);
          },
          onCitation: (citation) => {
            if (abortController.signal.aborted || !isCurrentRun()) {
              return;
            }
            const nextCitations = mergeUniqueCitations(stepCitations, [citation]);
            if (nextCitations !== stepCitations) {
              stepCitations = nextCitations;
              streamingCitations.set(stepCitations);
            }
          },
        };

        const onReasoningSnapshot = (reasoningText: string): void => {
          if (abortController.signal.aborted || !isCurrentRun() || reasoningText.length === 0) {
            return;
          }
          if (reasoningText.length > reasoningUpdater.getText().length) {
            reasoningUpdater.setText(reasoningText);
          }
        };

        const onCitationsSnapshot = (citations: readonly AiCitation[]): void => {
          if (abortController.signal.aborted || !isCurrentRun()) {
            return;
          }
          const nextCitations = mergeUniqueCitations(stepCitations, citations);
          if (nextCitations !== stepCitations) {
            stepCitations = nextCitations;
            streamingCitations.set(stepCitations);
          }
        };

        let executedTurn: ExecutedModelTurn;
        try {
          executedTurn = await executeModelTurn(
            session,
            stepMessages,
            currentTools,
            stepPromptOptions,
            onFinalTextUpdate,
            onReasoningSnapshot,
            onCitationsSnapshot,
          );
          streamUpdater.flush();
        } catch (turnErr) {
          streamUpdater.flush();
          throw turnErr;
        } finally {
          streamUpdater.cancel();
          if (activeStreamUpdater === streamUpdater) {
            activeStreamUpdater = null;
          }
          reasoningUpdater.cancel();
          if (activeReasoningUpdater === reasoningUpdater) {
            activeReasoningUpdater = null;
          }
        }
        syncContextMetrics(session);

        if (abortController.signal.aborted) {
          resetStreamingMetadata();
          if (isCurrentRun()) {
            updateStep(stepIndex, (step) => ({
              ...step,
              status: 'aborted',
              finishedAt: new Date(),
            }));
          }
          return null;
        }

        const turnResult = executedTurn.result;
        const stepReasoning = reasoningUpdater.getText();
        const finalReasoning =
          stepReasoning.length > 0
            ? stepReasoning
            : typeof turnResult.reasoning === 'string' && turnResult.reasoning.length > 0
              ? turnResult.reasoning
              : typeof session.lastTurnReasoning === 'string' &&
                  session.lastTurnReasoning.length > 0
                ? session.lastTurnReasoning
                : undefined;
        let finalCitations = stepCitations;
        if (turnResult.citations && turnResult.citations.length > 0) {
          finalCitations = mergeUniqueCitations(finalCitations, turnResult.citations);
        }
        if (session.lastTurnCitations && session.lastTurnCitations.length > 0) {
          finalCitations = mergeUniqueCitations(finalCitations, session.lastTurnCitations);
        }
        const turnMetadata = {
          ...(finalReasoning !== undefined ? { reasoning: finalReasoning } : {}),
          ...(finalCitations.length > 0 ? { citations: finalCitations } : {}),
        };
        resetStreamingMetadata();

        const toolCalls = turnResult.toolCalls ?? [];
        const streamedAssistantMessage = streamUpdater.getMessage();
        if (toolCalls.length === 0) {
          const finalText = turnResult.text ?? '';
          let assistantMessage: AiChatMessage;
          if (streamedAssistantMessage) {
            if (
              streamedAssistantMessage.content !== finalText ||
              turnMetadata.reasoning !== undefined ||
              turnMetadata.citations !== undefined
            ) {
              assistantMessage = streamUpdater.replaceMessage({
                ...streamedAssistantMessage,
                content: finalText,
                ...turnMetadata,
              });
            } else {
              assistantMessage = streamedAssistantMessage;
            }
          } else {
            assistantMessage = {
              id: generateId(),
              role: 'assistant',
              content: finalText,
              ...turnMetadata,
              createdAt: new Date(),
            };
            messages.update((current) => [...current, assistantMessage]);
          }
          commitStructuredTurnSync(session, executedTurn.structuredToolCatalogFingerprint);
          updateStep(stepIndex, (step) => ({
            ...step,
            status: 'completed',
            assistantText: finalText,
            finishedAt: new Date(),
          }));

          const completedStep = steps().find((step) => step.index === stepIndex);
          if (completedStep && options.onStepFinish) {
            await options.onStepFinish({
              stepIndex,
              step: completedStep,
              messages: messages(),
              steps: steps(),
            });
            if (abortController.signal.aborted) {
              return null;
            }
          }
          if (completedStep && options.stopWhen) {
            await options.stopWhen({
              stepIndex,
              step: completedStep,
              messages: messages(),
              steps: steps(),
            });
            if (abortController.signal.aborted) {
              return null;
            }
          }

          phase.set('ready');
          await persistence.saveIfCurrent(turnThreadId, turnLoadToken, messages());
          await invokeLifecycleCallback(options.onFinish, {
            message: assistantMessage,
            messages: messages(),
            isAbort: false,
          });
          return assistantMessage;
        }

        if (streamedAssistantMessage) {
          streamUpdater.replaceMessage({
            ...streamedAssistantMessage,
            content: turnResult.text ?? streamedAssistantMessage.content,
            toolCalls,
            ...turnMetadata,
          });
        } else {
          const assistantToolCallMessage: AiChatMessage = {
            id: generateId(),
            role: 'assistant',
            content: turnResult.text ?? '',
            toolCalls,
            ...turnMetadata,
            createdAt: new Date(),
          };
          messages.update((current) => [...current, assistantToolCallMessage]);
        }
        commitStructuredTurnSync(session, executedTurn.structuredToolCatalogFingerprint);
        updateStep(stepIndex, (step) => ({
          ...step,
          ...(turnResult.text !== undefined ? { assistantText: turnResult.text } : {}),
          toolCalls,
        }));

        phase.set('submitted');
        const batchCompleted = await executeToolBatch(
          toolCalls,
          currentTools,
          usedPreparedTools,
          stepIndex,
          abortController,
          isCurrentRun,
        );
        if (!batchCompleted) {
          return null;
        }

        const isLastAllowedStep = stepIndex === maxSteps - 1;
        const stepEndStatus: AiAgentStepStatus =
          isLastAllowedStep && !options.stopWhen ? 'max-steps-reached' : 'completed';

        updateStep(stepIndex, (step) => ({
          ...step,
          status: stepEndStatus,
          finishedAt: new Date(),
        }));

        const completedStep = steps().find((step) => step.index === stepIndex);
        if (completedStep && options.onStepFinish) {
          await options.onStepFinish({
            stepIndex,
            step: completedStep,
            messages: messages(),
            steps: steps(),
          });
          if (abortController.signal.aborted) {
            return null;
          }
        }

        if (completedStep && options.stopWhen) {
          const shouldStop = await options.stopWhen({
            stepIndex,
            step: completedStep,
            messages: messages(),
            steps: steps(),
          });
          if (abortController.signal.aborted) {
            return null;
          }
          if (shouldStop) {
            phase.set('ready');
            await persistence.saveIfCurrent(turnThreadId, turnLoadToken, messages());
            return null;
          }
        }

        if (isLastAllowedStep) {
          updateStep(stepIndex, (step) => ({
            ...step,
            status: 'max-steps-reached',
          }));
          const limitError = new Error(
            `injectAiAgent: reached maxSteps limit (${maxSteps}) without a final response.`,
          );
          error.set(limitError);
          phase.set('error');
          await invokeLifecycleCallback(options.onError, limitError);
          return null;
        }
      }

      return null;
    } catch (err) {
      if (activeStreamUpdater) {
        activeStreamUpdater.flush();
        activeStreamUpdater = null;
      }
      if (abortController.signal.aborted || isAbortError(err)) {
        if (activeAbortController === abortController) {
          activeToolCalls.set([]);
          markActiveStep('aborted');
          phase.set('ready');
        }
        return null;
      }
      if (activeAbortController === abortController) {
        activeToolCalls.set([]);
      }
      if (isCurrentRun()) {
        markActiveStep('error');
        error.set(err);
        phase.set('error');
        await invokeLifecycleCallback(options.onError, err);
      }
      throw err;
    } finally {
      if (activeAbortController === abortController) {
        resetStreamingMetadata();
        activeToolCalls.set([]);
        activeAbortController = null;
      }
    }
  }

  async function run(input: AiPromptInput): Promise<AiChatMessage | null> {
    if (controller.isDestroyed()) {
      const destroyedError = new Error('injectAiAgent: handle has been destroyed.');
      error.set(destroyedError);
      phase.set('error');
      await invokeLifecycleCallback(options.onError, destroyedError);
      throw destroyedError;
    }

    const turnThreadId = persistence.getActiveThreadId();
    const turnLoadToken = persistence.invalidatePendingLoads();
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

    return executeAgentTurn(input, priorMessages, turnThreadId, turnLoadToken);
  }

  async function editMessage(
    messageId: string,
    input: AiPromptInput,
  ): Promise<AiChatMessage | null> {
    if (controller.isDestroyed()) {
      const destroyedError = new Error('injectAiAgent: handle has been destroyed.');
      error.set(destroyedError);
      phase.set('error');
      await invokeLifecycleCallback(options.onError, destroyedError);
      throw destroyedError;
    }

    const current = messages();
    const targetIndex = current.findIndex((m) => m.id === messageId);
    if (targetIndex === -1) {
      throw new Error(`injectAiAgent: message "${messageId}" was not found.`);
    }

    const target = current[targetIndex];
    if (target.role !== 'user') {
      throw new Error(
        `injectAiAgent: only user messages can be edited (message "${messageId}" has role "${target.role}").`,
      );
    }

    const turnThreadId = persistence.getActiveThreadId();
    const turnLoadToken = persistence.invalidatePendingLoads();
    resetForBranch();

    const parts = extractPromptContentParts(input);
    const updatedUserMessage: AiChatMessage = {
      id: target.id,
      role: 'user',
      content: promptInputToText(input),
      ...(parts ? { parts } : {}),
      createdAt: new Date(),
    };
    const priorMessages = current.slice(0, targetIndex);
    messages.set([...priorMessages, updatedUserMessage]);

    return executeAgentTurn(input, priorMessages, turnThreadId, turnLoadToken);
  }

  async function regenerate(
    regenerateOptions?: AiChatRegenerateOptions,
  ): Promise<AiChatMessage | null> {
    if (controller.isDestroyed()) {
      const destroyedError = new Error('injectAiAgent: handle has been destroyed.');
      error.set(destroyedError);
      phase.set('error');
      await invokeLifecycleCallback(options.onError, destroyedError);
      throw destroyedError;
    }

    const current = messages();
    if (current.length === 0) {
      return null;
    }

    let targetUserIndex = -1;

    if (regenerateOptions?.messageId !== undefined) {
      const targetIndex = current.findIndex((m) => m.id === regenerateOptions.messageId);
      if (targetIndex === -1) {
        throw new Error(`injectAiAgent: message "${regenerateOptions.messageId}" was not found.`);
      }

      const target = current[targetIndex];
      if (target.role === 'user') {
        targetUserIndex = targetIndex;
      } else if (target.role === 'assistant' || target.role === 'tool') {
        for (let i = targetIndex - 1; i >= 0; i -= 1) {
          if (current[i].role === 'user') {
            targetUserIndex = i;
            break;
          }
        }
      } else {
        return null;
      }
    } else {
      let trimmedEnd = current.length;
      if (current[trimmedEnd - 1]?.role === 'assistant') {
        trimmedEnd -= 1;
      }
      for (let i = trimmedEnd - 1; i >= 0; i -= 1) {
        if (current[i].role === 'user') {
          targetUserIndex = i;
          break;
        }
      }
    }

    if (targetUserIndex === -1) {
      return null;
    }

    const turnThreadId = persistence.getActiveThreadId();
    const turnLoadToken = persistence.invalidatePendingLoads();
    resetForBranch();

    const nextMessages = current.slice(0, targetUserIndex + 1);
    messages.set(nextMessages);

    const targetUserMessage = nextMessages[targetUserIndex];
    const priorMessages = nextMessages.slice(0, targetUserIndex);

    const replayInput: AiPromptInput =
      targetUserMessage.parts && targetUserMessage.parts.length > 0
        ? [{ role: 'user', content: targetUserMessage.parts }]
        : targetUserMessage.content;

    return executeAgentTurn(replayInput, priorMessages, turnThreadId, turnLoadToken);
  }

  return {
    messages: messages.asReadonly(),
    steps: steps.asReadonly(),
    status,
    streamingReasoning: streamingReasoning.asReadonly(),
    streamingCitations: streamingCitations.asReadonly(),
    activeToolCall,
    activeToolCalls: activeToolCalls.asReadonly(),
    pendingApprovals: pendingApprovals.asReadonly(),
    error: error.asReadonly(),
    persistenceError: persistence.persistenceError,
    availability: controller.availability,
    providerKind: controller.providerKind,
    activeProviderId: controller.activeProviderId,
    downloadProgress: controller.downloadProgress,
    contextUsage,
    contextWindow,
    contextUtilization,
    lastTurnUsage,
    cumulativeUsage,
    prepare,
    run,
    regenerate,
    respondToToolApproval,
    setMessages,
    editMessage,
    clearError,
    stop,
    clear,
    destroy,
  };
}
