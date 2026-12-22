import {
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { isPlatformBrowser } from '@angular/common';
import { filter } from 'rxjs';
import { SearchService } from '../../core/services/search.service';
import { BrandLinkComponent } from '../components/brand-link/brand-link.component';
import { OfflineBadgeComponent } from '../components/offline-badge/offline-badge.component';

const DESKTOP_NAV_BREAKPOINT_PX = 640;

@Component({
  selector: 'app-nav',
  imports: [RouterLink, RouterLinkActive, BrandLinkComponent, OfflineBadgeComponent],
  host: {
    '(document:keydown.escape)': 'onEscapeKey()',
    '(window:resize)': 'onWindowResize()',
  },
  template: `
    <header
      class="flex items-center justify-between gap-2 px-4 sm:px-6 h-[52px] sm:h-[56px] bg-[rgba(10,10,20,0.94)] backdrop-blur-[14px] border-b border-base-300 sticky top-0 z-[100]"
      role="banner"
    >
      <app-brand-link variant="nav" />

      <!-- Actions & Nav -->
      <div class="flex items-center gap-1.5 sm:gap-3 shrink-0">
        @defer (on idle) {
          <app-offline-badge />
        }

        <!-- Search Trigger Button -->
        <button
          type="button"
          class="group flex items-center justify-center sm:justify-start gap-2 w-9 h-9 sm:w-auto sm:h-auto sm:px-3 sm:py-1.5 text-xs text-base-content/70 hover:text-base-content bg-white/[0.04] hover:bg-white/[0.1] border border-white/15 sm:border-white/[0.08] hover:border-white/25 sm:hover:border-white/[0.15] rounded-lg transition-all duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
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
            class="w-4 h-4 sm:w-[14px] sm:h-[14px] text-base-content/70 group-hover:text-primary transition-colors duration-200"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <span class="font-bold tracking-tight sr-only sm:not-sr-only">Search...</span>
          <kbd
            aria-hidden="true"
            class="hidden md:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-base-content/5 border border-base-content/5 text-[9px] font-black text-base-content/70"
          >
            <span>{{ isMac ? '⌘' : 'Ctrl' }}</span
            ><span>K</span>
          </kbd>
        </button>

        <!-- Desktop Navigation (>= sm / 640px) -->
        <nav class="hidden sm:block" aria-label="Main navigation">
          <ul role="list" class="list-none m-0 p-0 flex gap-1">
            @for (item of navItems; track item.path) {
              <li>
                <a
                  [routerLink]="item.path"
                  routerLinkActive="bg-primary/10 text-base-content"
                  [routerLinkActiveOptions]="{ exact: false }"
                  class="inline-block px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-medium text-base-content/60 no-underline rounded-md transition-colors hover:text-base-content hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {{ item.label }}
                </a>
              </li>
            }
          </ul>
        </nav>

        <!-- Mobile Menu Toggle Button (< sm / 640px) -->
        <button
          #mobileMenuTrigger
          type="button"
          class="sm:hidden w-9 h-9 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] flex items-center justify-center text-base-content transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
          [class.bg-white/10]="mobileMenuOpen()"
          [attr.aria-expanded]="mobileMenuOpen()"
          aria-controls="mobile-nav-panel"
          [attr.aria-label]="mobileMenuOpen() ? 'Close navigation menu' : 'Open navigation menu'"
          (click)="toggleMobileMenu()"
        >
          @if (mobileMenuOpen()) {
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
          } @else {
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
          }
        </button>
      </div>
    </header>

    <!-- Mobile Navigation Disclosure Drawer (outside header so backdrop-filter does not trap position: fixed) -->
    @if (mobileMenuOpen()) {
      <div
        aria-hidden="true"
        class="sm:hidden fixed inset-0 top-[52px] z-[105] bg-black/55 backdrop-blur-[2px]"
        (click)="closeMobileMenu()"
      ></div>

      <nav
        id="mobile-nav-panel"
        aria-label="Mobile navigation"
        class="sm:hidden fixed top-[52px] left-0 right-0 z-[110] bg-[rgba(13,17,26,0.95)] backdrop-blur-xl border-b border-white/10 shadow-2xl"
      >
        <ul role="list" class="list-none m-0 p-0 divide-y divide-white/[0.06]">
          @for (item of navItems; track item.path) {
            <li>
              <a
                [routerLink]="item.path"
                routerLinkActive="bg-primary/10 text-base-content"
                [routerLinkActiveOptions]="{ exact: false }"
                class="flex items-center justify-between min-h-[48px] px-5 py-3.5 text-base font-medium text-base-content no-underline hover:bg-white/[0.05] active:bg-white/[0.08] transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                (click)="closeMobileMenu()"
              >
                <span>{{ item.label }}</span>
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
                  class="text-base-content/50 shrink-0"
                >
                  <path d="m9 5 7 7-7 7" />
                </svg>
              </a>
            </li>
          }
        </ul>
      </nav>
    }
  `,
})
export class AppNavComponent {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly search = inject(SearchService);
  protected readonly mobileMenuOpen = signal(false);
  private readonly mobileMenuTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('mobileMenuTrigger');

  protected readonly isMac =
    isPlatformBrowser(this.platformId) && /mac/i.test(navigator.platform ?? '');
  protected readonly navItems = [
    { label: 'Docs', path: '/docs' },
    { label: 'Demo', path: '/demo' },
    { label: 'Blog', path: '/blog' },
  ] as const;

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.mobileMenuOpen.set(false);
      });

    effect(() => {
      if (this.search.isOpen()) {
        this.mobileMenuOpen.set(false);
      }
    });

    if (isPlatformBrowser(this.platformId) && typeof window.matchMedia === 'function') {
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
    }
  }

  protected openSearch(): void {
    this.mobileMenuOpen.set(false);
    this.search.open();
  }

  protected onEscapeKey(): void {
    this.closeMobileMenu(true);
  }

  protected onWindowResize(): void {
    if (
      isPlatformBrowser(this.platformId) &&
      window.innerWidth >= DESKTOP_NAV_BREAKPOINT_PX &&
      this.mobileMenuOpen()
    ) {
      this.mobileMenuOpen.set(false);
    }
  }
}
