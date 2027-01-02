import { type Injector, runInInjectionContext } from '@angular/core';
import {
  type AiEmbeddingBatchResult,
  type AiEmbeddingOptions,
  type AiEmbeddingProvider,
  type AiEmbeddingResult,
  type AiEmbeddingUsage,
  type AiFinishReason,
  type AiInterceptorFn,
  type AiInterceptorRequest,
  type AiInterceptorResult,
  type AiMiddlewareCallContext,
  type AiMiddlewareParams,
  type AiProviderMiddleware,
  type AiSession,
  type AiTurnUsage,
  createAbortErrorFromReason,
  isAbortError,
} from '@angular-helpers/ai';
import type { AiRegisteredEmbeddingProvider } from '../rag.types';

const ADAPTED_MIDDLEWARE_SYMBOL = Symbol.for('@angular-helpers/ai:adapted-middleware');

/**
 * Tracks `AiEmbeddingProvider` instances that already have DI interceptors or
 * failover routing applied so primitives do not double-wrap them.
 */
const DI_WRAPPED_EMBEDDING_PROVIDERS = new WeakSet<AiEmbeddingProvider>();

export interface WrapEmbeddingProviderOptions {
  readonly providerId?: string;
  readonly injector?: Injector | null;
}

interface EmbeddingSessionMetrics {
  inputTokens?: number;
  totalTokens?: number;
  lastTurnUsage?: AiTurnUsage;
  finishReason?: AiFinishReason;
}

function createSyntheticEmbeddingSession(metrics: EmbeddingSessionMetrics): AiSession {
  const unsupported = (method: string): never => {
    throw new Error(`AiSession.${method}() is not supported on embedding interceptor requests.`);
  };

  return {
    get inputTokens(): number | undefined {
      return metrics.inputTokens;
    },
    get totalTokens(): number | undefined {
      return metrics.totalTokens;
    },
    get lastTurnUsage(): AiTurnUsage | undefined {
      return metrics.lastTurnUsage;
    },
    get finishReason(): AiFinishReason | undefined {
      return metrics.finishReason;
    },
    prompt: () => unsupported('prompt'),
    promptStreaming: () => unsupported('promptStreaming'),
    promptStructured: () => unsupported('promptStructured'),
    destroy: () => {
      // No-op for stateless embedding calls.
    },
  };
}

function invokeInContext<T>(injector: Injector | null | undefined, fn: () => T): T {
  if (injector) {
    return runInInjectionContext(injector, fn);
  }
  return fn();
}

function buildForwardedEmbeddingOptions(
  request: AiInterceptorRequest,
  originalOptions: AiEmbeddingOptions | undefined,
): AiEmbeddingOptions | undefined {
  const base = request.embeddingOptions ?? originalOptions;
  const effectiveSignal = request.signal ?? base?.signal;
  const effectiveModel = base?.model ?? request.model;

  if (!base && effectiveSignal === undefined && effectiveModel === undefined) {
    return undefined;
  }

  return {
    ...base,
    ...(effectiveModel !== undefined ? { model: effectiveModel } : {}),
    ...(effectiveSignal !== undefined ? { signal: effectiveSignal } : {}),
  };
}

function syncEmbeddingMetrics(
  metrics: EmbeddingSessionMetrics,
  usage: AiEmbeddingUsage | undefined,
  durationMs: number,
): void {
  metrics.inputTokens = usage?.inputTokens;
  metrics.totalTokens = usage?.totalTokens;
  metrics.finishReason = 'stop';
  metrics.lastTurnUsage = {
    ...(usage?.inputTokens !== undefined ? { inputTokens: usage.inputTokens } : {}),
    ...(usage?.totalTokens !== undefined ? { totalTokens: usage.totalTokens } : {}),
    durationMs,
  };
}

/**
 * Wraps an `AiEmbeddingProvider` so every `embed()` and `embedBatch()` call flows
 * through the provided functional `AiInterceptorFn` chain (including adapted
 * `AiProviderMiddleware` hooks). Returns `provider` unchanged when `interceptors` is empty.
 */
export function wrapEmbeddingProviderWithInterceptors(
  provider: AiEmbeddingProvider,
  interceptors: readonly AiInterceptorFn[],
  options?: WrapEmbeddingProviderOptions,
): AiEmbeddingProvider {
  if (interceptors.length === 0) {
    return provider;
  }

  const frozenInterceptors = interceptors.slice();
  const providerId = options?.providerId ?? provider.id;
  const injector = options?.injector;

  const executeIntercepted = <T extends { readonly usage?: AiEmbeddingUsage }>(
    operation: 'embed' | 'embedBatch',
    input: string | readonly string[],
    callOptions: AiEmbeddingOptions | undefined,
    terminal: (request: AiInterceptorRequest) => Promise<T>,
  ): Promise<T> => {
    const metrics: EmbeddingSessionMetrics = {};
    const session = createSyntheticEmbeddingSession(metrics);
    const effectiveModel =
      typeof callOptions?.model === 'string' && callOptions.model.trim().length > 0
        ? callOptions.model
        : provider.model;

    const initialRequest: AiInterceptorRequest = {
      operation,
      providerId: providerId ?? null,
      ...(effectiveModel !== undefined ? { model: effectiveModel } : {}),
      input,
      ...(callOptions !== undefined ? { embeddingOptions: callOptions } : {}),
      ...(callOptions?.signal !== undefined ? { signal: callOptions.signal } : {}),
      session,
    };

    let providerInvoked = false;

    const dispatch = (index: number, currentRequest: AiInterceptorRequest): Promise<unknown> => {
      if (index >= frozenInterceptors.length) {
        providerInvoked = true;
        const startedAt = Date.now();
        try {
          return Promise.resolve(terminal(currentRequest)).then(
            (result) => {
              syncEmbeddingMetrics(metrics, result?.usage, Math.max(0, Date.now() - startedAt));
              return result;
            },
            (err: unknown) => {
              metrics.finishReason = 'error';
              throw err;
            },
          );
        } catch (err: unknown) {
          metrics.finishReason = 'error';
          return Promise.reject(err);
        }
      }

      const interceptor = frozenInterceptors[index];
      try {
        const result = invokeInContext(injector, () =>
          interceptor(currentRequest, (nextRequest) => dispatch(index + 1, nextRequest)),
        );
        return Promise.resolve(result);
      } catch (err: unknown) {
        return Promise.reject(err);
      }
    };

    return dispatch(0, initialRequest).then((value) => {
      if (!providerInvoked) {
        const usage = (value as { readonly usage?: AiEmbeddingUsage } | undefined)?.usage;
        syncEmbeddingMetrics(metrics, usage, 0);
      }
      return value as T;
    });
  };

  return {
    ...(providerId !== undefined ? { id: providerId } : {}),
    ...(provider.model !== undefined ? { model: provider.model } : {}),
    embed(input: string, callOptions?: AiEmbeddingOptions): Promise<AiEmbeddingResult> {
      return executeIntercepted<AiEmbeddingResult>('embed', input, callOptions, (req) =>
        provider.embed(req.input as string, buildForwardedEmbeddingOptions(req, callOptions)),
      );
    },
    embedBatch(
      inputs: readonly string[],
      callOptions?: AiEmbeddingOptions,
    ): Promise<AiEmbeddingBatchResult> {
      return executeIntercepted<AiEmbeddingBatchResult>('embedBatch', inputs, callOptions, (req) =>
        provider.embedBatch(
          req.input as readonly string[],
          buildForwardedEmbeddingOptions(req, callOptions),
        ),
      );
    },
  };
}

function adaptStandaloneMiddlewareForEmbeddings(middleware: AiProviderMiddleware): AiInterceptorFn {
  return (request, next): AiInterceptorResult => {
    const context: AiMiddlewareCallContext = {
      ...(request.providerId !== null ? { providerId: request.providerId } : {}),
      providerKind: 'fallback',
      ...(request.model !== undefined ? { model: request.model } : {}),
      sessionOptions: {},
      session: request.session,
    };

    const initialParams: AiMiddlewareParams = {
      operation: request.operation,
      input: request.input,
      ...(request.embeddingOptions !== undefined
        ? { embeddingOptions: request.embeddingOptions }
        : {}),
      ...(request.signal !== undefined ? { options: { signal: request.signal } } : {}),
    };

    const runGenerate = (
      nextParams: AiMiddlewareParams,
      nextRequest: AiInterceptorRequest,
    ): AiInterceptorResult => {
      if (middleware.wrapGenerate) {
        return middleware.wrapGenerate({
          params: nextParams,
          context,
          doGenerate: () => Promise.resolve(next(nextRequest)),
        });
      }
      return next(nextRequest);
    };

    if (!middleware.transformParams) {
      return runGenerate(initialParams, request);
    }

    return (async (): Promise<unknown> => {
      const nextParams = await middleware.transformParams!({
        params: initialParams,
        type: 'generate',
        context,
      });
      if (nextParams === initialParams) {
        return runGenerate(nextParams, request);
      }
      const nextSignal = nextParams.options?.signal ?? nextParams.embeddingOptions?.signal;
      const nextRequest: AiInterceptorRequest = {
        operation: request.operation,
        providerId: request.providerId,
        ...(request.model !== undefined ? { model: request.model } : {}),
        input: nextParams.input,
        ...(nextParams.embeddingOptions !== undefined
          ? { embeddingOptions: nextParams.embeddingOptions }
          : request.embeddingOptions !== undefined
            ? { embeddingOptions: request.embeddingOptions }
            : {}),
        ...(nextSignal !== undefined ? { signal: nextSignal } : {}),
        session: request.session,
      };
      return runGenerate(nextParams, nextRequest);
    })();
  };
}

/**
 * Combines DI-registered `AI_INTERCEPTORS` (which already include middlewares
 * registered via `withMiddleware()` in registration order) with any standalone
 * `AI_MIDDLEWARE` entries provided directly without `withMiddleware()`.
 *
 * @internal
 */
export function resolveEmbeddingInterceptors(
  interceptors: readonly AiInterceptorFn[] | null | undefined,
  middlewares: readonly AiProviderMiddleware[] | null | undefined,
): readonly AiInterceptorFn[] {
  const base = interceptors ? interceptors.slice() : [];
  if (!middlewares || middlewares.length === 0) {
    return base;
  }

  const adaptedSources = new Set<AiProviderMiddleware>();
  for (const fn of base) {
    const source = (fn as unknown as Record<symbol, AiProviderMiddleware | undefined>)[
      ADAPTED_MIDDLEWARE_SYMBOL
    ];
    if (source) {
      adaptedSources.add(source);
    }
  }

  for (const middleware of middlewares) {
    if (!adaptedSources.has(middleware)) {
      base.push(adaptStandaloneMiddlewareForEmbeddings(middleware));
    }
  }

  return base;
}

/**
 * Applies DI-registered interceptors/middlewares to an `AiEmbeddingProvider` once,
 * preventing double-wrapping across provider registration and primitive injection.
 *
 * @internal
 */
export function applyDiEmbeddingInterceptors(
  provider: AiEmbeddingProvider,
  interceptors: readonly AiInterceptorFn[] | null | undefined,
  injector?: Injector | null,
  providerId?: string,
): AiEmbeddingProvider {
  if (!interceptors || interceptors.length === 0 || DI_WRAPPED_EMBEDDING_PROVIDERS.has(provider)) {
    return provider;
  }
  const wrapped = wrapEmbeddingProviderWithInterceptors(provider, interceptors, {
    ...(providerId !== undefined ? { providerId } : {}),
    injector,
  });
  DI_WRAPPED_EMBEDDING_PROVIDERS.add(wrapped);
  return wrapped;
}

async function executeWithFailover<T>(
  entries: readonly AiRegisteredEmbeddingProvider[],
  signal: AbortSignal | undefined,
  invoke: (provider: AiEmbeddingProvider) => Promise<T>,
): Promise<T> {
  if (signal?.aborted) {
    throw createAbortErrorFromReason(signal.reason);
  }

  let lastError: unknown;
  for (let i = 0; i < entries.length; i += 1) {
    if (signal?.aborted) {
      throw createAbortErrorFromReason(signal.reason);
    }
    try {
      return await invoke(entries[i].provider);
    } catch (err: unknown) {
      if (signal?.aborted || isAbortError(err)) {
        throw err;
      }
      lastError = err;
    }
  }

  throw lastError;
}

/**
 * Creates a composite `AiEmbeddingProvider` that attempts registered providers in
 * order, failing over on non-abort errors and cancelling immediately when aborted.
 *
 * Each entry's provider is expected to already have its own DI interceptors applied
 * (with its own `providerId`), so the composite router itself is marked as wrapped
 * to avoid double-invoking interceptors.
 *
 * @internal
 */
export function createFailoverEmbeddingProvider(
  entries: readonly AiRegisteredEmbeddingProvider[],
): AiEmbeddingProvider {
  if (entries.length === 1) {
    return entries[0].provider;
  }

  const frozenEntries = entries.slice();
  const primary = frozenEntries[0];

  const failoverProvider: AiEmbeddingProvider = {
    ...(primary?.id !== undefined ? { id: primary.id } : {}),
    ...(primary?.provider.model !== undefined ? { model: primary.provider.model } : {}),
    embed(input: string, options?: AiEmbeddingOptions): Promise<AiEmbeddingResult> {
      return executeWithFailover(frozenEntries, options?.signal, (provider) =>
        provider.embed(input, options),
      );
    },
    embedBatch(
      inputs: readonly string[],
      options?: AiEmbeddingOptions,
    ): Promise<AiEmbeddingBatchResult> {
      return executeWithFailover(frozenEntries, options?.signal, (provider) =>
        provider.embedBatch(inputs, options),
      );
    },
  };

  DI_WRAPPED_EMBEDDING_PROVIDERS.add(failoverProvider);
  return failoverProvider;
}
