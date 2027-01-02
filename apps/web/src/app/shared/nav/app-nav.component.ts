import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { isPlatformBrowser } from '@angular/common';
import { filter } from 'rxjs';
import { SearchService } from '../../core/services/search.service';
import { LocaleService } from '../../core/services/locale.service';
import { GENERATED_METADATA } from '../../core/config/packages.generated';
import { BrandLinkComponent } from '../components/brand-link/brand-link.component';
import { OfflineBadgeComponent } from '../components/offline-badge/offline-badge.component';
import { ThemeSwitcherComponent } from '../components/theme-switcher/theme-switcher.component';
import { DialogFocusTrapDirective } from '../directives/dialog-focus-trap.directive';

const DESKTOP_NAV_BREAKPOINT_PX = 640;
const GITHUB_REPO_URL = 'https://github.com/Gaspar1992/angular-helpers';
const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`;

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

interface NavigatorWithUserAgentData extends Navigator {
  readonly userAgentData?: {
    readonly platform?: string;
  };
}

function isMacPlatform(): boolean {
  const nav = navigator as NavigatorWithUserAgentData;
  const platform = nav.userAgentData?.platform || nav.userAgent || '';
  return /mac/i.test(platform);
}

@Component({
  selector: 'app-nav',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    BrandLinkComponent,
    OfflineBadgeComponent,
    ThemeSwitcherComponent,
    DialogFocusTrapDirective,
  ],
  host: {
    '(document:keydown.escape)': 'onEscapeKey()',
  },
  template: `
    <header
      [attr.lang]="locale.locale()"
      class="surface-bar flex items-center justify-between gap-2 px-4 sm:px-6 h-[56px] sticky top-0 z-[100]"
      role="banner"
    >
      <div class="flex items-center gap-2.5 min-w-0">
        <app-brand-link variant="nav" [ariaLabel]="locale.messages().nav.brandAriaLabel" />

        <!-- Desktop Release Version Link (>= lg / 1024px) -->
        <a
          [href]="releasesUrl"
          target="_blank"
          rel="noopener noreferrer"
          [attr.aria-label]="releaseLabel + ' ' + locale.messages().nav.releasesAriaSuffix"
          class="hidden lg:inline-flex items-center px-2 py-0.5 rounded-md border border-border-control bg-base-content/[0.04] font-mono text-[11px] leading-4 text-base-content/75 no-underline hover:text-base-content hover:border-border-control-primary hover:bg-base-content/[0.08] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-primary"
        >
          {{ releaseLabel }}
        </a>
      </div>

      <!-- Actions & Nav -->
      <div class="flex items-center gap-1.5 sm:gap-2.5 lg:gap-3 shrink-0">
        <app-offline-badge />

        <!-- Search Trigger Button -->
        <button
          type="button"
          class="group flex items-center justify-center lg:justify-start gap-2 min-w-11 min-h-11 w-11 h-11 sm:min-w-9 sm:min-h-9 sm:w-9 sm:h-9 lg:min-w-0 lg:min-h-0 lg:w-auto lg:h-auto lg:px-3 lg:py-1.5 text-xs text-base-content/70 hover:text-base-content bg-base-content/[0.04] hover:bg-base-content/[0.08] border border-border-control hover:border-border-control-primary rounded-lg transition-all duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
          (click)="openSearch()"
          aria-keyshortcuts="Control+K"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            class="w-4 h-4 lg:w-[14px] lg:h-[14px] text-base-content/70 group-hover:text-primary transition-colors duration-200"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <span class="font-bold tracking-tight sr-only lg:not-sr-only">{{
            locale.messages().nav.searchPlaceholder
          }}</span>
          <kbd
            aria-hidden="true"
            class="hidden lg:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-base-content/5 border border-base-content/10 text-[9px] font-black text-base-content/70"
          >
            <span>{{ isMac() ? '⌘' : 'Ctrl' }}</span
            ><span>K</span>
          </kbd>
        </button>

        <!-- Desktop Theme Switcher (>= sm / 640px) -->
        <app-theme-switcher #desktopThemeSwitcher class="hidden sm:block" variant="popover" />

        <!-- Desktop Navigation (>= sm / 640px) -->
        <nav class="hidden sm:block" [attr.aria-label]="locale.messages().nav.mainNavAriaLabel">
          <ul role="list" class="list-none m-0 p-0 flex gap-1">
            @for (item of navItems(); track item.path) {
              <li>
                <a
                  [routerLink]="item.path"
                  [class.bg-primary/10]="item.active"
                  [class.text-base-content]="item.active"
                  [attr.aria-current]="item.active ? 'page' : null"
                  class="inline-block px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-medium text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content hover:bg-base-content/[0.04] focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {{ item.label }}
                </a>
              </li>
            }
          </ul>
        </nav>

        <!-- Subtle vertical hairline divider (>= sm / 640px) -->
        <span aria-hidden="true" class="hidden sm:block h-4 w-px bg-border"></span>

        <!-- Language Switcher Link (ES <-> EN) -->
        <a
          [routerLink]="languageSwitch().path"
          [queryParams]="languageSwitch().queryParams"
          [attr.aria-label]="languageSwitch().ariaLabel"
          [attr.hreflang]="languageSwitch().hreflang"
          [attr.lang]="languageSwitch().hreflang"
          (click)="onLanguageSwitchClick()"
          data-testid="nav-language-link"
          class="inline-flex min-w-11 min-h-11 sm:min-w-8 sm:min-h-8 sm:h-8 px-2 items-center justify-center rounded-lg bg-base-content/[0.04] border border-border-control text-xs font-bold tracking-wide text-base-content/85 no-underline hover:text-base-content hover:border-border-control-primary hover:bg-base-content/[0.08] transition-colors focus-visible:outline-2 focus-visible:outline-primary"
        >
          {{ languageSwitch().label }}
        </a>

        <!-- Desktop GitHub Repository Icon Button (>= sm / 640px) -->
        <a
          [href]="githubUrl"
          target="_blank"
          rel="noopener noreferrer"
          [attr.aria-label]="locale.messages().nav.githubAriaLabel"
          class="hidden sm:inline-flex w-8 h-8 items-center justify-center rounded-lg bg-base-content/[0.04] border border-border-control text-base-content/80 hover:text-base-content hover:border-border-control-primary hover:bg-base-content/[0.08] transition-colors focus-visible:outline-2 focus-visible:outline-primary"
        >
          <svg
            aria-hidden="true"
            class="w-4 h-4"
            fill="currentColor"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              clip-rule="evenodd"
              fill-rule="evenodd"
              d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
            />
          </svg>
        </a>

        <!-- Mobile Menu Toggle Button (< sm / 640px) -->
        <button
          #mobileMenuTrigger
          type="button"
          class="sm:hidden min-w-11 min-h-11 w-11 h-11 rounded-lg border border-border-control bg-base-content/[0.04] hover:bg-base-content/[0.08] flex items-center justify-center text-base-content transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
          [class.bg-base-content/10]="mobileMenuOpen()"
          [attr.aria-expanded]="mobileMenuOpen()"
          [attr.aria-controls]="mobileMenuOpen() ? 'mobile-nav-panel' : null"
          [attr.aria-label]="
            mobileMenuOpen()
              ? locale.messages().nav.closeMenuAriaLabel
              : locale.messages().nav.openMenuAriaLabel
          "
          (click)="toggleMobileMenu()"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
      </div>
    </header>

    <!-- Mobile Navigation Modal Drawer (outside header so backdrop-filter does not trap position: fixed) -->
    @if (mobileMenuOpen()) {
      <!-- design-token-allow: modal-scrim -->
      <div
        class="sm:hidden fixed inset-0 z-[105] bg-black/55 backdrop-blur-[2px]"
        aria-hidden="true"
        data-dialog-backdrop
        (click)="closeMobileMenu(true)"
      ></div>

      <div
        #mobileNavPanel
        id="mobile-nav-panel"
        [attr.lang]="locale.locale()"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="locale.messages().nav.mobileNavAriaLabel"
        [appDialogFocusTrap]="mobileMenuOpen()"
        class="sm:hidden fixed top-0 left-0 right-0 z-[110] max-h-dvh overflow-y-auto bg-bg-elevated/95 backdrop-blur-xl border-b border-border shadow-2xl"
      >
        <div class="flex items-center justify-between h-[56px] px-4 border-b border-border-subtle">
          <span class="text-xs font-semibold uppercase tracking-wider text-text-muted">
            {{ locale.messages().nav.mobileNavHeading }}
          </span>
          <button
            #mobileMenuClose
            type="button"
            [attr.aria-label]="locale.messages().nav.closeMobileNavAriaLabel"
            class="min-w-11 min-h-11 w-11 h-11 rounded-lg border border-border-control bg-base-content/[0.04] hover:bg-base-content/[0.08] flex items-center justify-center text-base-content transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
            (click)="closeMobileMenu(true)"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <nav [attr.aria-label]="locale.messages().nav.mobileNavAriaLabel">
          <ul role="list" class="list-none m-0 p-0 divide-y divide-border-subtle">
            @for (item of navItems(); track item.path) {
              <li>
                <a
                  [routerLink]="item.path"
                  [class.bg-primary/10]="item.active"
                  [class.text-base-content]="item.active"
                  [attr.aria-current]="item.active ? 'page' : null"
                  class="flex items-center justify-between min-h-[48px] px-5 py-3.5 text-base font-medium text-base-content no-underline hover:bg-base-content/[0.05] active:bg-base-content/[0.08] transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                  (click)="closeMobileMenu()"
                >
                  <span>{{ item.label }}</span>
                  <!-- design-token-allow: decorative-contrast -->
                  <svg
                    class="text-base-content/50 shrink-0"
                    xmlns="http://www.w3.org/2000/svg"
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m9 5 7 7-7 7" />
                  </svg>
                </a>
              </li>
            }
            <li>
              <a
                [href]="githubUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center justify-between min-h-[48px] px-5 py-3.5 text-base font-medium text-base-content no-underline hover:bg-base-content/[0.05] active:bg-base-content/[0.08] transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                (click)="closeMobileMenu()"
              >
                <span>GitHub</span>
                <!-- design-token-allow: decorative-contrast -->
                <svg
                  class="text-base-content/50 shrink-0"
                  xmlns="http://www.w3.org/2000/svg"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M7 17 17 7M7 7h10v10" />
                </svg>
              </a>
            </li>
            <li>
              <a
                [href]="releasesUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center justify-between min-h-[48px] px-5 py-3.5 text-base font-medium text-base-content no-underline hover:bg-base-content/[0.05] active:bg-base-content/[0.08] transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                (click)="closeMobileMenu()"
              >
                <span>{{ locale.messages().nav.releases }}</span>
                <span class="inline-flex items-center gap-2 shrink-0">
                  <span
                    class="px-2 py-0.5 rounded-md border border-border-subtle bg-base-content/[0.04] font-mono text-xs text-base-content/75"
                  >
                    {{ releaseLabel }}
                  </span>
                  <!-- design-token-allow: decorative-contrast -->
                  <svg
                    class="text-base-content/50 shrink-0"
                    xmlns="http://www.w3.org/2000/svg"
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M7 17 17 7M7 7h10v10" />
                  </svg>
                </span>
              </a>
            </li>
          </ul>
        </nav>

        <app-theme-switcher variant="segmented" />
      </div>
    }
  `,
})
export class AppNavComponent {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly search = inject(SearchService);
  protected readonly locale = inject(LocaleService);
  protected readonly mobileMenuOpen = signal(false);
  private readonly currentUrl = signal(this.router.url);
  private readonly mobileMenuTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('mobileMenuTrigger');
  private readonly mobileNavPanel = viewChild<ElementRef<HTMLElement>>('mobileNavPanel');
  private readonly mobileMenuClose = viewChild<ElementRef<HTMLButtonElement>>('mobileMenuClose');
  private readonly desktopThemeSwitcher = viewChild<ThemeSwitcherComponent>('desktopThemeSwitcher');

  protected readonly isMac = signal(false);
  protected readonly githubUrl = GITHUB_REPO_URL;
  protected readonly releasesUrl = GITHUB_RELEASES_URL;
  protected readonly releaseLabel = formatReleaseTag(GENERATED_METADATA.version);
  protected readonly navItems = computed(() => {
    const cleanPath = this.currentUrl().split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
    return [
      {
        label: this.locale.messages().nav.docs,
        path: '/docs',
        active: cleanPath === '/docs' || cleanPath.startsWith('/docs/'),
      },
      {
        label: this.locale.messages().nav.demo,
        path: '/demo',
        active: cleanPath === '/demo' || cleanPath.startsWith('/demo/'),
      },
      {
        label: this.locale.messages().nav.blog,
        path: this.locale.blogIndexPath(),
        active:
          cleanPath === '/blog' ||
          cleanPath.startsWith('/blog/') ||
          cleanPath === '/es/blog' ||
          cleanPath.startsWith('/es/blog/'),
      },
    ] as const;
  });

  protected readonly languageSwitch = computed(() => {
    const target = this.locale.languageSwitchTarget();
    if (target.hreflang === 'en') {
      const ariaLabel =
        target.path === '/'
          ? 'EN — Switch to English home'
          : target.path === '/blog'
            ? 'EN — Switch to English blog'
            : 'EN — Read article in English';
      return {
        label: 'EN',
        path: target.path,
        queryParams: target.queryParams,
        hreflang: target.hreflang,
        ariaLabel,
      };
    }
    const ariaLabel =
      target.path === '/es'
        ? 'ES — Ver resumen en español'
        : target.path === '/es/blog'
          ? 'ES — Ver blog en español'
          : 'ES — Leer artículo en español';
    return {
      label: 'ES',
      path: target.path,
      queryParams: target.queryParams,
      hreflang: target.hreflang,
      ariaLabel,
    };
  });

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects);
        this.mobileMenuOpen.set(false);
        this.desktopThemeSwitcher()?.closeMenu(false);
      });

    effect(() => {
      if (this.search.isOpen()) {
        this.mobileMenuOpen.set(false);
        this.desktopThemeSwitcher()?.closeMenu(false);
      }
    });

    effect(() => {
      if (this.mobileMenuOpen() && isPlatformBrowser(this.platformId)) {
        queueMicrotask(() => {
          if (!this.mobileMenuOpen()) {
            return;
          }
          const panel = this.mobileNavPanel()?.nativeElement;
          const activeEl = this.document.activeElement;
          if (panel && (!activeEl || !panel.contains(activeEl))) {
            this.mobileMenuClose()?.nativeElement.focus();
          }
        });
      }
    });

    if (isPlatformBrowser(this.platformId)) {
      afterNextRender(() => {
        this.isMac.set(isMacPlatform());
      });

      if (typeof window.matchMedia === 'function') {
        const desktopQuery = window.matchMedia(`(min-width: ${DESKTOP_NAV_BREAKPOINT_PX}px)`);
        const handleBreakpointChange = (event: MediaQueryListEvent) => {
          if (event.matches) {
            this.mobileMenuOpen.set(false);
          }
        };
        desktopQuery.addEventListener('change', handleBreakpointChange);
        this.destroyRef.onDestroy(() => {
          desktopQuery.removeEventListener('change', handleBreakpointChange);
        });
      } else {
        const handleResizeFallback = () => {
          if (window.innerWidth >= DESKTOP_NAV_BREAKPOINT_PX && this.mobileMenuOpen()) {
            this.mobileMenuOpen.set(false);
          }
        };
        window.addEventListener('resize', handleResizeFallback, { passive: true });
        this.destroyRef.onDestroy(() => {
          window.removeEventListener('resize', handleResizeFallback);
        });
      }
    }
  }

  protected toggleMobileMenu(): void {
    const next = !this.mobileMenuOpen();
    this.mobileMenuOpen.set(next);
    if (!next) {
      this.mobileMenuTrigger()?.nativeElement.focus();
    }
  }

  protected closeMobileMenu(restoreFocus = false): void {
    if (!this.mobileMenuOpen()) {
      return;
    }
    this.mobileMenuOpen.set(false);
    if (restoreFocus) {
      this.mobileMenuTrigger()?.nativeElement.focus();
      queueMicrotask(() => {
        if (!this.mobileMenuOpen()) {
          this.mobileMenuTrigger()?.nativeElement.focus();
        }
      });
    }
  }

  protected openSearch(): void {
    this.mobileMenuOpen.set(false);
    this.search.open();
  }

  protected onLanguageSwitchClick(): void {
    if (this.languageSwitch().hreflang === 'en') {
      this.locale.clearSpanishOrigin();
    }
  }

  protected onEscapeKey(): void {
    this.closeMobileMenu(true);
  }
}
