import type {
  AiAgentTurnResult,
  AiAvailability,
  AiAvailabilityOptions,
  AiChatMessage,
  AiCumulativeUsage,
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
import { createRequestTimeoutContext, executeWireFetch } from './http-utils';
import type {
  AiBaseHttpProviderConfig,
  AiWireDriver,
  AiWireRequestContext,
} from './providers.types';
import { createAiSessionHistory, type AiSessionHistory } from './session-history';
import { parseWireStream } from './stream-parsers';
import { normalizeDriverToolCalls } from './tool-utils';

/**
 * Identity helper providing strict generic inference when defining custom `AiWireDriver` implementations.
 */
export function defineAiProviderDriver<TConfig>(
  driver: AiWireDriver<TConfig>,
): AiWireDriver<TConfig> {
  return driver;
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function createDriverSession<TConfig extends AiBaseHttpProviderConfig>(
  driver: AiWireDriver<TConfig>,
  config: TConfig,
  sessionOptions: AiSessionOptions,
  history: AiSessionHistory,
): AiSession {
  const effectiveConfig: TConfig =
    typeof sessionOptions.model === 'string' && sessionOptions.model.trim().length > 0
      ? { ...config, model: sessionOptions.model }
      : config;

  let destroyed = false;
  let currentContextUsage: number | undefined;
  let currentContextWindow: number | undefined = effectiveConfig.contextWindow;
  let lastTurnUsage: AiTurnUsage | undefined;
  let cumulativeInputTokens = 0;
  let cumulativeOutputTokens = 0;
  let cumulativeTotalTokens = 0;
  let cumulativeTurnCount = 0;
  let cumulativeUsage: AiCumulativeUsage | undefined;

  const recordTurnUsage = (turn: {
    readonly hasInputTokens: boolean;
    readonly hasOutputTokens: boolean;
    readonly hasExplicitTotal: boolean;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly explicitTotal: number;
    readonly startMs: number;
    readonly firstTokenMs: number | undefined;
  }): void => {
    const durationMs = Math.max(0, nowMs() - turn.startMs);
    const computedTotal =
      turn.hasInputTokens || turn.hasOutputTokens
        ? turn.inputTokens + turn.outputTokens
        : undefined;
    const totalTokens = turn.hasExplicitTotal ? turn.explicitTotal : computedTotal;

    lastTurnUsage = {
      ...(turn.hasInputTokens ? { inputTokens: turn.inputTokens } : {}),
      ...(turn.hasOutputTokens ? { outputTokens: turn.outputTokens } : {}),
      ...(totalTokens !== undefined ? { totalTokens } : {}),
      durationMs,
      ...(turn.firstTokenMs !== undefined ? { timeToFirstTokenMs: turn.firstTokenMs } : {}),
    };

    cumulativeInputTokens += turn.hasInputTokens ? turn.inputTokens : 0;
    cumulativeOutputTokens += turn.hasOutputTokens ? turn.outputTokens : 0;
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

  async function* executeStream(
    input: AiPromptInput,
    promptOptions: AiPromptOptions | undefined,
    stream: boolean,
    responseConstraint?: object,
  ): AsyncIterable<string> {
    ensureAlive();
    const ctx: AiWireRequestContext<TConfig> = {
      config: effectiveConfig,
      messages: history.getMessages(input),
      options: sessionOptions,
      promptOptions,
      ...(responseConstraint ? { responseConstraint } : {}),
      stream,
    };

    const request = await driver.buildRequest(ctx);
    const timeoutContext = createRequestTimeoutContext(
      effectiveConfig.timeout,
      promptOptions?.signal,
    );
    const streamWatchdog =
      stream &&
      (timeoutContext.budget.firstChunkMs !== undefined ||
        timeoutContext.budget.chunkMs !== undefined)
        ? {
            ...(timeoutContext.budget.firstChunkMs !== undefined
              ? { firstChunkMs: timeoutContext.budget.firstChunkMs }
              : {}),
            ...(timeoutContext.budget.chunkMs !== undefined
              ? { chunkMs: timeoutContext.budget.chunkMs }
              : {}),
            onTimeout: (error: Parameters<typeof timeoutContext.triggerTimeout>[0]) => {
              timeoutContext.triggerTimeout(error);
            },
          }
        : undefined;

    try {
      const turnStartMs = nowMs();
      let firstTokenMs: number | undefined;
      const response = await executeWireFetch(
        request,
        effectiveConfig,
        promptOptions?.signal,
        timeoutContext,
      );
      const format = stream ? driver.streamFormat : 'json';

      let accumulated = '';
      let hasInputTokens = false;
      let hasOutputTokens = false;
      let hasExplicitTotal = false;
      let turnInputTokens = 0;
      let turnOutputTokens = 0;
      let turnExplicitTotal = 0;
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
        const parsed = driver.parseFrame(frame, effectiveConfig);
        if (!parsed) {
          continue;
        }
        if (parsed.usage) {
          const { contextUsage, contextWindow, inputTokens, outputTokens } = parsed.usage;
          const frameHasInput = typeof inputTokens === 'number';
          const frameHasOutput = typeof outputTokens === 'number';
          if (frameHasInput) {
            hasInputTokens = true;
            turnInputTokens = inputTokens;
          }
          if (frameHasOutput) {
            hasOutputTokens = true;
            turnOutputTokens = outputTokens;
          }
          if (typeof contextUsage === 'number') {
            currentContextUsage = contextUsage;
            hasExplicitTotal = true;
            turnExplicitTotal = contextUsage;
          } else if (frameHasInput || frameHasOutput) {
            currentContextUsage = turnInputTokens + turnOutputTokens;
          }
          if (typeof contextWindow === 'number') {
            currentContextWindow = contextWindow;
          }
        }
        if (parsed.text && parsed.text.length > 0) {
          if (firstTokenMs === undefined) {
            firstTokenMs = Math.max(0, nowMs() - turnStartMs);
          }
          accumulated += parsed.text;
          yield parsed.text;
        }
      }

      const timeoutError = timeoutContext.getTimeoutError();
      if (timeoutError) {
        throw timeoutError;
      }

      if (!promptOptions?.signal?.aborted) {
        recordTurnUsage({
          hasInputTokens,
          hasOutputTokens,
          hasExplicitTotal,
          inputTokens: turnInputTokens,
          outputTokens: turnOutputTokens,
          explicitTotal: turnExplicitTotal,
          startMs: turnStartMs,
          firstTokenMs,
        });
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

  const promptToolTurn = async (
    input: AiToolTurnInput,
    options?: AiPromptOptions,
  ): Promise<AiAgentTurnResult> => {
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
      content: msg.content,
    }));

    const ctx: AiWireRequestContext<TConfig> = {
      config: effectiveConfig,
      messages,
      chatMessages,
      tools: input.tools,
      options: sessionOptions,
      promptOptions: options,
      stream: false,
    };

    const request = await driver.buildRequest(ctx);
    const turnStartMs = nowMs();
    let firstTokenMs: number | undefined;
    const response = await executeWireFetch(request, effectiveConfig, options?.signal);

    let text = '';
    const toolCalls: AiToolCall[] = [];
    let hasInputTokens = false;
    let hasOutputTokens = false;
    let hasExplicitTotal = false;
    let turnInputTokens = 0;
    let turnOutputTokens = 0;
    let turnExplicitTotal = 0;

    for await (const frame of parseWireStream(response, 'json', options?.signal)) {
      if (options?.signal?.aborted) {
        return {};
      }
      const parsed = driver.parseFrame(frame, effectiveConfig);
      if (!parsed) {
        continue;
      }
      if (parsed.usage) {
        const { contextUsage, contextWindow, inputTokens, outputTokens } = parsed.usage;
        const frameHasInput = typeof inputTokens === 'number';
        const frameHasOutput = typeof outputTokens === 'number';
        if (frameHasInput) {
          hasInputTokens = true;
          turnInputTokens = inputTokens;
        }
        if (frameHasOutput) {
          hasOutputTokens = true;
          turnOutputTokens = outputTokens;
        }
        if (typeof contextUsage === 'number') {
          currentContextUsage = contextUsage;
          hasExplicitTotal = true;
          turnExplicitTotal = contextUsage;
        } else if (frameHasInput || frameHasOutput) {
          currentContextUsage = turnInputTokens + turnOutputTokens;
        }
        if (typeof contextWindow === 'number') {
          currentContextWindow = contextWindow;
        }
      }
      if (parsed.text && parsed.text.length > 0) {
        if (firstTokenMs === undefined) {
          firstTokenMs = Math.max(0, nowMs() - turnStartMs);
        }
        text += parsed.text;
      }
      if (parsed.toolCalls && parsed.toolCalls.length > 0) {
        if (firstTokenMs === undefined) {
          firstTokenMs = Math.max(0, nowMs() - turnStartMs);
        }
        toolCalls.push(
          ...normalizeDriverToolCalls(parsed.toolCalls, driver.id, () => {
            toolCallSequence += 1;
            return toolCallSequence;
          }),
        );
      }
    }

    if (!options?.signal?.aborted) {
      recordTurnUsage({
        hasInputTokens,
        hasOutputTokens,
        hasExplicitTotal,
        inputTokens: turnInputTokens,
        outputTokens: turnOutputTokens,
        explicitTotal: turnExplicitTotal,
        startMs: turnStartMs,
        firstTokenMs,
      });
    }

    return {
      ...(text.length > 0 ? { text } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
    };
  };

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
    prompt,
    promptStreaming,
    promptStructured,
    promptStructuredStreaming,
    ...(driver.supportsToolCalling ? { promptToolTurn } : {}),
    append: async (input: AiPromptInput): Promise<void> => {
      ensureAlive();
      history.append(input);
    },
    clone: async (): Promise<AiSession> => {
      ensureAlive();
      return createDriverSession(driver, config, sessionOptions, history.clone());
    },
    destroy: (): void => {
      destroyed = true;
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
export function createAiProvider<TConfig extends AiBaseHttpProviderConfig>(
  driver: AiWireDriver<TConfig>,
  config: TConfig,
): AiProvider {
  return {
    kind: 'fallback',
    availability: async (options?: AiAvailabilityOptions): Promise<AiAvailability> => {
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
