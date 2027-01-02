import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PACKAGES } from '../../../core/config/packages.data';
import {
  GlobalBannerCoordinatorService,
  SPANISH_BANNER_STORAGE_KEY,
} from '../../../core/services/global-banner-coordinator.service';
import { ExternalLinkIconComponent } from '../external-link-icon/external-link-icon.component';
import { FocusHandoffDirective } from '../../directives/focus-handoff.directive';

export { SPANISH_BANNER_STORAGE_KEY };
const README_ES_GITHUB_URL = 'https://github.com/Gaspar1992/angular-helpers/blob/main/README.es.md';

@Component({
  selector: 'app-spanish-orientation-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ExternalLinkIconComponent, FocusHandoffDirective],
  template: `
    @if (visible()) {
      <aside
        lang="es"
        aria-label="Orientación en español"
        data-testid="spanish-orientation-banner"
        class="w-full bg-base-200 border-b border-primary/30 text-base-content"
      >
        <div
          class="max-width-container py-2.5 flex items-start sm:items-center justify-between gap-3 text-xs sm:text-sm"
        >
          <div class="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <span
              class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-primary/15 text-primary border border-primary/30 shrink-0"
            >
              ES
            </span>
            <p class="m-0 text-base-content/90 leading-snug">
              ¿Prefieres explorar los {{ packageCount }} paquetes en español?
            </p>
            <div class="flex flex-wrap items-center gap-3">
              <a
                routerLink="/es"
                hreflang="es"
                class="a11y-target-min inline-flex items-center font-semibold text-primary underline underline-offset-2 hover:text-primary-active transition-colors whitespace-nowrap rounded-sm focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                Ver resumen en español
              </a>
              <a
                [href]="readmeEsUrl"
                target="_blank"
                rel="noopener noreferrer"
                hreflang="es"
                class="a11y-target-min inline-flex items-center gap-1 font-semibold text-base-content/80 underline underline-offset-2 hover:text-base-content transition-colors whitespace-nowrap rounded-sm focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                <span>README.es.md</span>
                <app-external-link-icon class="opacity-75" />
              </a>
            </div>
          </div>
          <button
            type="button"
            [appFocusHandoff]="dismissFocusTargets"
            (click)="dismiss()"
            aria-label="Cerrar aviso en español"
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
export class SpanishOrientationBannerComponent {
  private readonly bannerCoordinator = inject(GlobalBannerCoordinatorService);

  protected readonly readmeEsUrl = README_ES_GITHUB_URL;
  protected readonly packageCount = PACKAGES.length;
  protected readonly visible = this.bannerCoordinator.spanishOrientationEligible;
  protected readonly dismissFocusTargets: readonly string[] = [
    '[data-testid="global-banner-slot"] a[href], [data-testid="global-banner-slot"] button:not([disabled])',
    '#main-content',
  ];

  dismiss(): void {
    this.bannerCoordinator.dismiss('spanish-orientation');
  }
}
