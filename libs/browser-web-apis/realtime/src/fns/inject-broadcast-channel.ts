import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

export type BroadcastChannelOptions = InjectorOptions;

export interface BroadcastChannelRef<T = unknown> {
  /** Whether the BroadcastChannel API is supported in the current environment. */
  readonly isSupported: Signal<boolean>;
  /** Whether the channel is currently open. */
  readonly isOpen: Signal<boolean>;
  /** Latest message received from another browsing context, or `null`. */
  readonly message: Signal<T | null>;
  /** Latest error encountered by the channel, or `null`. */
  readonly error: Signal<Error | null>;
  /** Posts a message payload to all other browsing contexts subscribed to the channel. */
  post(data: T): void;
  /** Removes listeners and closes the underlying BroadcastChannel. Idempotent. */
  close(): void;
}

/**
 * Signal-driven BroadcastChannel primitive with SSR safety and automatic `DestroyRef` cleanup.
 *
 * Works zero-config without registering `provideBroadcastChannel()`.
 */
export function injectBroadcastChannel<T = unknown>(
  channelName: string,
  options?: BroadcastChannelOptions,
): BroadcastChannelRef<T> {
  return assertInjector(injectBroadcastChannel, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    const supported = signal<boolean>(isBrowser && typeof BroadcastChannel !== 'undefined');
    const isOpen = signal<boolean>(false);
    const message = signal<T | null>(null);
    const error = signal<Error | null>(null);

    let channel: BroadcastChannel | null = null;

    const messageHandler = (event: MessageEvent<T>) => {
      message.set(event.data);
      error.set(null);
    };

    const errorHandler = () => {
      error.set(new Error(`BroadcastChannel "${channelName}" error`));
    };

    if (supported()) {
      try {
        channel = new BroadcastChannel(channelName);
        channel.addEventListener('message', messageHandler);
        channel.addEventListener('messageerror', errorHandler);
        isOpen.set(true);
      } catch (err) {
        error.set(err instanceof Error ? err : new Error(String(err)));
        channel = null;
        isOpen.set(false);
      }
    }

    const close = (): void => {
      if (!channel) {
        isOpen.set(false);
        return;
      }
      const active = channel;
      channel = null;
      active.removeEventListener('message', messageHandler);
      active.removeEventListener('messageerror', errorHandler);
      try {
        active.close();
      } catch {
        // Ignore if already closed
      }
      isOpen.set(false);
    };

    const post = (data: T): void => {
      if (!supported()) {
        error.set(new Error('BroadcastChannel API is not supported in this environment'));
        return;
      }
      if (!channel) {
        error.set(new Error(`BroadcastChannel "${channelName}" is closed`));
        return;
      }
      try {
        channel.postMessage(data);
        error.set(null);
      } catch (err) {
        error.set(err instanceof Error ? err : new Error(String(err)));
      }
    };

    destroyRef.onDestroy(() => {
      close();
    });

    return {
      isSupported: supported.asReadonly(),
      isOpen: isOpen.asReadonly(),
      message: message.asReadonly(),
      error: error.asReadonly(),
      post,
      close,
    };
  });
}
