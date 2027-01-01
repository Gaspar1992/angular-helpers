import {
  type AfterContentInit,
  Directive,
  effect,
  ElementRef,
  inject,
  input,
  NgZone,
  type OnDestroy,
  type OnInit,
  PLATFORM_ID,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FullscreenService } from '../services/fullscreen.service';
import { Subscription } from 'rxjs';

const INTERACTIVE_DESCENDANT_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[contenteditable]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const FULLSCREEN_FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'button:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function isSubtreeHiddenMemoized(
  el: Element,
  boundary: Element,
  win: Window | null,
  hiddenCache: Map<Element, boolean>,
): boolean {
  const cached = hiddenCache.get(el);
  if (cached !== undefined) {
    return cached;
  }

  if (el.hasAttribute('hidden') || el.hasAttribute('inert')) {
    hiddenCache.set(el, true);
    return true;
  }

  const parent = el.parentElement;
  if (
    parent &&
    parent !== boundary &&
    isSubtreeHiddenMemoized(parent, boundary, win, hiddenCache)
  ) {
    hiddenCache.set(el, true);
    return true;
  }

  if (win) {
    const style = win.getComputedStyle(el);
    if (style.display === 'none') {
      hiddenCache.set(el, true);
      return true;
    }
  }

  hiddenCache.set(el, false);
  return false;
}

function isFullscreenCandidateVisible(
  el: Element,
  host: Element,
  win: Window | null,
  hiddenCache: Map<Element, boolean>,
): el is HTMLElement {
  if (el.hasAttribute('tabindex')) {
    const tabindex = Number.parseInt(el.getAttribute('tabindex') ?? '', 10);
    if (Number.isNaN(tabindex) || tabindex < 0) {
      return false;
    }
  }

  if (hiddenCache.get(el) === true) {
    return false;
  }

  if (el.hasAttribute('hidden') || el.hasAttribute('inert')) {
    hiddenCache.set(el, true);
    return false;
  }

  const parent = el.parentElement;
  if (parent && parent !== host && isSubtreeHiddenMemoized(parent, host, win, hiddenCache)) {
    hiddenCache.set(el, true);
    return false;
  }

  if (win) {
    const style = win.getComputedStyle(el);
    if (style.display === 'none') {
      hiddenCache.set(el, true);
      return false;
    }
    hiddenCache.set(el, false);
    if (style.visibility === 'hidden' || style.visibility === 'collapse') {
      return false;
    }
  } else {
    hiddenCache.set(el, false);
  }

  return true;
}

@Directive({
  selector: '[fullscreenFocus]',
  host: {
    '(click)': 'onClick($event)',
    '(keydown)': 'handleKeyDown($event)',
  },
})
export class FullscreenFocusDirective implements OnInit, AfterContentInit, OnDestroy {
  readonly fullscreenAriaLabel = input<string | undefined>(undefined);

  private readonly platformId = inject(PLATFORM_ID);
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly fullscreenService = inject(FullscreenService);
  private readonly ngZone = inject(NgZone, { optional: true });

  private isBrowser = false;
  private watchSub: Subscription | null = null;
  private isFullscreenActive = false;
  private previousActiveElement: HTMLElement | null = null;
  private isDocumentKeyDownAttached = false;
  private addedFallbackTabIndex = false;

  private authorAttributesCaptured = false;
  private hasAuthorTabIndex = false;
  private hasAuthorRole = false;
  private hasAuthorAriaPressed = false;
  private hasAuthorAriaModal = false;

  private managedButtonRole = false;
  private managedDialogRole = false;
  private managedAriaPressed = false;
  private managedAriaModal = false;
  private managedAriaLabel = false;

  private readonly onDocumentKeyDown = (event: KeyboardEvent): void => {
    this.handleTabKeyDown(event);
  };

  constructor() {
    this.isBrowser = isPlatformBrowser(this.platformId);

    effect(() => {
      this.fullscreenAriaLabel();
      this.syncAriaLabel();
    });
  }

  ngOnInit(): void {
    if (!this.isBrowser) {
      return;
    }

    this.captureAuthorAttributes();
    if (!this.hasAuthorTabIndex && !this.isNativeInteractiveHost()) {
      this.elementRef.nativeElement.setAttribute('tabindex', '0');
    }
    this.syncHostSemantics();

    this.watchSub = this.fullscreenService.watch().subscribe((isFullscreen) => {
      const wasFullscreenActive = this.isFullscreenActive;
      const nextFullscreenActive =
        isFullscreen && this.fullscreenService.fullscreenElement === this.elementRef.nativeElement;

      if (!wasFullscreenActive && nextFullscreenActive) {
        if (!this.previousActiveElement && document.activeElement instanceof HTMLElement) {
          this.previousActiveElement = document.activeElement;
        }
        this.isFullscreenActive = true;
        this.syncHostSemantics();
        this.attachDocumentKeyDownListener();
        this.focusContainerOnEnter();
      } else if (wasFullscreenActive && !nextFullscreenActive) {
        this.isFullscreenActive = false;
        this.detachDocumentKeyDownListener();
        this.removeFallbackTabIndex();
        this.syncHostSemantics();

        const elementToRestore = this.previousActiveElement;
        this.previousActiveElement = null;
        if (elementToRestore?.isConnected) {
          elementToRestore.focus();
        }
      } else {
        this.isFullscreenActive = nextFullscreenActive;
      }
    });
  }

  ngAfterContentInit(): void {
    if (!this.isBrowser) {
      return;
    }
    this.syncHostSemantics();
  }

  ngOnDestroy(): void {
    if (this.watchSub) {
      this.watchSub.unsubscribe();
      this.watchSub = null;
    }
    this.detachDocumentKeyDownListener();
    this.removeFallbackTabIndex();
    this.isFullscreenActive = false;
    this.previousActiveElement = null;
  }

  async onClick(event?: Event): Promise<void> {
    if (!this.isBrowser || this.isEventFromInteractiveDescendant(event)) {
      return;
    }

    const wasFullscreenActive = this.isFullscreenActive;
    if (!wasFullscreenActive) {
      this.previousActiveElement =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }

    try {
      await this.fullscreenService.toggle(this.elementRef.nativeElement);
    } catch {
      if (!wasFullscreenActive && !this.isFullscreenActive) {
        this.previousActiveElement = null;
      }
      // Fullscreen could be blocked or rejected by the browser
    }
  }

  handleKeyDown(event: KeyboardEvent): void {
    if (
      this.isBrowser &&
      event.target === this.elementRef.nativeElement &&
      !event.repeat &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar')
    ) {
      event.preventDefault();
      void this.onClick(event);
      return;
    }

    this.handleTabKeyDown(event);
  }

  private handleTabKeyDown(event: KeyboardEvent): void {
    if (!this.isFullscreenActive || event.key !== 'Tab' || event.defaultPrevented) {
      return;
    }

    const focusables = this.getFocusableElements();
    if (focusables.length === 0) {
      this.focusHostFallback();
      event.preventDefault();
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    const host = this.elementRef.nativeElement;

    if (event.shiftKey) {
      // Shift + Tab (backward focus transition)
      if (active === first || active === host || !host.contains(active)) {
        last.focus();
        event.preventDefault();
      }
    } else {
      // Tab (forward focus transition)
      if (active === last || !host.contains(active)) {
        first.focus();
        event.preventDefault();
      }
    }
  }

  private focusContainerOnEnter(): void {
    const focusables = this.getFocusableElements();
    if (focusables.length > 0) {
      focusables[0].focus();
      return;
    }
    this.focusHostFallback();
  }

  private focusHostFallback(): void {
    const host = this.elementRef.nativeElement;
    if (!host.hasAttribute('tabindex') && host.tabIndex < 0) {
      host.setAttribute('tabindex', '-1');
      this.addedFallbackTabIndex = true;
    }
    host.focus();
  }

  private removeFallbackTabIndex(): void {
    if (this.addedFallbackTabIndex) {
      this.elementRef.nativeElement.removeAttribute('tabindex');
      this.addedFallbackTabIndex = false;
    }
  }

  private attachDocumentKeyDownListener(): void {
    if (!this.isBrowser || this.isDocumentKeyDownAttached) {
      return;
    }
    const register = (): void => {
      document.addEventListener('keydown', this.onDocumentKeyDown);
    };
    if (this.ngZone) {
      this.ngZone.runOutsideAngular(register);
    } else {
      register();
    }
    this.isDocumentKeyDownAttached = true;
  }

  private detachDocumentKeyDownListener(): void {
    if (!this.isBrowser || !this.isDocumentKeyDownAttached) {
      return;
    }
    document.removeEventListener('keydown', this.onDocumentKeyDown);
    this.isDocumentKeyDownAttached = false;
  }

  private captureAuthorAttributes(): void {
    if (this.authorAttributesCaptured) {
      return;
    }
    const host = this.elementRef.nativeElement;
    this.hasAuthorTabIndex = host.hasAttribute('tabindex');
    this.hasAuthorRole = host.hasAttribute('role');
    this.hasAuthorAriaPressed = host.hasAttribute('aria-pressed');
    this.hasAuthorAriaModal = host.hasAttribute('aria-modal');
    this.authorAttributesCaptured = true;
  }

  private syncHostSemantics(): void {
    if (!this.isBrowser) {
      return;
    }

    this.captureAuthorAttributes();

    const host = this.elementRef.nativeElement;
    const isNativeInteractive = this.isNativeInteractiveHost();
    const hasInteractiveDescendants = this.hasInteractiveDescendants();

    if (hasInteractiveDescendants) {
      if (this.managedButtonRole) {
        host.removeAttribute('role');
        this.managedButtonRole = false;
      }
      if (this.managedAriaPressed) {
        host.removeAttribute('aria-pressed');
        this.managedAriaPressed = false;
      }

      if (this.isFullscreenActive) {
        if (!this.hasAuthorRole) {
          host.setAttribute('role', 'dialog');
          this.managedDialogRole = true;
        }
        if (!this.hasAuthorAriaModal) {
          host.setAttribute('aria-modal', 'true');
          this.managedAriaModal = true;
        }
      } else {
        if (this.managedDialogRole) {
          host.removeAttribute('role');
          this.managedDialogRole = false;
        }
        if (this.managedAriaModal) {
          host.removeAttribute('aria-modal');
          this.managedAriaModal = false;
        }
      }
    } else {
      if (this.managedDialogRole) {
        host.removeAttribute('role');
        this.managedDialogRole = false;
      }
      if (this.managedAriaModal) {
        host.removeAttribute('aria-modal');
        this.managedAriaModal = false;
      }

      if (!isNativeInteractive && !this.hasAuthorRole) {
        host.setAttribute('role', 'button');
        this.managedButtonRole = true;
      }
      if (!this.hasAuthorAriaPressed) {
        host.setAttribute('aria-pressed', String(this.isFullscreenActive));
        this.managedAriaPressed = true;
      }
    }

    this.syncAriaLabel();
  }

  private syncAriaLabel(): void {
    if (!this.isBrowser) {
      return;
    }

    const host = this.elementRef.nativeElement;
    const label = this.fullscreenAriaLabel()?.trim();

    if (!this.managedAriaLabel) {
      if (host.hasAttribute('aria-label') || host.hasAttribute('aria-labelledby')) {
        return;
      }
    }

    if (label) {
      host.setAttribute('aria-label', label);
      this.managedAriaLabel = true;
    } else if (this.managedAriaLabel) {
      host.removeAttribute('aria-label');
      this.managedAriaLabel = false;
    }
  }

  private isNativeInteractiveHost(): boolean {
    const host = this.elementRef.nativeElement;
    const tagName = host.tagName;
    if (tagName === 'A') {
      return host.hasAttribute('href');
    }
    return (
      tagName === 'BUTTON' ||
      tagName === 'INPUT' ||
      tagName === 'SELECT' ||
      tagName === 'TEXTAREA' ||
      tagName === 'SUMMARY'
    );
  }

  private hasInteractiveDescendants(): boolean {
    return this.elementRef.nativeElement.querySelector(INTERACTIVE_DESCENDANT_SELECTOR) !== null;
  }

  private isEventFromInteractiveDescendant(event?: Event): boolean {
    const target = event?.target;
    if (!target) {
      return false;
    }

    const host = this.elementRef.nativeElement;
    if (target === host) {
      return false;
    }

    const targetElement =
      target instanceof Element ? target : target instanceof Node ? target.parentElement : null;

    if (!targetElement || targetElement === host || !host.contains(targetElement)) {
      return false;
    }

    const interactiveAncestor = targetElement.closest(INTERACTIVE_DESCENDANT_SELECTOR);
    return (
      interactiveAncestor !== null &&
      interactiveAncestor !== host &&
      host.contains(interactiveAncestor)
    );
  }

  private getFocusableElements(): HTMLElement[] {
    const host = this.elementRef.nativeElement;
    const win = host.ownerDocument?.defaultView ?? null;
    const hiddenCache = new Map<Element, boolean>();

    if (host.hasAttribute('hidden') || host.hasAttribute('inert')) {
      return [];
    }
    if (win && win.getComputedStyle(host).display === 'none') {
      return [];
    }
    hiddenCache.set(host, false);

    const candidates = Array.from(host.querySelectorAll(FULLSCREEN_FOCUSABLE_SELECTOR));
    if (candidates.length > 1) {
      candidates.sort((a, b) => {
        if (a === b) {
          return 0;
        }
        return a.compareDocumentPosition(b) & 4 ? -1 : 1;
      });
    }
    const result: HTMLElement[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (isFullscreenCandidateVisible(el, host, win, hiddenCache)) {
        result.push(el);
      }
    }
    return result;
  }
}
