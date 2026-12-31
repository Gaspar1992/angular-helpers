import type { AiCitation, AiFinishReason, AiPromptMessage, AiToolCall } from '@angular-helpers/ai';
import type { AiWireChunk, AiWireToolCallDelta, AiWireUsage } from '../providers.types';
import { promptInputToText } from '../session-history';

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

/** Returns a stable deduplication key for an `AiCitation`. */
export function getCitationDedupKey(citation: AiCitation): string {
  if (typeof citation.id === 'string' && citation.id.length > 0) {
    return `id:${citation.id}`;
  }
  return [
    citation.url ?? '',
    citation.title ?? '',
    citation.startIndex ?? '',
    citation.endIndex ?? '',
    citation.snippet ?? '',
  ].join('|');
}

/** Normalizes a generic citation record or bare URL string into an `AiCitation`. */
export function normalizeGenericCitation(raw: unknown): AiCitation | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? { url: trimmed } : null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const id =
    typeof rec['id'] === 'string' && rec['id'].length > 0
      ? rec['id']
      : typeof rec['sourceId'] === 'string' && rec['sourceId'].length > 0
        ? rec['sourceId']
        : undefined;
  const title =
    typeof rec['title'] === 'string' && rec['title'].length > 0
      ? rec['title']
      : typeof rec['document_title'] === 'string' && rec['document_title'].length > 0
        ? rec['document_title']
        : typeof rec['filename'] === 'string' && rec['filename'].length > 0
          ? rec['filename']
          : undefined;
  const url =
    typeof rec['url'] === 'string' && rec['url'].length > 0
      ? rec['url']
      : typeof rec['uri'] === 'string' && rec['uri'].length > 0
        ? rec['uri']
        : undefined;
  const snippet =
    typeof rec['snippet'] === 'string' && rec['snippet'].length > 0
      ? rec['snippet']
      : typeof rec['cited_text'] === 'string' && rec['cited_text'].length > 0
        ? rec['cited_text']
        : typeof rec['text'] === 'string' && rec['text'].length > 0
          ? rec['text']
          : undefined;
  const startIndex =
    typeof rec['startIndex'] === 'number'
      ? rec['startIndex']
      : typeof rec['start_index'] === 'number'
        ? rec['start_index']
        : undefined;
  const endIndex =
    typeof rec['endIndex'] === 'number'
      ? rec['endIndex']
      : typeof rec['end_index'] === 'number'
        ? rec['end_index']
        : undefined;
  const metadata =
    typeof rec['metadata'] === 'object' &&
    rec['metadata'] !== null &&
    !Array.isArray(rec['metadata'])
      ? ({ ...(rec['metadata'] as Record<string, unknown>) } as Readonly<Record<string, unknown>>)
      : undefined;

  if (
    id === undefined &&
    title === undefined &&
    url === undefined &&
    snippet === undefined &&
    startIndex === undefined &&
    endIndex === undefined &&
    metadata === undefined
  ) {
    return null;
  }

  return {
    ...(id !== undefined ? { id } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(snippet !== undefined ? { snippet } : {}),
    ...(startIndex !== undefined ? { startIndex } : {}),
    ...(endIndex !== undefined ? { endIndex } : {}),
    ...(metadata !== undefined ? { metadata } : {}),
  };
}

/** Normalizes an array of generic citation records/URLs into `AiCitation[]`. */
export function normalizeCitationList(raw: unknown): AiCitation[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: AiCitation[] = [];
  for (const entry of raw) {
    const normalized = normalizeGenericCitation(entry);
    if (normalized) {
      result.push(normalized);
    }
  }
  return result;
}

/**
 * Assembles a normalized `AiWireChunk` from parsed frame components, returning `null`
 * when text, reasoning, citations, tool calls, tool call deltas, usage, and finish reason are all absent.
 */
export function buildWireChunk(
  text: string | undefined,
  toolCalls: readonly AiToolCall[] = [],
  usage?: AiWireUsage,
  finishReason?: AiFinishReason,
  toolCallDeltas: readonly AiWireToolCallDelta[] = [],
  reasoning?: string,
  citations: readonly AiCitation[] = [],
): AiWireChunk | null {
  const hasText = text !== undefined;
  const hasReasoning = reasoning !== undefined && reasoning.length > 0;
  if (
    !hasText &&
    !hasReasoning &&
    citations.length === 0 &&
    toolCalls.length === 0 &&
    toolCallDeltas.length === 0 &&
    usage === undefined &&
    finishReason === undefined
  ) {
    return null;
  }

  return {
    ...(hasText ? { text } : {}),
    ...(hasReasoning ? { reasoning } : {}),
    ...(citations.length > 0 ? { citations } : {}),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
    ...(toolCallDeltas.length > 0 ? { toolCallDeltas } : {}),
    ...(usage !== undefined ? { usage } : {}),
    ...(finishReason !== undefined ? { finishReason } : {}),
  };
}
