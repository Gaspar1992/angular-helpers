import { DestroyRef, signal, type Signal, type WritableSignal } from '@angular/core';
import {
  WebSocketCorrelationManager,
  generateId,
  parseWebSocketMessage,
  type WebSocketClientConfig,
  type WebSocketMessage,
  type WebSocketRequestOptions,
  type WebSocketState,
  type WebSocketStatusSnapshot,
} from '@angular-helpers/core/utils';
import { filter, Observable, Subject } from 'rxjs';
import {
  isRealtimeWorkerResponse,
  type CloseWebSocketCommand,
  type ConnectWebSocketCommand,
  type SendWebSocketCommand,
} from './realtime-protocol';
import { startMessagePort } from './start-message-port';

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
    this.connectionId = `ws-${generateId('ws')}`;

    this._status = signal<WebSocketStatus>({
      state: 'idle',
      reconnectAttempts: 0,
      error: null,
    });

    this.listener = (event: MessageEvent) => {
      const msg = event.data;
      if (!isRealtimeWorkerResponse(msg) || msg.connectionId !== this.connectionId) {
        return;
      }

      if (msg.type === 'ws-status') {
        this.updateStatus({
          ...(msg.state !== undefined ? { state: msg.state } : {}),
          reconnectAttempts: msg.reconnectAttempts ?? 0,
          ...(msg.error !== undefined ? { error: msg.error } : {}),
        });
      } else if (msg.type === 'ws-message') {
        this.handleIncoming(msg.data);
      }
    };

    this.worker.addEventListener('message', this.listener as EventListener);
    startMessagePort(this.worker);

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
      id: message.id ?? generateId('ws'),
      timestamp: message.timestamp ?? Date.now(),
    };
    const command: SendWebSocketCommand = {
      type: 'send-ws',
      connectionId: this.connectionId,
      data: JSON.stringify(enriched),
    };
    this.worker.postMessage(command);
  }

  sendRaw(data: string): void {
    if (this.disposed) {
      throw new Error('WebSocket client is closed');
    }
    const command: SendWebSocketCommand = {
      type: 'send-ws',
      connectionId: this.connectionId,
      data,
    };
    this.worker.postMessage(command);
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

    const command: CloseWebSocketCommand = {
      type: 'close-ws',
      connectionId: this.connectionId,
    };
    this.worker.postMessage(command);

    this.worker.removeEventListener('message', this.listener as EventListener);
    this.correlation.rejectAllPending(new Error('WebSocket closed'));
    this.updateStatus({ state: 'closed', error: null });
    this._messages$.complete();
  }

  private connect(): void {
    const command: ConnectWebSocketCommand = {
      type: 'connect-ws',
      connectionId: this.connectionId,
      url: this.config.url,
      protocols: this.config.protocols,
      reconnectInterval: this.config.reconnectInterval,
      maxReconnectAttempts: this.config.maxReconnectAttempts,
      maxReconnectDelay: this.config.maxReconnectDelay,
      heartbeatInterval: this.config.heartbeatInterval,
      heartbeatMessage: this.config.heartbeatMessage,
    };
    this.worker.postMessage(command);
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
    return generateId('ws');
  }
}
