import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { LocaleService } from './locale.service';

export const SPANISH_BANNER_STORAGE_KEY = 'ah-spanish-orientation-banner-dismissed';
export const RELEASE_BANNER_STORAGE_KEY = 'ah-release-banner-22-12-dismissed';
const MIGRATION_GUIDE_PATH =
  '/blog/angular-helpers-22-4-to-22-12-tree-shaking-di-and-breaking-cleanup';

function normalizePath(url: string): string {
  const withoutFragment = url.split('#', 1)[0] ?? '';
  const withoutQuery = withoutFragment.split('?', 1)[0] ?? '';
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed || '/';
}

export type GlobalBannerId = 'spanish-orientation' | 'release-announcement';

export const GLOBAL_BANNER_PRIORITY: readonly GlobalBannerId[] = [
  'release-announcement',
  'spanish-orientation',
];

const BANNER_STORAGE_KEYS: Record<GlobalBannerId, string> = {
  'spanish-orientation': SPANISH_BANNER_STORAGE_KEY,
  'release-announcement': RELEASE_BANNER_STORAGE_KEY,
};

@Injectable({ providedIn: 'root' })
export class GlobalBannerCoordinatorService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly router = inject(Router);
  private readonly locale = inject(LocaleService);

  private readonly spanishDismissed = signal<boolean>(false);
  private readonly releaseDismissed = signal<boolean>(false);
  private readonly currentUrl = signal<string>(this.readInitialUrl());

  readonly spanishOrientationEligible = computed<boolean>(() => {
    if (!this.isBrowser || this.spanishDismissed()) {
      return false;
    }

    const urlTree = this.router.parseUrl(this.currentUrl());
    const utmContent = urlTree.queryParams['utm_content'];
    if (!this.locale.hasSpanishOrigin() && utmContent !== 'es') {
      return false;
    }

    const segments = urlTree.root.children['primary']?.segments ?? [];
    const firstSegment = segments[0]?.path;
    return firstSegment !== 'es';
  });

  readonly releaseAnnouncementEligible = computed<boolean>(
    () => !this.releaseDismissed() && normalizePath(this.currentUrl()) !== MIGRATION_GUIDE_PATH,
  );

  readonly activeBanner = computed<GlobalBannerId | null>(() => {
    for (const bannerId of GLOBAL_BANNER_PRIORITY) {
      if (this.isBannerEligible(bannerId)) {
        return bannerId;
      }
    }
    return null;
  });

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects);
      });

    if (this.isBrowser) {
      afterNextRender(() => {
        if (this.readDismissedState(SPANISH_BANNER_STORAGE_KEY)) {
          this.spanishDismissed.set(true);
        }
        if (this.readDismissedState(RELEASE_BANNER_STORAGE_KEY)) {
          this.releaseDismissed.set(true);
        }
      });
    }
  }

  dismiss(bannerId: GlobalBannerId): void {
    if (bannerId === 'spanish-orientation') {
      this.spanishDismissed.set(true);
    } else {
      this.releaseDismissed.set(true);
    }

    if (!this.isBrowser) return;

    try {
      window.localStorage.setItem(BANNER_STORAGE_KEYS[bannerId], '1');
    } catch {
      // Ignore storage failures (e.g., private browsing or disabled storage)
    }
  }

  private isBannerEligible(bannerId: GlobalBannerId): boolean {
    if (bannerId === 'spanish-orientation') {
      return this.spanishOrientationEligible();
    }
    return this.releaseAnnouncementEligible();
  }

  private readInitialUrl(): string {
    if (this.router.url && this.router.url !== '/') {
      return this.router.url;
    }
    if (this.isBrowser && window.location.search) {
      return `${window.location.pathname}${window.location.search}`;
    }
    return this.router.url || '/';
  }

  private readDismissedState(storageKey: string): boolean {
    if (!this.isBrowser) return false;
    try {
      return window.localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  }
}
