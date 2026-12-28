import { inject, Injectable, NgZone } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

import {
  intersectionObserverEntriesStream,
  intersectionObserverStream,
} from '../utils/intersection-observer.utils';
import { isolateObservableInZone } from '../utils/observer-timing.internal';

export interface IntersectionObserverOptions {
  root?: Element | Document | null;
  rootMargin?: string;
  threshold?: number | number[];
  debounceMs?: number;
  throttleMs?: number;
}

@Injectable()
export class IntersectionObserverService extends BrowserApiBaseService {
  private readonly ngZone = inject(NgZone, { optional: true });

  protected override getApiName(): string {
    return 'intersection-observer';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'intersectionObserver';
  }

  /** Observes an element with IntersectionObserver and emits IntersectionObserverEntry[] on intersection changes. */
  observe(
    element: Element,
    options: IntersectionObserverOptions = {},
  ): Observable<IntersectionObserverEntry[]> {
    if (!this.isSupported()) {
      return new Observable((o) => o.error(new Error('IntersectionObserver API not supported')));
    }
    return isolateObservableInZone(
      intersectionObserverEntriesStream(element, options),
      this.ngZone,
    );
  }

  /** Observes an element and emits a boolean indicating whether it is currently intersecting the viewport. */
  observeVisibility(
    element: Element,
    options: IntersectionObserverOptions = {},
  ): Observable<boolean> {
    if (!this.isSupported()) {
      return new Observable((o) => o.error(new Error('IntersectionObserver API not supported')));
    }
    return isolateObservableInZone(intersectionObserverStream(element, options), this.ngZone);
  }
}
