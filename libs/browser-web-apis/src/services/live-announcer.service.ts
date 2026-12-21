import { DestroyRef, DOCUMENT, inject, Injectable, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

export type LiveAnnouncerPoliteness = 'polite' | 'assertive';

/**
 * Shared ARIA live region announcer for browser directives and application components.
 * Creates at most one visually-hidden live region per document and cleans it up on destroy.
 */
@Injectable({ providedIn: 'root' })
export class LiveAnnouncerService {
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly destroyRef = inject(DestroyRef);

  private liveRegion: HTMLElement | null = null;
  private ownsLiveRegion = false;
  private announceTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.cancelPendingTimer();
      if (this.ownsLiveRegion) {
        this.liveRegion?.remove();
      }
      this.liveRegion = null;
      this.ownsLiveRegion = false;
    });
  }

  announce(message: string, politeness: LiveAnnouncerPoliteness = 'polite'): void {
    if (!this.isBrowser || !message) return;

    const region = this.ensureLiveRegion(politeness);
    this.cancelPendingTimer();
    region.textContent = '';

    this.announceTimeout = setTimeout(() => {
      this.announceTimeout = null;
      if (this.liveRegion) {
        this.liveRegion.textContent = message;
      }
    }, 50);
  }

  clear(): void {
    if (!this.isBrowser) return;

    this.cancelPendingTimer();
    if (this.liveRegion) {
      this.liveRegion.textContent = '';
    }
  }

  private ensureLiveRegion(politeness: LiveAnnouncerPoliteness): HTMLElement {
    const role = politeness === 'assertive' ? 'alert' : 'status';

    if (!this.liveRegion || !this.document.body.contains(this.liveRegion)) {
      const existing = this.document.querySelector<HTMLElement>('[data-live-announcer]');
      if (existing) {
        this.liveRegion = existing;
        this.ownsLiveRegion = false;
      } else {
        const el = this.document.createElement('div');
        el.setAttribute('data-live-announcer', '');
        el.setAttribute('aria-atomic', 'true');
        el.style.position = 'absolute';
        el.style.width = '1px';
        el.style.height = '1px';
        el.style.overflow = 'hidden';
        el.style.clip = 'rect(1px, 1px, 1px, 1px)';
        el.style.whiteSpace = 'nowrap';
        this.document.body.appendChild(el);
        this.liveRegion = el;
        this.ownsLiveRegion = true;
      }
    }

    if (this.liveRegion.getAttribute('aria-live') !== politeness) {
      this.liveRegion.setAttribute('aria-live', politeness);
    }
    if (this.liveRegion.getAttribute('role') !== role) {
      this.liveRegion.setAttribute('role', role);
    }
    if (this.liveRegion.getAttribute('aria-atomic') !== 'true') {
      this.liveRegion.setAttribute('aria-atomic', 'true');
    }

    return this.liveRegion;
  }

  private cancelPendingTimer(): void {
    if (this.announceTimeout !== null) {
      clearTimeout(this.announceTimeout);
      this.announceTimeout = null;
    }
  }
}
