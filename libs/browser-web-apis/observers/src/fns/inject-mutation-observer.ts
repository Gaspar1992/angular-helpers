import { computed, type Signal } from '@angular/core';
import {
  assertInjector,
  type InjectorOptions,
  type Pausable,
  type PausableOptions,
} from '@angular-helpers/core';

import { type MutationObserverOptions } from '../services/mutation-observer.service';
import {
  isMutationObserverSupported,
  mutationObserverStream,
} from '../utils/mutation-observer.utils';
import { type ElementInput } from '@angular-helpers/browser-web-apis/common';
import { observeElementSignal } from './observe-element-signal.internal';

export interface MutationRef extends Pausable {
  readonly mutations: Signal<MutationRecord[]>;
  readonly mutationCount: Signal<number>;
  readonly isSupported: Signal<boolean>;
}

export function injectMutationObserver(
  elementOrRef: ElementInput,
  options?: MutationObserverOptions & InjectorOptions & PausableOptions,
): MutationRef {
  const { injector, immediate, ...observerOptions } = options ?? {};
  const streamOpts = options ? observerOptions : undefined;

  return assertInjector(injectMutationObserver, injector, () => {
    const observed = observeElementSignal<MutationRecord[]>(elementOrRef, {
      initialValue: () => [],
      isSupported: isMutationObserverSupported,
      createStream: (el) => mutationObserverStream(el, streamOpts),
      debounceMs: observerOptions.debounceMs,
      throttleMs: observerOptions.throttleMs,
      immediate,
    });

    return {
      mutations: observed.value,
      mutationCount: computed(() => observed.value().length),
      isSupported: observed.isSupported,
      isActive: observed.isActive,
      pause: observed.pause,
      resume: observed.resume,
      stop: observed.stop,
    };
  });
}
