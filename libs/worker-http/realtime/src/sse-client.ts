import { DestroyRef, signal, type Signal, type WritableSignal } from '@angular/core';
import { generateId } from '@angular-helpers/core/utils';
import { Observable, Subject } from 'rxjs';
import {
  isRealtimeWorkerResponse,
  type CloseSseCommand,
  type ConnectSseCommand,
  type SseRequestBody,
  type SseState,
  type SseTransport,
} from './realtime-protocol';
import { startMessagePort } from './start-message-port';

export type { SseRequestBody, SseState, SseTransport };

export interface SseClientConfig {
  url: string;
  withCredentials?: boolean;
  /** List of custom event names to listen to. */
  events?: string[];
  /** HTTP method for fetch-based SSE streams (defaults to `'GET'`). */
  method?: string;
  /** Custom HTTP headers (e.g. `Authorization`); selects the `fetch` transport automatically. */
  headers?: Record<string, string>;
  /** Optional request body (plain objects are JSON-serialized); selects the `fetch` transport automatically. */
  body?: SseRequestBody;
  /** Transport strategy: `'auto'` (default), `'event-source'`, or `'fetch'`. */
  transport?: SseTransport;
  /** Whether to parse JSON event data in the worker (defaults to `true`). */
  parseJson?: boolean;
  /** Initial reconnect delay in milliseconds for `fetch` SSE streams. */
  reconnectInterval?: number;
  /** Maximum reconnect attempts for `fetch` SSE streams. */
  maxReconnectAttempts?: number;
  /** Maximum exponential backoff delay in milliseconds for `fetch` SSE streams. */
  maxReconnectDelay?: number;
}

export interface SseMessage<T = unknown> {
  id: string | null;
  event: string;
  data: T;
  lastEventId: string | null;
}

export interface SseStatus {
  readonly state: SseState;
  readonly error: string | null;
}

/**
 * Client for managing Server-Sent Events (SSE) connections off-main-thread running in a Web Worker.
 */
export class WorkerSseClient {
  private readonly connectionId: string;
  private readonly _status: WritableSignal<SseStatus>;
  private readonly _events$ = new Subject<SseMessage>();
  private readonly listener: (event: MessageEvent) => void;
  private disposed = false;

  constructor(
    private readonly worker: Worker | MessagePort,
    private readonly config: SseClientConfig,
    destroyRef?: DestroyRef,
  ) {
    this.connectionId = `sse-${generateId('sse')}`;

    this._status = signal<SseStatus>({
      state: 'idle',
      error: null,
    });

    this.listener = (event: MessageEvent) => {
      const msg = event.data;
      if (!isRealtimeWorkerResponse(msg) || msg.connectionId !== this.connectionId) {
        return;
      }

      if (msg.type === 'sse-status') {
        this.updateStatus({
          state: msg.state,
          error: msg.error,
        });
      } else if (msg.type === 'sse-message') {
        const shouldSkipParse = msg.parsed === true || this.config.parseJson === false;
        this._events$.next({
          id: msg.id ?? null,
          event: msg.event ?? 'message',
          data: shouldSkipParse ? msg.data : this.parseData(msg.data),
          lastEventId: msg.lastEventId ?? null,
        });
      }
    };

    this.worker.addEventListener('message', this.listener as EventListener);
    startMessagePort(this.worker);

    if (destroyRef) {
      destroyRef.onDestroy(() => this.close());
    }

    this.connect();
  }

  get status(): Signal<SseStatus> {
    return this._status.asReadonly();
  }

  get events$(): Observable<SseMessage> {
    return this._events$.asObservable();
  }

  close(): void {
    if (this.disposed) return;
    this.disposed = true;

    const command: CloseSseCommand = {
      type: 'close-sse',
      connectionId: this.connectionId,
    };
    this.worker.postMessage(command);

    this.worker.removeEventListener('message', this.listener as EventListener);
    this._status.set({ state: 'closed', error: null });
    this._events$.complete();
  }

  private connect(): void {
    const command: ConnectSseCommand = {
      type: 'connect-sse',
      connectionId: this.connectionId,
      url: this.config.url,
      withCredentials: this.config.withCredentials,
      events: this.config.events,
      ...(this.config.method !== undefined ? { method: this.config.method } : {}),
      ...(this.config.headers !== undefined ? { headers: this.config.headers } : {}),
      ...(this.config.body !== undefined ? { body: this.config.body } : {}),
      ...(this.config.transport !== undefined ? { transport: this.config.transport } : {}),
      ...(this.config.parseJson !== undefined ? { parseJson: this.config.parseJson } : {}),
      ...(this.config.reconnectInterval !== undefined
        ? { reconnectInterval: this.config.reconnectInterval }
        : {}),
      ...(this.config.maxReconnectAttempts !== undefined
        ? { maxReconnectAttempts: this.config.maxReconnectAttempts }
        : {}),
      ...(this.config.maxReconnectDelay !== undefined
        ? { maxReconnectDelay: this.config.maxReconnectDelay }
        : {}),
    };
    this.worker.postMessage(command);
  }

  private parseData(raw: unknown): unknown {
    if (typeof raw === 'string') {
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    }
    return raw;
  }

  private updateStatus(partial: Partial<SseStatus>): void {
    this._status.update((current) => ({ ...current, ...partial }));
  }
}
