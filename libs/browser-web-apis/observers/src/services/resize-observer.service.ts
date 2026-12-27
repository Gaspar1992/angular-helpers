import { inject, Injectable, NgZone } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

import { isolateObservableInZone } from '../utils/observer-timing.internal';
import { resizeObserverEntriesStream, resizeObserverStream } from '../utils/resize-observer.utils';

export interface ResizeObserverOptions {
  box?: ResizeObserverBoxOptions;
  debounceMs?: number;
  throttleMs?: number;
}

export interface ElementSize {
  width: number;
  height: number;
  inlineSize: number;
  blockSize: number;
}

@Injectable()
export class ResizeObserverService extends BrowserApiBaseService {
  private readonly ngZone = inject(NgZone, { optional: true });

  protected override getApiName(): string {
    return 'resize-observer';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'resizeObserver';
  }

  /** Observes an element with ResizeObserver and emits ResizeObserverEntry[] on size changes. */
  observe(
    element: Element,
    options: ResizeObserverOptions = {},
  ): Observable<ResizeObserverEntry[]> {
    if (!this.isSupported()) {
      return new Observable((o) => o.error(new Error('ResizeObserver API not supported')));
    }
    return isolateObservableInZone(resizeObserverEntriesStream(element, options), this.ngZone);
  }

  /** Observes an element and emits its updated width and height as an ElementSize object. */
  observeSize(element: Element, options: ResizeObserverOptions = {}): Observable<ElementSize> {
    if (!this.isSupported()) {
      return new Observable((o) => o.error(new Error('ResizeObserver API not supported')));
    }
    return isolateObservableInZone(resizeObserverStream(element, options), this.ngZone);
  }
}
