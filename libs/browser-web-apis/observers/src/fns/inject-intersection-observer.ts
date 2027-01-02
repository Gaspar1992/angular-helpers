import { computed, ElementRef, isSignal, type Signal } from '@angular/core';
import {
  assertInjector,
  type InjectorOptions,
  type Pausable,
  type PausableOptions,
} from '@angular-helpers/core';

import type { IntersectionObserverOptions } from '../services/intersection-observer.service';
import {
  intersectionObserverEntriesStream,
  isIntersectionObserverSupported,
} from '../utils/intersection-observer.utils';
import type { ElementInput } from '@angular-helpers/browser-web-apis/common';
import { observeElementSignal } from './observe-element-signal.internal';

export type IntersectionRootInput =
  | Element
  | Document
  | ElementRef<Element>
  | null
  | Signal<Element | Document | ElementRef<Element> | null | undefined>;

export interface InjectIntersectionObserverOptions
  extends Omit<IntersectionObserverOptions, 'root'>, InjectorOptions, PausableOptions {
  root?: IntersectionRootInput;
}

export interface IntersectionRef extends Pausable {
  readonly entry: Signal<IntersectionObserverEntry | null>;
  readonly entries: Signal<IntersectionObserverEntry[]>;
  readonly intersectionRatio: Signal<number>;
  readonly isIntersecting: Signal<boolean>;
  readonly isVisible: Signal<boolean>;
  readonly isSupported: Signal<boolean>;
}

function resolveIntersectionRoot(
  raw: Element | Document | ElementRef<Element> | null | undefined,
): Element | Document | null | undefined {
  if (raw instanceof ElementRef) {
    return raw.nativeElement;
  }
  return raw;
}

export function injectIntersectionObserver(
  elementOrRef: ElementInput,
  options?: InjectIntersectionObserverOptions,
): IntersectionRef {
  const { injector, immediate, root, ...observerOptions } = options ?? {};
  const isReactiveRoot = isSignal(root);
  const staticRoot = isReactiveRoot ? undefined : resolveIntersectionRoot(root);
  const staticStreamOpts: IntersectionObserverOptions | undefined = options
    ? staticRoot !== undefined
      ? { ...observerOptions, root: staticRoot }
      : observerOptions
    : undefined;

  return assertInjector(injectIntersectionObserver, injector, () => {
    const observed = isReactiveRoot
      ? observeElementSignal<IntersectionObserverEntry[], Element | Document | null>(elementOrRef, {
          initialValue: () => [],
          isSupported: isIntersectionObserverSupported,
          isReactiveDependency: true,
          readDependency: () => {
            const resolved = resolveIntersectionRoot(root());
            return resolved === undefined ? { ready: false } : { ready: true, value: resolved };
          },
          createStream: (el, resolvedRoot) =>
            intersectionObserverEntriesStream(el, { ...observerOptions, root: resolvedRoot }),
          immediate,
        })
      : observeElementSignal<IntersectionObserverEntry[]>(elementOrRef, {
          initialValue: () => [],
          isSupported: isIntersectionObserverSupported,
          createStream: (el) => intersectionObserverEntriesStream(el, staticStreamOpts),
          immediate,
        });

    const entry = computed<IntersectionObserverEntry | null>(() => {
      const list = observed.value();
      return list.length > 0 ? list[list.length - 1] : null;
    });
    const isIntersecting = computed(() => entry()?.isIntersecting ?? false);

    return {
      entry,
      entries: observed.value,
      intersectionRatio: computed(() => entry()?.intersectionRatio ?? 0),
      isIntersecting,
      isVisible: computed(() => isIntersecting()),
      isSupported: observed.isSupported,
      isActive: observed.isActive,
      pause: observed.pause,
      resume: observed.resume,
      stop: observed.stop,
    };
  });
}
