import { computed, DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { generateId, WebSocketSendBuffer } from '@angular-helpers/core/utils';
import { filter, type Observable, Subject, type Subscription } from 'rxjs';
import {
  WebSocketClient,
  type WebSocketClientConfig,
  type WebSocketMessage,
  type WebSocketRawPayload,
  type WebSocketRequestOptions,
  type WebSocketState,
  type WebSocketStatusV2,
} from '../clients/web-socket.client';
import { BROWSER_API_LOGGER } from '@angular-helpers/browser-web-apis/common';

export interface WebSocketOptions extends WebSocketClientConfig, InjectorOptions {
  /** Whether to connect immediately on creation. Defaults to `true`. */
  autoConnect?: boolean;
}

export interface WebSocketRef {
  /** Whether the WebSocket API is supported in the current environment. */
  readonly isSupported: Signal<boolean>;
  /** Reactive connection status snapshot (state, reconnectAttempts, error). */
  readonly status: Signal<WebSocketStatusV2>;
  /** Current connection state derived from `status()`. */
  readonly state: Signal<WebSocketState>;
  /** Latest error message derived from `status()`, or `null`. */
  readonly error: Signal<string | null>;
  /** Number of outbound payloads currently queued in the send buffer. */
  readonly bufferedCount: Signal<number>;
  /** Latest parsed message received over the socket, or `null`. */
  readonly lastMessage: Signal<WebSocketMessage | null>;
  /** Stream of all incoming parsed messages. Completes on `DestroyRef`. */
  readonly messages$: Observable<WebSocketMessage>;
  /** Stream of incoming parsed messages filtered by `type`. */
  messagesByType<T = unknown>(type: string): Observable<WebSocketMessage<T>>;
  /** Opens (or reconnects) the underlying `WebSocketClient`. */
  connect(): void;
  /** Sends a structured `WebSocketMessage` payload. */
  send<T>(message: WebSocketMessage<T>): void;
  /** Sends a raw text or binary payload. */
  sendRaw(data: WebSocketRawPayload): void;
  /** Sends a correlated request and resolves with the matching response payload. */
  request<TRes = unknown, TReq = unknown>(
    type: string,
    data: TReq,
    opts?: WebSocketRequestOptions,
  ): Promise<TRes>;
  /** Closes the active `WebSocketClient`. Idempotent. */
  close(): void;
  /** Returns the active `WebSocketClient` instance, or `null` if not connected. */
  getClient(): WebSocketClient | null;
}

/**
 * Signal-driven WebSocket primitive backed by `WebSocketClient` and `BROWSER_API_LOGGER`.
 *
 * Provides reconnect backoff, heartbeats, status signals, and request/response correlation
 * without requiring `provideWebSocket()`.
 */
export function injectWebSocket(config: WebSocketOptions, options?: InjectorOptions): WebSocketRef {
  const { injector: configInjector, autoConnect = true, ...clientConfig } = config;
  const injector = options?.injector ?? configInjector;

  return assertInjector(injectWebSocket, injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const logger = inject(BROWSER_API_LOGGER);
    const isBrowser = isPlatformBrowser(platformId);

    const supported = signal<boolean>(isBrowser && typeof WebSocket !== 'undefined');
    const fallbackStatus = signal<WebSocketStatusV2>({
      state: 'idle',
      reconnectAttempts: 0,
      error: null,
    });
    const activeClient = signal<WebSocketClient | null>(null);
    const preConnectBufferedCount = signal<number>(0);
    const lastMessage = signal<WebSocketMessage | null>(null);
    const messagesSubject = new Subject<WebSocketMessage>();

    const useBuffer = clientConfig.useBuffer ?? true;
    const preConnectBuffer = new WebSocketSendBuffer<WebSocketRawPayload>({
      maxSize: clientConfig.maxBufferSize,
      overflowPolicy: clientConfig.bufferOverflowPolicy,
      onSizeChange: (size) => preConnectBufferedCount.set(size),
    });

    const status = computed<WebSocketStatusV2>(() => {
      const client = activeClient();
      return client ? client.status() : fallbackStatus();
    });
    const state = computed<WebSocketState>(() => status().state);
    const error = computed<string | null>(() => status().error);
    const bufferedCount = computed<number>(() => {
      const client = activeClient();
      return client ? client.bufferedCount() : preConnectBufferedCount();
    });

    let messageSub: Subscription | null = null;
    let destroyed = false;
    let explicitlyClosed = false;

    const detachSubscription = () => {
      if (messageSub) {
        messageSub.unsubscribe();
        messageSub = null;
      }
    };

    const close = (): void => {
      explicitlyClosed = true;
      detachSubscription();
      preConnectBuffer.clear();
      const client = activeClient();
      if (client) {
        client.close();
        activeClient.set(null);
      }
      fallbackStatus.set({
        state: 'closed',
        reconnectAttempts: 0,
        error: null,
      });
    };

    const connect = (): void => {
      if (destroyed) return;
      if (!supported()) {
        fallbackStatus.set({
          state: 'closed',
          reconnectAttempts: 0,
          error: 'WebSocket API is not supported in this environment',
        });
        return;
      }

      explicitlyClosed = false;
      detachSubscription();
      const previous = activeClient();
      if (previous) {
        previous.close();
      }

      const client = new WebSocketClient(clientConfig, logger, destroyRef);
      activeClient.set(client);

      if (!preConnectBuffer.isEmpty) {
        for (const payload of preConnectBuffer.drain()) {
          client.sendRaw(payload);
        }
      }

      messageSub = client.messages$.subscribe((msg) => {
        lastMessage.set(msg);
        messagesSubject.next(msg);
      });
    };

    const send = <T>(message: WebSocketMessage<T>): void => {
      if (destroyed || explicitlyClosed) {
        throw new Error('WebSocket is closed');
      }
      const client = activeClient();
      if (client) {
        client.send(message);
        return;
      }
      if (!supported() || !useBuffer) {
        throw new Error('WebSocket is not connected');
      }
      const enriched: WebSocketMessage<T> = {
        ...message,
        id: message.id ?? generateId('ws'),
        timestamp: message.timestamp ?? Date.now(),
      };
      preConnectBuffer.enqueue(JSON.stringify(enriched));
    };

    const sendRaw = (data: WebSocketRawPayload): void => {
      if (destroyed || explicitlyClosed) {
        throw new Error('WebSocket is closed');
      }
      const client = activeClient();
      if (client) {
        client.sendRaw(data);
        return;
      }
      if (!supported() || !useBuffer) {
        throw new Error('WebSocket is not connected');
      }
      preConnectBuffer.enqueue(data);
    };

    const request = <TRes = unknown, TReq = unknown>(
      type: string,
      data: TReq,
      opts?: WebSocketRequestOptions,
    ): Promise<TRes> => {
      const client = activeClient();
      if (!client) {
        return Promise.reject(new Error('WebSocket is not connected'));
      }
      return client.request<TRes, TReq>(type, data, opts);
    };

    const messagesByType = <T = unknown>(type: string): Observable<WebSocketMessage<T>> =>
      messagesSubject
        .asObservable()
        .pipe(filter((msg): msg is WebSocketMessage<T> => msg.type === type));

    if (supported() && autoConnect) {
      connect();
    }

    destroyRef.onDestroy(() => {
      destroyed = true;
      close();
      messagesSubject.complete();
    });

    return {
      isSupported: supported.asReadonly(),
      status,
      state,
      error,
      bufferedCount,
      lastMessage: lastMessage.asReadonly(),
      messages$: messagesSubject.asObservable(),
      messagesByType,
      connect,
      send,
      sendRaw,
      request,
      close,
      getClient: () => activeClient(),
    };
  });
}
