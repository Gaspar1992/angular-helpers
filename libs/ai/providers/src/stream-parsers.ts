/**
 * Parses a UTF-8 `ReadableStream<Uint8Array>` containing Server-Sent Events (SSE)
 * and yields the concatenated `data:` payload for each event.
 *
 * Handles LF and CRLF delimiters, multi-line `data:` blocks, comment lines (`:`),
 * chunks split across arbitrary byte/character boundaries, and stops cleanly on
 * `[DONE]` or when `signal` is aborted.
 */
export async function* parseSseStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let dataLines: string[] = [];

  const flushEvent = (): { done: boolean; payload: string | null } => {
    if (dataLines.length === 0) {
      return { done: false, payload: null };
    }
    const payload = dataLines.join('\n');
    dataLines = [];
    if (payload.trim() === '[DONE]') {
      return { done: true, payload: null };
    }
    return { done: false, payload };
  };

  try {
    while (true) {
      if (signal?.aborted) {
        return;
      }

      const { done, value } = await reader.read();
      if (signal?.aborted) {
        return;
      }

      if (done) {
        buffer += decoder.decode();
      } else {
        buffer += decoder.decode(value, { stream: true });
      }

      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        let line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        if (line.endsWith('\r')) {
          line = line.slice(0, -1);
        }

        if (line === '') {
          const flushed = flushEvent();
          if (flushed.done) {
            return;
          }
          if (flushed.payload !== null) {
            yield flushed.payload;
          }
        } else if (!line.startsWith(':')) {
          if (line.startsWith('data:')) {
            const rawData = line.slice(5);
            dataLines.push(rawData.startsWith(' ') ? rawData.slice(1) : rawData);
          }
        }

        newlineIndex = buffer.indexOf('\n');
      }

      if (done) {
        const trailing = buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer;
        if (trailing.startsWith('data:')) {
          const rawData = trailing.slice(5);
          dataLines.push(rawData.startsWith(' ') ? rawData.slice(1) : rawData);
        }
        const flushed = flushEvent();
        if (!flushed.done && flushed.payload !== null) {
          yield flushed.payload;
        }
        return;
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Reader may already be closed or errored.
    }
    reader.releaseLock();
  }
}

/**
 * Parses a UTF-8 `ReadableStream<Uint8Array>` containing newline-delimited JSON (NDJSON)
 * and yields each non-empty trimmed line.
 */
export async function* parseNdjsonStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      if (signal?.aborted) {
        return;
      }

      const { done, value } = await reader.read();
      if (signal?.aborted) {
        return;
      }

      if (done) {
        buffer += decoder.decode();
      } else {
        buffer += decoder.decode(value, { stream: true });
      }

      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        if (line.length > 0) {
          yield line;
        }
        newlineIndex = buffer.indexOf('\n');
      }

      if (done) {
        const trailing = buffer.trim();
        if (trailing.length > 0) {
          yield trailing;
        }
        return;
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Reader may already be closed or errored.
    }
    reader.releaseLock();
  }
}

/**
 * Decodes a UTF-8 `ReadableStream<Uint8Array>` into incremental plain-text chunks.
 */
export async function* parseTextStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');

  try {
    while (true) {
      if (signal?.aborted) {
        return;
      }

      const { done, value } = await reader.read();
      if (signal?.aborted) {
        return;
      }

      if (done) {
        const finalChunk = decoder.decode();
        if (finalChunk.length > 0) {
          yield finalChunk;
        }
        return;
      }

      const decoded = decoder.decode(value, { stream: true });
      if (decoded.length > 0) {
        yield decoded;
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Reader may already be closed or errored.
    }
    reader.releaseLock();
  }
}
