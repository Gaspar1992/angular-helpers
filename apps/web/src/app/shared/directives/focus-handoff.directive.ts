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

export type FocusHandoffContainerSpec = string | readonly string[] | null | undefined;

const FOCUSABLE_DESCENDANT_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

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
  readonly target = input<FocusHandoffTarget>(null, { alias: 'appFocusHandoff' });

  /**
   * Optional enclosing container selector(s) captured at click time. When the
   * primary `target` does not resolve, the directive focuses the first visible
   * interactive control inside the first matching connected container.
   */
  readonly containerFallback = input<FocusHandoffContainerSpec>(null, {
    alias: 'appFocusHandoffContainer',
  });

  /**
   * Optional final fallback target evaluated when neither `target` nor
   * `containerFallback` resolves a focusable element (e.g. `#main-content`).
   */
  readonly fallbackTarget = input<FocusHandoffTarget>(null, {
    alias: 'appFocusHandoffFallback',
  });

  protected onClick(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const hostEl = this.elementRef.nativeElement;
    if (!this.ownsFocus(hostEl)) {
      return;
    }

    const targetSnapshot = this.target();
    const containerSnapshots = this.snapshotContainers(hostEl, this.containerFallback());
    const fallbackSnapshot = this.fallbackTarget();

    afterNextRender(
      () => this.performHandoff(hostEl, targetSnapshot, containerSnapshots, fallbackSnapshot),
      {
        injector: this.environmentInjector,
      },
    );
  }

  private ownsFocus(hostEl: HTMLElement): boolean {
    const activeEl = this.document.activeElement;
    if (!activeEl) {
      return false;
    }
    return activeEl === hostEl || (activeEl instanceof Node && hostEl.contains(activeEl));
  }

  private snapshotContainers(
    hostEl: HTMLElement,
    containerSpec: FocusHandoffContainerSpec,
  ): readonly HTMLElement[] {
    if (!containerSpec) {
      return [];
    }

    const selectors = Array.isArray(containerSpec) ? containerSpec : [containerSpec];
    const containers: HTMLElement[] = [];

    for (const selector of selectors) {
      if (!selector) {
        continue;
      }
      try {
        const match = hostEl.closest<HTMLElement>(selector);
        if (match && !containers.includes(match)) {
          containers.push(match);
        }
      } catch {
        // Ignore invalid CSS selectors
      }
    }

    return containers;
  }

  private performHandoff(
    hostEl: HTMLElement,
    targetSpec: FocusHandoffTarget,
    containers: readonly HTMLElement[],
    fallbackSpec: FocusHandoffTarget,
  ): void {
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

    const resolved =
      this.resolveTarget(targetSpec, hostEl) ??
      this.resolveFromContainers(containers, hostEl) ??
      this.resolveTarget(fallbackSpec, hostEl);

    if (!resolved) {
      return;
    }

    if (!this.isNativelyFocusable(resolved) && !resolved.hasAttribute('tabindex')) {
      resolved.setAttribute('tabindex', '-1');
    }

    resolved.focus();
  }

  private resolveFromContainers(
    containers: readonly HTMLElement[],
    hostEl: HTMLElement,
  ): HTMLElement | null {
    for (const container of containers) {
      if (!container.isConnected || this.isHiddenOrInert(container)) {
        continue;
      }
      const candidates = container.querySelectorAll<HTMLElement>(FOCUSABLE_DESCENDANT_SELECTOR);
      for (const candidate of candidates) {
        if (
          candidate.getAttribute('tabindex') !== '-1' &&
          this.isFocusableCandidate(candidate, hostEl)
        ) {
          return candidate;
        }
      }
    }
    return null;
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
    if (!el || el === hostEl || hostEl.contains(el) || !el.isConnected) {
      return false;
    }
    if (typeof el.focus !== 'function') {
      return false;
    }
    if (this.isNativelyDisabled(el)) {
      return false;
    }
    if (this.isHiddenOrInert(el)) {
      return false;
    }
    return true;
  }

  private isHiddenOrInert(el: HTMLElement): boolean {
    return (
      el.hasAttribute('hidden') ||
      el.hasAttribute('inert') ||
      el.getAttribute('aria-hidden') === 'true' ||
      el.closest('[hidden], [inert], [aria-hidden="true"]') !== null
    );
  }

  private isNativelyFocusable(el: HTMLElement): boolean {
    const tag = el.tagName;
    if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'SUMMARY') {
      return true;
    }
    if (tag === 'INPUT') {
      return (el as HTMLInputElement).type !== 'hidden';
    }
    if (tag === 'A' || tag === 'AREA') {
      return el.hasAttribute('href');
    }
    if (tag === 'IFRAME') {
      return true;
    }
    const contentEditable = el.getAttribute('contenteditable');
    return el.isContentEditable || contentEditable === '' || contentEditable === 'true';
  }

  private isNativelyDisabled(el: HTMLElement): boolean {
    if (el.hasAttribute('disabled')) {
      return true;
    }
    return 'disabled' in el && Boolean((el as HTMLButtonElement).disabled);
  }
}
