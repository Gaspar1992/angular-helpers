import { isPlatformBrowser } from '@angular/common';
import {
  DOCUMENT,
  Directive,
  ElementRef,
  EnvironmentInjector,
  PLATFORM_ID,
  afterNextRender,
  inject,
  input,
} from '@angular/core';

export type FocusHandoffTargetCandidate =
  | string
  | HTMLElement
  | ElementRef<HTMLElement>
  | null
  | undefined;

export type FocusHandoffTarget =
  | FocusHandoffTargetCandidate
  | readonly FocusHandoffTargetCandidate[];

export type FocusHandoffTiming = 'afterNextRender' | 'microtask';

/**
 * Transfers keyboard focus to a fallback target when an activated control
 * unmounts or becomes natively disabled during click handling (WCAG 2.2 SC 2.4.3
 * Focus Order).
 *
 * Only transfers focus when the host element owns `document.activeElement` at
 * click time, preventing focus drops to `document.body` without hijacking focus
 * from unrelated interactions.
 */
@Directive({
  selector: '[appFocusHandoff]',
  host: {
    '(click)': 'onClick()',
  },
})
export class FocusHandoffDirective {
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly environmentInjector = inject(EnvironmentInjector);

  /** Target selector, element, ElementRef, or prioritized fallback list. */
  readonly target = input.required<FocusHandoffTarget>({ alias: 'appFocusHandoff' });

  /** Optional condition to enable or disable focus handoff. */
  readonly when = input<boolean>(true, { alias: 'appFocusHandoffWhen' });

  /** Scheduling strategy used to resolve and focus the target after state updates. */
  readonly timing = input<FocusHandoffTiming>('afterNextRender', {
    alias: 'appFocusHandoffTiming',
  });

  protected onClick(): void {
    if (!isPlatformBrowser(this.platformId) || !this.when()) {
      return;
    }

    const hostEl = this.elementRef.nativeElement;
    if (!this.ownsFocus(hostEl)) {
      return;
    }

    const targetSnapshot = this.target();
    const runHandoff = () => this.performHandoff(hostEl, targetSnapshot);

    if (this.timing() === 'microtask') {
      queueMicrotask(runHandoff);
      return;
    }

    afterNextRender(runHandoff, { injector: this.environmentInjector });
  }

  private ownsFocus(hostEl: HTMLElement): boolean {
    const activeEl = this.document.activeElement;
    if (!activeEl) {
      return false;
    }
    return activeEl === hostEl || (activeEl instanceof Node && hostEl.contains(activeEl));
  }

  private performHandoff(hostEl: HTMLElement, targetSpec: FocusHandoffTarget): void {
    if (hostEl.isConnected && !this.isNativelyDisabled(hostEl)) {
      return;
    }

    const activeEl = this.document.activeElement;
    const focusAlreadyMoved =
      activeEl !== null &&
      activeEl !== this.document.body &&
      activeEl !== this.document.documentElement &&
      activeEl !== hostEl &&
      activeEl.isConnected;

    if (focusAlreadyMoved) {
      return;
    }

    const resolved = this.resolveTarget(targetSpec, hostEl);
    resolved?.focus();
  }

  private resolveTarget(targetSpec: FocusHandoffTarget, hostEl: HTMLElement): HTMLElement | null {
    const candidates: readonly FocusHandoffTargetCandidate[] = Array.isArray(targetSpec)
      ? targetSpec
      : [targetSpec];

    for (const candidate of candidates) {
      const el = this.resolveCandidate(candidate, hostEl);
      if (el) {
        return el;
      }
    }

    return null;
  }

  private resolveCandidate(
    candidate: FocusHandoffTargetCandidate,
    hostEl: HTMLElement,
  ): HTMLElement | null {
    if (!candidate) {
      return null;
    }

    if (typeof candidate === 'string') {
      try {
        const matches = this.document.querySelectorAll<HTMLElement>(candidate);
        for (const match of matches) {
          if (this.isFocusableCandidate(match, hostEl)) {
            return match;
          }
        }
      } catch {
        return null;
      }
      return null;
    }

    const el = candidate instanceof ElementRef ? candidate.nativeElement : candidate;
    return this.isFocusableCandidate(el, hostEl) ? el : null;
  }

  private isFocusableCandidate(el: HTMLElement | null | undefined, hostEl: HTMLElement): boolean {
    if (!el || el === hostEl || !el.isConnected) {
      return false;
    }
    if (typeof el.focus !== 'function') {
      return false;
    }
    if (this.isNativelyDisabled(el)) {
      return false;
    }
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    return true;
  }

  private isNativelyDisabled(el: HTMLElement): boolean {
    if (el.hasAttribute('disabled')) {
      return true;
    }
    return 'disabled' in el && Boolean((el as HTMLButtonElement).disabled);
  }
}
