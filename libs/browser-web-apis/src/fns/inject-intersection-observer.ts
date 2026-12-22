import { computed, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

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
  options?: IntersectionObserverOptions & InjectorOptions,
): IntersectionRef {
  const { injector, ...observerOptions } = options ?? {};
  const streamOpts = options ? observerOptions : undefined;

  return assertInjector(injectIntersectionObserver, injector, () => {
    const isIntersecting = observeElementSignal<boolean>(elementOrRef, {
      initialValue: () => false,
      isSupported: isIntersectionObserverSupported,
      createStream: (el) => intersectionObserverStream(el, streamOpts),
      debounceMs: observerOptions.debounceMs,
      throttleMs: observerOptions.throttleMs,
    });

    return {
      isIntersecting,
      isVisible: computed(() => isIntersecting()),
    };
  });
}
