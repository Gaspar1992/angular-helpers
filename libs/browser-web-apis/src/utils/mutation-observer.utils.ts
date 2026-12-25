import { Observable } from 'rxjs';

import { applyObserverTiming, splitObserverTimingOptions } from './observer-timing.internal';

export interface MutationObserverOptions {
  childList?: boolean;
  attributes?: boolean;
  characterData?: boolean;
  subtree?: boolean;
  attributeOldValue?: boolean;
  characterDataOldValue?: boolean;
  attributeFilter?: string[];
  debounceMs?: number;
  throttleMs?: number;
}

const DEFAULT_NATIVE_OPTIONS: MutationObserverInit = {
  childList: true,
  attributes: true,
  characterData: false,
  subtree: true,
};

export function isMutationObserverSupported(): boolean {
  return typeof MutationObserver !== 'undefined';
}

export function mutationObserverStream(
  element: Node,
  options?: MutationObserverOptions,
): Observable<MutationRecord[]> {
  const { nativeOptions, timing } = splitObserverTimingOptions(options);
  const observeOptions: MutationObserverInit =
    Object.keys(nativeOptions).length > 0 ? nativeOptions : DEFAULT_NATIVE_OPTIONS;

  const source$ = new Observable<MutationRecord[]>((subscriber) => {
    const observer = new MutationObserver((mutations) => {
      subscriber.next(mutations);
    });

    observer.observe(element, observeOptions);

    return () => observer.disconnect();
  });

  return applyObserverTiming(source$, timing);
}
