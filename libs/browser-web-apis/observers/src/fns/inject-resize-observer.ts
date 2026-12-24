import { computed, type Signal } from '@angular/core';
import {
  assertInjector,
  type InjectorOptions,
  type Pausable,
  type PausableOptions,
} from '@angular-helpers/core';

import { type ElementSize, type ResizeObserverOptions } from '../services/resize-observer.service';
import { isResizeObserverSupported, resizeObserverStream } from '../utils/resize-observer.utils';
import { type ElementInput } from '@angular-helpers/browser-web-apis/common';
import { observeElementSignal } from './observe-element-signal.internal';

export interface ResizeRef extends Pausable {
  readonly size: Signal<ElementSize | null>;
  readonly width: Signal<number>;
  readonly height: Signal<number>;
  readonly inlineSize: Signal<number>;
  readonly blockSize: Signal<number>;
  readonly isSupported: Signal<boolean>;
}

export function injectResizeObserver(
  elementOrRef: ElementInput,
  options?: ResizeObserverOptions & InjectorOptions & PausableOptions,
): ResizeRef {
  const { injector, immediate, ...observerOptions } = options ?? {};
  const streamOpts = options ? observerOptions : undefined;

  return assertInjector(injectResizeObserver, injector, () => {
    const observed = observeElementSignal<ElementSize | null>(elementOrRef, {
      initialValue: () => null,
      isSupported: isResizeObserverSupported,
      createStream: (el) => resizeObserverStream(el, streamOpts),
      debounceMs: observerOptions.debounceMs,
      throttleMs: observerOptions.throttleMs,
      immediate,
    });

    return {
      size: observed.value,
      width: computed(() => observed.value()?.width ?? 0),
      height: computed(() => observed.value()?.height ?? 0),
      inlineSize: computed(() => observed.value()?.inlineSize ?? 0),
      blockSize: computed(() => observed.value()?.blockSize ?? 0),
      isSupported: observed.isSupported,
      isActive: observed.isActive,
      pause: observed.pause,
      resume: observed.resume,
      stop: observed.stop,
    };
  });
}
