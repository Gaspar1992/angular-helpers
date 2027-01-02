import { isPlatformBrowser } from '@angular/common';
import {
  DOCUMENT,
  DestroyRef,
  Directive,
  ElementRef,
  PLATFORM_ID,
  inject,
  input,
} from '@angular/core';

let nextTooltipId = 0;

/**
 * Reveals the full text of truncated labels (sidebar items, pane tabs) in a
 * WCAG 1.4.13 compliant tooltip on hover or keyboard focus after a short delay:
 * - Only opens when content is actually truncated (`scrollWidth > clientWidth`).
 * - Dismissible with `Escape`.
 * - Hoverable (moving pointer onto the tooltip keeps it open).
 * - Persistent until pointer leaves, focus leaves, or user presses `Escape`.
 * - Avoids forced auto-scrolling marquee motion (safe under `prefers-reduced-motion`).
 */
@Directive({
  selector: '[appStudioTruncatedTitle]',
  host: {
    '(mouseenter)': 'onTriggerEnter()',
    '(mouseleave)': 'onTriggerLeave()',
    '(focusin)': 'onFocusIn()',
    '(focusout)': 'onFocusOut()',
    '(keydown.escape)': 'hideImmediately()',
  },
})
export class StudioTruncatedTitleDirective {
  private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly appStudioTruncatedTitle = input<string>('');
  readonly revealDelayMs = input<number>(350);

  private readonly tooltipId = `studio-truncated-tip-${++nextTooltipId}`;
  private showTimer: ReturnType<typeof setTimeout> | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private tooltipEl: HTMLElement | null = null;
  private isPointerOverTooltip = false;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.clearTimers();
      this.removeTooltip();
    });
  }

  onTriggerEnter(): void {
    this.cancelHide();
    this.scheduleShow();
  }

  onTriggerLeave(): void {
    this.cancelShow();
    this.scheduleHide();
  }

  onFocusIn(): void {
    this.cancelHide();
    this.scheduleShow();
  }

  onFocusOut(): void {
    this.cancelShow();
    this.scheduleHide();
  }

  hideImmediately(): void {
    this.clearTimers();
    this.removeTooltip();
  }

  private scheduleShow(): void {
    if (!this.isBrowser || this.tooltipEl) return;
    if (!this.isTruncated()) return;

    this.cancelShow();
    const delay = this.revealDelayMs();
    if (delay <= 0) {
      this.showTooltip();
      return;
    }
    this.showTimer = setTimeout(() => {
      this.showTimer = null;
      if (this.isTruncated()) {
        this.showTooltip();
      }
    }, delay);
  }

  private scheduleHide(): void {
    this.cancelHide();
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      if (!this.isPointerOverTooltip) {
        this.removeTooltip();
      }
    }, 120);
  }

  private isTruncated(): boolean {
    const el = this.hostRef.nativeElement;
    return el.scrollWidth > el.clientWidth + 1;
  }

  private showTooltip(): void {
    if (this.tooltipEl || !this.isBrowser) return;
    const text =
      this.appStudioTruncatedTitle().trim() || this.hostRef.nativeElement.textContent?.trim();
    if (!text) return;

    const tip = this.document.createElement('div');
    tip.id = this.tooltipId;
    tip.setAttribute('role', 'tooltip');
    tip.textContent = text;
    tip.className =
      'fixed z-50 max-w-xs break-words rounded-md border border-base-content/20 bg-base-300 px-2.5 py-1 text-xs font-medium text-base-content shadow-lg';

    const rect = this.hostRef.nativeElement.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.round(rect.left))}px`;
    tip.style.top = `${Math.max(8, Math.round(rect.bottom + 6))}px`;

    tip.addEventListener('mouseenter', () => {
      this.isPointerOverTooltip = true;
      this.cancelHide();
    });
    tip.addEventListener('mouseleave', () => {
      this.isPointerOverTooltip = false;
      this.scheduleHide();
    });

    this.document.body.appendChild(tip);
    this.hostRef.nativeElement.setAttribute('aria-describedby', this.tooltipId);
    this.tooltipEl = tip;
  }

  private removeTooltip(): void {
    if (this.tooltipEl) {
      this.tooltipEl.remove();
      this.tooltipEl = null;
    }
    if (this.hostRef.nativeElement.getAttribute('aria-describedby') === this.tooltipId) {
      this.hostRef.nativeElement.removeAttribute('aria-describedby');
    }
    this.isPointerOverTooltip = false;
  }

  private cancelShow(): void {
    if (this.showTimer !== null) {
      clearTimeout(this.showTimer);
      this.showTimer = null;
    }
  }

  private cancelHide(): void {
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  private clearTimers(): void {
    this.cancelShow();
    this.cancelHide();
  }
}
