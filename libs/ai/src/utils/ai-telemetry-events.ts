import type {
  AiMiddlewareOperation,
  AiProviderKind,
  AiSession,
  AiTelemetryAttributeValue,
  AiTelemetryErrorEvent,
  AiTelemetryFinishEvent,
  AiTelemetryStartEvent,
} from '../models/ai.types';

/** @internal */
export interface AiTelemetryEventContext {
  readonly providerId?: string;
  readonly providerKind: Exclude<AiProviderKind, 'none'>;
  readonly model?: string;
  readonly session: AiSession;
}

/** @internal */
export function buildTelemetryStartEvent(
  operation: AiMiddlewareOperation,
  type: 'generate' | 'stream',
  context: AiTelemetryEventContext,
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

/** @internal */
export function buildTelemetryFinishEvent(
  startEvent: AiTelemetryStartEvent,
  context: AiTelemetryEventContext,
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

/** @internal */
export function buildTelemetryErrorEvent(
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
