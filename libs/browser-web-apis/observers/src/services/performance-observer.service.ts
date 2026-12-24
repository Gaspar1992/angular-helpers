import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

import {
  type PerformanceEntryType,
  type PerformanceObserverConfig,
  performanceObserverStream,
} from '../utils/performance-observer.utils';

export type { PerformanceEntryType, PerformanceObserverConfig };

@Injectable()
export class PerformanceObserverService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'performance-observer';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'performanceObserver';
  }

  /** Observes browser performance entries matching the provided PerformanceObserverConfig and emits PerformanceEntryList batches. */
  observe(config: PerformanceObserverConfig): Observable<PerformanceEntryList> {
    if (!this.isSupported()) {
      return new Observable((o) => o.error(new Error('PerformanceObserver API not supported')));
    }
    return performanceObserverStream(config);
  }

  /** Convenience wrapper to observe a single PerformanceEntryType with optional buffered entries. */
  observeByType(type: PerformanceEntryType, buffered = true): Observable<PerformanceEntryList> {
    return this.observe({ type, buffered });
  }

  /** Returns the list of PerformanceEntryType values supported by the current browser. */
  getSupportedEntryTypes(): PerformanceEntryType[] {
    if (!this.isSupported()) return [];
    return (PerformanceObserver.supportedEntryTypes ?? []) as PerformanceEntryType[];
  }
}
