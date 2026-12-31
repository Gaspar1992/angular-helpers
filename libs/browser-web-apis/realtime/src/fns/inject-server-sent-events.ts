import {
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  isSignal,
  PLATFORM_ID,
  signal,
  untracked,
  type EffectRef,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import type {
  SSEConfig,
  SSEConnectionState,
  SSEMessage,
} from '../services/server-sent-events.service';
import { createSSEConnection } from '../utils/sse-connection';
import { normalizeSSEUrl } from '../utils/sse-reconnect';

export type ServerSentEventsUrl =
  | string
  | URL
  | Signal<string | URL | null | undefined>
  | (() => string | URL | null | undefined);

export interface ServerSentEventsOptions<T = unknown> extends SSEConfig<T>, InjectorOptions {
  /** Whether to connect immediately on creation. Defaults to `true`. */
  autoConnect?: boolean;
}

export interface ServerSentEventsRef<T = unknown> {
  /** Whether the EventSource API is supported in the current environment. */
  readonly isSupported: Signal<boolean>;
  /** Current EventSource connection state. */
  readonly state: Signal<SSEConnectionState>;
  /** Latest received SSE message envelope, or `null`. */
  readonly message: Signal<SSEMessage<T> | null>;
  /** Latest received message payload (`message()?.data ?? null`). */
  readonly data: Signal<T | null>;
  /** Latest received event type (`message()?.type ?? null`). */
  readonly event: Signal<string | null>;
  /** Latest received event ID (`message()?.lastEventId ?? null`). */
  readonly lastEventId: Signal<string | null>;
  /** Number of automatic reconnect attempts scheduled since the last open connection. */
  readonly reconnectAttempts: Signal<number>;
  /** Active native `EventSource` instance, or `null` when closed. */
  readonly eventSource: Signal<EventSource | null>;
  /** Latest connection error, or `null`. */
  readonly error: Signal<Error | null>;
  /** Opens (or reconnects) the EventSource stream. */
  connect(): void;
  /** Removes listeners and closes the active EventSource connection. Idempotent. */
  close(): void;
}

/**
 * Signal-driven Server-Sent Events (`EventSource`) primitive with reactive URLs,
 * configurable auto-reconnect, custom payload serialization, SSR safety, and
 * automatic `DestroyRef` cleanup.
 *
 * Works zero-config without registering `provideServerSentEvents()`.
 */
export function injectServerSentEvents<T = unknown>(
  url: ServerSentEventsUrl,
  options?: ServerSentEventsOptions<T>,
): ServerSentEventsRef<T> {
  return assertInjector(injectServerSentEvents, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    const isBrowser = isPlatformBrowser(platformId);

    const supported = signal<boolean>(isBrowser && typeof EventSource !== 'undefined');
    const state = signal<SSEConnectionState>('closed');
    const message = signal<SSEMessage<T> | null>(null);
    const data = computed<T | null>(() => message()?.data ?? null);
    const event = computed<string | null>(() => message()?.type ?? null);
    const lastEventId = computed<string | null>(() => message()?.lastEventId ?? null);
    const reconnectAttempts = signal<number>(0);
    const eventSource = signal<EventSource | null>(null);
    const error = signal<Error | null>(null);

    const isReactiveUrl = isSignal(url) || typeof url === 'function';
    const autoConnect = options?.autoConnect !== false;

    let destroyed = false;
    let explicitlyClosed = false;
    let lastObservedUrl: string | null = null;
    let urlEffectRef: EffectRef | undefined;

    const resolveUrl = (): string | null =>
      normalizeSSEUrl(typeof url === 'function' ? url() : url);

    const fail = (err: Error): void => {
      state.set('closed');
      error.set(err);
    };
    const setReconnecting = (msg: string) => () => {
      state.set('connecting');
      error.set(new Error(msg));
    };

    const connection = createSSEConnection<T>({
      ...options,
      isActive: () => !destroyed && !explicitlyClosed,
      onAttemptChange: (attempts) => reconnectAttempts.set(attempts),
      resolveUrl: () => {
        const currentUrl = untracked(() => resolveUrl());
        if (!currentUrl) state.set('closed');
        return currentUrl;
      },
      onSourceCreated: (source) => {
        error.set(null);
        state.set('connecting');
        eventSource.set(source);
      },
      onSourceDetached: () => eventSource.set(null),
      onOpen: () => {
        state.set('open');
        error.set(null);
      },
      onMessage: (msg) => {
        message.set(msg);
        error.set(null);
      },
      onParseError: (err) => error.set(err),
      onTransientError: setReconnecting('SSE connection error, reconnecting...'),
      onReconnectScheduled: setReconnecting('SSE connection closed, reconnecting...'),
      onFatalError: fail,
      onConstructError: fail,
    });

    const close = (): void => {
      explicitlyClosed = true;
      connection.cancelReconnect();
      connection.detach();
      state.set('closed');
    };

    const connect = (): void => {
      if (destroyed) {
        return;
      }
      if (!supported()) {
        error.set(new Error('EventSource API is not supported in this environment'));
        state.set('closed');
        return;
      }

      explicitlyClosed = false;
      connection.resetReconnect();
      const targetUrl = untracked(() => resolveUrl());
      lastObservedUrl = targetUrl;

      if (!targetUrl) {
        connection.detach();
        error.set(null);
        state.set('closed');
        return;
      }

      connection.open(targetUrl);
    };

    if (supported()) {
      const initialUrl = untracked(() => resolveUrl());
      lastObservedUrl = initialUrl;

      if (autoConnect && initialUrl) {
        connection.open(initialUrl);
      }

      if (isReactiveUrl) {
        urlEffectRef = effect(
          () => {
            const nextUrl = resolveUrl();
            if (nextUrl === lastObservedUrl) {
              return;
            }
            lastObservedUrl = nextUrl;
            untracked(() => {
              connection.resetReconnect();
              connection.detach();
              if (!nextUrl) {
                error.set(null);
                state.set('closed');
                return;
              }
              if (autoConnect && !explicitlyClosed) {
                connection.open(nextUrl);
              } else {
                state.set('closed');
              }
            });
          },
          { injector },
        );
      }
    }

    destroyRef.onDestroy(() => {
      destroyed = true;
      urlEffectRef?.destroy();
      close();
    });

    return {
      isSupported: supported.asReadonly(),
      state: state.asReadonly(),
      message: message.asReadonly(),
      data,
      event,
      lastEventId,
      reconnectAttempts: reconnectAttempts.asReadonly(),
      eventSource: eventSource.asReadonly(),
      error: error.asReadonly(),
      connect,
      close,
    };
  });
}
