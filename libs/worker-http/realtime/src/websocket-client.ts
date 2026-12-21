import { DestroyRef, signal, type Signal, type WritableSignal } from '@angular/core';
import {
  WebSocketCorrelationManager,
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

export type { WebSocketClientConfig, WebSocketMessage, WebSocketRequestOptions, WebSocketState };

export type WebSocketStatus = WebSocketStatusSnapshot;

/**
 * Client for managing WebSocket connections off-main-thread running in a Web Worker.
 */
export class WorkerWebSocketClient {
  private readonly connectionId: string;
  private readonly _status: WritableSignal<WebSocketStatus>;
  private readonly _messages$ = new Subject<WebSocketMessage>();
  private readonly correlation = new WebSocketCorrelationManager({
    generateId: () => this.generateId(),
  });
  private readonly listener: (event: MessageEvent) => void;
  private disposed = false;

  constructor(
    private readonly worker: Worker | MessagePort,
    private readonly config: WebSocketClientConfig,
    destroyRef?: DestroyRef,
  ) {
    this.connectionId = `ws-${this.generateId()}`;

    this._status = signal<WebSocketStatus>({
      state: 'idle',
      reconnectAttempts: 0,
      error: null,
    });

    this.listener = (event: MessageEvent) => {
      const msg = event.data;
      if (msg && msg.connectionId === this.connectionId) {
        if (msg.type === 'ws-status') {
          this.updateStatus({
            state: msg.state,
            reconnectAttempts: msg.reconnectAttempts ?? 0,
            error: msg.error,
          });
        } else if (msg.type === 'ws-message') {
          this.handleIncoming(msg.data);
        }
      }
    };

    this.worker.addEventListener('message', this.listener as EventListener);

    if (destroyRef) {
      destroyRef.onDestroy(() => this.close());
    }

    this.connect();
  }

  get status(): Signal<WebSocketStatus> {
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
    if (this.disposed) {
      throw new Error('WebSocket client is closed');
    }
    const enriched = {
      ...message,
      id: message.id ?? this.generateId(),
      timestamp: message.timestamp ?? Date.now(),
    };
    this.worker.postMessage({
      type: 'send-ws',
      connectionId: this.connectionId,
      data: JSON.stringify(enriched),
    });
  }

  sendRaw(data: string): void {
    if (this.disposed) {
      throw new Error('WebSocket client is closed');
    }
    this.worker.postMessage({
      type: 'send-ws',
      connectionId: this.connectionId,
      data,
    });
  }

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

    this.worker.postMessage({
      type: 'close-ws',
      connectionId: this.connectionId,
    });

    this.worker.removeEventListener('message', this.listener as EventListener);
    this.correlation.rejectAllPending(new Error('WebSocket closed'));
    this.updateStatus({ state: 'closed', error: null });
    this._messages$.complete();
  }

  private connect(): void {
    this.worker.postMessage({
      type: 'connect-ws',
      connectionId: this.connectionId,
      url: this.config.url,
      protocols: this.config.protocols,
      reconnectInterval: this.config.reconnectInterval,
      maxReconnectAttempts: this.config.maxReconnectAttempts,
      maxReconnectDelay: this.config.maxReconnectDelay,
      heartbeatInterval: this.config.heartbeatInterval,
      heartbeatMessage: this.config.heartbeatMessage,
    });
  }

  private handleIncoming(raw: unknown): void {
    const message = parseWebSocketMessage(raw, {
      onParseError: (rawData) => ({
        // If parsing fails, treat it as a raw message without correlation
        type: 'raw',
        data: rawData,
      }),
    });
    if (!message) return;

    if (this.correlation.handleResponse(message)) return;

    this._messages$.next(message);
  }

  private updateStatus(partial: Partial<WebSocketStatus>): void {
    this._status.update((current) => ({ ...current, ...partial }));
  }

  private generateId(): string {
    return generateWebSocketId(() => {
      const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    });
  }
}
