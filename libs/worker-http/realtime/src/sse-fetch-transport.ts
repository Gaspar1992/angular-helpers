import {
  parseSsePayload,
  type ConnectSseCommand,
  type SseMessageResponse,
  type SseRequestBody,
  type SseStatusResponse,
} from './realtime-protocol';

const DEFAULT_RECONNECT_INTERVAL_MS = 3000;
const DEFAULT_MAX_RECONNECT_DELAY_MS = 30000;

export interface ParsedSseEvent {
  readonly id: string | null;
  readonly event: string;
  readonly data: string;
  readonly lastEventId: string | null;
}

export interface SseStreamParserCallbacks {
  readonly onEvent: (event: ParsedSseEvent) => void;
  readonly onRetry?: (retryMs: number) => void;
}

/**
 * Zero-dependency WHATWG Server-Sent Events (SSE) streaming parser.
 * Handles `\r\n`, `\n`, and `\r` line endings (including `\r\n` split across chunks),
 * leading UTF-8 BOM, comment lines, multi-line `data:` concatenation, `event:`,
 * `id:`, and `retry:` fields.
 */
export class SseStreamParser {
  private buffer = '';
  private strippedBom = false;
  private dataLines: string[] = [];
  private eventType = '';
  private _lastEventId: string | null;

  constructor(
    private readonly callbacks: SseStreamParserCallbacks,
    initialLastEventId: string | null = null,
  ) {
    this._lastEventId = initialLastEventId;
  }

  get lastEventId(): string | null {
    return this._lastEventId;
  }

  feed(chunk: string): void {
    if (!chunk) return;

    let input = chunk;
    if (!this.strippedBom) {
      this.strippedBom = true;
      if (input.startsWith('\uFEFF')) {
        input = input.slice(1);
      }
    }

    this.buffer += input;
    this.drainLines(false);
  }

  flush(): void {
    this.drainLines(true);
  }

  private drainLines(isFinal: boolean): void {
    let start = 0;
    const len = this.buffer.length;

    for (let i = 0; i < len; i++) {
      const ch = this.buffer.charCodeAt(i);

      if (ch === 10) {
        // '\n'
        this.processLine(this.buffer.slice(start, i));
        start = i + 1;
      } else if (ch === 13) {
        // '\r'
        if (i + 1 < len) {
          this.processLine(this.buffer.slice(start, i));
          if (this.buffer.charCodeAt(i + 1) === 10) {
            i++; // consume '\r\n'
          }
          start = i + 1;
        } else if (isFinal) {
          this.processLine(this.buffer.slice(start, i));
          start = i + 1;
        } else {
          // Wait for the next chunk to know whether this trailing '\r' is '\r\n'
          break;
        }
      }
    }

    this.buffer = this.buffer.slice(start);

    if (isFinal && this.buffer.length > 0) {
      this.processLine(this.buffer);
      this.buffer = '';
    }
  }

  private processLine(line: string): void {
    if (line === '') {
      this.dispatchEvent();
      return;
    }

    // Comment line
    if (line.startsWith(':')) {
      return;
    }

    const colonIndex = line.indexOf(':');
    let field: string;
    let value: string;

    if (colonIndex === -1) {
      field = line;
      value = '';
    } else {
      field = line.slice(0, colonIndex);
      value = line.slice(colonIndex + 1);
      if (value.startsWith(' ')) {
        value = value.slice(1);
      }
    }

    switch (field) {
      case 'data':
        this.dataLines.push(value);
        break;
      case 'event':
        this.eventType = value;
        break;
      case 'id':
        if (!value.includes('\0')) {
          this._lastEventId = value === '' ? null : value;
        }
        break;
      case 'retry':
        if (/^\d+$/.test(value)) {
          const retryMs = Number.parseInt(value, 10);
          this.callbacks.onRetry?.(retryMs);
        }
        break;
      default:
        break;
    }
  }

  private dispatchEvent(): void {
    if (this.dataLines.length === 0) {
      this.eventType = '';
      return;
    }

    const data = this.dataLines.join('\n');
    const event = this.eventType || 'message';

    this.dataLines = [];
    this.eventType = '';

    this.callbacks.onEvent({
      id: this._lastEventId,
      event,
      data,
      lastEventId: this._lastEventId,
    });
  }
}

export interface FetchSseConnectionHandle {
  close(): void;
}

export interface FetchSseTransportCallbacks {
  readonly onStatus: (status: SseStatusResponse) => void;
  readonly onMessage: (message: SseMessageResponse) => void;
  readonly onTerminalClose?: () => void;
}

function hasHeaderCaseInsensitive(headers: Record<string, string>, target: string): boolean {
  const lower = target.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === lower);
}

function deleteHeaderCaseInsensitive(headers: Record<string, string>, target: string): void {
  const lower = target.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      delete headers[key];
    }
  }
}

function serializeRequestBody(body: SseRequestBody | undefined): {
  serialized: BodyInit | undefined;
  isJsonObject: boolean;
} {
  if (body === undefined || body === null) {
    return { serialized: undefined, isJsonObject: false };
  }
  if (
    typeof body === 'string' ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) ||
    (typeof Blob !== 'undefined' && body instanceof Blob)
  ) {
    return { serialized: body as BodyInit, isJsonObject: false };
  }
  return { serialized: JSON.stringify(body), isJsonObject: true };
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.message.toLowerCase().includes('aborted'))
  );
}

/**
 * Opens and manages a `fetch()`-based SSE stream inside a worker using
 * `ReadableStream`, `TextDecoder`, and `AbortController`.
 */
export function connectFetchSse(
  config: ConnectSseCommand,
  callbacks: FetchSseTransportCallbacks,
): FetchSseConnectionHandle {
  const {
    connectionId,
    url,
    withCredentials,
    events,
    method = 'GET',
    headers: configHeaders,
    body,
    parseJson = true,
    reconnectInterval = DEFAULT_RECONNECT_INTERVAL_MS,
    maxReconnectAttempts = Number.POSITIVE_INFINITY,
    maxReconnectDelay = DEFAULT_MAX_RECONNECT_DELAY_MS,
  } = config;

  const allowedCustomEvents = events && events.length > 0 ? new Set(events) : null;

  let disposed = false;
  let abortController: AbortController | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let lastEventId: string | null = null;
  let retryDelayMs = reconnectInterval;
  let reconnectAttempts = 0;

  function clearReconnectTimer(): void {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function finishTerminally(error: string | null): void {
    if (disposed) return;
    disposed = true;
    clearReconnectTimer();
    abortController = null;
    callbacks.onTerminalClose?.();
    callbacks.onStatus({
      type: 'sse-status',
      connectionId,
      state: 'closed',
      error,
    });
  }

  function scheduleReconnect(error: string | null): void {
    if (disposed) return;
    if (retryDelayMs <= 0 || maxReconnectAttempts <= 0) {
      finishTerminally(error);
      return;
    }
    if (reconnectAttempts >= maxReconnectAttempts) {
      finishTerminally(error ?? `Max reconnect attempts (${maxReconnectAttempts}) reached`);
      return;
    }

    reconnectAttempts += 1;
    const backoffDelay = Math.min(retryDelayMs * 2 ** (reconnectAttempts - 1), maxReconnectDelay);

    callbacks.onStatus({
      type: 'sse-status',
      connectionId,
      state: 'connecting',
      error,
    });

    clearReconnectTimer();
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!disposed) {
        void openStream();
      }
    }, backoffDelay);
  }

  async function openStream(): Promise<void> {
    if (disposed) return;

    const controller = new AbortController();
    abortController = controller;

    const requestHeaders: Record<string, string> = configHeaders ? { ...configHeaders } : {};
    if (!hasHeaderCaseInsensitive(requestHeaders, 'accept')) {
      requestHeaders['Accept'] = 'text/event-stream';
    }
    if (lastEventId !== null && lastEventId !== '') {
      deleteHeaderCaseInsensitive(requestHeaders, 'last-event-id');
      requestHeaders['Last-Event-ID'] = lastEventId;
    }

    const { serialized, isJsonObject } = serializeRequestBody(body);
    if (isJsonObject && !hasHeaderCaseInsensitive(requestHeaders, 'content-type')) {
      requestHeaders['Content-Type'] = 'application/json';
    }

    const requestInit: RequestInit = {
      method: method.toUpperCase(),
      headers: requestHeaders,
      signal: controller.signal,
    };

    if (withCredentials) {
      requestInit.credentials = 'include';
    }
    if (serialized !== undefined) {
      requestInit.body = serialized;
    }

    try {
      const response = await fetch(url, requestInit);
      if (disposed || controller.signal.aborted) return;

      if (response.status === 204) {
        finishTerminally(null);
        return;
      }

      if (!response.ok) {
        const statusError = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`;
        const isRetryableHttpStatus =
          response.status >= 500 || response.status === 408 || response.status === 429;

        if (isRetryableHttpStatus) {
          scheduleReconnect(statusError);
        } else {
          finishTerminally(statusError);
        }
        return;
      }

      reconnectAttempts = 0;
      callbacks.onStatus({
        type: 'sse-status',
        connectionId,
        state: 'open',
        error: null,
      });

      if (!response.body) {
        scheduleReconnect(null);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parser = new SseStreamParser(
        {
          onEvent: (parsedEvent) => {
            if (disposed) return;
            lastEventId = parsedEvent.lastEventId;

            if (
              allowedCustomEvents !== null &&
              parsedEvent.event !== 'message' &&
              !allowedCustomEvents.has(parsedEvent.event)
            ) {
              return;
            }

            callbacks.onMessage({
              type: 'sse-message',
              connectionId,
              id: parsedEvent.id,
              event: parsedEvent.event,
              data: parseSsePayload(parsedEvent.data, parseJson),
              lastEventId: parsedEvent.lastEventId,
              parsed: true,
            });
          },
          onRetry: (ms) => {
            retryDelayMs = ms;
          },
        },
        lastEventId,
      );

      try {
        while (!disposed) {
          const { done, value } = await reader.read();
          if (disposed || controller.signal.aborted) return;

          if (done) {
            const remaining = decoder.decode();
            if (remaining) {
              parser.feed(remaining);
            }
            parser.flush();
            break;
          }

          if (value) {
            parser.feed(decoder.decode(value, { stream: true }));
          }
        }
      } finally {
        lastEventId = parser.lastEventId;
        try {
          reader.releaseLock();
        } catch {
          /* ignore */
        }
      }

      if (!disposed) {
        scheduleReconnect(null);
      }
    } catch (error: unknown) {
      if (disposed || controller.signal.aborted || isAbortError(error)) {
        return;
      }
      const message = error instanceof Error ? error.message : 'Fetch SSE connection error';
      scheduleReconnect(message);
    }
  }

  void openStream();

  return {
    close(): void {
      if (disposed) return;
      disposed = true;
      clearReconnectTimer();
      if (abortController) {
        abortController.abort();
        abortController = null;
      }
    },
  };
}
