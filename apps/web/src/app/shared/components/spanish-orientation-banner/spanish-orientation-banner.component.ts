import { Component, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { LocaleService } from '../../../core/services/locale.service';

export const SPANISH_BANNER_STORAGE_KEY = 'ah-spanish-orientation-banner-dismissed';
const README_ES_GITHUB_URL = 'https://github.com/Gaspar1992/angular-helpers/blob/main/README.es.md';

@Component({
  selector: 'app-spanish-orientation-banner',
  imports: [RouterLink],
  template: `
    @if (visible()) {
      <aside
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
              ¿Prefieres explorar los 9 paquetes en español?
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
                <span aria-hidden="true" class="text-xs opacity-75">↗</span>
              </a>
            </div>
          </div>
          <button
            type="button"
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
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly router = inject(Router);
  private readonly locale = inject(LocaleService);

  protected readonly readmeEsUrl = README_ES_GITHUB_URL;
  protected readonly dismissed = signal<boolean>(this.readDismissedState());
  private readonly currentUrl = signal<string>(this.readInitialUrl());

  protected readonly visible = computed<boolean>(() => {
    if (!this.isBrowser || this.dismissed()) {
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

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects);
      });
  }

  dismiss(): void {
    this.dismissed.set(true);
    if (!this.isBrowser) return;
    try {
      window.localStorage.setItem(SPANISH_BANNER_STORAGE_KEY, '1');
    } catch {
      // Ignore storage failures (e.g., private browsing or disabled storage)
    }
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

  private readDismissedState(): boolean {
    if (!this.isBrowser) return false;
    try {
      return window.localStorage.getItem(SPANISH_BANNER_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }
}
