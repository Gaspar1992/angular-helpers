import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Injectable,
  PLATFORM_ID,
  type Signal,
  effect,
  inject,
  signal,
} from '@angular/core';
import { WINDOW } from '@angular-helpers/browser-web-apis';
import type { DocsTocItem } from './docs-toc.utils';

@Injectable()
export class DocsTocScrollSpyService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly window = inject(WINDOW);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _activeId = signal<string | null>(null);
  readonly activeId = this._activeId.asReadonly();

  private observer: IntersectionObserver | null = null;
  private rafId: number | null = null;
  private clickLockTimer: ReturnType<typeof setTimeout> | null = null;
  private clickLocked = false;
  private currentItems: readonly DocsTocItem[] = [];

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.teardownObserver();
      this.clearClickLock();
    });
  }

  /**
   * Connects the scroll-spy observer to a reactive list of TOC items.
   * Must be called in an injection context (e.g. component constructor).
   */
  connect(itemsSignal: Signal<readonly DocsTocItem[]>): void {
    effect((onCleanup) => {
      const items = itemsSignal();
      this.currentItems = items;
      this.teardownObserver();

      if (items.length === 0) {
        this._activeId.set(null);
        return;
      }

      const initialId = this.resolveInitialActiveId(items);
      this._activeId.set(initialId);

      if (!isPlatformBrowser(this.platformId)) {
        return;
      }

      this.scheduleObserve(items);

      onCleanup(() => {
        this.teardownObserver();
      });
    });
  }

  /**
   * Immediately highlights and scrolls to the chosen heading inside `#main-content`.
   */
  selectHeading(id: string): void {
    this._activeId.set(id);
    this.lockClickBriefly();

    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const doc = this.window?.document;
    if (!doc || typeof doc.getElementById !== 'function') {
      return;
    }
    const target = doc.getElementById(id);
    if (!target || typeof target.scrollIntoView !== 'function') {
      return;
    }

    const prefersReducedMotion =
      typeof this.window?.matchMedia === 'function' &&
      this.window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';

    const scrollContainer = this.resolveScrollContainer(doc);
    if (
      scrollContainer &&
      scrollContainer.scrollHeight > scrollContainer.clientHeight &&
      typeof scrollContainer.scrollTo === 'function'
    ) {
      const containerRect = scrollContainer.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const nextTop = Math.max(
        0,
        scrollContainer.scrollTop + (targetRect.top - containerRect.top) - 24,
      );
      scrollContainer.scrollTo({ top: nextTop, behavior });
      return;
    }

    target.scrollIntoView({
      behavior,
      block: 'start',
    });
  }

  private resolveInitialActiveId(items: readonly DocsTocItem[]): string | null {
    if (isPlatformBrowser(this.platformId)) {
      const rawHash = this.window?.location?.hash?.replace(/^#/, '') ?? '';
      if (rawHash) {
        let decoded = rawHash;
        try {
          decoded = decodeURIComponent(rawHash);
        } catch {
          decoded = rawHash;
        }
        if (items.some((item) => item.id === decoded)) {
          return decoded;
        }
      }
    }

    const current = this._activeId();
    if (current && items.some((item) => item.id === current)) {
      return current;
    }

    return items[0]?.id ?? null;
  }

  private scheduleObserve(items: readonly DocsTocItem[]): void {
    const start = () => {
      this.rafId = null;
      this.observeItems(items);
    };

    if (typeof this.window?.requestAnimationFrame === 'function') {
      this.rafId = this.window.requestAnimationFrame(start);
    } else {
      start();
    }
  }

  private observeItems(items: readonly DocsTocItem[]): void {
    if (typeof IntersectionObserver === 'undefined') {
      return;
    }

    const doc = this.window?.document;
    if (!doc || typeof doc.getElementById !== 'function') {
      return;
    }

    const elements = items
      .map((item) => doc.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) {
      return;
    }

    const root = this.resolveScrollContainer(doc);
    const intersectingIds = new Set<string>();

    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).id;
          if (!id) continue;
          if (entry.isIntersecting) {
            intersectingIds.add(id);
          } else {
            intersectingIds.delete(id);
          }
        }

        if (this.clickLocked) {
          return;
        }

        const nextActive = this.computeActiveId(this.currentItems, intersectingIds, root);
        if (nextActive) {
          this._activeId.set(nextActive);
        }
      },
      {
        root,
        rootMargin: '-16px 0px -65% 0px',
        threshold: [0, 1],
      },
    );

    for (const el of elements) {
      this.observer.observe(el);
    }
  }

  private computeActiveId(
    items: readonly DocsTocItem[],
    intersectingIds: ReadonlySet<string>,
    root: HTMLElement | null,
  ): string | null {
    for (const item of items) {
      if (intersectingIds.has(item.id)) {
        return item.id;
      }
    }

    const doc = this.window?.document;
    if (!doc || typeof doc.getElementById !== 'function') {
      return items[0]?.id ?? null;
    }

    const rootTop = root ? root.getBoundingClientRect().top : 0;
    const thresholdTop = rootTop + 120;
    let lastPassed: string | null = null;

    for (const item of items) {
      const el = doc.getElementById(item.id);
      if (!el) continue;
      if (el.getBoundingClientRect().top <= thresholdTop) {
        lastPassed = item.id;
      }
    }

    return lastPassed ?? items[0]?.id ?? null;
  }

  private resolveScrollContainer(doc: Document): HTMLElement | null {
    let current: HTMLElement | null = doc.getElementById('main-content');
    while (current && current !== doc.body && current !== doc.documentElement) {
      if (this.isScrollableContainer(current)) {
        return current;
      }
      current = current.parentElement;
    }
    return null;
  }

  private isScrollableContainer(el: HTMLElement | null): boolean {
    if (!el || typeof this.window?.getComputedStyle !== 'function') {
      return false;
    }
    const overflowY = this.window.getComputedStyle(el).overflowY;
    return overflowY === 'auto' || overflowY === 'scroll';
  }

  private lockClickBriefly(): void {
    this.clearClickLock();
    this.clickLocked = true;
    this.clickLockTimer = setTimeout(() => {
      this.clickLocked = false;
      this.clickLockTimer = null;
    }, 400);
  }

  private clearClickLock(): void {
    if (this.clickLockTimer) {
      clearTimeout(this.clickLockTimer);
      this.clickLockTimer = null;
    }
    this.clickLocked = false;
  }

  private teardownObserver(): void {
    if (this.rafId !== null && typeof this.window?.cancelAnimationFrame === 'function') {
      this.window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }
}
