import { type NgZone } from '@angular/core';
import { debounceTime, Observable, type Subscription, throttleTime } from 'rxjs';

export interface ObserverTimingOptions {
  debounceMs?: number;
  throttleMs?: number;
}

export function splitObserverTimingOptions<T extends ObserverTimingOptions>(
  options?: T,
): {
  nativeOptions: Omit<T, 'debounceMs' | 'throttleMs'>;
  timing: ObserverTimingOptions;
} {
  const { debounceMs, throttleMs, ...nativeOptions } = (options ?? {}) as T;
  return {
    nativeOptions,
    timing: { debounceMs, throttleMs },
  };
}

export function applyObserverTiming<T>(
  source$: Observable<T>,
  timing?: ObserverTimingOptions,
): Observable<T> {
  if (timing?.debounceMs && timing.debounceMs > 0) {
    return source$.pipe(debounceTime(timing.debounceMs));
  }
  if (timing?.throttleMs && timing.throttleMs > 0) {
    return source$.pipe(
      throttleTime(timing.throttleMs, undefined, { leading: true, trailing: true }),
    );
  }
  return source$;
}

export function isolateObservableInZone<T>(
  source$: Observable<T>,
  ngZone: NgZone | null | undefined,
): Observable<T> {
  if (!ngZone) {
    return source$;
  }

  return new Observable<T>((subscriber) => {
    let innerSub: Subscription | undefined;

    ngZone.runOutsideAngular(() => {
      innerSub = source$.subscribe({
        next: (value) => ngZone.run(() => subscriber.next(value)),
        error: (err) => ngZone.run(() => subscriber.error(err)),
        complete: () => ngZone.run(() => subscriber.complete()),
      });
    });

    return () => {
      if (innerSub) {
        const currentSub = innerSub;
        innerSub = undefined;
        ngZone.runOutsideAngular(() => currentSub.unsubscribe());
      }
    };
  });
}
