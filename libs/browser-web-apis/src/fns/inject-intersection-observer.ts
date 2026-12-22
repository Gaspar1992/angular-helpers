import { assertInInjectionContext, computed, type Signal } from '@angular/core';

import { type IntersectionObserverOptions } from '../services/intersection-observer.service';
import {
  intersectionObserverStream,
  isIntersectionObserverSupported,
} from '../utils/intersection-observer.utils';
import { type ElementInput } from '../interfaces/common.types';
import { observeElementSignal } from './observe-element-signal.internal';

export interface IntersectionRef {
  readonly isIntersecting: Signal<boolean>;
  readonly isVisible: Signal<boolean>;
}

export function injectIntersectionObserver(
  elementOrRef: ElementInput,
  options?: IntersectionObserverOptions,
): IntersectionRef {
  assertInInjectionContext(injectIntersectionObserver);

  const isIntersecting = observeElementSignal<boolean>(elementOrRef, {
    initialValue: () => false,
    isSupported: isIntersectionObserverSupported,
    createStream: (el) => intersectionObserverStream(el, options),
    debounceMs: options?.debounceMs,
    throttleMs: options?.throttleMs,
  });

  return {
    isIntersecting,
    isVisible: computed(() => isIntersecting()),
  };
}
