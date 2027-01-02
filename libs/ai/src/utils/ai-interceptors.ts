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
  AiProvider,
  AiProviderKind,
  AiSession,
  AiSessionOptions,
  AiToolTurnInput,
  AiTurnUsage,
  AnyAiToolDescriptor,
  DeepPartial,
} from '../models/ai.types';

export interface AiInterceptorSessionMetadata {
  readonly providerKind: Exclude<AiProviderKind, 'none'>;
  readonly sessionOptions: Readonly<AiSessionOptions>;
}

export interface AiInterceptorSessionContext {
  readonly providerId: string | null;
  readonly model?: string;
  readonly tools?: readonly AnyAiToolDescriptor[];
  readonly interceptors: readonly AiInterceptorFn[];
  readonly injector?: Injector | null;
  readonly providerKind?: Exclude<AiProviderKind, 'none'>;
  readonly sessionOptions?: Readonly<AiSessionOptions>;
}

export interface WrapAiProviderWithInterceptorsOptions {
  readonly providerId?: string;
  readonly injector?: Injector | null;
}

const SESSION_INTERCEPTOR_METADATA = new WeakMap<AiSession, AiInterceptorSessionMetadata>();

/**
 * Tracks `AiProvider` instances that already have DI-registered interceptors
 * applied so session controllers do not double-wrap them while still wrapping
 * providers registered outside `provideAi()` (such as `provideAiTesting()`).
 */
const DI_WRAPPED_PROVIDERS = new WeakSet<AiProvider>();

/** @internal */
export function getAiInterceptorSessionMetadata(
  session: AiSession,
): AiInterceptorSessionMetadata | undefined {
  return SESSION_INTERCEPTOR_METADATA.get(session);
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

/** @internal */
export function invokeInContext<T>(injector: Injector | null | undefined, fn: () => T): T {
  if (injector) {
    return runInInjectionContext(injector, fn);
  }
  return fn();
}

function emptyAsyncIterable<T>(): AsyncIterable<T> {
  return {
    [Symbol.asyncIterator](): AsyncIterator<T> {
      return {
        next: () => Promise.resolve({ done: true, value: undefined }),
      };
    },
  };
}

function guardAsyncIterableWithAbort<T>(
  iterable: AsyncIterable<T>,
  signal?: AbortSignal,
): AsyncIterable<T> {
  if (!signal) {
    return iterable;
  }
  return {
    async *[Symbol.asyncIterator]() {
      if (signal.aborted) {
        return;
      }
      const iterator = iterable[Symbol.asyncIterator]();
      try {
        while (true) {
          if (signal.aborted) {
            return;
          }
          const step = await iterator.next();
          if (step.done) {
            return;
          }
          yield step.value;
        }
      } finally {
        await iterator.return?.();
      }
    },
  };
}

function toAsyncIterable<T>(
  source: () => AiInterceptorResult,
  signal?: AbortSignal,
): AsyncIterable<T> {
  return {
    async *[Symbol.asyncIterator]() {
      if (signal?.aborted) {
        return;
      }
      const result = source();
      const resolved = isThenable(result) ? await result : result;
      if (signal?.aborted) {
        return;
      }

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
  let lastTurnWasShortCircuited = false;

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
        lastTurnWasShortCircuited = false;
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
        lastTurnWasShortCircuited = true;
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
        lastTurnWasShortCircuited = false;
        if (currentRequest.signal?.aborted) {
          return emptyAsyncIterable();
        }
        return guardAsyncIterableWithAbort(terminal(currentRequest), currentRequest.signal);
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
            lastTurnWasShortCircuited = true;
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
      return lastTurnWasShortCircuited ? undefined : baseSession.lastTurnReasoning;
    },
    get lastTurnCitations(): readonly AiCitation[] | undefined {
      return lastTurnWasShortCircuited ? undefined : baseSession.lastTurnCitations;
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

  SESSION_INTERCEPTOR_METADATA.set(wrappedSession, {
    providerKind: context.providerKind ?? 'fallback',
    sessionOptions: context.sessionOptions ?? {},
  });

  return wrappedSession;
}

/**
 * Wraps an `AiProvider` so every `createSession()` call (and cloned session)
 * executes through the provided functional `AiInterceptorFn` chain, resolving
 * `model` from `sessionOptions.model` with fallback to `provider.model`.
 */
export function wrapAiProviderWithInterceptors(
  provider: AiProvider,
  interceptors: readonly AiInterceptorFn[],
  options?: WrapAiProviderWithInterceptorsOptions,
): AiProvider {
  if (interceptors.length === 0) {
    return provider;
  }

  const frozenInterceptors = interceptors.slice();
  const providerId = options?.providerId ?? provider.id;
  const injector = options?.injector;

  return {
    kind: provider.kind,
    ...(providerId !== undefined ? { id: providerId } : {}),
    ...(provider.model !== undefined ? { model: provider.model } : {}),
    availability: (availabilityOptions) => provider.availability(availabilityOptions),
    createSession: async (
      sessionOptions: AiSessionOptions = {},
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiSession> => {
      const normalizedOptions: AiSessionOptions = { ...sessionOptions };
      const session = await provider.createSession(normalizedOptions, onDownloadProgress);
      const model =
        typeof normalizedOptions.model === 'string' && normalizedOptions.model.trim().length > 0
          ? normalizedOptions.model
          : provider.model;
      const tools = Array.isArray(normalizedOptions.tools) ? normalizedOptions.tools : undefined;

      return wrapAiSessionWithInterceptors(session, {
        providerId: providerId ?? null,
        ...(model !== undefined ? { model } : {}),
        ...(tools !== undefined ? { tools } : {}),
        interceptors: frozenInterceptors,
        injector,
        providerKind: provider.kind,
        sessionOptions: normalizedOptions,
      });
    },
  };
}

/** @internal */
export function applyDiAiInterceptors(
  provider: AiProvider,
  interceptors: readonly AiInterceptorFn[] | null | undefined,
  injector?: Injector | null,
  providerId?: string,
): AiProvider {
  if (!interceptors || interceptors.length === 0 || DI_WRAPPED_PROVIDERS.has(provider)) {
    return provider;
  }
  const wrapped = wrapAiProviderWithInterceptors(provider, interceptors, {
    ...(providerId !== undefined ? { providerId } : {}),
    injector,
  });
  DI_WRAPPED_PROVIDERS.add(wrapped);
  return wrapped;
}
