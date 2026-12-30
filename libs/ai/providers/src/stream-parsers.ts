import {
  AiProviderTimeoutError,
  type AiProviderTimeoutKind,
  type AiStreamFormat,
} from './providers.types';

/** Optional stream watchdog settings for `parseWireStream()`. */
export interface ParseWireStreamOptions {
  /** Maximum wait time (ms) until the first stream chunk arrives. */
  readonly firstChunkMs?: number;
  /** Maximum idle time (ms) between consecutive stream chunks. */
  readonly chunkMs?: number;
  /** Optional callback invoked when a stream timeout triggers. */
  readonly onTimeout?: (error: AiProviderTimeoutError) => void;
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
 * according to the requested wire stream format (`sse`, `ndjson`, `json`, `text`).
 */
export async function* parseWireStream(
  response: Response,
  format: AiStreamFormat,
  signal?: AbortSignal,
  options?: ParseWireStreamOptions,
): AsyncIterable<string | Record<string, unknown>> {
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
    if (text.length > 0) {
      yield format === 'text' ? text : tryParseJsonObject(text);
    }
    return;
  }

  if (format === 'text') {
    for await (const chunk of readTextChunks(response.body, signal, options)) {
      yield chunk;
    }
    return;
  }

  let buffer = '';
  for await (const chunk of readTextChunks(response.body, signal, options)) {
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
