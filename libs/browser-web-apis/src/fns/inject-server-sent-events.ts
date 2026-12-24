import { computed, DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import type {
  SSEConfig,
  SSEConnectionState,
  SSEMessage,
} from '../services/server-sent-events.service';

export interface ServerSentEventsOptions extends SSEConfig, InjectorOptions {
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
  /** Latest connection error, or `null`. */
  readonly error: Signal<Error | null>;
  /** Opens (or reconnects) the EventSource stream. */
  connect(): void;
  /** Removes listeners and closes the active EventSource connection. Idempotent. */
  close(): void;
}

/**
 * Signal-driven Server-Sent Events (`EventSource`) primitive with SSR safety and automatic `DestroyRef` cleanup.
 *
 * Works zero-config without registering `provideServerSentEvents()`.
 */
export function injectServerSentEvents<T = unknown>(
  url: string,
  options?: ServerSentEventsOptions,
): ServerSentEventsRef<T> {
  return assertInjector(injectServerSentEvents, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    const supported = signal<boolean>(isBrowser && typeof EventSource !== 'undefined');
    const state = signal<SSEConnectionState>('closed');
    const message = signal<SSEMessage<T> | null>(null);
    const data = computed<T | null>(() => message()?.data ?? null);
    const error = signal<Error | null>(null);

    let source: EventSource | null = null;
    const customEventTypes = Array.from(
      new Set((options?.eventTypes ?? []).filter((type) => type !== 'message')),
    );

    const openHandler = () => {
      state.set('open');
      error.set(null);
    };

    const messageHandler = (event: MessageEvent) => {
      let parsed: T;
      try {
        parsed = JSON.parse(event.data) as T;
      } catch {
        parsed = event.data as T;
      }
      message.set({
        data: parsed,
        type: event.type,
        lastEventId: event.lastEventId,
        origin: event.origin,
      });
      error.set(null);
    };

    const errorHandler = () => {
      const closedState =
        typeof EventSource !== 'undefined' && typeof EventSource.CLOSED === 'number'
          ? EventSource.CLOSED
          : 2;

      if (source && source.readyState === closedState) {
        state.set('closed');
        error.set(new Error('SSE connection closed unexpectedly'));
      } else {
        state.set('connecting');
        error.set(new Error('SSE connection error, reconnecting...'));
      }
    };

    const close = (): void => {
      if (!source) {
        state.set('closed');
        return;
      }
      const active = source;
      source = null;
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
      state.set('closed');
    };

    const connect = (): void => {
      if (!supported()) {
        error.set(new Error('EventSource API is not supported in this environment'));
        state.set('closed');
        return;
      }

      close();
      error.set(null);
      state.set('connecting');

      try {
        source = new EventSource(url, { withCredentials: options?.withCredentials ?? false });
        source.addEventListener('open', openHandler);
        source.addEventListener('message', messageHandler);
        source.addEventListener('error', errorHandler);
        for (const type of customEventTypes) {
          source.addEventListener(type, messageHandler as EventListener);
        }
      } catch (err) {
        source = null;
        state.set('closed');
        error.set(err instanceof Error ? err : new Error(String(err)));
      }
    };

    if (supported() && options?.autoConnect !== false) {
      connect();
    }

    destroyRef.onDestroy(() => {
      close();
    });

    return {
      isSupported: supported.asReadonly(),
      state: state.asReadonly(),
      message: message.asReadonly(),
      data,
      error: error.asReadonly(),
      connect,
      close,
    };
  });
}
