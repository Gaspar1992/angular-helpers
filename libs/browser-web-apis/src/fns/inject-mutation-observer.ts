import { computed, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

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
  options?: MutationObserverOptions & InjectorOptions,
): MutationRef {
  const { injector, ...observerOptions } = options ?? {};
  const streamOpts = options ? observerOptions : undefined;

  return assertInjector(injectMutationObserver, injector, () => {
    const mutations = observeElementSignal<MutationRecord[]>(elementOrRef, {
      initialValue: () => [],
      isSupported: isMutationObserverSupported,
      createStream: (el) => mutationObserverStream(el, streamOpts),
      debounceMs: observerOptions.debounceMs,
      throttleMs: observerOptions.throttleMs,
    });

    return {
      mutations,
      mutationCount: computed(() => mutations().length),
    };
  });
}
