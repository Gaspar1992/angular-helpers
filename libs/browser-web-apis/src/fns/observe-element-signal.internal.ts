import {
  DestroyRef,
  effect,
  ElementRef,
  inject,
  isSignal,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { debounceTime, throttleTime, type Observable, type Subscription } from 'rxjs';

import { type ElementInput } from '../interfaces/common.types';

export interface ObserveElementSignalOptions<T> {
  readonly initialValue: () => T;
  readonly isSupported: () => boolean;
  readonly createStream: (element: Element) => Observable<T>;
  readonly debounceMs?: number;
  readonly throttleMs?: number;
}

export function observeElementSignal<T>(
  elementOrRef: ElementInput,
  options: ObserveElementSignalOptions<T>,
): Signal<T> {
  const destroyRef = inject(DestroyRef);
  const platformId = inject(PLATFORM_ID);

  const value = signal<T>(options.initialValue());

  if (isPlatformBrowser(platformId) && options.isSupported()) {
    const applyTiming = (source$: Observable<T>): Observable<T> => {
      if (options.debounceMs && options.debounceMs > 0) {
        return source$.pipe(debounceTime(options.debounceMs));
      }
      if (options.throttleMs && options.throttleMs > 0) {
        return source$.pipe(
          throttleTime(options.throttleMs, undefined, { leading: true, trailing: true }),
        );
      }
      return source$;
    };

    if (isSignal(elementOrRef)) {
      let sub: Subscription | undefined;
      effect((onCleanup) => {
        sub?.unsubscribe();
        sub = undefined;
        const raw = elementOrRef();
        if (raw) {
          const el = raw instanceof ElementRef ? raw.nativeElement : raw;
          if (el) {
            sub = applyTiming(options.createStream(el)).subscribe((next) => value.set(next));
          }
        } else {
          value.set(options.initialValue());
        }
        onCleanup(() => {
          sub?.unsubscribe();
          sub = undefined;
        });
      });
    } else {
      const el = elementOrRef instanceof ElementRef ? elementOrRef.nativeElement : elementOrRef;
      if (el) {
        const sub = applyTiming(options.createStream(el)).subscribe((next) => value.set(next));
        destroyRef.onDestroy(() => sub.unsubscribe());
      }
    }
  }

  return value.asReadonly();
}
