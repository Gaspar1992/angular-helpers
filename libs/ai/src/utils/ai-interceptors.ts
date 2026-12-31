import { type Injector, runInInjectionContext } from '@angular/core';
import type {
  AiAgentTurnResult,
  AiCitation,
  AiCumulativeUsage,
  AiFinishReason,
  AiInterceptorFn,
  AiInterceptorOperation,
  AiInterceptorRequest,
  AiInterceptorResult,
  AiPromptInput,
  AiPromptOptions,
  AiSession,
  AiToolTurnInput,
  AiTurnUsage,
  AnyAiToolDescriptor,
  DeepPartial,
} from '../models/ai.types';

export interface AiInterceptorSessionContext {
  readonly providerId: string | null;
  readonly model?: string;
  readonly tools?: readonly AnyAiToolDescriptor[];
  readonly interceptors: readonly AiInterceptorFn[];
  readonly injector?: Injector | null;
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Symbol.asyncIterator in value &&
    typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function'
  );
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'then' in value &&
    typeof (value as PromiseLike<unknown>).then === 'function'
  );
}

function invokeInContext<T>(injector: Injector | null | undefined, fn: () => T): T {
  if (injector) {
    return runInInjectionContext(injector, fn);
  }
  return fn();
}

function toAsyncIterable<T>(
  source: () => AiInterceptorResult,
  signal?: AbortSignal,
): AsyncIterable<T> {
  return {
    async *[Symbol.asyncIterator]() {
      const result = source();
      const resolved = isThenable(result) ? await result : result;

      if (isAsyncIterable(resolved)) {
        const iterator = resolved[Symbol.asyncIterator]();
        try {
          while (true) {
            if (signal?.aborted) {
              return;
            }
            const step = await iterator.next();
            if (step.done) {
              return;
            }
            yield step.value as T;
          }
        } finally {
          await iterator.return?.();
        }
      }

      if (signal?.aborted) {
        return;
      }

      if (resolved !== undefined) {
        yield resolved as T;
      }
    },
  };
}

function resolveToolTurnInput(request: AiInterceptorRequest): AiToolTurnInput {
  const base = request.input as AiToolTurnInput;
  if (request.tools && request.tools !== base.tools) {
    return {
      ...base,
      tools: request.tools,
    };
  }
  return base;
}

function buildForwardedPromptOptions(
  signal: AbortSignal | undefined,
  originalOptions: AiPromptOptions | undefined,
): AiPromptOptions | undefined {
  const effectiveSignal = signal ?? originalOptions?.signal;
  const onReasoningDelta = originalOptions?.onReasoningDelta;
  const onCitation = originalOptions?.onCitation;
  if (!effectiveSignal && !onReasoningDelta && !onCitation) {
    return undefined;
  }
  return {
    ...(effectiveSignal ? { signal: effectiveSignal } : {}),
    ...(onReasoningDelta ? { onReasoningDelta } : {}),
    ...(onCitation ? { onCitation } : {}),
  };
}

/**
 * Wraps an `AiSession` with a composed functional interceptor chain.
 * Returns `baseSession` unchanged when `context.interceptors` is empty.
 */
export function wrapAiSessionWithInterceptors(
  baseSession: AiSession,
  context: AiInterceptorSessionContext,
): AiSession {
  const { interceptors, providerId, model, tools: sessionTools, injector } = context;
  if (interceptors.length === 0) {
    return baseSession;
  }

  let shortCircuitUsage: AiTurnUsage | undefined;

  const createRequest = (
    operation: AiInterceptorOperation,
    input: AiPromptInput | AiToolTurnInput,
    options?: AiPromptOptions,
    extra?: {
      readonly responseConstraint?: object;
      readonly tools?: readonly AnyAiToolDescriptor[];
    },
  ): AiInterceptorRequest => ({
    operation,
    providerId,
    ...(model !== undefined ? { model } : {}),
    input,
    ...(extra?.responseConstraint !== undefined
      ? { responseConstraint: extra.responseConstraint }
      : {}),
    ...(extra?.tools !== undefined
      ? { tools: extra.tools }
      : sessionTools !== undefined
        ? { tools: sessionTools }
        : {}),
    ...(options?.signal ? { signal: options.signal } : {}),
    session: wrappedSession,
  });

  const executeUnary = <T>(
    initialRequest: AiInterceptorRequest,
    terminal: (req: AiInterceptorRequest) => Promise<T>,
  ): Promise<T> => {
    let providerInvoked = false;

    const dispatch = (index: number, currentRequest: AiInterceptorRequest): Promise<unknown> => {
      if (index >= interceptors.length) {
        providerInvoked = true;
        shortCircuitUsage = undefined;
        try {
          return Promise.resolve(terminal(currentRequest));
        } catch (err) {
          return Promise.reject(err);
        }
      }

      const interceptor = interceptors[index];
      try {
        const result = invokeInContext(injector, () =>
          interceptor(currentRequest, (nextRequest) => dispatch(index + 1, nextRequest)),
        );
        return Promise.resolve(result);
      } catch (err) {
        return Promise.reject(err);
      }
    };

    return dispatch(0, initialRequest).then((value) => {
      if (!providerInvoked) {
        shortCircuitUsage = { durationMs: 0 };
      }
      return value as T;
    });
  };

  const executeStreaming = <T>(
    initialRequest: AiInterceptorRequest,
    terminal: (req: AiInterceptorRequest) => AsyncIterable<T>,
  ): AsyncIterable<T> => {
    let providerInvoked = false;

    const dispatch = (
      index: number,
      currentRequest: AiInterceptorRequest,
    ): AsyncIterable<unknown> => {
      if (index >= interceptors.length) {
        providerInvoked = true;
        shortCircuitUsage = undefined;
        return toAsyncIterable(() => terminal(currentRequest), currentRequest.signal);
      }

      const interceptor = interceptors[index];
      return toAsyncIterable(
        () =>
          invokeInContext(injector, () =>
            interceptor(currentRequest, (nextRequest) => dispatch(index + 1, nextRequest)),
          ),
        currentRequest.signal,
      );
    };

    return {
      async *[Symbol.asyncIterator]() {
        const iterable = dispatch(0, initialRequest);
        const iterator = iterable[Symbol.asyncIterator]();
        let completed = false;
        try {
          while (true) {
            if (initialRequest.signal?.aborted) {
              return;
            }
            const step = await iterator.next();
            if (step.done) {
              completed = true;
              return;
            }
            yield step.value as T;
          }
        } finally {
          await iterator.return?.();
          if (completed && !providerInvoked && !initialRequest.signal?.aborted) {
            shortCircuitUsage = { durationMs: 0, timeToFirstTokenMs: 0 };
          }
        }
      },
    };
  };

  const wrappedSession: AiSession = {
    get contextUsage(): number | undefined {
      return baseSession.contextUsage;
    },
    get contextWindow(): number | undefined {
      return baseSession.contextWindow;
    },
    get lastTurnUsage(): AiTurnUsage | undefined {
      return shortCircuitUsage ?? baseSession.lastTurnUsage;
    },
    get cumulativeUsage(): AiCumulativeUsage | undefined {
      return baseSession.cumulativeUsage;
    },
    get inputTokens(): number | undefined {
      return baseSession.inputTokens;
    },
    get outputTokens(): number | undefined {
      return baseSession.outputTokens;
    },
    get totalTokens(): number | undefined {
      return baseSession.totalTokens;
    },
    get finishReason(): AiFinishReason | undefined {
      return baseSession.finishReason;
    },
    get lastTurnReasoning(): string | undefined {
      return baseSession.lastTurnReasoning;
    },
    get lastTurnCitations(): readonly AiCitation[] | undefined {
      return baseSession.lastTurnCitations;
    },

    prompt(input: AiPromptInput, options?: AiPromptOptions): Promise<string> {
      const request = createRequest('prompt', input, options);
      return executeUnary<string>(request, (req) =>
        baseSession.prompt(
          req.input as AiPromptInput,
          buildForwardedPromptOptions(req.signal, options),
        ),
      );
    },

    promptStreaming(input: AiPromptInput, options?: AiPromptOptions): AsyncIterable<string> {
      const request = createRequest('promptStreaming', input, options);
      return executeStreaming<string>(request, (req) =>
        baseSession.promptStreaming(
          req.input as AiPromptInput,
          buildForwardedPromptOptions(req.signal, options),
        ),
      );
    },

    promptStructured<T>(
      input: AiPromptInput,
      responseConstraint: object,
      options?: AiPromptOptions,
    ): Promise<T> {
      const request = createRequest('promptStructured', input, options, { responseConstraint });
      return executeUnary<T>(request, (req) =>
        baseSession.promptStructured<T>(
          req.input as AiPromptInput,
          req.responseConstraint ?? responseConstraint,
          buildForwardedPromptOptions(req.signal, options),
        ),
      );
    },

    ...(typeof baseSession.promptStructuredStreaming === 'function'
      ? {
          promptStructuredStreaming<T>(
            input: AiPromptInput,
            responseConstraint: object,
            options?: AiPromptOptions,
          ): AsyncIterable<DeepPartial<T>> {
            const request = createRequest('promptStructuredStreaming', input, options, {
              responseConstraint,
            });
            return executeStreaming<DeepPartial<T>>(request, (req) =>
              baseSession.promptStructuredStreaming!<T>(
                req.input as AiPromptInput,
                req.responseConstraint ?? responseConstraint,
                buildForwardedPromptOptions(req.signal, options),
              ),
            );
          },
        }
      : {}),

    ...(typeof baseSession.promptToolTurn === 'function'
      ? {
          promptToolTurn(
            input: AiToolTurnInput,
            options?: AiPromptOptions,
          ): Promise<AiAgentTurnResult> {
            const request = createRequest('promptToolTurn', input, options, {
              tools: input.tools,
            });
            return executeUnary<AiAgentTurnResult>(request, (req) =>
              baseSession.promptToolTurn!(
                resolveToolTurnInput(req),
                buildForwardedPromptOptions(req.signal, options),
              ),
            );
          },
        }
      : {}),

    ...(typeof baseSession.promptToolTurnStreaming === 'function'
      ? {
          promptToolTurnStreaming(
            input: AiToolTurnInput,
            options?: AiPromptOptions,
          ): AsyncIterable<AiAgentTurnResult> {
            const request = createRequest('promptToolTurnStreaming', input, options, {
              tools: input.tools,
            });
            return executeStreaming<AiAgentTurnResult>(request, (req) =>
              baseSession.promptToolTurnStreaming!(
                resolveToolTurnInput(req),
                buildForwardedPromptOptions(req.signal, options),
              ),
            );
          },
        }
      : {}),

    ...(typeof baseSession.measureContextUsage === 'function'
      ? {
          measureContextUsage(input: AiPromptInput, options?: AiPromptOptions): Promise<number> {
            return baseSession.measureContextUsage!(input, options);
          },
        }
      : {}),

    ...(typeof baseSession.append === 'function'
      ? {
          append(input: AiPromptInput, options?: AiPromptOptions): Promise<void> {
            return baseSession.append!(input, options);
          },
        }
      : {}),

    ...(typeof baseSession.onContextOverflow === 'function'
      ? {
          onContextOverflow(listener: () => void): () => void {
            return baseSession.onContextOverflow!(listener);
          },
        }
      : {}),

    ...(typeof baseSession.clone === 'function'
      ? {
          async clone(options?: AiPromptOptions): Promise<AiSession> {
            const clonedBase = await baseSession.clone!(options);
            return wrapAiSessionWithInterceptors(clonedBase, context);
          },
        }
      : {}),

    destroy(): void {
      baseSession.destroy();
    },
  };

  return wrappedSession;
}
