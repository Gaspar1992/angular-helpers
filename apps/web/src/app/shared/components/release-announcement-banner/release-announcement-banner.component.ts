import { Component, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { LocaleService } from '../../../core/services/locale.service';

export const RELEASE_BANNER_STORAGE_KEY = 'ah-release-banner-22-12-dismissed';
export const RELEASE_MIGRATION_GUIDE_URL =
  '/blog/angular-helpers-22-4-to-22-12-tree-shaking-di-and-breaking-cleanup';

@Component({
  selector: 'app-release-announcement-banner',
  imports: [RouterLink],
  template: `
    @if (!dismissed()) {
      <aside
        [attr.aria-label]="locale.messages().releaseBanner.asideAriaLabel"
        class="w-full bg-base-200 border-b border-warning/40 text-base-content"
      >
        <div
          class="max-width-container py-2.5 flex items-start sm:items-center justify-between gap-3 text-xs sm:text-sm"
        >
          <div class="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <span
              class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-warning/20 text-base-content border border-warning/40 shrink-0"
            >
              v22.4–22.12
            </span>
            <p class="m-0 text-base-content/90 leading-snug">
              {{ locale.messages().releaseBanner.leadText }} <strong>security</strong>,
              <strong>storage</strong>{{ locale.messages().releaseBanner.conjunction }}
              <strong>browser-web-apis</strong>.
            </p>
            <a
              [routerLink]="migrationGuideUrl"
              class="a11y-target-min inline-flex items-center font-semibold text-primary underline underline-offset-2 hover:text-primary-active transition-colors whitespace-nowrap rounded-sm focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
            >
              {{ locale.messages().releaseBanner.migrationLinkLabel }}
            </a>
          </div>
          <button
            type="button"
            (click)="dismiss()"
            [attr.aria-label]="locale.messages().releaseBanner.dismissAriaLabel"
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
  protected readonly locale = inject(LocaleService);

  protected readonly migrationGuideUrl = RELEASE_MIGRATION_GUIDE_URL;
  protected readonly dismissed = signal<boolean>(this.readDismissedState());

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
