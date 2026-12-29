import type { AiStreamFormat } from './providers.types';

function tryParseJsonObject(raw: string): string | Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return raw;
  } catch {
    return raw;
  }
}

async function* readTextChunks(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        return;
      }
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        const chunk = decoder.decode(value, { stream: true });
        if (chunk.length > 0) {
          yield chunk;
        }
      }
    }
    const tail = decoder.decode();
    if (tail.length > 0) {
      yield tail;
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Parses an HTTP `Response` body into normalized string or JSON-object frames
 * according to the requested wire stream format (`sse`, `ndjson`, `json`, `text`).
 */
export async function* parseWireStream(
  response: Response,
  format: AiStreamFormat,
  signal?: AbortSignal,
): AsyncIterable<string | Record<string, unknown>> {
  if (format === 'json') {
    const text = await response.text();
    if (text.trim().length > 0) {
      yield tryParseJsonObject(text);
    }
    return;
  }

  if (!response.body) {
    const text = await response.text();
    if (text.length > 0) {
      yield format === 'text' ? text : tryParseJsonObject(text);
    }
    return;
  }

  if (format === 'text') {
    for await (const chunk of readTextChunks(response.body, signal)) {
      yield chunk;
    }
    return;
  }

  let buffer = '';
  for await (const chunk of readTextChunks(response.body, signal)) {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line.length === 0) {
        continue;
      }

      if (format === 'sse') {
        if (!line.startsWith('data:')) {
          continue;
        }
        const payload = line.slice(5).trim();
        if (payload.length === 0 || payload === '[DONE]') {
          continue;
        }
        yield tryParseJsonObject(payload);
      } else {
        yield tryParseJsonObject(line);
      }
    }
  }

  const remainder = buffer.trim();
  if (remainder.length > 0) {
    if (format === 'sse') {
      if (remainder.startsWith('data:')) {
        const payload = remainder.slice(5).trim();
        if (payload.length > 0 && payload !== '[DONE]') {
          yield tryParseJsonObject(payload);
        }
      }
    } else {
      yield tryParseJsonObject(remainder);
    }
  }
}
