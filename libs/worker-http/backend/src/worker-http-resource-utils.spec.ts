import { HttpParams } from '@angular/common/http';
import { EMPTY, Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  normalizeRequestParams,
  observableFirstToPromise,
  registerBrowserRefetchTriggers,
  resolveResourceRefetchOptions,
} from './worker-http-resource-utils';

describe('worker-http-resource-utils', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('normalizeRequestParams', () => {
    it('returns undefined when params is undefined', () => {
      expect(normalizeRequestParams(undefined)).toBeUndefined();
    });

    it('normalizes HttpParams preserving multiple values per key', () => {
      const params = new HttpParams().append('tag', 'a').append('tag', 'b').set('page', '1');
      expect(normalizeRequestParams(params)).toEqual({
        tag: ['a', 'b'],
        page: ['1'],
      });
    });

    it('normalizes plain record values including arrays and primitives', () => {
      expect(
        normalizeRequestParams({
          q: 'angular',
          page: 2,
          active: true,
          tags: ['x', 3, false],
        }),
      ).toEqual({
        q: ['angular'],
        page: ['2'],
        active: ['true'],
        tags: ['x', '3', 'false'],
      });
    });
  });

  describe('resolveResourceRefetchOptions', () => {
    it('applies built-in defaults when neither options nor defaults are provided', () => {
      expect(resolveResourceRefetchOptions(undefined, null)).toEqual({
        refetchOnInvalidate: true,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        refetchInterval: false,
        refetchIntervalInBackground: false,
      });
    });

    it('falls back to WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN defaults and lets options override', () => {
      expect(
        resolveResourceRefetchOptions(
          {
            refetchOnInvalidate: false,
            refetchInterval: 2500,
          },
          {
            refetchOnInvalidate: true,
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
            refetchInterval: 5000,
            refetchIntervalInBackground: true,
          },
        ),
      ).toEqual({
        refetchOnInvalidate: false,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        refetchInterval: 2500,
        refetchIntervalInBackground: true,
      });
    });
  });

  describe('registerBrowserRefetchTriggers', () => {
    it('returns no cleanups and registers no listeners on the server', () => {
      const addWindowSpy = vi.spyOn(window, 'addEventListener');
      const addDocSpy = vi.spyOn(document, 'addEventListener');
      const onTrigger = vi.fn(() => true);

      const cleanups = registerBrowserRefetchTriggers({
        isServer: true,
        refetchOptions: {
          refetchOnInvalidate: true,
          refetchOnWindowFocus: true,
          refetchOnReconnect: true,
          refetchInterval: 1000,
          refetchIntervalInBackground: true,
        },
        isBusy: () => false,
        onTrigger,
      });

      expect(cleanups).toEqual([]);
      expect(addWindowSpy).not.toHaveBeenCalled();
      expect(addDocSpy).not.toHaveBeenCalled();
    });

    it('deduplicates focus and visibilitychange triggers while busy and resets on blur/hidden', () => {
      let busy = false;
      const onTrigger = vi.fn(() => {
        busy = true;
        return true;
      });

      const cleanups = registerBrowserRefetchTriggers({
        isServer: false,
        refetchOptions: {
          refetchOnInvalidate: true,
          refetchOnWindowFocus: true,
          refetchOnReconnect: false,
          refetchInterval: false,
          refetchIntervalInBackground: false,
        },
        isBusy: () => busy,
        onTrigger,
      });

      try {
        window.dispatchEvent(new Event('focus'));
        expect(onTrigger).toHaveBeenCalledTimes(1);

        // Second focus while still busy is deduplicated.
        window.dispatchEvent(new Event('focus'));
        expect(onTrigger).toHaveBeenCalledTimes(1);

        // Once no longer busy, focus triggers again.
        busy = false;
        window.dispatchEvent(new Event('focus'));
        expect(onTrigger).toHaveBeenCalledTimes(2);

        // Blur clears pending flag, allowing next focus even if busy is toggled.
        window.dispatchEvent(new Event('blur'));
        busy = false;
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'visible',
        });
        document.dispatchEvent(new Event('visibilitychange'));
        expect(onTrigger).toHaveBeenCalledTimes(3);

        // Hidden clears pending flag without triggering.
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'hidden',
        });
        document.dispatchEvent(new Event('visibilitychange'));
        expect(onTrigger).toHaveBeenCalledTimes(3);
      } finally {
        for (const cleanup of cleanups) {
          cleanup();
        }
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'visible',
        });
      }

      // After cleanup, events no longer trigger.
      window.dispatchEvent(new Event('focus'));
      expect(onTrigger).toHaveBeenCalledTimes(3);
    });

    it('wires online reconnect and background-gated polling intervals with cleanup', () => {
      vi.useFakeTimers();
      const onTrigger = vi.fn(() => true);

      let visibility: DocumentVisibilityState = 'visible';
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => visibility,
      });

      const cleanups = registerBrowserRefetchTriggers({
        isServer: false,
        refetchOptions: {
          refetchOnInvalidate: true,
          refetchOnWindowFocus: false,
          refetchOnReconnect: true,
          refetchInterval: 500,
          refetchIntervalInBackground: false,
        },
        isBusy: () => false,
        onTrigger,
      });

      try {
        window.dispatchEvent(new Event('online'));
        expect(onTrigger).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(500);
        expect(onTrigger).toHaveBeenCalledTimes(2);

        visibility = 'hidden';
        vi.advanceTimersByTime(1000);
        expect(onTrigger).toHaveBeenCalledTimes(2);

        visibility = 'visible';
        vi.advanceTimersByTime(500);
        expect(onTrigger).toHaveBeenCalledTimes(3);
      } finally {
        for (const cleanup of cleanups) {
          cleanup();
        }
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'visible',
        });
      }

      window.dispatchEvent(new Event('online'));
      vi.advanceTimersByTime(1000);
      expect(onTrigger).toHaveBeenCalledTimes(3);
    });
  });

  describe('observableFirstToPromise', () => {
    it('returns aborted immediately without subscribing when signal is pre-aborted', async () => {
      const controller = new AbortController();
      controller.abort();
      const subscribeSpy = vi.fn();
      const source = new Observable<string>(() => {
        subscribeSpy();
      });

      const result = await observableFirstToPromise(source, controller.signal);
      expect(result).toEqual({ aborted: true });
      expect(subscribeSpy).not.toHaveBeenCalled();
    });

    it('resolves first emitted value and unsubscribes synchronously on sync observables', async () => {
      const controller = new AbortController();
      const teardownSpy = vi.fn();
      const source = new Observable<number>((subscriber) => {
        subscriber.next(42);
        subscriber.next(99);
        return teardownSpy;
      });

      const result = await observableFirstToPromise(source, controller.signal);
      expect(result).toEqual({ aborted: false, value: 42 });
      expect(teardownSpy).toHaveBeenCalledTimes(1);
    });

    it('resolves aborted when source completes without emitting', async () => {
      const controller = new AbortController();
      const result = await observableFirstToPromise(EMPTY, controller.signal);
      expect(result).toEqual({ aborted: true });
    });

    it('resolves aborted and unsubscribes when AbortSignal fires mid-flight', async () => {
      const controller = new AbortController();
      const teardownSpy = vi.fn();
      const subject = new Subject<string>();
      const source = new Observable<string>((subscriber) => {
        const sub = subject.subscribe(subscriber);
        return () => {
          sub.unsubscribe();
          teardownSpy();
        };
      });

      const promise = observableFirstToPromise(source, controller.signal);
      controller.abort();
      const result = await promise;

      expect(result).toEqual({ aborted: true });
      expect(teardownSpy).toHaveBeenCalledTimes(1);
    });

    it('rejects errors when ignoreErrorWhenAborted is false even if signal is aborted during error', async () => {
      const controller = new AbortController();
      const boom = new Error('boom');
      const source = new Observable<string>((subscriber) => {
        // Simulate an error callback firing after abort was flagged synchronously
        // without the abort listener having run yet.
        Object.defineProperty(controller.signal, 'aborted', { value: true });
        subscriber.error(boom);
      });

      await expect(
        observableFirstToPromise(source, controller.signal, { ignoreErrorWhenAborted: false }),
      ).rejects.toThrow('boom');
    });

    it('resolves aborted when ignoreErrorWhenAborted is true and signal is aborted during error', async () => {
      const controller = new AbortController();
      const boom = new Error('aborted-error');
      const source = new Observable<string>((subscriber) => {
        Object.defineProperty(controller.signal, 'aborted', { value: true });
        subscriber.error(boom);
      });

      const result = await observableFirstToPromise(source, controller.signal, {
        ignoreErrorWhenAborted: true,
      });
      expect(result).toEqual({ aborted: true });
    });

    it('rejects errors when not aborted regardless of ignoreErrorWhenAborted', async () => {
      const controller = new AbortController();
      await expect(
        observableFirstToPromise(
          throwError(() => new Error('network')),
          controller.signal,
          {
            ignoreErrorWhenAborted: true,
          },
        ),
      ).rejects.toThrow('network');
    });

    it('resolves value for standard RxJS of() observable', async () => {
      const controller = new AbortController();
      const result = await observableFirstToPromise(of('ok'), controller.signal);
      expect(result).toEqual({ aborted: false, value: 'ok' });
    });
  });
});
