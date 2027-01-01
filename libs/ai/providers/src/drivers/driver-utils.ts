import type {
  AiFinishReason,
  AiPromptMessage,
  AiToolCall,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import type { AiWireChunk, AiWireToolCallDelta, AiWireUsage } from '../providers.types';
import { promptInputToText } from '../session-history';
import { resolveToolInputSchema } from '../tool-utils';

/**
 * Type guard returning `true` for non-null, non-array plain object records.
 */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Maps plain `AiPromptMessage` entries into `{ role, content }` objects using `promptInputToText`.
 */
export function mapPlainPromptMessages(
  messages: readonly AiPromptMessage[],
): Array<{ readonly role: AiPromptMessage['role']; readonly content: string }> {
  return messages.map((msg) => ({
    role: msg.role,
    content: promptInputToText(msg),
  }));
}

/**
 * Serializes tool descriptors into the proxy wire shape `{ name, description, inputSchema }`.
 */
export function serializeProxyTools(tools: readonly AnyAiToolDescriptor[]): Array<{
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}> {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: resolveToolInputSchema(tool),
  }));
}

/** Options for assembling a normalized `AiWireUsage` snapshot. */
export interface BuildWireUsageInput {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly contextUsage?: number;
  readonly contextWindow?: number;
  /**
   * When `true` and `contextUsage` is omitted, derives `contextUsage` as
   * `(inputTokens ?? 0) + (outputTokens ?? 0)` whenever `inputTokens` or `outputTokens` is defined.
   */
  readonly deriveContextUsageFromTotal?: boolean;
  /**
   * When `true`, omits `contextUsage` unless it is strictly greater than `0`.
   */
  readonly omitZeroContextUsage?: boolean;
  /**
   * When `true`, returns an `AiWireUsage` object even when only `contextWindow` is defined.
   */
  readonly emitWhenOnlyContextWindow?: boolean;
}

/**
 * Assembles a normalized `AiWireUsage` object from extracted token counts,
 * preserving driver-specific total-token fallback and `contextWindow`-only rules.
 */
export function buildWireUsage(input: BuildWireUsageInput): AiWireUsage | undefined {
  const {
    inputTokens,
    outputTokens,
    contextWindow,
    deriveContextUsageFromTotal = false,
    omitZeroContextUsage = false,
    emitWhenOnlyContextWindow = false,
  } = input;

  const hasTokenCounts = inputTokens !== undefined || outputTokens !== undefined;
  let contextUsage =
    input.contextUsage !== undefined
      ? input.contextUsage
      : deriveContextUsageFromTotal && hasTokenCounts
        ? (inputTokens ?? 0) + (outputTokens ?? 0)
        : undefined;

  if (omitZeroContextUsage && contextUsage !== undefined && contextUsage <= 0) {
    contextUsage = undefined;
  }

  const hasAnyUsage =
    hasTokenCounts ||
    contextUsage !== undefined ||
    (emitWhenOnlyContextWindow && contextWindow !== undefined);

  if (!hasAnyUsage) {
    return undefined;
  }

  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(contextUsage !== undefined ? { contextUsage } : {}),
    ...(contextWindow !== undefined ? { contextWindow } : {}),
  };
}

/**
 * Assembles a normalized `AiWireChunk` from parsed frame components, returning `null`
 * when text, tool calls, tool call deltas, usage, and finish reason are all absent.
 */
export function buildWireChunk(
  text: string | undefined,
  toolCalls: readonly AiToolCall[] = [],
  usage?: AiWireUsage,
  finishReason?: AiFinishReason,
  toolCallDeltas: readonly AiWireToolCallDelta[] = [],
): AiWireChunk | null {
  if (
    text === undefined &&
    toolCalls.length === 0 &&
    toolCallDeltas.length === 0 &&
    usage === undefined &&
    finishReason === undefined
  ) {
    return null;
  }

  return {
    ...(text !== undefined ? { text } : {}),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
    ...(toolCallDeltas.length > 0 ? { toolCallDeltas } : {}),
    ...(usage !== undefined ? { usage } : {}),
    ...(finishReason !== undefined ? { finishReason } : {}),
  };
}
