import type {
  AiAgentTurnResult,
  AiAvailability,
  AiAvailabilityOptions,
  AiChatMessage,
  AiCitation,
  AiCumulativeUsage,
  AiFinishReason,
  AiPromptInput,
  AiPromptMessage,
  AiPromptOptions,
  AiProvider,
  AiSession,
  AiSessionOptions,
  AiToolCall,
  AiToolTurnInput,
  AiTurnUsage,
  DeepPartial,
} from '@angular-helpers/ai';
import {
  createRequestTimeoutContext,
  executeWireFetch,
  type RequestTimeoutContext,
} from './http-utils';
import {
  assertSupportedModalities,
  normalizeWireChatParts,
  normalizeWireMessages,
} from './media-encoding';
import {
  AiProviderStreamError,
  type AiBaseHttpProviderConfig,
  type AiWireChunk,
  type AiWireDriver,
  type AiWireMessage,
  type AiWireRequestContext,
} from './providers.types';
import { resolveAiSampling } from './sampling';
import { createAiSessionHistory, type AiSessionHistory } from './session-history';
import { parseWireStream, type ParseWireStreamOptions } from './stream-parsers';
import {
  createToolCallAccumulator,
  normalizeDriverToolCalls,
  resolveJsonSchemaConstraint,
} from './tool-utils';
import { getCitationDedupKey } from './drivers/driver-utils';

function createStreamWatchdog(
  stream: boolean,
  timeoutContext: RequestTimeoutContext,
): ParseWireStreamOptions | undefined {
  if (
    !stream ||
    (timeoutContext.budget.firstChunkMs === undefined &&
      timeoutContext.budget.chunkMs === undefined)
  ) {
    return undefined;
  }

  return {
    ...(timeoutContext.budget.firstChunkMs !== undefined
      ? { firstChunkMs: timeoutContext.budget.firstChunkMs }
      : {}),
    ...(timeoutContext.budget.chunkMs !== undefined
      ? { chunkMs: timeoutContext.budget.chunkMs }
      : {}),
    onTimeout: (error) => {
      timeoutContext.triggerTimeout(error);
    },
  };
}

/**
 * Identity helper providing strict generic inference when defining custom `AiWireDriver` implementations.
 */
export function defineAiProviderDriver<TConfig, TSessionState = unknown>(
  driver: AiWireDriver<TConfig, TSessionState>,
): AiWireDriver<TConfig, TSessionState> {
  return driver;
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function createDriverSession<TConfig extends AiBaseHttpProviderConfig, TSessionState = unknown>(
  driver: AiWireDriver<TConfig, TSessionState>,
  config: TConfig,
  sessionOptions: AiSessionOptions,
  history: AiSessionHistory,
  clonedSessionState?: TSessionState,
): AiSession {
  const effectiveConfig: TConfig =
    typeof sessionOptions.model === 'string' && sessionOptions.model.trim().length > 0
      ? { ...config, model: sessionOptions.model }
      : config;

  let destroyed = false;
  let sessionState: TSessionState | undefined =
    clonedSessionState !== undefined
      ? clonedSessionState
      : driver.createSessionState?.(effectiveConfig, sessionOptions);
  let currentContextUsage: number | undefined;
  let currentContextWindow: number | undefined = effectiveConfig.contextWindow;
  let currentInputTokens: number | undefined;
  let currentOutputTokens: number | undefined;
  let currentTotalTokens: number | undefined;
  let currentFinishReason: AiFinishReason | undefined;
  let lastTurnReasoning: string | undefined;
  let lastTurnCitations: readonly AiCitation[] | undefined;
  let lastTurnUsage: AiTurnUsage | undefined;
  let cumulativeInputTokens = 0;
  let cumulativeOutputTokens = 0;
  let cumulativeTotalTokens = 0;
  let cumulativeTurnCount = 0;
  let cumulativeUsage: AiCumulativeUsage | undefined;

  const recordTurnUsage = (startMs: number, firstTokenMs: number | undefined): void => {
    const durationMs = Math.max(0, nowMs() - startMs);
    const hasInputTokens = currentInputTokens !== undefined;
    const hasOutputTokens = currentOutputTokens !== undefined;
    const totalTokens = currentTotalTokens;

    lastTurnUsage = {
      ...(hasInputTokens ? { inputTokens: currentInputTokens } : {}),
      ...(hasOutputTokens ? { outputTokens: currentOutputTokens } : {}),
      ...(totalTokens !== undefined ? { totalTokens } : {}),
      durationMs,
      ...(firstTokenMs !== undefined ? { timeToFirstTokenMs: firstTokenMs } : {}),
    };

    cumulativeInputTokens += hasInputTokens ? currentInputTokens! : 0;
    cumulativeOutputTokens += hasOutputTokens ? currentOutputTokens! : 0;
    cumulativeTotalTokens += totalTokens ?? 0;
    cumulativeTurnCount += 1;
    cumulativeUsage = {
      inputTokens: cumulativeInputTokens,
      outputTokens: cumulativeOutputTokens,
      totalTokens: cumulativeTotalTokens,
      turnCount: cumulativeTurnCount,
    };
  };

  const ensureAlive = (): void => {
    if (destroyed) {
      throw new Error(`AI session (${driver.id}) has been destroyed.`);
    }
  };

  const createTurnUsageMerger = (): ((
    frame: string | Record<string, unknown>,
  ) => AiWireChunk | null) => {
    currentInputTokens = undefined;
    currentOutputTokens = undefined;
    currentTotalTokens = undefined;
    currentFinishReason = undefined;
    let turnInputTokens: number | undefined;
    let turnOutputTokens: number | undefined;
    let turnTotalTokens: number | undefined;

    return (frame) => {
      const parsed =
        sessionState !== undefined
          ? driver.parseFrame(frame, effectiveConfig, sessionState)
          : driver.parseFrame(frame, effectiveConfig);
      if (!parsed) {
        return null;
      }
      if (parsed.usage) {
        const { contextUsage, contextWindow, inputTokens, outputTokens } = parsed.usage;
        const hasInputTokens = typeof inputTokens === 'number';
        const hasOutputTokens = typeof outputTokens === 'number';
        const hasContextUsage = typeof contextUsage === 'number';

        if (hasInputTokens) {
          turnInputTokens = inputTokens;
          currentInputTokens = inputTokens;
        }
        if (hasOutputTokens) {
          turnOutputTokens = outputTokens;
          currentOutputTokens = outputTokens;
        }
        if (hasContextUsage) {
          turnTotalTokens = contextUsage;
          currentTotalTokens = contextUsage;
          currentContextUsage = contextUsage;
        } else if (turnInputTokens !== undefined || turnOutputTokens !== undefined) {
          turnTotalTokens = (turnInputTokens ?? 0) + (turnOutputTokens ?? 0);
          currentTotalTokens = turnTotalTokens;
          currentContextUsage = turnTotalTokens;
        }
        if (typeof contextWindow === 'number') {
          currentContextWindow = contextWindow;
        }
      }
      if (parsed.finishReason !== undefined) {
        currentFinishReason = parsed.finishReason;
      } else if (parsed.error !== undefined) {
        currentFinishReason = 'error';
      }
      return parsed;
    };
  };

  async function* executeStream(
    input: AiPromptInput,
    promptOptions: AiPromptOptions | undefined,
    stream: boolean,
    responseConstraint?: object,
  ): AsyncIterable<string> {
    ensureAlive();
    const messages = history.getMessages(input);
    assertSupportedModalities(driver.id, driver.supportedModalities, messages);

    const normalizedMessages = await normalizeWireMessages(messages, driver.id);
    const sampling = resolveAiSampling(sessionOptions.samplingMode);
    const resolvedConstraint = responseConstraint
      ? resolveJsonSchemaConstraint(responseConstraint)
      : undefined;

    const ctx: AiWireRequestContext<TConfig, TSessionState> = {
      config: effectiveConfig,
      messages,
      normalizedMessages,
      options: sessionOptions,
      promptOptions,
      ...(sampling ? { sampling } : {}),
      ...(resolvedConstraint ? { responseConstraint: resolvedConstraint } : {}),
      stream,
      ...(sessionState !== undefined ? { sessionState } : {}),
    };

    const request = await driver.buildRequest(ctx);
    const timeoutContext = createRequestTimeoutContext(
      effectiveConfig.timeout,
      promptOptions?.signal,
    );
    const streamWatchdog = createStreamWatchdog(stream, timeoutContext);

    try {
      const turnStartMs = nowMs();
      let firstTokenMs: number | undefined;
      const response = await executeWireFetch(
        request,
        effectiveConfig,
        promptOptions?.signal,
        timeoutContext,
      );
      const format =
        driver.resolveStreamFormat?.(response, effectiveConfig, stream) ??
        (stream ? driver.streamFormat : 'json');

      let accumulated = '';
      let turnReasoning = '';
      const turnCitations: AiCitation[] = [];
      const seenCitationKeys = new Set<string>();
      lastTurnReasoning = undefined;
      lastTurnCitations = undefined;
      const parseAndMergeFrame = createTurnUsageMerger();
      for await (const frame of parseWireStream(
        response,
        format,
        timeoutContext.signal,
        streamWatchdog,
      )) {
        const timeoutError = timeoutContext.getTimeoutError();
        if (timeoutError) {
          throw timeoutError;
        }
        if (promptOptions?.signal?.aborted) {
          return;
        }
        const parsed = parseAndMergeFrame(frame);
        if (!parsed) {
          continue;
        }
        if (parsed.error) {
          throw new AiProviderStreamError(driver.id, parsed.error);
        }
        if (typeof parsed.reasoning === 'string' && parsed.reasoning.length > 0) {
          turnReasoning += parsed.reasoning;
          lastTurnReasoning = turnReasoning;
          promptOptions?.onReasoningDelta?.(parsed.reasoning);
        }
        if (parsed.citations && parsed.citations.length > 0) {
          for (const citation of parsed.citations) {
            const key = getCitationDedupKey(citation);
            if (!seenCitationKeys.has(key)) {
              seenCitationKeys.add(key);
              turnCitations.push(citation);
              lastTurnCitations = turnCitations.slice();
              promptOptions?.onCitation?.(citation);
            }
          }
        }
        let chunkText = parsed.text ?? '';
        if (
          chunkText.length === 0 &&
          responseConstraint &&
          parsed.toolCallDeltas &&
          parsed.toolCallDeltas.length > 0
        ) {
          for (const delta of parsed.toolCallDeltas) {
            if (typeof delta.argumentsDelta === 'string' && delta.argumentsDelta.length > 0) {
              chunkText += delta.argumentsDelta;
            }
          }
        }
        if (chunkText.length > 0) {
          if (firstTokenMs === undefined) {
            firstTokenMs = Math.max(0, nowMs() - turnStartMs);
          }
          accumulated += chunkText;
          yield chunkText;
        }
      }

      const timeoutError = timeoutContext.getTimeoutError();
      if (timeoutError) {
        throw timeoutError;
      }

      if (!promptOptions?.signal?.aborted) {
        recordTurnUsage(turnStartMs, firstTokenMs);
        history.commitTurn(input, accumulated);
      }
    } finally {
      timeoutContext.dispose();
    }
  }

  const prompt = async (input: AiPromptInput, options?: AiPromptOptions): Promise<string> => {
    let result = '';
    for await (const chunk of executeStream(input, options, false)) {
      result += chunk;
    }
    return result;
  };

  const promptStreaming = (
    input: AiPromptInput,
    options?: AiPromptOptions,
  ): AsyncIterable<string> => executeStream(input, options, true);

  const promptStructured = async <T>(
    input: AiPromptInput,
    schema: object,
    options?: AiPromptOptions,
  ): Promise<T> => {
    let raw = '';
    for await (const chunk of executeStream(input, options, false, schema)) {
      raw += chunk;
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      const { parsePartialJson } = await import('@angular-helpers/ai');
      const partial = parsePartialJson<T>(raw);
      if (partial !== undefined) {
        return partial;
      }
      throw new Error(`AI provider (${driver.id}) returned invalid JSON for structured prompt.`);
    }
  };

  const promptStructuredStreaming = async function* <T>(
    input: AiPromptInput,
    schema: object,
    options?: AiPromptOptions,
  ): AsyncIterable<DeepPartial<T>> {
    const { createPartialJsonStreamParser } = await import('@angular-helpers/ai');
    const parser = createPartialJsonStreamParser<DeepPartial<T>>();
    let lastSnapshot: DeepPartial<T> | undefined;

    for await (const chunk of executeStream(input, options, true, schema)) {
      const nextSnapshot = parser.push(chunk);
      if (nextSnapshot !== undefined && nextSnapshot !== lastSnapshot) {
        lastSnapshot = nextSnapshot;
        yield nextSnapshot;
      }
    }
  };

  let toolCallSequence = 0;
  const nextToolCallIndex = (): number => {
    toolCallSequence += 1;
    return toolCallSequence;
  };

  async function* executeToolTurn(
    input: AiToolTurnInput,
    options: AiPromptOptions | undefined,
    stream: boolean,
  ): AsyncIterable<AiAgentTurnResult> {
    ensureAlive();

    const chatMessages: AiChatMessage[] = [];
    if (sessionOptions.systemPrompt && sessionOptions.systemPrompt.trim().length > 0) {
      chatMessages.push({
        id: 'system',
        role: 'system',
        content: sessionOptions.systemPrompt,
        createdAt: new Date(0),
      });
    }
    chatMessages.push(...input.messages);

    const messages: AiPromptMessage[] = chatMessages.map((msg) => ({
      role: msg.role === 'tool' ? 'user' : msg.role,
      content: msg.parts && msg.parts.length > 0 ? [...msg.parts] : msg.content,
    }));

    assertSupportedModalities(driver.id, driver.supportedModalities, messages, chatMessages);

    const normalizedChatParts = await normalizeWireChatParts(chatMessages, driver.id);
    const normalizedMessages: AiWireMessage[] = chatMessages.map((msg) => {
      const role = msg.role === 'tool' ? 'user' : msg.role;
      const normalizedParts =
        msg.parts && msg.parts.length > 0 ? normalizedChatParts[msg.id] : undefined;
      return {
        role,
        content: normalizedParts ? [...normalizedParts] : msg.content,
      };
    });
    const sampling = resolveAiSampling(sessionOptions.samplingMode);

    const ctx: AiWireRequestContext<TConfig, TSessionState> = {
      config: effectiveConfig,
      messages,
      normalizedMessages,
      normalizedChatParts,
      chatMessages,
      tools: input.tools,
      options: sessionOptions,
      promptOptions: options,
      ...(sampling ? { sampling } : {}),
      stream,
      ...(sessionState !== undefined ? { sessionState } : {}),
    };

    const request = await driver.buildRequest(ctx);
    const timeoutContext = createRequestTimeoutContext(effectiveConfig.timeout, options?.signal);
    const streamWatchdog = createStreamWatchdog(stream, timeoutContext);

    try {
      const turnStartMs = nowMs();
      let firstTokenMs: number | undefined;
      const response = await executeWireFetch(
        request,
        effectiveConfig,
        options?.signal,
        timeoutContext,
      );
      const format =
        driver.resolveStreamFormat?.(response, effectiveConfig, stream) ??
        (stream ? driver.streamFormat : 'json');

      let text = '';
      let turnReasoning = '';
      const turnCitations: AiCitation[] = [];
      const seenCitationKeys = new Set<string>();
      lastTurnReasoning = undefined;
      lastTurnCitations = undefined;
      let yieldedText = false;
      const toolCalls: AiToolCall[] = [];
      const deltaAccumulator = createToolCallAccumulator();
      const parseAndMergeFrame = createTurnUsageMerger();

      for await (const frame of parseWireStream(
        response,
        format,
        timeoutContext.signal,
        streamWatchdog,
      )) {
        const timeoutError = timeoutContext.getTimeoutError();
        if (timeoutError) {
          throw timeoutError;
        }
        if (options?.signal?.aborted) {
          return;
        }
        const parsed = parseAndMergeFrame(frame);
        if (!parsed) {
          continue;
        }
        if (parsed.error) {
          throw new AiProviderStreamError(driver.id, parsed.error);
        }
        if (typeof parsed.reasoning === 'string' && parsed.reasoning.length > 0) {
          turnReasoning += parsed.reasoning;
          lastTurnReasoning = turnReasoning;
          options?.onReasoningDelta?.(parsed.reasoning);
        }
        if (parsed.citations && parsed.citations.length > 0) {
          for (const citation of parsed.citations) {
            const key = getCitationDedupKey(citation);
            if (!seenCitationKeys.has(key)) {
              seenCitationKeys.add(key);
              turnCitations.push(citation);
              lastTurnCitations = turnCitations.slice();
              options?.onCitation?.(citation);
            }
          }
        }
        if (parsed.toolCalls && parsed.toolCalls.length > 0) {
          if (firstTokenMs === undefined) {
            firstTokenMs = Math.max(0, nowMs() - turnStartMs);
          }
          toolCalls.push(
            ...normalizeDriverToolCalls(parsed.toolCalls, driver.id, nextToolCallIndex),
          );
        }
        if (parsed.toolCallDeltas && parsed.toolCallDeltas.length > 0) {
          if (firstTokenMs === undefined) {
            firstTokenMs = Math.max(0, nowMs() - turnStartMs);
          }
          deltaAccumulator.push(parsed.toolCallDeltas);
        }
        if (parsed.text && parsed.text.length > 0) {
          if (firstTokenMs === undefined) {
            firstTokenMs = Math.max(0, nowMs() - turnStartMs);
          }
          text += parsed.text;
          if (stream) {
            yieldedText = true;
            yield {
              text,
              ...(turnReasoning.length > 0 ? { reasoning: turnReasoning } : {}),
              ...(turnCitations.length > 0 ? { citations: turnCitations.slice() } : {}),
            };
          }
        }
      }

      const timeoutError = timeoutContext.getTimeoutError();
      if (timeoutError) {
        throw timeoutError;
      }
      if (options?.signal?.aborted) {
        return;
      }

      recordTurnUsage(turnStartMs, firstTokenMs);

      const accumulatedToolCalls = deltaAccumulator.finalize(driver.id, nextToolCallIndex);
      if (accumulatedToolCalls.length > 0) {
        const seenIds = new Set(toolCalls.map((call) => call.id).filter((id) => id.length > 0));
        for (const call of accumulatedToolCalls) {
          if (call.id.length === 0 || !seenIds.has(call.id)) {
            toolCalls.push(call);
          }
        }
      }

      const finalResult: AiAgentTurnResult = {
        ...(text.length > 0 ? { text } : {}),
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
        ...(turnReasoning.length > 0 ? { reasoning: turnReasoning } : {}),
        ...(turnCitations.length > 0 ? { citations: turnCitations.slice() } : {}),
      };

      if (
        !stream ||
        toolCalls.length > 0 ||
        !yieldedText ||
        turnReasoning.length > 0 ||
        turnCitations.length > 0
      ) {
        yield finalResult;
      }
    } finally {
      timeoutContext.dispose();
    }
  }

  const promptToolTurn = async (
    input: AiToolTurnInput,
    options?: AiPromptOptions,
  ): Promise<AiAgentTurnResult> => {
    let result: AiAgentTurnResult = {};
    for await (const snapshot of executeToolTurn(input, options, false)) {
      result = snapshot;
    }
    return result;
  };

  const promptToolTurnStreaming = (
    input: AiToolTurnInput,
    options?: AiPromptOptions,
  ): AsyncIterable<AiAgentTurnResult> => executeToolTurn(input, options, true);

  const session: AiSession = {
    get contextUsage() {
      return currentContextUsage;
    },
    get contextWindow() {
      return currentContextWindow;
    },
    get lastTurnUsage() {
      return lastTurnUsage;
    },
    get cumulativeUsage() {
      return cumulativeUsage;
    },
    get inputTokens() {
      return currentInputTokens;
    },
    get outputTokens() {
      return currentOutputTokens;
    },
    get totalTokens() {
      return currentTotalTokens;
    },
    get finishReason() {
      return currentFinishReason;
    },
    get lastTurnReasoning() {
      return lastTurnReasoning;
    },
    get lastTurnCitations() {
      return lastTurnCitations;
    },
    prompt,
    promptStreaming,
    promptStructured,
    promptStructuredStreaming,
    ...(driver.supportsToolCalling ? { promptToolTurn, promptToolTurnStreaming } : {}),
    append: async (input: AiPromptInput): Promise<void> => {
      ensureAlive();
      history.append(input);
    },
    clone: async (): Promise<AiSession> => {
      ensureAlive();
      const nextSessionState =
        sessionState !== undefined && driver.cloneSessionState
          ? driver.cloneSessionState(sessionState)
          : undefined;
      return createDriverSession(driver, config, sessionOptions, history.clone(), nextSessionState);
    },
    destroy: (): void => {
      destroyed = true;
      sessionState = undefined;
    },
  };

  return session;
}

const DEFAULT_AVAILABILITY_TIMEOUT_MS = 3000;

function createTimeoutAbortReason(): unknown {
  if (typeof DOMException === 'function') {
    return new DOMException('Availability probe timed out.', 'TimeoutError');
  }
  const err = new Error('Availability probe timed out.');
  err.name = 'TimeoutError';
  return err;
}

/**
 * Abstract Factory turning any `AiWireDriver<TConfig>` and typed config into a full
 * `@angular-helpers/ai` `AiProvider` with multi-turn history, streaming, abort rollback,
 * partial JSON parsing, token usage tracking, and SSR safety.
 */
export function createAiProvider<TConfig extends AiBaseHttpProviderConfig, TSessionState = unknown>(
  driver: AiWireDriver<TConfig, TSessionState>,
  config: TConfig,
): AiProvider {
  return {
    kind: 'fallback',
    id: driver.id,
    ...(typeof config.model === 'string' && config.model.trim().length > 0
      ? { model: config.model }
      : {}),
    availability: async (options?: AiAvailabilityOptions): Promise<AiAvailability> => {
      if (driver.supportedModalities && options?.expectedInputs?.length) {
        const supported = new Set(driver.supportedModalities);
        for (const expected of options.expectedInputs) {
          if (!supported.has(expected.type)) {
            return 'unavailable';
          }
        }
      }

      if (!driver.checkAvailability) {
        return 'available';
      }

      const callerSignal = options?.signal;
      if (callerSignal?.aborted) {
        return 'unavailable';
      }

      const timeoutMs = config.availabilityTimeoutMs ?? DEFAULT_AVAILABILITY_TIMEOUT_MS;
      const hasTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0;

      if (!hasTimeout && !callerSignal) {
        try {
          return await driver.checkAvailability(config);
        } catch {
          return 'unavailable';
        }
      }

      const timeoutController = hasTimeout ? new AbortController() : null;
      const effectiveSignal = timeoutController ? timeoutController.signal : callerSignal!;

      let timer: ReturnType<typeof setTimeout> | undefined;
      let onCallerAbort: (() => void) | undefined;
      let onAbortResolve: (() => void) | undefined;

      if (timeoutController) {
        timer = setTimeout(() => {
          timeoutController.abort(createTimeoutAbortReason());
        }, timeoutMs);

        if (callerSignal) {
          onCallerAbort = () => {
            timeoutController.abort(callerSignal.reason);
          };
          callerSignal.addEventListener('abort', onCallerAbort, { once: true });
        }
      }

      const abortPromise = new Promise<AiAvailability>((resolve) => {
        onAbortResolve = () => resolve('unavailable');
        effectiveSignal.addEventListener('abort', onAbortResolve, { once: true });
      });

      const probePromise = (async (): Promise<AiAvailability> => {
        try {
          return await driver.checkAvailability!(config, effectiveSignal);
        } catch {
          return 'unavailable';
        }
      })();

      try {
        return await Promise.race([probePromise, abortPromise]);
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        if (onAbortResolve) {
          effectiveSignal.removeEventListener('abort', onAbortResolve);
        }
        if (callerSignal && onCallerAbort) {
          callerSignal.removeEventListener('abort', onCallerAbort);
        }
      }
    },
    createSession: async (options: AiSessionOptions = {}): Promise<AiSession> => {
      const history = createAiSessionHistory(options.systemPrompt, options.initialPrompts);
      return createDriverSession(driver, config, options, history);
    },
  };
}
