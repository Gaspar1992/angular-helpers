import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

import { pageVisibilityStream } from '../utils/page-visibility.utils';

export type VisibilityState = 'visible' | 'hidden' | 'prerender';

@Injectable()
export class PageVisibilityService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'page-visibility';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'pageVisibility';
  }

  get isHidden(): boolean {
    if (!this.isSupported()) return false;
    return document.hidden;
  }

  get visibilityState(): VisibilityState {
    if (!this.isSupported()) return 'visible';
    return document.visibilityState as VisibilityState;
  }

  /** Emits the document's VisibilityState ('visible' or 'hidden') whenever page visibility changes. */
  watch(): Observable<VisibilityState> {
    return pageVisibilityStream();
  }

  /** Emits true when the page is visible and false when hidden. */
  watchVisibility(): Observable<boolean> {
    return pageVisibilityStream().pipe(map((s) => s === 'visible'));
  }
}
