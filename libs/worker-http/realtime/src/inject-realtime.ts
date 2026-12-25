import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { EMPTY, type Observable } from 'rxjs';
import {
  WorkerSseClient,
  type SseClientConfig,
  type SseMessage,
  type SseStatus,
} from './sse-client';
import {
  WorkerWebSocketClient,
  type WebSocketClientConfig,
  type WebSocketMessage,
  type WebSocketRequestOptions,
  type WebSocketStatus,
} from './websocket-client';

/**
 * Worker source accepted by `injectWorkerSse` and `injectWorkerWebSocket`.
 *
 * - `URL | string`: creates a module `Worker` in the browser and terminates it on close/destroy.
 * - `() => Worker | MessagePort`: lazily resolves the worker/port on the browser platform and
 *   terminates it on close/destroy if it exposes `terminate()`.
 * - `Worker | MessagePort`: uses an existing caller-managed worker/port without terminating it
 *   on close/destroy.
 */
export type RealtimeWorkerSource =
  | URL
  | string
  | (() => Worker | MessagePort)
  | Worker
  | MessagePort;

export interface WorkerSseRef {
  readonly status: Signal<SseStatus>;
  readonly events$: Observable<SseMessage>;
  close(): void;
}

export interface WorkerWebSocketRef {
  readonly status: Signal<WebSocketStatus>;
  readonly messages$: Observable<WebSocketMessage>;
  messagesByType<T = unknown>(type: string): Observable<WebSocketMessage<T>>;
  send<T>(message: WebSocketMessage<T>): void;
  sendRaw(data: string): void;
  request<TRes = unknown, TReq = unknown>(
    type: string,
    data: TReq,
    opts?: WebSocketRequestOptions,
  ): Promise<TRes>;
  close(): void;
}

interface ResolvedRealtimeWorker {
  readonly worker: Worker | MessagePort;
  readonly ownsWorker: boolean;
}

function resolveRealtimeWorker(source: RealtimeWorkerSource): ResolvedRealtimeWorker | null {
  if (typeof source === 'string' || source instanceof URL) {
    if (typeof Worker === 'undefined') {
      return null;
    }
    return {
      worker: new Worker(source, { type: 'module' }),
      ownsWorker: true,
    };
  }

  if (typeof source === 'function') {
    const worker = source();
    if ('start' in worker && typeof worker.start === 'function') {
      worker.start();
    }
    return { worker, ownsWorker: true };
  }

  if ('start' in source && typeof source.start === 'function') {
    source.start();
  }
  return { worker: source, ownsWorker: false };
}

function createWorkerTerminator(resolved: ResolvedRealtimeWorker): () => void {
  let terminated = false;
  return () => {
    if (!resolved.ownsWorker || terminated) return;
    terminated = true;
    if ('terminate' in resolved.worker && typeof resolved.worker.terminate === 'function') {
      resolved.worker.terminate();
    }
  };
}

function createSsrSseRef(): WorkerSseRef {
  const status = signal<SseStatus>({
    state: 'idle',
    error: null,
  }).asReadonly();

  return {
    status,
    events$: EMPTY,
    close: () => undefined,
  };
}

function createSsrWebSocketRef(): WorkerWebSocketRef {
  const status = signal<WebSocketStatus>({
    state: 'idle',
    reconnectAttempts: 0,
    error: null,
  }).asReadonly();

  return {
    status,
    messages$: EMPTY,
    messagesByType: () => EMPTY,
    send: () => undefined,
    sendRaw: () => undefined,
    request: () => Promise.reject(new Error('WebSocket is not available on the server platform')),
    close: () => undefined,
  };
}

/**
 * Injection-context helper for managing a worker-backed Server-Sent Events (SSE) stream.
 *
 * - On the server platform (SSR), stays idle without accessing `Worker` globals, returning
 *   a read-only idle `status` signal, an empty `events$` stream, and a no-op `close()`.
 * - On the browser platform, connects via `WorkerSseClient` and closes automatically on
 *   `DestroyRef` teardown.
 */
export function injectWorkerSse(
  worker: RealtimeWorkerSource,
  config: SseClientConfig,
  options?: InjectorOptions,
): WorkerSseRef {
  return assertInjector(injectWorkerSse, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);

    if (!isPlatformBrowser(platformId)) {
      return createSsrSseRef();
    }

    const resolved = resolveRealtimeWorker(worker);
    if (!resolved) {
      return createSsrSseRef();
    }

    const client = new WorkerSseClient(resolved.worker, config, destroyRef);
    const terminateOwnedWorker = createWorkerTerminator(resolved);

    if (resolved.ownsWorker) {
      destroyRef.onDestroy(terminateOwnedWorker);
    }

    return {
      status: client.status,
      events$: client.events$,
      close: () => {
        client.close();
        terminateOwnedWorker();
      },
    };
  });
}

/**
 * Injection-context helper for managing a worker-backed WebSocket connection.
 *
 * - On the server platform (SSR), stays idle without accessing `Worker` globals, returning
 *   a read-only idle `status` signal, an empty `messages$` stream, and a no-op `close()`.
 * - On the browser platform, connects via `WorkerWebSocketClient` and closes automatically on
 *   `DestroyRef` teardown.
 */
export function injectWorkerWebSocket(
  worker: RealtimeWorkerSource,
  config: WebSocketClientConfig,
  options?: InjectorOptions,
): WorkerWebSocketRef {
  return assertInjector(injectWorkerWebSocket, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);

    if (!isPlatformBrowser(platformId)) {
      return createSsrWebSocketRef();
    }

    const resolved = resolveRealtimeWorker(worker);
    if (!resolved) {
      return createSsrWebSocketRef();
    }

    const client = new WorkerWebSocketClient(resolved.worker, config, destroyRef);
    const terminateOwnedWorker = createWorkerTerminator(resolved);

    if (resolved.ownsWorker) {
      destroyRef.onDestroy(terminateOwnedWorker);
    }

    return {
      status: client.status,
      messages$: client.messages$,
      messagesByType: <T = unknown>(type: string) => client.messagesByType<T>(type),
      send: <T>(message: WebSocketMessage<T>) => client.send(message),
      sendRaw: (data: string) => client.sendRaw(data),
      request: <TRes = unknown, TReq = unknown>(
        type: string,
        data: TReq,
        opts?: WebSocketRequestOptions,
      ) => client.request<TRes, TReq>(type, data, opts),
      close: () => {
        client.close();
        terminateOwnedWorker();
      },
    };
  });
}
