import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, type OnDestroy, PLATFORM_ID, inject } from '@angular/core';

export type LiveAnnouncerPoliteness = 'polite' | 'assertive';

@Injectable({
  providedIn: 'root',
})
export class LiveAnnouncerService implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private liveElement: HTMLElement | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      this.ensureLiveElement();
    }
  }

  announce(message: string, politeness: LiveAnnouncerPoliteness = 'polite'): void {
    if (!isPlatformBrowser(this.platformId)) return;

    const el = this.ensureLiveElement();
    if (!el) return;

    this.cancelPendingTimer();

    el.setAttribute('aria-live', politeness);
    el.setAttribute('role', politeness === 'assertive' ? 'alert' : 'status');
    el.textContent = '';

    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      if (this.liveElement) {
        this.liveElement.textContent = message;
      }
    }, 50);
  }

  clear(): void {
    this.cancelPendingTimer();
    if (this.liveElement) {
      this.liveElement.textContent = '';
    }
  }

  ngOnDestroy(): void {
    this.cancelPendingTimer();
    this.liveElement?.remove();
    this.liveElement = null;
  }

  private ensureLiveElement(): HTMLElement | null {
    if (this.liveElement && this.document.body.contains(this.liveElement)) {
      return this.liveElement;
    }

    const existing = this.document.querySelector<HTMLElement>('[data-live-announcer]');
    if (existing) {
      this.liveElement = existing;
      return existing;
    }

    const el = this.document.createElement('div');
    el.className = 'sr-only';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('aria-atomic', 'true');
    el.setAttribute('data-live-announcer', '');
    this.document.body.appendChild(el);
    this.liveElement = el;
    return el;
  }

  private cancelPendingTimer(): void {
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
  }
}
