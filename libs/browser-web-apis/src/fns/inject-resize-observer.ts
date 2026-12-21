import { assertInInjectionContext, computed, type Signal } from '@angular/core';

import { type ElementSize, type ResizeObserverOptions } from '../services/resize-observer.service';
import { isResizeObserverSupported, resizeObserverStream } from '../utils/resize-observer.utils';
import { type ElementInput } from '../interfaces/common.types';
import { observeElementSignal } from './observe-element-signal.internal';

export interface ResizeRef {
  readonly size: Signal<ElementSize | null>;
  readonly width: Signal<number>;
  readonly height: Signal<number>;
  readonly inlineSize: Signal<number>;
  readonly blockSize: Signal<number>;
}

export function injectResizeObserver(
  elementOrRef: ElementInput,
  options?: ResizeObserverOptions,
): ResizeRef {
  assertInInjectionContext(injectResizeObserver);

  const size = observeElementSignal<ElementSize | null>(elementOrRef, {
    initialValue: () => null,
    isSupported: isResizeObserverSupported,
    createStream: (el) => resizeObserverStream(el, options),
    debounceMs: options?.debounceMs,
    throttleMs: options?.throttleMs,
  });

  return {
    size,
    width: computed(() => size()?.width ?? 0),
    height: computed(() => size()?.height ?? 0),
    inlineSize: computed(() => size()?.inlineSize ?? 0),
    blockSize: computed(() => size()?.blockSize ?? 0),
  };
}
