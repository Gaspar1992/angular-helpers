import { inject, Injectable, NgZone } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from './base/browser-api-base.service';
import type { BrowserCapabilityId } from './browser-capability.service';

import {
  type MutationObserverOptions,
  mutationObserverStream,
} from '../utils/mutation-observer.utils';
import { isolateObservableInZone } from '../utils/observer-timing.internal';

export type { MutationObserverOptions };

@Injectable()
export class MutationObserverService extends BrowserApiBaseService {
  private readonly ngZone = inject(NgZone, { optional: true });

  protected override getApiName(): string {
    return 'mutation-observer';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'mutationObserver';
  }

  /** Observes DOM mutations on the target Node and emits MutationRecord[] batches until unsubscribed. */
  observe(target: Node, options?: MutationObserverOptions): Observable<MutationRecord[]> {
    if (!this.isSupported()) {
      return new Observable((o) => o.error(new Error('MutationObserver API not supported')));
    }
    return isolateObservableInZone(mutationObserverStream(target, options), this.ngZone);
  }
}
