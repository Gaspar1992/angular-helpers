import type {
  AiInterceptorFn,
  AiInterceptorOperation,
  AiInterceptorRequest,
  AiInterceptorResult,
  AiMiddlewareCallContext,
  AiMiddlewareParams,
  AiProvider,
  AiProviderMiddleware,
  WrapAiProviderOptions,
} from '../models/ai.types';
import { getAiInterceptorSessionMetadata, wrapAiProviderWithInterceptors } from './ai-interceptors';

const STREAMING_OPERATIONS: ReadonlySet<AiInterceptorOperation> = new Set([
  'promptStreaming',
  'promptStructuredStreaming',
  'promptToolTurnStreaming',
]);

/**
 * Tracks adapted `AiInterceptorFn` instances back to their originating
 * `AiProviderMiddleware` so `resolveDiAiInterceptors()` does not duplicate
 * middlewares registered via `withMiddleware()` while still supporting direct
 * `AI_MIDDLEWARE` token registrations.
 */
const ADAPTED_MIDDLEWARE_SOURCES = new WeakMap<AiInterceptorFn, AiProviderMiddleware>();
const ADAPTED_MIDDLEWARE_SYMBOL = Symbol.for('@angular-helpers/ai:adapted-middleware');

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Symbol.asyncIterator in value &&
    typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function'
  );
}

function toAsyncIterableResult(value: unknown): AsyncIterable<unknown> {
  if (isAsyncIterable(value)) {
    return value;
  }
  return (async function* () {
    if (value !== undefined) {
      yield value;
    }
  })();
}

function applyMiddlewareParams(
  request: AiInterceptorRequest,
  params: AiMiddlewareParams,
): AiInterceptorRequest {
  const nextSignal = params.options?.signal ?? params.embeddingOptions?.signal;
  return {
    operation: request.operation,
    providerId: request.providerId,
    ...(request.model !== undefined ? { model: request.model } : {}),
    input: params.input,
    ...(params.responseConstraint !== undefined
      ? { responseConstraint: params.responseConstraint }
      : {}),
    ...(params.embeddingOptions !== undefined
      ? { embeddingOptions: params.embeddingOptions }
      : request.embeddingOptions !== undefined
        ? { embeddingOptions: request.embeddingOptions }
        : {}),
    ...(request.tools !== undefined ? { tools: request.tools } : {}),
    ...(nextSignal !== undefined ? { signal: nextSignal } : {}),
    session: request.session,
  };
}

/**
 * Adapts a legacy `AiProviderMiddleware` (`transformParams`, `wrapGenerate`, `wrapStream`)
 * into a functional `AiInterceptorFn` executed on the unified interceptor pipeline.
 *
 * @internal
 */
export function adaptAiMiddlewareToInterceptor(middleware: AiProviderMiddleware): AiInterceptorFn {
  const interceptor: AiInterceptorFn = (request, next) => {
    const isStream = STREAMING_OPERATIONS.has(request.operation);
    const metadata = getAiInterceptorSessionMetadata(request.session);
    const context: AiMiddlewareCallContext = {
      ...(request.providerId !== null ? { providerId: request.providerId } : {}),
      providerKind: metadata?.providerKind ?? 'fallback',
      ...(request.model !== undefined ? { model: request.model } : {}),
      sessionOptions: metadata?.sessionOptions ?? {},
      session: request.session,
    };

    const initialParams: AiMiddlewareParams = {
      operation: request.operation,
      input: request.input,
      ...(request.responseConstraint !== undefined
        ? { responseConstraint: request.responseConstraint }
        : {}),
      ...(request.embeddingOptions !== undefined
        ? { embeddingOptions: request.embeddingOptions }
        : {}),
      ...(request.signal !== undefined ? { options: { signal: request.signal } } : {}),
    };

    if (!isStream) {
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
        const nextRequest =
          nextParams === initialParams ? request : applyMiddlewareParams(request, nextParams);
        return runGenerate(nextParams, nextRequest);
      })();
    }

    const runStream = (
      nextParams: AiMiddlewareParams,
      nextRequest: AiInterceptorRequest,
    ): AsyncIterable<unknown> | Promise<AsyncIterable<unknown>> => {
      const invokeDownstream = (): AsyncIterable<unknown> | Promise<AsyncIterable<unknown>> => {
        const downstream = next(nextRequest);
        if (isAsyncIterable(downstream)) {
          return downstream;
        }
        return Promise.resolve(downstream).then(toAsyncIterableResult);
      };

      if (middleware.wrapStream) {
        return middleware.wrapStream({
          params: nextParams,
          context,
          doStream: () => invokeDownstream(),
        });
      }

      return invokeDownstream();
    };

    if (!middleware.transformParams) {
      return runStream(initialParams, request);
    }

    return (async (): Promise<AsyncIterable<unknown>> => {
      const nextParams = await middleware.transformParams!({
        params: initialParams,
        type: 'stream',
        context,
      });
      const nextRequest =
        nextParams === initialParams ? request : applyMiddlewareParams(request, nextParams);
      return runStream(nextParams, nextRequest);
    })();
  };

  ADAPTED_MIDDLEWARE_SOURCES.set(interceptor, middleware);
  Object.defineProperty(interceptor, ADAPTED_MIDDLEWARE_SYMBOL, {
    value: middleware,
    enumerable: false,
    configurable: false,
  });
  return interceptor;
}

/**
 * Combines DI-registered `AI_INTERCEPTORS` (which already include middlewares
 * registered via `withMiddleware()` in registration order) with any standalone
 * `AI_MIDDLEWARE` entries provided directly without `withMiddleware()`.
 *
 * @internal
 */
export function resolveDiAiInterceptors(
  interceptors: readonly AiInterceptorFn[] | null | undefined,
  middlewares: readonly AiProviderMiddleware[] | null | undefined,
): readonly AiInterceptorFn[] {
  const base = interceptors ? interceptors.slice() : [];
  if (!middlewares || middlewares.length === 0) {
    return base;
  }

  const adaptedSources = new Set<AiProviderMiddleware>();
  for (const fn of base) {
    const source = ADAPTED_MIDDLEWARE_SOURCES.get(fn);
    if (source) {
      adaptedSources.add(source);
    }
  }

  for (const middleware of middlewares) {
    if (!adaptedSources.has(middleware)) {
      base.push(adaptAiMiddlewareToInterceptor(middleware));
    }
  }

  return base;
}

/**
 * Wraps an `AiProvider` with one or more composable `AiProviderMiddleware` hooks.
 *
 * Backed by the unified functional interceptor pipeline via an internal adapter.
 * For new application code, prefer registering functional interceptors via
 * `withAiInterceptors()` inside `provideAi()`.
 *
 * Middlewares execute in deterministic order for `[m1, m2]`:
 * - `transformParams`: `m1` runs first, then `m2` receives `m1`'s output.
 * - `wrapGenerate` / `wrapStream`: `m1` wraps `m2`, which wraps the underlying provider.
 *
 * Cloned sessions automatically retain the same middleware chain.
 */
export function wrapAiProvider(
  provider: AiProvider,
  middleware: AiProviderMiddleware | readonly AiProviderMiddleware[],
  options?: WrapAiProviderOptions,
): AiProvider {
  const list = Array.isArray(middleware) ? middleware : [middleware];
  if (list.length === 0) {
    return provider;
  }

  const interceptors = list.map((item) => adaptAiMiddlewareToInterceptor(item));
  return wrapAiProviderWithInterceptors(
    provider,
    interceptors,
    options?.providerId !== undefined ? { providerId: options.providerId } : undefined,
  );
}
