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
import {
  createSSEReconnectScheduler,
  getEventSourceClosedState,
  normalizeSSEUrl,
  parseSSEMessage,
} from '../utils/sse-reconnect';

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
    const customEventTypes = Array.from(
      new Set((options?.eventTypes ?? []).filter((type) => type !== 'message')),
    );
    const scheduler = createSSEReconnectScheduler(options?.autoReconnect, (attempts) => {
      reconnectAttempts.set(attempts);
    });

    let source: EventSource | null = null;
    let destroyed = false;
    let explicitlyClosed = false;
    let lastObservedUrl: string | null = null;
    let urlEffectRef: EffectRef | undefined;

    const resolveUrl = (): string | null =>
      normalizeSSEUrl(typeof url === 'function' ? url() : url);

    const openHandler = () => {
      scheduler.reset();
      state.set('open');
      error.set(null);
    };

    const messageHandler = (msgEvent: MessageEvent) => {
      try {
        message.set(parseSSEMessage<T>(msgEvent, options?.serializer));
        error.set(null);
      } catch (err) {
        error.set(err instanceof Error ? err : new Error(String(err)));
      }
    };

    const detachSource = (): void => {
      if (!source) {
        eventSource.set(null);
        return;
      }
      const active = source;
      source = null;
      eventSource.set(null);
      active.removeEventListener('open', openHandler);
      active.removeEventListener('message', messageHandler);
      active.removeEventListener('error', errorHandler);
      for (const type of customEventTypes) {
        active.removeEventListener(type, messageHandler as EventListener);
      }
      try {
        active.close();
      } catch {
        // Ignore if already closed
      }
    };

    const openConnection = (targetUrl: string): void => {
      if (destroyed || explicitlyClosed) {
        return;
      }

      detachSource();
      error.set(null);
      state.set('connecting');

      try {
        source = new EventSource(targetUrl, { withCredentials: options?.withCredentials ?? false });
        eventSource.set(source);
        source.addEventListener('open', openHandler);
        source.addEventListener('message', messageHandler);
        source.addEventListener('error', errorHandler);
        for (const type of customEventTypes) {
          source.addEventListener(type, messageHandler as EventListener);
        }
      } catch (err) {
        source = null;
        eventSource.set(null);
        state.set('closed');
        error.set(err instanceof Error ? err : new Error(String(err)));
      }
    };

    const errorHandler = () => {
      if (source && source.readyState === getEventSourceClosedState()) {
        detachSource();
        const scheduled =
          !destroyed &&
          !explicitlyClosed &&
          scheduler.schedule(() => {
            if (destroyed || explicitlyClosed) {
              return;
            }
            const currentUrl = untracked(() => resolveUrl());
            if (!currentUrl) {
              state.set('closed');
              return;
            }
            openConnection(currentUrl);
          });

        if (scheduled) {
          state.set('connecting');
          error.set(new Error('SSE connection closed, reconnecting...'));
        } else {
          state.set('closed');
          error.set(new Error('SSE connection closed unexpectedly'));
        }
      } else {
        state.set('connecting');
        error.set(new Error('SSE connection error, reconnecting...'));
      }
    };

    const close = (): void => {
      explicitlyClosed = true;
      scheduler.cancel();
      detachSource();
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
      scheduler.reset();
      const targetUrl = untracked(() => resolveUrl());
      lastObservedUrl = targetUrl;

      if (!targetUrl) {
        detachSource();
        error.set(null);
        state.set('closed');
        return;
      }

      openConnection(targetUrl);
    };

    if (supported()) {
      const initialUrl = untracked(() => resolveUrl());
      lastObservedUrl = initialUrl;

      if (autoConnect && initialUrl) {
        openConnection(initialUrl);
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
              scheduler.reset();
              detachSource();
              if (!nextUrl) {
                error.set(null);
                state.set('closed');
                return;
              }
              if (autoConnect && !explicitlyClosed) {
                openConnection(nextUrl);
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
