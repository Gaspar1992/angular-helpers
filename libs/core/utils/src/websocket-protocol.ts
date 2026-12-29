/**
 * Pure, framework-free, Web Worker–safe WebSocket protocol primitives.
 * Zero `@angular/core`, `rxjs`, or DOM-only dependencies so both main-thread
 * and worker-side WebSocket clients can share one implementation.
 */

/**
 * Raw payload types accepted by the native `WebSocket.send()` API.
 */
export type WebSocketRawPayload = string | ArrayBuffer | ArrayBufferView<ArrayBuffer> | Blob;

/**
 * Policy applied when enqueuing into a full `WebSocketSendBuffer`.
 * - `'drop-oldest'`: evict the oldest queued payload and enqueue the new one.
 * - `'drop-newest'`: discard the incoming payload and keep existing queued payloads.
 * - `'throw'`: throw an error without mutating the queue.
 */
export type WebSocketBufferOverflowPolicy = 'drop-oldest' | 'drop-newest' | 'throw';

/**
 * Configuration for a single WebSocket connection.
 */
export interface WebSocketClientConfig {
  url: string;
  protocols?: string | string[];
  /**
   * Initial reconnect delay in milliseconds. Used as the base for exponential backoff.
   * Set to `0` or omit to disable automatic reconnection.
   */
  reconnectInterval?: number;
  /** Maximum number of automatic reconnect attempts. Defaults to `0` (disabled). */
  maxReconnectAttempts?: number;
  /** Hard cap for reconnect delay in milliseconds. Defaults to `30_000`. */
  maxReconnectDelay?: number;
  /** Heartbeat interval in milliseconds. */
  heartbeatInterval?: number;
  /** Payload sent on every heartbeat tick when `heartbeatInterval` is set. */
  heartbeatMessage?: unknown;
  /**
   * Whether to buffer outbound `send` / `sendRaw` payloads while the socket is not open
   * and flush them in FIFO order on `open`. Defaults to `true`.
   */
  useBuffer?: boolean;
  /** Maximum number of outbound payloads held in the send buffer. Defaults to `100`. */
  maxBufferSize?: number;
  /** Overflow strategy when the send buffer reaches `maxBufferSize`. Defaults to `'drop-oldest'`. */
  bufferOverflowPolicy?: WebSocketBufferOverflowPolicy;
}

export interface WebSocketMessage<T = unknown> {
  /** Message identifier. Auto-generated when omitted. */
  id?: string;
  type: string;
  data: T;
  /** Server-assigned correlation id (used by `request()` to match responses). */
  correlationId?: string;
  timestamp?: number;
}

export type WebSocketState = 'idle' | 'connecting' | 'open' | 'closing' | 'closed' | 'reconnecting';

export interface WebSocketStatusSnapshot {
  readonly state: WebSocketState;
  readonly reconnectAttempts: number;
  readonly error: string | null;
}

export interface WebSocketRequestOptions {
  /** Timeout in milliseconds. Defaults to `30_000`. */
  timeout?: number;
}

export const DEFAULT_MAX_RECONNECT_DELAY = 30_000;
export const DEFAULT_WEBSOCKET_REQUEST_TIMEOUT = 30_000;
export const DEFAULT_WEBSOCKET_MAX_BUFFER_SIZE = 100;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Generates a unique message or connection ID using `crypto.randomUUID()` when available,
 * delegating to the caller-supplied fallback otherwise.
 */
export function generateWebSocketId(fallback: () => string): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return fallback();
}

export interface ParseWebSocketMessageOptions {
  /**
   * Called when `JSON.parse` throws on an incoming frame.
   * Return a fallback `WebSocketMessage` to forward it, or `null` / `undefined` to drop it.
   */
  onParseError?: (raw: unknown, error: unknown) => WebSocketMessage | null | undefined;
}

/**
 * Parses an incoming raw WebSocket frame as a JSON `WebSocketMessage`.
 * Delegates parse failures to `options.onParseError`.
 */
export function parseWebSocketMessage(
  raw: unknown,
  options?: ParseWebSocketMessageOptions,
): WebSocketMessage | null {
  try {
    const text = typeof raw === 'string' ? raw : String(raw);
    return JSON.parse(text) as WebSocketMessage;
  } catch (error) {
    return options?.onParseError?.(raw, error) ?? null;
  }
}

export interface WebSocketCorrelationOptions {
  /** ID generator for request correlation IDs. */
  generateId: () => string;
  /** Default request timeout in milliseconds when `opts.timeout` is omitted. Defaults to `30_000`. */
  defaultTimeout?: number;
}

/**
 * Tracks in-flight request/response round-trips over a WebSocket connection.
 * Handles correlation ID generation, timeout timers, response matching on
 * `correlationId ?? id`, send-failure cleanup, and bulk rejection on close.
 */
export class WebSocketCorrelationManager {
  private readonly pendingRequests = new Map<string, PendingRequest>();
  private readonly generateId: () => string;
  private readonly defaultTimeout: number;

  constructor(options: WebSocketCorrelationOptions) {
    this.generateId = options.generateId;
    this.defaultTimeout = options.defaultTimeout ?? DEFAULT_WEBSOCKET_REQUEST_TIMEOUT;
  }

  get pendingCount(): number {
    return this.pendingRequests.size;
  }

  /**
   * Registers a pending request with timeout tracking, invokes `sendMessage`,
   * and cleans up on send failure or timeout.
   */
  request<TRes = unknown, TReq = unknown>(
    type: string,
    data: TReq,
    sendMessage: (message: WebSocketMessage<TReq>) => void,
    opts?: WebSocketRequestOptions,
  ): Promise<TRes> {
    const id = this.generateId();
    const timeoutMs = opts?.timeout ?? this.defaultTimeout;

    return new Promise<TRes>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`WebSocket request timeout after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pendingRequests.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });

      try {
        sendMessage({ id, type, data, correlationId: id });
      } catch (error) {
        clearTimeout(timer);
        this.pendingRequests.delete(id);
        reject(error instanceof Error ? error : new Error('WebSocket send failed'));
      }
    });
  }

  /**
   * Matches an incoming message against pending requests via `correlationId ?? id`.
   * Returns `true` if a pending request was resolved, `false` otherwise.
   */
  handleResponse(message: WebSocketMessage): boolean {
    const correlationId = message?.correlationId ?? message?.id;
    if (!correlationId || !this.pendingRequests.has(correlationId)) {
      return false;
    }

    const pending = this.pendingRequests.get(correlationId)!;
    clearTimeout(pending.timer);
    this.pendingRequests.delete(correlationId);
    pending.resolve(message.data);
    return true;
  }

  /**
   * Rejects every in-flight request with `reason` and clears all timeout timers.
   */
  rejectAllPending(reason: Error): void {
    this.pendingRequests.forEach((entry) => {
      clearTimeout(entry.timer);
      entry.reject(reason);
    });
    this.pendingRequests.clear();
  }
}

/**
 * Exponential backoff with full jitter:
 *   baseDelay = min(maxDelay, interval * 2^(attempt - 1))
 *   delay     = random(0, baseDelay)
 */
export function computeBackoffDelay(attempt: number, interval: number, maxDelay: number): number {
  const exp = Math.min(maxDelay, interval * Math.pow(2, attempt - 1));
  return Math.floor(Math.random() * exp);
}

export interface WebSocketReconnectOptions {
  /** Initial reconnect delay in milliseconds. Disabled when omitted or `<= 0`. */
  reconnectInterval?: number;
  /** Maximum number of automatic reconnect attempts. Disabled when omitted or `<= 0`. */
  maxReconnectAttempts?: number;
  /** Hard cap for reconnect delay in milliseconds. Defaults to `30_000`. */
  maxReconnectDelay?: number;
  /** Invoked when a reconnect attempt is scheduled. */
  onAttempt: (attempt: number, delay: number) => void;
  /** Invoked when the backoff timer elapses to open a new socket. */
  onReconnect: () => void;
  /** Invoked when `maxReconnectAttempts` has been reached. */
  onMaxAttemptsReached?: (errorMessage: string) => void;
}

/**
 * Manages exponential backoff reconnect scheduling and attempt counting.
 */
export class WebSocketReconnectController {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private _attempts = 0;
  private disposed = false;

  private readonly reconnectInterval: number;
  private readonly maxReconnectAttempts: number;
  private readonly maxReconnectDelay: number;
  private readonly onAttempt: (attempt: number, delay: number) => void;
  private readonly onReconnect: () => void;
  private readonly onMaxAttemptsReached?: (errorMessage: string) => void;

  constructor(options: WebSocketReconnectOptions) {
    this.reconnectInterval = options.reconnectInterval ?? 0;
    this.maxReconnectAttempts = options.maxReconnectAttempts ?? 0;
    this.maxReconnectDelay = options.maxReconnectDelay ?? DEFAULT_MAX_RECONNECT_DELAY;
    this.onAttempt = options.onAttempt;
    this.onReconnect = options.onReconnect;
    this.onMaxAttemptsReached = options.onMaxAttemptsReached;
  }

  get attempts(): number {
    return this._attempts;
  }

  /**
   * Schedules the next reconnect attempt if enabled and within `maxReconnectAttempts`.
   * Returns `true` if a timer was scheduled, `false` otherwise.
   */
  schedule(): boolean {
    if (this.disposed) return false;
    if (this.reconnectInterval <= 0 || this.maxReconnectAttempts <= 0) return false;
    if (this._attempts >= this.maxReconnectAttempts) {
      this.onMaxAttemptsReached?.(`Max reconnect attempts (${this.maxReconnectAttempts}) reached`);
      return false;
    }

    this.cancel();
    this._attempts += 1;
    const delay = computeBackoffDelay(
      this._attempts,
      this.reconnectInterval,
      this.maxReconnectDelay,
    );

    this.onAttempt(this._attempts, delay);

    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.disposed) {
        this.onReconnect();
      }
    }, delay);

    return true;
  }

  /**
   * Resets attempt counter and cancels any pending reconnect timer (e.g. on open).
   */
  reset(): void {
    this._attempts = 0;
    this.cancel();
  }

  /**
   * Cancels any pending reconnect timer without disposing the controller.
   */
  cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /**
   * Permanently disposes the controller and clears any pending reconnect timer.
   */
  dispose(): void {
    this.disposed = true;
    this.cancel();
  }
}

export interface WebSocketHeartbeatOptions {
  /** Heartbeat interval in milliseconds. Disabled when omitted or `<= 0`. */
  interval?: number;
  /** Payload passed to `onSend` on every heartbeat tick. Disabled when `undefined`. */
  message?: unknown;
  /** Caller-supplied send callback invoked on every heartbeat interval tick. */
  onSend: (message: unknown) => void;
  /** Optional error callback invoked if `onSend` throws. */
  onError?: (error: unknown) => void;
}

/**
 * Manages a WebSocket heartbeat `setInterval` lifecycle with safe stop/disposal.
 */
export class WebSocketHeartbeatScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  private readonly interval: number | undefined;
  private readonly message: unknown;
  private readonly onSend: (message: unknown) => void;
  private readonly onError?: (error: unknown) => void;

  constructor(options: WebSocketHeartbeatOptions) {
    this.interval = options.interval;
    this.message = options.message;
    this.onSend = options.onSend;
    this.onError = options.onError;
  }

  get isRunning(): boolean {
    return this.timer !== null;
  }

  start(): void {
    if (this.disposed) return;
    if (!this.interval || this.interval <= 0 || this.message === undefined) return;
    this.stop();
    this.timer = setInterval(() => {
      if (this.disposed) return;
      try {
        this.onSend(this.message);
      } catch (error) {
        this.onError?.(error);
      }
    }, this.interval);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
  }
}

export interface WebSocketSendBufferOptions {
  /** Maximum number of queued payloads. Defaults to `100`. */
  maxSize?: number;
  /** Overflow behavior when `size >= maxSize`. Defaults to `'drop-oldest'`. */
  overflowPolicy?: WebSocketBufferOverflowPolicy;
  /** Optional callback invoked whenever the buffered item count changes. */
  onSizeChange?: (size: number) => void;
}

/**
 * Framework-free, bounded FIFO queue for buffering outbound WebSocket payloads
 * while a socket is connecting or reconnecting.
 */
export class WebSocketSendBuffer<T = WebSocketRawPayload> {
  private readonly queue: T[] = [];
  private readonly maxSize: number;
  private readonly overflowPolicy: WebSocketBufferOverflowPolicy;
  private readonly onSizeChange?: (size: number) => void;

  constructor(options: WebSocketSendBufferOptions = {}) {
    this.maxSize = options.maxSize ?? DEFAULT_WEBSOCKET_MAX_BUFFER_SIZE;
    this.overflowPolicy = options.overflowPolicy ?? 'drop-oldest';
    this.onSizeChange = options.onSizeChange;
  }

  get size(): number {
    return this.queue.length;
  }

  get isEmpty(): boolean {
    return this.queue.length === 0;
  }

  /**
   * Enqueues a payload according to `maxSize` and `overflowPolicy`.
   * Returns `true` if the payload was enqueued, `false` if it was dropped.
   * Throws when `overflowPolicy` is `'throw'` and the buffer is full.
   */
  enqueue(payload: T): boolean {
    if (this.maxSize <= 0) {
      if (this.overflowPolicy === 'throw') {
        throw new Error(`WebSocket send buffer overflow (maxBufferSize: ${this.maxSize})`);
      }
      return false;
    }

    const previousSize = this.queue.length;
    if (previousSize >= this.maxSize) {
      if (this.overflowPolicy === 'throw') {
        throw new Error(`WebSocket send buffer overflow (maxBufferSize: ${this.maxSize})`);
      }
      if (this.overflowPolicy === 'drop-newest') {
        return false;
      }
      this.queue.shift();
    }

    this.queue.push(payload);
    if (this.queue.length !== previousSize) {
      this.onSizeChange?.(this.queue.length);
    }
    return true;
  }

  /**
   * Drains all queued payloads in FIFO order, passing each to `send`.
   * Returns the number of payloads successfully sent.
   */
  flush(send: (payload: T) => void): number {
    if (this.queue.length === 0) return 0;
    const previousSize = this.queue.length;
    let flushed = 0;

    try {
      while (this.queue.length > 0) {
        const payload = this.queue[0];
        send(payload);
        if (this.queue.length > 0 && this.queue[0] === payload) {
          this.queue.shift();
        }
        flushed += 1;
      }
    } finally {
      if (this.queue.length !== previousSize) {
        this.onSizeChange?.(this.queue.length);
      }
    }

    return flushed;
  }

  /**
   * Removes and returns all queued payloads in FIFO order.
   */
  drain(): T[] {
    if (this.queue.length === 0) return [];
    const items = this.queue.splice(0);
    this.onSizeChange?.(0);
    return items;
  }

  /**
   * Drops all queued payloads and notifies `onSizeChange` if the buffer was non-empty.
   */
  clear(): void {
    if (this.queue.length === 0) return;
    this.queue.length = 0;
    this.onSizeChange?.(0);
  }
}
