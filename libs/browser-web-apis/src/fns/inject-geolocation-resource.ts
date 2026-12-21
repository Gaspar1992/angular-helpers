import { computed, signal, type Signal, type ResourceRef } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import {
  assertInjector,
  injectErrorBoundaryReporter,
  type InjectorOptions,
} from '@angular-helpers/core';
import { createBrowserSignal, injectIsBrowser } from '../tokens/ssr.token';

export interface GeolocationResourceOptions extends PositionOptions, InjectorOptions {
  /** Start watching immediately. Defaults to `false`. */
  watch?: boolean;
  /** Propagate critical errors declaratively to the nearest ErrorBoundary or ErrorHandler. */
  reportToBoundary?: boolean;
}

export interface GeolocationResourceRef {
  readonly resource: ResourceRef<GeolocationPosition | null>;
  readonly position: Signal<GeolocationPosition | null | undefined>;
  readonly error: Signal<unknown>;
  readonly watching: Signal<boolean>;
  readonly isSupported: Signal<boolean>;
  /** Start watching position. Idempotent — safe to call when already watching. */
  watch(opts?: PositionOptions): void;
  /** Stop watching. Idempotent. */
  stop(): void;
  /** One-shot read of the current position. */
  getCurrent(opts?: PositionOptions): Promise<GeolocationPosition>;
}

export function injectGeolocationResource(
  opts: GeolocationResourceOptions = {},
): GeolocationResourceRef {
  return assertInjector(injectGeolocationResource, opts.injector, () => {
    const isBrowser = injectIsBrowser();
    const reporter = opts.reportToBoundary
      ? injectErrorBoundaryReporter({ injector: opts.injector })
      : null;
    const supported = createBrowserSignal(
      () => typeof navigator !== 'undefined' && 'geolocation' in navigator,
      false,
    );

    const requestState = signal<GeolocationResourceOptions & { trigger?: number }>({
      watch: opts.watch ?? false,
      enableHighAccuracy: opts.enableHighAccuracy,
      maximumAge: opts.maximumAge,
      timeout: opts.timeout,
      trigger: 0,
    });

    const resource = rxResource<
      GeolocationPosition | null,
      GeolocationResourceOptions & { trigger?: number }
    >({
      params: () => requestState(),
      stream: ({ params: request, abortSignal }) => {
        if (!isBrowser || !supported()) {
          const err = new Error('Geolocation API not supported');
          reporter?.(err);
          throw err;
        }

        return new Observable<GeolocationPosition | null>((subscriber) => {
          if (request.watch) {
            const watchId = navigator.geolocation.watchPosition(
              (pos) => {
                subscriber.next(pos);
              },
              (err) => {
                reporter?.(err);
                subscriber.error(err);
              },
              request,
            );

            const abortHandler = () => {
              navigator.geolocation.clearWatch(watchId);
              subscriber.complete();
            };
            abortSignal.addEventListener('abort', abortHandler);

            return () => {
              navigator.geolocation.clearWatch(watchId);
              abortSignal.removeEventListener('abort', abortHandler);
            };
          } else {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                subscriber.next(pos);
                subscriber.complete();
              },
              (err) => {
                reporter?.(err);
                subscriber.error(err);
              },
              request,
            );

            const abortHandler = () => {
              subscriber.complete();
            };
            abortSignal.addEventListener('abort', abortHandler);

            return () => {
              abortSignal.removeEventListener('abort', abortHandler);
            };
          }
        });
      },
    });

    const watch = (positionOpts?: PositionOptions): void => {
      requestState.update((prev) => ({
        ...prev,
        ...positionOpts,
        watch: true,
        trigger: (prev.trigger ?? 0) + 1,
      }));
    };

    const stop = (): void => {
      requestState.update((prev) => ({
        ...prev,
        watch: false,
        trigger: (prev.trigger ?? 0) + 1,
      }));
    };

    const getCurrent = (positionOpts?: PositionOptions): Promise<GeolocationPosition> => {
      if (!supported()) {
        return Promise.reject(new Error('Geolocation API not supported'));
      }
      return new Promise<GeolocationPosition>((resolve, reject) => {
        requestState.update((prev) => ({
          ...prev,
          ...positionOpts,
          watch: false,
          trigger: (prev.trigger ?? 0) + 1,
        }));

        navigator.geolocation.getCurrentPosition(
          (pos) => {
            resolve(pos);
          },
          (err) => {
            reject(err);
          },
          positionOpts,
        );
      });
    };

    const watching = computed(() => !!requestState().watch);

    return {
      resource: resource as unknown as ResourceRef<GeolocationPosition | null>,
      position: resource.value,
      error: resource.error,
      watching,
      isSupported: supported.asReadonly(),
      watch,
      stop,
      getCurrent,
    };
  });
}
