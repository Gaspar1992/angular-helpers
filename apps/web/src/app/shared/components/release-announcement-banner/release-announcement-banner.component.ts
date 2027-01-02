import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  GlobalBannerCoordinatorService,
  RELEASE_BANNER_STORAGE_KEY,
} from '../../../core/services/global-banner-coordinator.service';
import { LocaleService } from '../../../core/services/locale.service';
import { GENERATED_METADATA } from '../../../core/config/packages.generated';
import { FocusHandoffDirective } from '../../directives/focus-handoff.directive';

export { RELEASE_BANNER_STORAGE_KEY };
export const RELEASE_MIGRATION_GUIDE_URL =
  '/blog/angular-helpers-22-4-to-22-12-tree-shaking-di-and-breaking-cleanup';

function formatReleaseTag(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(version.trim());
  if (!match) {
    return version.startsWith('v') ? version : `v${version}`;
  }
  const [, major, minor, patch, suffix] = match;
  if (patch === '0' && !suffix) {
    return `v${major}.${minor}`;
  }
  return `v${major}.${minor}.${patch}${suffix}`;
}

@Component({
  selector: 'app-release-announcement-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FocusHandoffDirective],
  template: `
    @if (visible()) {
      <aside
        [attr.lang]="locale.locale()"
        [attr.aria-label]="locale.messages().releaseBanner.asideAriaLabel"
        class="w-full bg-base-200 border-b border-warning/40 text-base-content"
      >
        <div
          class="w-full max-w-[80rem] mx-auto px-3 sm:px-6 py-2 sm:py-2.5 flex items-start sm:items-center justify-between gap-1.5 sm:gap-3 text-[11px] sm:text-sm"
        >
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 sm:gap-3 min-w-0 flex-1">
            <span
              class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-bold uppercase tracking-wider bg-warning/20 text-base-content border border-warning/40 shrink-0"
            >
              {{ locale.messages().releaseBanner.badgeLabel }}
            </span>
            <p class="m-0 text-base-content/90 leading-snug">
              <strong>{{ currentReleaseLabel }}</strong> ·
              {{ locale.messages().releaseBanner.leadText }} <strong>security</strong>,
              <strong>storage</strong>{{ locale.messages().releaseBanner.conjunction }}
              <strong>browser-web-apis</strong>.
            </p>
            <a
              [routerLink]="migrationGuideUrl"
              class="a11y-target-min inline-flex items-center font-semibold text-primary underline underline-offset-2 hover:text-primary-active transition-colors whitespace-nowrap shrink-0 rounded-sm focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
            >
              {{ locale.messages().releaseBanner.migrationLinkLabel }}
            </a>
          </div>
          <button
            type="button"
            [appFocusHandoff]="dismissFocusTargets"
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
  private readonly bannerCoordinator = inject(GlobalBannerCoordinatorService);
  protected readonly locale = inject(LocaleService);

  protected readonly currentReleaseLabel = formatReleaseTag(GENERATED_METADATA.version);
  protected readonly migrationGuideUrl = RELEASE_MIGRATION_GUIDE_URL;
  protected readonly visible = this.bannerCoordinator.releaseAnnouncementEligible;
  protected readonly dismissFocusTargets: readonly string[] = [
    '[data-testid="global-banner-slot"] a[href], [data-testid="global-banner-slot"] button:not([disabled])',
    '#main-content',
  ];

  dismiss(): void {
    this.bannerCoordinator.dismiss('release-announcement');
  }
}
