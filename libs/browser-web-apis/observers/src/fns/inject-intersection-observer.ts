import { computed, type Signal } from '@angular/core';
import {
  assertInjector,
  type InjectorOptions,
  type Pausable,
  type PausableOptions,
} from '@angular-helpers/core';

import { type IntersectionObserverOptions } from '../services/intersection-observer.service';
import {
  intersectionObserverStream,
  isIntersectionObserverSupported,
} from '../utils/intersection-observer.utils';
import { type ElementInput } from '@angular-helpers/browser-web-apis/common';
import { observeElementSignal } from './observe-element-signal.internal';

export interface IntersectionRef extends Pausable {
  readonly isIntersecting: Signal<boolean>;
  readonly isVisible: Signal<boolean>;
  readonly isSupported: Signal<boolean>;
}

export function injectIntersectionObserver(
  elementOrRef: ElementInput,
  options?: IntersectionObserverOptions & InjectorOptions & PausableOptions,
): IntersectionRef {
  const { injector, immediate, ...observerOptions } = options ?? {};
  const streamOpts = options ? observerOptions : undefined;

  return assertInjector(injectIntersectionObserver, injector, () => {
    const observed = observeElementSignal<boolean>(elementOrRef, {
      initialValue: () => false,
      isSupported: isIntersectionObserverSupported,
      createStream: (el) => intersectionObserverStream(el, streamOpts),
      debounceMs: observerOptions.debounceMs,
      throttleMs: observerOptions.throttleMs,
      immediate,
    });

    return {
      isIntersecting: observed.value,
      isVisible: computed(() => observed.value()),
      isSupported: observed.isSupported,
      isActive: observed.isActive,
      pause: observed.pause,
      resume: observed.resume,
      stop: observed.stop,
    };
  });
}
