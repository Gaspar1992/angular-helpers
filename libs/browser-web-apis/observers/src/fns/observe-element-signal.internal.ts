import {
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  isSignal,
  NgZone,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { createPausable, type Pausable, type PausableOptions } from '@angular-helpers/core';
import { type Observable, type Subscription } from 'rxjs';

import { type ElementInput } from '@angular-helpers/browser-web-apis/common';

export interface ObserveElementSignalOptions<T> extends PausableOptions {
  readonly initialValue: () => T;
  readonly isSupported: () => boolean;
  readonly createStream: (element: Element) => Observable<T>;
}

export interface ObserveElementSignalRef<T> extends Pausable {
  readonly value: Signal<T>;
  readonly isSupported: Signal<boolean>;
}

export function observeElementSignal<T>(
  elementOrRef: ElementInput,
  options: ObserveElementSignalOptions<T>,
): ObserveElementSignalRef<T> {
  const destroyRef = inject(DestroyRef);
  const injector = inject(Injector);
  const platformId = inject(PLATFORM_ID);
  const ngZone = inject(NgZone, { optional: true });

  const supported = isPlatformBrowser(platformId) && options.isSupported();
  const isSupported = signal<boolean>(supported);
  const value = signal<T>(options.initialValue());

  let sub: Subscription | undefined;
  let currentEl: Element | null = null;

  const unsubscribe = (): void => {
    if (sub) {
      const currentSub = sub;
      sub = undefined;
      if (ngZone) {
        ngZone.runOutsideAngular(() => currentSub.unsubscribe());
      } else {
        currentSub.unsubscribe();
      }
    }
    currentEl = null;
  };

  const subscribeTo = (raw: Element | ElementRef<Element> | null | undefined): void => {
    const el = raw ? (raw instanceof ElementRef ? raw.nativeElement : raw) : null;
    if (!el) {
      unsubscribe();
      return;
    }
    if (el === currentEl && sub) {
      return;
    }
    unsubscribe();
    currentEl = el;
    if (ngZone) {
      ngZone.runOutsideAngular(() => {
        sub = options.createStream(el).subscribe((next) => {
          ngZone.run(() => value.set(next));
        });
      });
    } else {
      sub = options.createStream(el).subscribe((next) => value.set(next));
    }
  };

  const controller = createPausable({
    enabled: supported,
    immediate: options.immediate ?? true,
    destroyRef,
    onStart: () => {
      if (isSignal(elementOrRef)) {
        const initialRaw = untracked(() => elementOrRef());
        if (initialRaw) {
          subscribeTo(initialRaw);
        }

        const effectRef = effect(
          () => {
            const raw = elementOrRef();
            if (raw) {
              subscribeTo(raw);
            } else {
              unsubscribe();
              value.set(options.initialValue());
            }
          },
          { injector },
        );

        return () => {
          effectRef.destroy();
          unsubscribe();
        };
      }

      subscribeTo(elementOrRef);
      return unsubscribe;
    },
  });

  return {
    value: value.asReadonly(),
    isSupported: isSupported.asReadonly(),
    isActive: controller.isActive,
    pause: controller.pause,
    resume: controller.resume,
    stop: controller.stop,
  };
}
