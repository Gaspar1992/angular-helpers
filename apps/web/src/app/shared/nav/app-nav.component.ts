import { Component, PLATFORM_ID, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { NgOptimizedImage, isPlatformBrowser } from '@angular/common';
import { SearchService } from '../../core/services/search.service';
import { OfflineBadgeComponent } from '../components/offline-badge/offline-badge.component';

@Component({
  selector: 'app-nav',
  imports: [RouterLink, RouterLinkActive, NgOptimizedImage, OfflineBadgeComponent],
  template: `
    <header
      class="flex items-center justify-between px-4 sm:px-6 h-[52px] sm:h-[56px] bg-[rgba(10,10,20,0.94)] backdrop-blur-[14px] border-b border-base-300 sticky top-0 z-[100]"
      role="banner"
    >
      <a
        routerLink="/"
        class="flex items-center gap-2 shrink-0 no-underline text-base-content transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-primary focus-visible:rounded-sm"
        aria-label="Angular Helpers home"
      >
        <img
          ngSrc="icon.webp"
          alt=""
          width="28"
          height="28"
          priority
          class="object-contain"
          aria-hidden="true"
        />
        <span class="font-bold text-[0.9rem] sm:text-base tracking-[-0.02em] whitespace-nowrap"
          >Angular Helpers</span
        >
      </a>

      <!-- Actions & Nav -->
      <div class="flex items-center gap-1.5 sm:gap-3">
        @defer (on idle) {
          <app-offline-badge />
        }

        <!-- Search Trigger Button -->
        <button
          type="button"
          class="group flex items-center gap-2 px-3 py-1.5 text-xs text-base-content/60 hover:text-base-content bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] hover:border-white/[0.15] rounded-lg transition-all duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
          (click)="search.open()"
          aria-keyshortcuts="Control+K"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            class="text-base-content/70 group-hover:text-primary transition-colors duration-200"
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

        <nav aria-label="Main navigation">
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
      </div>
    </header>
  `,
})
export class AppNavComponent {
  private readonly platformId = inject(PLATFORM_ID);
  protected readonly search = inject(SearchService);
  protected readonly isMac =
    isPlatformBrowser(this.platformId) && /mac/i.test(navigator.platform ?? '');
  protected readonly navItems = [
    { label: 'Docs', path: '/docs' },
    { label: 'Demo', path: '/demo' },
    { label: 'Blog', path: '/blog' },
  ] as const;
}
