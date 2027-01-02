import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { LiveAnnouncerService, type LiveAnnouncerPoliteness } from '../live-announcer.service';

/**
 * Configuration options for `injectLiveAnnouncer`.
 */
export interface LiveAnnouncerOptions extends InjectorOptions {
  /**
   * Default ARIA live politeness level used when `announce(message)` is called
   * without an explicit politeness argument. Defaults to `'polite'`.
   */
  defaultPoliteness?: LiveAnnouncerPoliteness;
}

/**
 * Reactive handle returned by `injectLiveAnnouncer`.
 */
export interface LiveAnnouncerRef {
  /**
   * Announce a message to assistive technologies via the shared ARIA live region.
   */
  readonly announce: (message: string, politeness?: LiveAnnouncerPoliteness) => void;
  /**
   * Clear the current live region message and cancel any pending announcement timer.
   */
  readonly clear: () => void;
  /**
   * Readonly signal holding the most recently announced message, or `null` when cleared.
   */
  readonly lastMessage: Signal<string | null>;
}

/**
 * Functional signal wrapper around `LiveAnnouncerService` for announcing dynamic
 * status updates to screen readers (WCAG 2.2 criterion 4.1.3 Status Messages).
 *
 * SSR-safe: returns a no-op handle on the server without touching the DOM.
 */
export function injectLiveAnnouncer(options?: LiveAnnouncerOptions): LiveAnnouncerRef {
  return assertInjector(injectLiveAnnouncer, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const lastMessage = signal<string | null>(null);

    if (!isPlatformBrowser(platformId)) {
      return {
        announce: () => {},
        clear: () => {},
        lastMessage: lastMessage.asReadonly(),
      };
    }

    const service = inject(LiveAnnouncerService);
    const destroyRef = inject(DestroyRef);
    const defaultPoliteness: LiveAnnouncerPoliteness = options?.defaultPoliteness ?? 'polite';

    let destroyed = false;
    destroyRef.onDestroy(() => {
      destroyed = true;
    });

    const announce = (message: string, politeness?: LiveAnnouncerPoliteness): void => {
      if (destroyed || !message) {
        return;
      }
      service.announce(message, politeness ?? defaultPoliteness);
      lastMessage.set(message);
    };

    const clear = (): void => {
      if (destroyed) {
        return;
      }
      service.clear();
      lastMessage.set(null);
    };

    return {
      announce,
      clear,
      lastMessage: lastMessage.asReadonly(),
    };
  });
}
