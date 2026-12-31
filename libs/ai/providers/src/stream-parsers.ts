import {
  AiProviderTimeoutError,
  type AiProviderTimeoutKind,
  type AiStreamFormat,
} from './providers.types';

/** Optional stream watchdog and parsing settings for `parseWireStream()`. */
export interface ParseWireStreamOptions {
  /** Maximum wait time (ms) until the first stream chunk arrives. */
  readonly firstChunkMs?: number;
  /** Maximum idle time (ms) between consecutive stream chunks. */
  readonly chunkMs?: number;
  /** Optional callback invoked when a stream timeout triggers. */
  readonly onTimeout?: (error: AiProviderTimeoutError) => void;
  /**
   * When `true` with `format === 'sse'`, preserves SSE `event:` headers by emitting
   * structured `{ event?: string, data: string | Record<string, unknown> }` frames
   * (equivalent to `format === 'sse-events'`).
   */
  readonly includeSseEvent?: boolean;
}

function tryParseJsonValue(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function parseVercelDataLine(line: string): string | Record<string, unknown> {
  const colonIndex = line.indexOf(':');
  if (colonIndex > 0) {
    const prefix = line.slice(0, colonIndex).trim();
    const rawValue = line.slice(colonIndex + 1).trim();
    if (prefix.length > 0) {
      return {
        prefix,
        value: tryParseJsonValue(rawValue),
      };
    }
  }
  return tryParseJsonObject(line);
}

function buildSseEventFrame(
  eventName: string | undefined,
  dataLines: readonly string[],
): Record<string, unknown> | null {
  if (dataLines.length === 0) {
    return null;
  }
  const payload = dataLines.join('\n').trim();
  if (payload.length === 0 || payload === '[DONE]') {
    return null;
  }
  return {
    ...(eventName !== undefined && eventName.length > 0 ? { event: eventName } : {}),
    data: tryParseJsonObject(payload),
  };
}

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

function normalizePositiveMs(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

async function readNextWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal | undefined,
  timeoutKind: AiProviderTimeoutKind | undefined,
  timeoutMs: number | undefined,
  onTimeout: ((error: AiProviderTimeoutError) => void) | undefined,
): Promise<{ result?: ReadableStreamReadResult<Uint8Array>; aborted: boolean }> {
  if (signal?.aborted) {
    if (signal.reason instanceof AiProviderTimeoutError) {
      throw signal.reason;
    }
    return { aborted: true };
  }

  if (!signal && timeoutMs === undefined) {
    return { result: await reader.read(), aborted: false };
  }

  return new Promise<{ result?: ReadableStreamReadResult<Uint8Array>; aborted: boolean }>(
    (resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const cleanup = (): void => {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
        signal?.removeEventListener('abort', onAbort);
      };

      const onAbort = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        if (signal?.reason instanceof AiProviderTimeoutError) {
          reject(signal.reason);
        } else {
          resolve({ aborted: true });
        }
      };

      signal?.addEventListener('abort', onAbort, { once: true });

      if (timeoutMs !== undefined && timeoutKind !== undefined) {
        timer = setTimeout(() => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          const timeoutError = new AiProviderTimeoutError(timeoutKind, timeoutMs);
          onTimeout?.(timeoutError);
          reject(timeoutError);
        }, timeoutMs);
      }

      reader.read().then(
        (result) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve({ result, aborted: false });
        },
        (error: unknown) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          if (signal?.aborted && signal.reason instanceof AiProviderTimeoutError) {
            reject(signal.reason);
            return;
          }
          reject(error);
        },
      );
    },
  );
}

async function readResponseTextWithAbort(
  response: Response,
  signal?: AbortSignal,
): Promise<{ text: string; aborted: boolean }> {
  if (signal?.aborted) {
    if (signal.reason instanceof AiProviderTimeoutError) {
      throw signal.reason;
    }
    return { text: '', aborted: true };
  }

  if (!signal) {
    return { text: await response.text(), aborted: false };
  }

  return new Promise<{ text: string; aborted: boolean }>((resolve, reject) => {
    let settled = false;

    const onAbort = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (signal.reason instanceof AiProviderTimeoutError) {
        reject(signal.reason);
      } else {
        resolve({ text: '', aborted: true });
      }
    };

    signal.addEventListener('abort', onAbort, { once: true });

    response.text().then(
      (text) => {
        if (settled) {
          return;
        }
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve({ text, aborted: false });
      },
      (error: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted && signal.reason instanceof AiProviderTimeoutError) {
          reject(signal.reason);
          return;
        }
        reject(error);
      },
    );
  });
}

async function* readTextChunks(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
  options?: ParseWireStreamOptions,
): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const firstChunkMs = normalizePositiveMs(options?.firstChunkMs);
  const chunkMs = normalizePositiveMs(options?.chunkMs);
  let receivedFirstChunk = false;

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel(signal.reason).catch(() => {});
        if (signal.reason instanceof AiProviderTimeoutError) {
          throw signal.reason;
        }
        return;
      }

      const timeoutKind: AiProviderTimeoutKind | undefined = !receivedFirstChunk
        ? firstChunkMs !== undefined
          ? 'firstChunk'
          : chunkMs !== undefined
            ? 'chunk'
            : undefined
        : chunkMs !== undefined
          ? 'chunk'
          : undefined;
      const timeoutMs = !receivedFirstChunk ? (firstChunkMs ?? chunkMs) : chunkMs;

      let step: { result?: ReadableStreamReadResult<Uint8Array>; aborted: boolean };
      try {
        step = await readNextWithTimeout(
          reader,
          signal,
          timeoutKind,
          timeoutMs,
          options?.onTimeout,
        );
      } catch (error: unknown) {
        await reader.cancel(error).catch(() => {});
        throw error;
      }

      if (step.aborted || !step.result) {
        await reader.cancel(signal?.reason).catch(() => {});
        return;
      }

      const { value, done } = step.result;
      if (done) {
        break;
      }
      if (value) {
        const chunk = decoder.decode(value, { stream: true });
        if (chunk.length > 0) {
          receivedFirstChunk = true;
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
 * according to the requested wire stream format (`sse`, `sse-events`, `ndjson`, `json`, `text`, `vercel-data`).
 */
export async function* parseWireStream(
  response: Response,
  format: AiStreamFormat,
  signal?: AbortSignal,
  options?: ParseWireStreamOptions,
): AsyncIterable<string | Record<string, unknown>> {
  const emitSseEvents =
    format === 'sse-events' || (format === 'sse' && options?.includeSseEvent === true);

  if (format === 'json') {
    const { text, aborted } = await readResponseTextWithAbort(response, signal);
    if (aborted) {
      return;
    }
    if (text.trim().length > 0) {
      yield tryParseJsonObject(text);
    }
    return;
  }

  if (!response.body) {
    const { text, aborted } = await readResponseTextWithAbort(response, signal);
    if (aborted) {
      return;
    }
    if (text.length === 0) {
      return;
    }
    if (format === 'text') {
      yield text;
      return;
    }
    if (emitSseEvents) {
      let currentEvent: string | undefined;
      let dataLines: string[] = [];
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line.length === 0) {
          const frame = buildSseEventFrame(currentEvent, dataLines);
          if (frame) {
            yield frame;
          }
          currentEvent = undefined;
          dataLines = [];
          continue;
        }
        if (line.startsWith('event:')) {
          const frame = buildSseEventFrame(currentEvent, dataLines);
          if (frame) {
            yield frame;
          }
          currentEvent = line.slice(6).trim();
          dataLines = [];
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      const trailing = buildSseEventFrame(currentEvent, dataLines);
      if (trailing) {
        yield trailing;
      }
      return;
    }
    if (format === 'vercel-data') {
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line.length > 0) {
          yield parseVercelDataLine(line);
        }
      }
      return;
    }
    yield tryParseJsonObject(text);
    return;
  }

  if (format === 'text') {
    for await (const chunk of readTextChunks(response.body, signal, options)) {
      yield chunk;
    }
    return;
  }

  let buffer = '';
  let currentEvent: string | undefined;
  let dataLines: string[] = [];

  for await (const chunk of readTextChunks(response.body, signal, options)) {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();

      if (emitSseEvents) {
        if (line.length === 0) {
          const frame = buildSseEventFrame(currentEvent, dataLines);
          if (frame) {
            yield frame;
          }
          currentEvent = undefined;
          dataLines = [];
          continue;
        }
        if (line.startsWith('event:')) {
          const frame = buildSseEventFrame(currentEvent, dataLines);
          if (frame) {
            yield frame;
          }
          currentEvent = line.slice(6).trim();
          dataLines = [];
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
        continue;
      }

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
      } else if (format === 'vercel-data') {
        yield parseVercelDataLine(line);
      } else {
        yield tryParseJsonObject(line);
      }
    }
  }

  const remainder = buffer.trim();
  if (emitSseEvents) {
    if (remainder.length > 0) {
      if (remainder.startsWith('event:')) {
        const frame = buildSseEventFrame(currentEvent, dataLines);
        if (frame) {
          yield frame;
        }
        currentEvent = remainder.slice(6).trim();
        dataLines = [];
      } else if (remainder.startsWith('data:')) {
        dataLines.push(remainder.slice(5).trim());
      }
    }
    const trailing = buildSseEventFrame(currentEvent, dataLines);
    if (trailing) {
      yield trailing;
    }
    return;
  }

  if (remainder.length > 0) {
    if (format === 'sse') {
      if (remainder.startsWith('data:')) {
        const payload = remainder.slice(5).trim();
        if (payload.length > 0 && payload !== '[DONE]') {
          yield tryParseJsonObject(payload);
        }
      }
    } else if (format === 'vercel-data') {
      yield parseVercelDataLine(remainder);
    } else {
      yield tryParseJsonObject(remainder);
    }
  }
}
