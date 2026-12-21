import { assertInInjectionContext, computed, type Signal } from '@angular/core';

import { type MutationObserverOptions } from '../services/mutation-observer.service';
import {
  isMutationObserverSupported,
  mutationObserverStream,
} from '../utils/mutation-observer.utils';
import { type ElementInput } from '../interfaces/common.types';
import { observeElementSignal } from './observe-element-signal.internal';

export interface MutationRef {
  readonly mutations: Signal<MutationRecord[]>;
  readonly mutationCount: Signal<number>;
}

export function injectMutationObserver(
  elementOrRef: ElementInput,
  options?: MutationObserverOptions,
): MutationRef {
  assertInInjectionContext(injectMutationObserver);

  const mutations = observeElementSignal<MutationRecord[]>(elementOrRef, {
    initialValue: () => [],
    isSupported: isMutationObserverSupported,
    createStream: (el) => mutationObserverStream(el, options),
    debounceMs: options?.debounceMs,
    throttleMs: options?.throttleMs,
  });

  return {
    mutations,
    mutationCount: computed(() => mutations().length),
  };
}
