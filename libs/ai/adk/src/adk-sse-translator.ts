import { EventType, toStructuredEvents, type Event } from '@google/adk';
import type { AiCitation, AiToolCall } from '@angular-helpers/ai';
import type {
  AdkEventTranslationOptions,
  AdkSseFrame,
  AdkSseUsage,
  AdkStreamTranslationState,
} from './adk.types';

/** Terminal SSE sentinel recognized by `httpProxyWireDriver` / `parseWireStream()`. */
export const ADK_SSE_DONE_FRAME = 'data: [DONE]\n\n';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeArgs(raw: unknown): Record<string, unknown> {
  if (isPlainRecord(raw)) {
    return raw;
  }
  return {};
}

/** Returns a stable deduplication key for an `AiCitation`. */
export function getAdkCitationDedupKey(citation: AiCitation): string {
  const composite = [
    citation.url ?? '',
    citation.title ?? '',
    citation.startIndex ?? '',
    citation.endIndex ?? '',
    citation.snippet ?? '',
  ].join('|');
  if (composite !== '||||') {
    return composite;
  }
  return citation.id ? `id:${citation.id}` : '';
}

function extractCitations(event: Event): AiCitation[] {
  const rawCitations: AiCitation[] = [];

  const groundingMeta = event.groundingMetadata as unknown;
  if (isPlainRecord(groundingMeta)) {
    const rawChunks = Array.isArray(groundingMeta['groundingChunks'])
      ? groundingMeta['groundingChunks']
      : [];
    const chunkCitations = new Map<number, AiCitation>();

    for (let i = 0; i < rawChunks.length; i += 1) {
      const chunk = rawChunks[i];
      if (!isPlainRecord(chunk)) {
        continue;
      }
      const web = isPlainRecord(chunk['web']) ? chunk['web'] : undefined;
      const retrieved = isPlainRecord(chunk['retrievedContext'])
        ? chunk['retrievedContext']
        : undefined;
      const maps = isPlainRecord(chunk['maps']) ? chunk['maps'] : undefined;
      const source = web ?? retrieved ?? maps;
      if (!source) {
        continue;
      }

      const url =
        typeof source['uri'] === 'string' && source['uri'].length > 0 ? source['uri'] : undefined;
      const title =
        typeof source['title'] === 'string' && source['title'].length > 0
          ? source['title']
          : undefined;
      const snippet =
        typeof source['text'] === 'string' && source['text'].length > 0
          ? source['text']
          : undefined;
      if (url !== undefined || title !== undefined || snippet !== undefined) {
        const sourceKind = web ? 'web' : retrieved ? 'retrievedContext' : 'maps';
        chunkCitations.set(i, {
          id: `grounding-${i}`,
          ...(title !== undefined ? { title } : {}),
          ...(url !== undefined ? { url } : {}),
          ...(snippet !== undefined ? { snippet } : {}),
          metadata: { source: sourceKind, chunkIndex: i },
        });
      }
    }

    const referencedChunkIndices = new Set<number>();
    const rawSupports = Array.isArray(groundingMeta['groundingSupports'])
      ? groundingMeta['groundingSupports']
      : [];
    for (const support of rawSupports) {
      if (!isPlainRecord(support)) {
        continue;
      }
      const segment = isPlainRecord(support['segment']) ? support['segment'] : undefined;
      const startIndex =
        typeof segment?.['startIndex'] === 'number' ? segment['startIndex'] : undefined;
      const endIndex = typeof segment?.['endIndex'] === 'number' ? segment['endIndex'] : undefined;
      const segmentText =
        typeof segment?.['text'] === 'string' && segment['text'].length > 0
          ? segment['text']
          : undefined;
      const indices = Array.isArray(support['groundingChunkIndices'])
        ? support['groundingChunkIndices']
        : [];
      for (const idx of indices) {
        if (typeof idx !== 'number') {
          continue;
        }
        const base = chunkCitations.get(idx);
        if (!base) {
          continue;
        }
        referencedChunkIndices.add(idx);
        rawCitations.push({
          ...base,
          ...(base.snippet === undefined && segmentText !== undefined
            ? { snippet: segmentText }
            : {}),
          ...(startIndex !== undefined ? { startIndex } : {}),
          ...(endIndex !== undefined ? { endIndex } : {}),
        });
      }
    }

    for (const [idx, base] of chunkCitations.entries()) {
      if (!referencedChunkIndices.has(idx)) {
        rawCitations.push(base);
      }
    }
  }

  const citationMeta = event.citationMetadata as unknown;
  if (isPlainRecord(citationMeta)) {
    const rawSources = Array.isArray(citationMeta['citationSources'])
      ? citationMeta['citationSources']
      : Array.isArray(citationMeta['citations'])
        ? citationMeta['citations']
        : [];
    for (const src of rawSources) {
      if (!isPlainRecord(src)) {
        continue;
      }
      const url =
        typeof src['uri'] === 'string' && src['uri'].length > 0
          ? src['uri']
          : typeof src['url'] === 'string' && src['url'].length > 0
            ? src['url']
            : undefined;
      const title =
        typeof src['title'] === 'string' && src['title'].length > 0 ? src['title'] : undefined;
      const startIndex = typeof src['startIndex'] === 'number' ? src['startIndex'] : undefined;
      const endIndex = typeof src['endIndex'] === 'number' ? src['endIndex'] : undefined;
      const license =
        typeof src['license'] === 'string' && src['license'].length > 0
          ? src['license']
          : undefined;
      if (
        url !== undefined ||
        title !== undefined ||
        startIndex !== undefined ||
        endIndex !== undefined
      ) {
        rawCitations.push({
          ...(title !== undefined ? { title } : {}),
          ...(url !== undefined ? { url } : {}),
          ...(startIndex !== undefined ? { startIndex } : {}),
          ...(endIndex !== undefined ? { endIndex } : {}),
          ...(license !== undefined ? { metadata: { license } } : {}),
        });
      }
    }
  }

  if (rawCitations.length <= 1) {
    return rawCitations;
  }

  const deduped: AiCitation[] = [];
  const seen = new Set<string>();
  for (const citation of rawCitations) {
    const key = getAdkCitationDedupKey(citation);
    if (key.length > 0 && seen.has(key)) {
      continue;
    }
    if (key.length > 0) {
      seen.add(key);
    }
    deduped.push(citation);
  }
  return deduped;
}

function extractArtifactDelta(raw: unknown): Record<string, number> | undefined {
  if (!isPlainRecord(raw)) {
    return undefined;
  }
  const normalized: Record<string, number> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      normalized[key] = value;
      count += 1;
    }
  }
  return count > 0 ? normalized : undefined;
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
  return {
    sawPartialContent: false,
    sawPartialThought: false,
    lastAuthor: undefined,
  };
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
  const includeActions = options.includeActions === true;
  const isPartial = event.partial === true;

  const currentAuthor =
    typeof event.author === 'string' && event.author.length > 0 ? event.author : undefined;
  if (state && currentAuthor !== undefined) {
    if (state.lastAuthor !== undefined && state.lastAuthor !== currentAuthor) {
      state.sawPartialContent = false;
      state.sawPartialThought = false;
    }
    state.lastAuthor = currentAuthor;
  }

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
        if (!includeThoughts || structured.content.length === 0) {
          break;
        }
        if (isPartial) {
          if (state) {
            state.sawPartialThought = true;
          }
          frames.push({ thought: structured.content });
        } else if (!state?.sawPartialThought) {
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
          state.sawPartialThought = false;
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
          state.sawPartialThought = false;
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

  const citations = extractCitations(event);
  if (citations.length > 0) {
    frames.push({ citations });
  }

  if (includeActions && event.actions) {
    const transferToAgent =
      typeof event.actions.transferToAgent === 'string' && event.actions.transferToAgent.length > 0
        ? event.actions.transferToAgent
        : undefined;
    if (transferToAgent !== undefined) {
      frames.push({
        ...(currentAuthor !== undefined ? { author: currentAuthor } : {}),
        agentTransfer: transferToAgent,
      });
    }

    const artifactDelta = extractArtifactDelta(event.actions.artifactDelta);
    if (artifactDelta !== undefined) {
      frames.push({
        ...(currentAuthor !== undefined ? { author: currentAuthor } : {}),
        artifactDelta,
      });
    }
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
