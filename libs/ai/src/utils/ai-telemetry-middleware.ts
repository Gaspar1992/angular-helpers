import type {
  AiMiddlewareCallContext,
  AiMiddlewareOperation,
  AiProviderMiddleware,
  AiTelemetryAttributeValue,
  AiTelemetryErrorEvent,
  AiTelemetryFinishEvent,
  AiTelemetryMiddlewareOptions,
  AiTelemetryStartEvent,
} from '../models/ai.types';

function buildStartEvent(
  operation: AiMiddlewareOperation,
  type: 'generate' | 'stream',
  context: AiMiddlewareCallContext,
  startedAt: number,
): AiTelemetryStartEvent {
  const attributes: Record<string, AiTelemetryAttributeValue> = {
    'gen_ai.operation.name': operation,
  };
  if (context.providerId !== undefined) {
    attributes['gen_ai.provider.name'] = context.providerId;
  }
  if (context.model !== undefined) {
    attributes['gen_ai.request.model'] = context.model;
  }

  return {
    operation,
    type,
    ...(context.providerId !== undefined ? { providerId: context.providerId } : {}),
    providerKind: context.providerKind,
    ...(context.model !== undefined ? { model: context.model } : {}),
    startedAt,
    attributes,
  };
}

function buildFinishEvent(
  startEvent: AiTelemetryStartEvent,
  context: AiMiddlewareCallContext,
  finishedAt: number,
  aborted: boolean,
): AiTelemetryFinishEvent {
  const { inputTokens, outputTokens, totalTokens, finishReason } = context.session;
  const attributes: Record<string, AiTelemetryAttributeValue> = {
    ...startEvent.attributes,
  };
  if (inputTokens !== undefined) {
    attributes['gen_ai.usage.input_tokens'] = inputTokens;
  }
  if (outputTokens !== undefined) {
    attributes['gen_ai.usage.output_tokens'] = outputTokens;
  }
  if (finishReason !== undefined) {
    attributes['gen_ai.response.finish_reasons'] = [finishReason];
  }

  return {
    ...startEvent,
    finishedAt,
    durationMs: Math.max(0, finishedAt - startEvent.startedAt),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(finishReason !== undefined ? { finishReason } : {}),
    aborted,
    attributes,
  };
}

function buildErrorEvent(
  startEvent: AiTelemetryStartEvent,
  finishedAt: number,
  error: unknown,
): AiTelemetryErrorEvent {
  return {
    ...startEvent,
    finishedAt,
    durationMs: Math.max(0, finishedAt - startEvent.startedAt),
    error,
  };
}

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
      const startEvent = buildStartEvent(params.operation, 'generate', context, clock());
      options.onStart?.(startEvent);

      try {
        const result = await doGenerate();
        options.onFinish?.(
          buildFinishEvent(startEvent, context, clock(), Boolean(params.options?.signal?.aborted)),
        );
        return result;
      } catch (error) {
        options.onError?.(buildErrorEvent(startEvent, clock(), error));
        throw error;
      }
    },
    wrapStream: async ({ doStream, params, context }) => {
      const startEvent = buildStartEvent(params.operation, 'stream', context, clock());
      options.onStart?.(startEvent);

      let innerStream: AsyncIterable<unknown>;
      try {
        innerStream = await doStream();
      } catch (error) {
        options.onError?.(buildErrorEvent(startEvent, clock(), error));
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
                  buildFinishEvent(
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
            options.onError?.(buildErrorEvent(startEvent, clock(), error));
            throw error;
          } finally {
            if (typeof iterator.return === 'function') {
              await iterator.return();
            }
            if (!settled) {
              settled = true;
              options.onFinish?.(
                buildFinishEvent(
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
