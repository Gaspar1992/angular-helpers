import { isPlatformBrowser } from '@angular/common';
import {
  DOCUMENT,
  DestroyRef,
  Injectable,
  Injector,
  PLATFORM_ID,
  afterNextRender,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { combineLatest, of } from 'rxjs';
import { DOCS_DEMO_RESOLVER, type DocsDemoSection } from '../../docs/services/docs-demo-registry';

export interface DemoFocusTarget {
  readonly anchorId: string;
  readonly serviceId: string | null;
  readonly docsRoute: string | null;
}

export interface DemoDeepLinkOptions {
  readonly section: DocsDemoSection;
  readonly validTabs?: readonly string[];
  readonly onTabSelect?: (tab: string) => void;
  readonly enabled?: () => boolean;
}

const DEFER_OBSERVE_TIMEOUT_MS = 5000;

@Injectable({ providedIn: 'root' })
export class DemoDeepLinkService {
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly resolveDemo = inject(DOCS_DEMO_RESOLVER);

  readonly focusedTarget = signal<DemoFocusTarget | null>(null);

  private activeObserver: MutationObserver | null = null;
  private activeTimeout: ReturnType<typeof setTimeout> | null = null;
  private settleTimeout: ReturnType<typeof setTimeout> | null = null;

  connect(options: DemoDeepLinkOptions): void {
    const route = inject(ActivatedRoute, { optional: true });
    if (!route) {
      return;
    }

    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    let ownedTarget: DemoFocusTarget | null = null;

    const queryParamMap$ = route.queryParamMap ?? of(null);
    const fragment$ = route.fragment ?? of(null);

    combineLatest([queryParamMap$, fragment$])
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(([params, rawFragment]) => {
        if (options.enabled && !options.enabled()) {
          return;
        }

        const tabParam = params?.get('tab')?.trim() || null;
        const serviceParam = params?.get('service')?.trim() || null;
        const fragment = rawFragment?.trim() || null;

        const entry = serviceParam ? this.resolveDemo(options.section, serviceParam) : null;

        const validTabs = options.validTabs;
        if (validTabs && options.onTabSelect) {
          const candidateTab =
            (tabParam && validTabs.includes(tabParam) ? tabParam : null) ??
            (entry?.demoTab && validTabs.includes(entry.demoTab) ? entry.demoTab : null);
          if (candidateTab) {
            options.onTabSelect(candidateTab);
          }
        }

        const anchorId = entry?.anchorId ?? fragment ?? serviceParam ?? null;
        if (!anchorId) {
          this.cancelPendingScroll();
          if (ownedTarget && this.focusedTarget() === ownedTarget) {
            this.focusedTarget.set(null);
          }
          ownedTarget = null;
          return;
        }

        const docsRoute = serviceParam ? `/docs/${options.section}/${serviceParam}` : null;
        const target: DemoFocusTarget = {
          anchorId,
          serviceId: serviceParam,
          docsRoute,
        };
        ownedTarget = target;
        this.focusedTarget.set(target);
        this.scheduleScrollToAnchor(anchorId, injector);
      });

    destroyRef.onDestroy(() => {
      this.cancelPendingScroll();
      if (ownedTarget && this.focusedTarget() === ownedTarget) {
        this.focusedTarget.set(null);
      }
    });
  }

  dismiss(): void {
    this.cancelPendingScroll();
    this.focusedTarget.set(null);
  }

  private scheduleScrollToAnchor(anchorId: string, injector: Injector): void {
    this.cancelPendingScroll();

    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    afterNextRender(
      () => {
        if (this.tryScrollToElement(anchorId)) {
          return;
        }

        const root = this.document.body ?? this.document.documentElement;
        if (!root || typeof MutationObserver === 'undefined') {
          return;
        }

        this.activeObserver = new MutationObserver(() => {
          if (this.tryScrollToElement(anchorId)) {
            this.stopObserving();
          }
        });
        this.activeObserver.observe(root, { childList: true, subtree: true });

        this.activeTimeout = setTimeout(() => {
          this.stopObserving();
        }, DEFER_OBSERVE_TIMEOUT_MS);
      },
      { injector },
    );
  }

  private tryScrollToElement(anchorId: string): boolean {
    const element = this.document.getElementById(anchorId);
    if (!element) {
      return false;
    }

    const scrollNow = () => {
      const target = this.document.getElementById(anchorId);
      if (target && typeof target.scrollIntoView === 'function') {
        const behavior: ScrollBehavior = this.prefersReducedMotion() ? 'instant' : 'smooth';
        target.scrollIntoView({ behavior, block: 'start' });
      }
    };

    scrollNow();

    // Re-align once after Angular RouterScroller (anchorScrolling) and sibling @defer blocks settle
    if (this.settleTimeout !== null) {
      clearTimeout(this.settleTimeout);
    }
    this.settleTimeout = setTimeout(() => {
      this.settleTimeout = null;
      scrollNow();
    }, 100);
    return true;
  }

  private prefersReducedMotion(): boolean {
    const win = this.document.defaultView;
    if (!win || typeof win.matchMedia !== 'function') {
      return false;
    }
    return win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private stopObserving(): void {
    if (this.activeObserver) {
      this.activeObserver.disconnect();
      this.activeObserver = null;
    }
    if (this.activeTimeout !== null) {
      clearTimeout(this.activeTimeout);
      this.activeTimeout = null;
    }
  }

  private cancelPendingScroll(): void {
    this.stopObserving();
    if (this.settleTimeout !== null) {
      clearTimeout(this.settleTimeout);
      this.settleTimeout = null;
    }
  }
}
