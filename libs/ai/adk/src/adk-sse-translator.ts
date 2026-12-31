import { EventType, toStructuredEvents, type Event } from '@google/adk';
import type { AiToolCall } from '@angular-helpers/ai';
import type {
  AdkEventTranslationOptions,
  AdkSseFrame,
  AdkSseUsage,
  AdkStreamTranslationState,
} from './adk.types';

/** Terminal SSE sentinel recognized by `httpProxyWireDriver` / `parseWireStream()`. */
export const ADK_SSE_DONE_FRAME = 'data: [DONE]\n\n';

function normalizeArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

function extractUsage(event: Event): AdkSseUsage | undefined {
  const meta = event.usageMetadata;
  if (!meta) {
    return undefined;
  }

  const inputTokens = typeof meta.promptTokenCount === 'number' ? meta.promptTokenCount : undefined;
  const outputTokens =
    typeof meta.candidatesTokenCount === 'number' ? meta.candidatesTokenCount : undefined;
  const contextUsage = typeof meta.totalTokenCount === 'number' ? meta.totalTokenCount : undefined;

  if (inputTokens === undefined && outputTokens === undefined && contextUsage === undefined) {
    return undefined;
  }

  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(contextUsage !== undefined ? { contextUsage } : {}),
  };
}

/**
 * Creates a fresh mutable translation state for a single ADK SSE stream.
 */
export function createAdkStreamTranslationState(): AdkStreamTranslationState {
  return { sawPartialContent: false };
}

/**
 * Translates a single Google ADK `Event` into zero or more SSE frames compatible with
 * `@angular-helpers/ai/providers`'s `httpProxyWireDriver`.
 *
 * Uses ADK's `toStructuredEvents(event)` and handles `StreamingMode.SSE` partial/final
 * deduplication so incremental deltas are not duplicated when the final turn event arrives.
 */
export function translateAdkEventToFrames(
  event: Event,
  options: AdkEventTranslationOptions = {},
  state?: AdkStreamTranslationState,
): AdkSseFrame[] {
  const includeThoughts = options.includeThoughts === true;
  const includeToolEvents = options.includeToolEvents !== false;
  const isPartial = event.partial === true;

  const frames: AdkSseFrame[] = [];
  const toolCalls: AiToolCall[] = [];
  const structuredEvents = toStructuredEvents(event);

  for (const structured of structuredEvents) {
    switch (structured.type) {
      case EventType.CONTENT: {
        if (structured.content.length === 0) {
          break;
        }
        if (isPartial) {
          if (state) {
            state.sawPartialContent = true;
          }
          frames.push({ text: structured.content });
        } else if (!state?.sawPartialContent) {
          frames.push({ text: structured.content });
        }
        break;
      }
      case EventType.THOUGHT: {
        if (includeThoughts && structured.content.length > 0) {
          frames.push({ thought: structured.content });
        }
        break;
      }
      case EventType.TOOL_CALL: {
        if (includeToolEvents && typeof structured.call.name === 'string' && structured.call.name) {
          toolCalls.push({
            id: typeof structured.call.id === 'string' ? structured.call.id : '',
            name: structured.call.name,
            args: normalizeArgs(structured.call.args),
          });
        }
        break;
      }
      case EventType.TOOL_RESULT: {
        if (state) {
          state.sawPartialContent = false;
        }
        if (includeToolEvents) {
          frames.push({
            toolResult: {
              ...(typeof structured.result.id === 'string' ? { id: structured.result.id } : {}),
              name: typeof structured.result.name === 'string' ? structured.result.name : '',
              response: structured.result.response,
            },
          });
        }
        break;
      }
      case EventType.ERROR: {
        frames.push({
          error: {
            message: structured.error.message || 'ADK agent execution failed.',
          },
        });
        break;
      }
      case EventType.FINISHED: {
        if (state) {
          state.sawPartialContent = false;
        }
        break;
      }
      default:
        break;
    }
  }

  if (toolCalls.length > 0) {
    frames.push({ toolCalls });
  }

  const usage = extractUsage(event);
  if (usage) {
    frames.push({ usage });
  }

  return frames;
}

/**
 * Formats an `AdkSseFrame` as a standard Server-Sent Events `data:` frame.
 */
export function formatSseDataFrame(frame: AdkSseFrame): string {
  return `data: ${JSON.stringify(frame)}\n\n`;
}
