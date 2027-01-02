import type { AiProviderMiddleware, AiTelemetryMiddlewareOptions } from '../models/ai.types';
import {
  buildTelemetryErrorEvent,
  buildTelemetryFinishEvent,
  buildTelemetryStartEvent,
} from './ai-telemetry-events';

/**
 * Creates a lightweight, tree-shakable telemetry observer `AiProviderMiddleware`
 * that emits `onStart`, `onFinish`, and `onError` lifecycle callbacks with
 * provider ID, model, duration, token usage, finish reason, and OpenTelemetry
 * GenAI semantic attributes — without requiring any OpenTelemetry runtime dependency.
 */
export function createAiTelemetryMiddleware(
  options: AiTelemetryMiddlewareOptions,
): AiProviderMiddleware {
  const clock = options.now ?? Date.now;

  return {
    name: 'ai-telemetry',
    wrapGenerate: async ({ doGenerate, params, context }) => {
      const startEvent = buildTelemetryStartEvent(params.operation, 'generate', context, clock());
      options.onStart?.(startEvent);

      try {
        const result = await doGenerate();
        options.onFinish?.(
          buildTelemetryFinishEvent(
            startEvent,
            context,
            clock(),
            Boolean(params.options?.signal?.aborted),
          ),
        );
        return result;
      } catch (error) {
        options.onError?.(buildTelemetryErrorEvent(startEvent, clock(), error));
        throw error;
      }
    },
    wrapStream: async ({ doStream, params, context }) => {
      const startEvent = buildTelemetryStartEvent(params.operation, 'stream', context, clock());
      options.onStart?.(startEvent);

      let innerStream: AsyncIterable<unknown>;
      try {
        innerStream = await doStream();
      } catch (error) {
        options.onError?.(buildTelemetryErrorEvent(startEvent, clock(), error));
        throw error;
      }

      return {
        async *[Symbol.asyncIterator](): AsyncIterator<unknown> {
          const iterator = innerStream[Symbol.asyncIterator]();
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
                    Boolean(params.options?.signal?.aborted),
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
                  Boolean(params.options?.signal?.aborted),
                ),
              );
            }
          }
        },
      };
    },
  };
}
