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
import type { Observable, Subscription } from 'rxjs';

import type { ElementInput } from '@angular-helpers/browser-web-apis/common';

const UNSET_DEPENDENCY = Symbol('UNSET_DEPENDENCY');

export type ObserveElementSignalDependencyResult<TDep> =
  | { readonly ready: true; readonly value: TDep }
  | { readonly ready: false };

export interface ObserveElementSignalOptions<T, TDep = undefined> extends PausableOptions {
  readonly initialValue: () => T;
  readonly isSupported: () => boolean;
  readonly createStream: (element: Element, dependency: TDep) => Observable<T>;
  readonly isReactiveDependency?: boolean;
  readonly readDependency?: () => ObserveElementSignalDependencyResult<TDep>;
}

export interface ObserveElementSignalRef<T> extends Pausable {
  readonly value: Signal<T>;
  readonly isSupported: Signal<boolean>;
}

function resolveElement(raw: Element | ElementRef<Element> | null | undefined): Element | null {
  return raw ? (raw instanceof ElementRef ? raw.nativeElement : raw) : null;
}

export function observeElementSignal<T, TDep = undefined>(
  elementOrRef: ElementInput,
  options: ObserveElementSignalOptions<T, TDep>,
): ObserveElementSignalRef<T> {
  const destroyRef = inject(DestroyRef);
  const injector = inject(Injector);
  const platformId = inject(PLATFORM_ID);
  const ngZone = inject(NgZone, { optional: true });

  const supported = isPlatformBrowser(platformId) && options.isSupported();
  const isSupported = signal<boolean>(supported);
  const value = signal<T>(options.initialValue());

  const { readDependency } = options;
  const hasDependency = readDependency !== undefined;

  let sub: Subscription | undefined;
  let currentEl: Element | null = null;
  let currentDep: TDep | typeof UNSET_DEPENDENCY = UNSET_DEPENDENCY;

  const readDep = (): ObserveElementSignalDependencyResult<TDep> =>
    readDependency ? readDependency() : { ready: true, value: undefined as TDep };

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
    currentDep = UNSET_DEPENDENCY;
  };

  const subscribeTo = (el: Element | null, dep: TDep): void => {
    if (!el) {
      unsubscribe();
      return;
    }
    if (el === currentEl && Object.is(dep, currentDep) && sub) {
      return;
    }
    unsubscribe();
    currentEl = el;
    currentDep = dep;
    const create = (): Observable<T> =>
      hasDependency
        ? options.createStream(el, dep)
        : (options.createStream as (element: Element) => Observable<T>)(el);
    if (ngZone) {
      ngZone.runOutsideAngular(() => {
        sub = create().subscribe((next) => {
          ngZone.run(() => value.set(next));
        });
      });
    } else {
      sub = create().subscribe((next) => value.set(next));
    }
  };

  const controller = createPausable({
    enabled: supported,
    immediate: options.immediate ?? true,
    destroyRef,
    onStart: () => {
      const isReactiveTarget = isSignal(elementOrRef);
      if (isReactiveTarget || options.isReactiveDependency) {
        const initialEl = resolveElement(
          untracked(() => (isReactiveTarget ? elementOrRef() : elementOrRef)),
        );
        const initialDep = untracked(() => readDep());
        if (initialEl && initialDep.ready) {
          subscribeTo(initialEl, initialDep.value);
        }

        const effectRef = effect(
          () => {
            const raw = isReactiveTarget ? elementOrRef() : elementOrRef;
            const dep = readDep();
            const el = resolveElement(raw);
            if (el && dep.ready) {
              subscribeTo(el, dep.value);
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

      const staticEl = resolveElement(elementOrRef);
      const staticDep = readDep();
      if (staticEl && staticDep.ready) {
        subscribeTo(staticEl, staticDep.value);
      }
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
