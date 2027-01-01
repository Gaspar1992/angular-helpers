import type { AiInterceptorFn, AiTelemetryMiddlewareOptions } from '../models/ai.types';
import {
  isAsyncIterableValue,
  isStreamingAiOperation,
  isThenableValue,
} from './ai-interceptor-helpers';
import { getAiInterceptorSessionMetadata } from './ai-interceptors';
import {
  type AiTelemetryEventContext,
  buildTelemetryErrorEvent,
  buildTelemetryFinishEvent,
  buildTelemetryStartEvent,
} from './ai-telemetry-events';

/** Options for `createAiTelemetryInterceptor()`. */
export type AiTelemetryInterceptorOptions = AiTelemetryMiddlewareOptions;

/**
 * Creates a lightweight, tree-shakable functional `AiInterceptorFn` for OpenTelemetry
 * GenAI observability that emits `onStart`, `onFinish`, and `onError` lifecycle callbacks
 * with provider ID, model, duration, token usage, finish reason, and `gen_ai.*` attributes
 * across unary, streaming, and short-circuited turns — with zero runtime dependencies.
 */
export function createAiTelemetryInterceptor(
  options: AiTelemetryInterceptorOptions,
): AiInterceptorFn {
  const clock = options.now ?? Date.now;

  return (request, next) => {
    const isStream = isStreamingAiOperation(request.operation);
    const metadata = getAiInterceptorSessionMetadata(request.session);
    const context: AiTelemetryEventContext = {
      ...(request.providerId !== null ? { providerId: request.providerId } : {}),
      providerKind: metadata?.providerKind ?? 'fallback',
      ...(request.model !== undefined ? { model: request.model } : {}),
      session: request.session,
    };

    if (!isStream) {
      return (async (): Promise<unknown> => {
        const startEvent = buildTelemetryStartEvent(
          request.operation,
          'generate',
          context,
          clock(),
        );
        options.onStart?.(startEvent);

        try {
          const result = await Promise.resolve(next(request));
          options.onFinish?.(
            buildTelemetryFinishEvent(
              startEvent,
              context,
              clock(),
              Boolean(request.signal?.aborted),
            ),
          );
          return result;
        } catch (error) {
          options.onError?.(buildTelemetryErrorEvent(startEvent, clock(), error));
          throw error;
        }
      })();
    }

    return {
      async *[Symbol.asyncIterator](): AsyncIterator<unknown> {
        const startEvent = buildTelemetryStartEvent(request.operation, 'stream', context, clock());
        options.onStart?.(startEvent);

        let downstream: unknown;
        try {
          const raw = next(request);
          downstream = isThenableValue(raw) ? await raw : raw;
        } catch (error) {
          options.onError?.(buildTelemetryErrorEvent(startEvent, clock(), error));
          throw error;
        }

        if (!isAsyncIterableValue(downstream)) {
          if (downstream !== undefined) {
            yield downstream;
          }
          options.onFinish?.(
            buildTelemetryFinishEvent(
              startEvent,
              context,
              clock(),
              Boolean(request.signal?.aborted),
            ),
          );
          return;
        }

        const iterator = downstream[Symbol.asyncIterator]();
        let settled = false;
        try {
          while (true) {
            const step = await iterator.next();
            if (step.done) {
              settled = true;
              options.onFinish?.(
                buildTelemetryFinishEvent(
                  startEvent,
                  context,
                  clock(),
                  Boolean(request.signal?.aborted),
                ),
              );
              return;
            }
            yield step.value;
          }
        } catch (error) {
          settled = true;
          options.onError?.(buildTelemetryErrorEvent(startEvent, clock(), error));
          throw error;
        } finally {
          if (typeof iterator.return === 'function') {
            await iterator.return();
          }
          if (!settled) {
            settled = true;
            options.onFinish?.(
              buildTelemetryFinishEvent(
                startEvent,
                context,
                clock(),
                Boolean(request.signal?.aborted),
              ),
            );
          }
        }
      },
    };
  };
}
