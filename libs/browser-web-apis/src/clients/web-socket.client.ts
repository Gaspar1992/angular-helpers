import { DestroyRef, signal, type Signal, type WritableSignal } from '@angular/core';
import {
  WebSocketCorrelationManager,
  WebSocketHeartbeatScheduler,
  WebSocketReconnectController,
  computeBackoffDelay,
  generateWebSocketId,
  parseWebSocketMessage,
  type WebSocketClientConfig,
  type WebSocketMessage,
  type WebSocketRequestOptions,
  type WebSocketState,
  type WebSocketStatusSnapshot,
} from '@angular-helpers/core/utils';
import { Observable, Subject } from 'rxjs';
import { filter } from 'rxjs/operators';
import type { BrowserApiLogger } from '../tokens/logger.token';

export type { WebSocketClientConfig, WebSocketMessage, WebSocketRequestOptions, WebSocketState };

export type WebSocketStatusV2 = WebSocketStatusSnapshot;

/**
 * Stateful WebSocket client wrapping a single connection. One instance per logical
 * connection (do NOT share between `connect()` calls).
 *
 * Surfaces:
 * - `status`: signal of the current connection state.
 * - `messages$`: stream of every received message (parsed JSON).
 * - `send` / `sendRaw`: outbound traffic.
 * - `request<T>(type, data)`: round-trip with id correlation and timeout.
 * - `close`: idempotent disposal.
 *
 * Reconnect uses exponential backoff with jitter, capped by `maxReconnectDelay`.
 */
export class WebSocketClient {
  private socket: WebSocket | null = null;
  private readonly _status: WritableSignal<WebSocketStatusV2>;
  private readonly _messages$ = new Subject<WebSocketMessage>();
  private readonly correlation = new WebSocketCorrelationManager({
    generateId: () => this.generateId(),
  });
  private readonly reconnectController: WebSocketReconnectController;
  private readonly heartbeat: WebSocketHeartbeatScheduler;
  private disposed = false;

  constructor(
    private readonly config: WebSocketClientConfig,
    private readonly logger: BrowserApiLogger,
    destroyRef?: DestroyRef,
  ) {
    this._status = signal<WebSocketStatusV2>({
      state: 'idle',
      reconnectAttempts: 0,
      error: null,
    });
    this.reconnectController = new WebSocketReconnectController({
      reconnectInterval: this.config.reconnectInterval,
      maxReconnectAttempts: this.config.maxReconnectAttempts,
      maxReconnectDelay: this.config.maxReconnectDelay,
      onAttempt: (reconnectAttempts) => {
        this.updateStatus({
          state: 'reconnecting',
          reconnectAttempts,
        });
      },
      onReconnect: () => this.openSocket(),
      onMaxAttemptsReached: (error) => {
        this.updateStatus({
          state: 'closed',
          error,
        });
      },
    });
    this.heartbeat = new WebSocketHeartbeatScheduler({
      interval: this.config.heartbeatInterval,
      message: this.config.heartbeatMessage,
      onSend: (message) => {
        if (this.socket && this.socket.readyState === WebSocket.OPEN) {
          this.send({ type: 'heartbeat', data: message });
        }
      },
      onError: (error) => {
        this.logger.warn('[websocket] heartbeat send failed');
        this.logger.error('[websocket] heartbeat error', error);
      },
    });
    if (destroyRef) {
      destroyRef.onDestroy(() => this.close());
    }
    this.openSocket();
  }

  get status(): Signal<WebSocketStatusV2> {
    return this._status.asReadonly();
  }

  get messages$(): Observable<WebSocketMessage> {
    return this._messages$.asObservable();
  }

  messagesByType<T = unknown>(type: string): Observable<WebSocketMessage<T>> {
    return this._messages$
      .asObservable()
      .pipe(filter((msg): msg is WebSocketMessage<T> => msg.type === type));
  }

  send<T>(message: WebSocketMessage<T>): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket is not connected');
    }
    const enriched: WebSocketMessage<T> = {
      ...message,
      id: message.id ?? this.generateId(),
      timestamp: message.timestamp ?? Date.now(),
    };
    this.socket.send(JSON.stringify(enriched));
  }

  sendRaw(data: string): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket is not connected');
    }
    this.socket.send(data);
  }

  /**
   * Send a message and await a correlated response. The server MUST echo back the
   * `correlationId` from the request as `correlationId` on the response message.
   */
  request<TRes = unknown, TReq = unknown>(
    type: string,
    data: TReq,
    opts?: WebSocketRequestOptions,
  ): Promise<TRes> {
    return this.correlation.request<TRes, TReq>(type, data, (message) => this.send(message), opts);
  }

  close(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.reconnectController.dispose();
    this.heartbeat.dispose();
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // Ignore — already closing.
      }
      this.socket = null;
    }
    this.correlation.rejectAllPending(new Error('WebSocket closed'));
    this.updateStatus({ state: 'closed', error: null });
    this._messages$.complete();
  }

  /** Internal handle for tests and advanced usage. */
  getNativeSocket(): WebSocket | null {
    return this.socket;
  }

  // ---------- internals ----------

  private openSocket(): void {
    if (this.disposed) return;
    this.updateStatus({ state: 'connecting', error: null });
    try {
      this.socket = new WebSocket(this.config.url, this.config.protocols);
      this.attachHandlers();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'WebSocket open failed';
      this.logger.error('[websocket] Failed to construct socket', error);
      this.updateStatus({ state: 'closed', error: message });
      this.reconnectController.schedule();
    }
  }

  private attachHandlers(): void {
    if (!this.socket) return;

    this.socket.onopen = () => {
      this.reconnectController.reset();
      this.updateStatus({ state: 'open', error: null, reconnectAttempts: 0 });
      this.heartbeat.start();
    };

    this.socket.onclose = (event) => {
      this.heartbeat.stop();
      if (this.disposed) return;
      this.updateStatus({
        state: 'closed',
        error: event.wasClean ? null : `closed: ${event.code} ${event.reason}`,
      });
      if (!event.wasClean) {
        this.reconnectController.schedule();
      }
    };

    this.socket.onerror = () => {
      this.updateStatus({ error: 'WebSocket connection error' });
    };

    this.socket.onmessage = (event) => {
      this.handleIncoming(event.data);
    };
  }

  private handleIncoming(raw: unknown): void {
    const message = parseWebSocketMessage(raw, {
      onParseError: (_raw, error) => {
        this.logger.warn('[websocket] Failed to parse incoming message');
        this.logger.error('[websocket] parse error', error);
        return null;
      },
    });
    if (!message) return;

    if (this.correlation.handleResponse(message)) return;

    this._messages$.next(message);
  }

  /**
   * Exponential backoff with full jitter:
   *   baseDelay = min(maxDelay, interval * 2^(attempt - 1))
   *   delay     = random(0, baseDelay)
   */
  static computeBackoffDelay(attempt: number, interval: number, maxDelay: number): number {
    return computeBackoffDelay(attempt, interval, maxDelay);
  }

  private updateStatus(partial: Partial<WebSocketStatusV2>): void {
    this._status.update((current) => ({ ...current, ...partial }));
  }

  private generateId(): string {
    return generateWebSocketId(() => `ws-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`);
  }
}
