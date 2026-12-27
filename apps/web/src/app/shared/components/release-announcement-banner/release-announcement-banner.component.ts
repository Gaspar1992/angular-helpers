import { Component, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';

export const RELEASE_BANNER_STORAGE_KEY = 'ah-release-banner-22-12-dismissed';
export const RELEASE_MIGRATION_GUIDE_URL =
  '/blog/angular-helpers-22-4-to-22-12-tree-shaking-di-and-breaking-cleanup';

function normalizePath(url: string): string {
  const withoutFragment = url.split('#', 1)[0] ?? '';
  const withoutQuery = withoutFragment.split('?', 1)[0] ?? '';
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed || '/';
}

const NORMALIZED_MIGRATION_GUIDE_URL = normalizePath(RELEASE_MIGRATION_GUIDE_URL);

@Component({
  selector: 'app-release-announcement-banner',
  imports: [RouterLink],
  template: `
    @if (visible()) {
      <aside
        aria-label="Release announcement"
        class="w-full bg-base-200 border-b border-warning/40 text-base-content"
      >
        <div
          class="w-full max-w-[80rem] mx-auto px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-1.5 sm:gap-3 text-[11px] sm:text-sm"
        >
          <div class="flex flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
            <span
              class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-bold uppercase tracking-wider bg-warning/20 text-base-content border border-warning/40 shrink-0"
            >
              v22.4–22.12
            </span>
            <p class="m-0 sm:hidden text-base-content/90 leading-snug truncate min-w-0">
              Breaking API cleanups ·
            </p>
            <p class="m-0 hidden sm:block text-base-content/90 leading-snug">
              Breaking API cleanups landed in <strong>security</strong>, <strong>storage</strong>,
              and <strong>browser-web-apis</strong>.
            </p>
            <a
              [routerLink]="migrationGuideUrl"
              class="a11y-target-min inline-flex items-center font-semibold text-primary underline underline-offset-2 hover:text-primary-active transition-colors whitespace-nowrap shrink-0 rounded-sm focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
            >
              <span class="sm:hidden">Migration guide</span>
              <span class="hidden sm:inline">Read migration guide</span>
            </a>
          </div>
          <button
            type="button"
            (click)="dismiss()"
            aria-label="Dismiss release announcement"
            class="a11y-target-min inline-flex items-center justify-center rounded-lg text-base-content/70 hover:text-base-content hover:bg-base-300/60 transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
          >
            <svg
              aria-hidden="true"
              class="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>
      </aside>
    }
  `,
})
export class ReleaseAnnouncementBannerComponent {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly router = inject(Router);
  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly migrationGuideUrl = RELEASE_MIGRATION_GUIDE_URL;
  protected readonly dismissed = signal<boolean>(this.readDismissedState());
  protected readonly isOnMigrationGuide = computed(
    () => normalizePath(this.currentUrl()) === NORMALIZED_MIGRATION_GUIDE_URL,
  );
  protected readonly visible = computed(() => !this.dismissed() && !this.isOnMigrationGuide());

  dismiss(): void {
    this.dismissed.set(true);
    if (!this.isBrowser) return;
    try {
      window.localStorage.setItem(RELEASE_BANNER_STORAGE_KEY, '1');
    } catch {
      // Ignore storage failures (e.g., private browsing or disabled storage)
    }
  }

  private readDismissedState(): boolean {
    if (!this.isBrowser) return false;
    try {
      return window.localStorage.getItem(RELEASE_BANNER_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }
}
