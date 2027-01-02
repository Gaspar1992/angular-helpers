/** Parsed Server-Sent Events (SSE) frame. */
export interface McpSseEvent {
  readonly event: string;
  readonly data: string;
  readonly id?: string;
}

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) {
    return reason;
  }
  const error = new Error(
    typeof reason === 'string' && reason.length > 0 ? reason : 'The operation was aborted.',
  );
  error.name = 'AbortError';
  return error;
}

async function readNextChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }

  if (!signal) {
    return reader.read();
  }

  return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    let settled = false;

    const onAbort = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      reject(createAbortError(signal.reason));
    };

    signal.addEventListener('abort', onAbort, { once: true });

    reader.read().then(
      (result) => {
        if (settled) {
          return;
        }
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(result);
      },
      (error: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

class SseFrameParser {
  private eventName = 'message';
  private dataLines: string[] = [];
  private lastEventId: string | undefined;

  pushLine(rawLine: string): McpSseEvent | null {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;

    if (line.length === 0) {
      return this.flush();
    }

    // Comment line per SSE specification
    if (line.startsWith(':')) {
      return null;
    }

    const colonIdx = line.indexOf(':');
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1);
    }

    if (field === 'event') {
      this.eventName = value || 'message';
    } else if (field === 'data') {
      this.dataLines.push(value);
    } else if (field === 'id') {
      this.lastEventId = value;
    }

    return null;
  }

  flush(): McpSseEvent | null {
    if (this.dataLines.length === 0) {
      this.eventName = 'message';
      return null;
    }

    const event: McpSseEvent = {
      event: this.eventName,
      data: this.dataLines.join('\n'),
      ...(this.lastEventId !== undefined ? { id: this.lastEventId } : {}),
    };
    this.eventName = 'message';
    this.dataLines = [];
    return event;
  }
}

/**
 * Parses a `text/event-stream` `Response` using standard `ReadableStream` and `TextDecoder`,
 * yielding complete `McpSseEvent` frames until the stream closes or `signal` aborts.
 */
export async function* parseMcpSseStream(
  response: Response,
  signal?: AbortSignal,
): AsyncIterable<McpSseEvent> {
  const parser = new SseFrameParser();

  if (!response.body) {
    if (signal?.aborted) {
      throw createAbortError(signal.reason);
    }
    const text = await response.text();
    for (const line of text.split('\n')) {
      const event = parser.pushLine(line);
      if (event) {
        yield event;
      }
    }
    const trailing = parser.flush();
    if (trailing) {
      yield trailing;
    }
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      let step: ReadableStreamReadResult<Uint8Array>;
      try {
        step = await readNextChunk(reader, signal);
      } catch (error: unknown) {
        await reader.cancel(error).catch(() => {});
        throw error;
      }

      if (step.done) {
        break;
      }

      if (step.value) {
        buffer += decoder.decode(step.value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const event = parser.pushLine(line);
          if (event) {
            yield event;
          }
        }
      }
    }

    buffer += decoder.decode();
    if (buffer.length > 0) {
      for (const line of buffer.split('\n')) {
        const event = parser.pushLine(line);
        if (event) {
          yield event;
        }
      }
    }

    const trailing = parser.flush();
    if (trailing) {
      yield trailing;
    }
  } finally {
    reader.releaseLock();
  }
}
