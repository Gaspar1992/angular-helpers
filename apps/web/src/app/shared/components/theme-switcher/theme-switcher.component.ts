import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { type ThemePreference, ThemeService } from '../../../core/services/theme.service';
import { PopupDismissDirective } from '../../directives/popup-dismiss.directive';
import { RovingFocusDirective } from '../../directives/roving-focus.directive';

interface ThemeOption {
  readonly id: ThemePreference;
  readonly label: string;
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

@Component({
  selector: 'app-theme-switcher',
  imports: [PopupDismissDirective, RovingFocusDirective],
  template: `
    @if (variant() === 'segmented') {
      <div class="px-5 py-4 border-t border-border-subtle">
        <div
          id="mobile-theme-label"
          class="text-xs font-semibold uppercase tracking-wider text-text-muted mb-2.5"
        >
          Theme
        </div>
        <div
          role="radiogroup"
          aria-labelledby="mobile-theme-label"
          appRovingFocus="both"
          itemSelector="[role='radio']"
          (activeIndexChange)="onRadioIndexChange($event)"
          class="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-base-content/[0.04] border border-border-subtle"
        >
          @for (option of options; track option.id) {
            <button
              type="button"
              role="radio"
              [attr.aria-checked]="theme.preference() === option.id"
              [attr.tabindex]="theme.preference() === option.id ? 0 : -1"
              class="flex items-center justify-center gap-1.5 min-h-[44px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
              [class.bg-primary/15]="theme.preference() === option.id"
              [class.text-pill-active-text]="theme.preference() === option.id"
              [class.shadow-xs]="theme.preference() === option.id"
              [class.text-base-content/75]="theme.preference() !== option.id"
              [class.hover:text-base-content]="theme.preference() !== option.id"
              [class.hover:bg-base-content/[0.06]]="theme.preference() !== option.id"
              (click)="selectTheme(option.id, false)"
            >
              @switch (option.id) {
                @case ('system') {
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <rect width="20" height="14" x="2" y="3" rx="2" />
                    <path d="M8 21h8" />
                    <path d="M12 17v4" />
                  </svg>
                }
                @case ('light') {
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2" />
                    <path d="M12 20v2" />
                    <path d="m4.93 4.93 1.41 1.41" />
                    <path d="m17.66 17.66 1.41 1.41" />
                    <path d="M2 12h2" />
                    <path d="M20 12h2" />
                    <path d="m6.34 17.66-1.41 1.41" />
                    <path d="m19.07 4.93-1.41 1.41" />
                  </svg>
                }
                @case ('dark') {
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                  </svg>
                }
              }
              <span>{{ option.label }}</span>
            </button>
          }
        </div>
      </div>
    } @else {
      <div
        class="relative"
        [appPopupDismiss]="menuOpen()"
        [restoreFocusTarget]="triggerButton"
        (popupDismiss)="closeMenu(false)"
      >
        <button
          #triggerButton
          type="button"
          class="w-8 h-8 rounded-lg flex items-center justify-center border transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
          [class.bg-primary/10]="menuOpen()"
          [class.text-primary]="menuOpen()"
          [class.border-primary/30]="menuOpen()"
          [class.bg-base-content/[0.04]]="!menuOpen()"
          [class.hover:bg-base-content/[0.08]]="!menuOpen()"
          [class.text-base-content/75]="!menuOpen()"
          [class.hover:text-base-content]="!menuOpen()"
          [class.border-border]="!menuOpen()"
          [attr.aria-label]="triggerAriaLabel()"
          aria-haspopup="menu"
          [attr.aria-expanded]="menuOpen()"
          [attr.aria-controls]="menuOpen() ? 'theme-switcher-menu' : null"
          (click)="toggleMenu()"
          (keydown)="onTriggerKeydown($event)"
        >
          @switch (theme.preference()) {
            @case ('light') {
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
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2" />
                <path d="M12 20v2" />
                <path d="m4.93 4.93 1.41 1.41" />
                <path d="m17.66 17.66 1.41 1.41" />
                <path d="M2 12h2" />
                <path d="M20 12h2" />
                <path d="m6.34 17.66-1.41 1.41" />
                <path d="m19.07 4.93-1.41 1.41" />
              </svg>
            }
            @case ('dark') {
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
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            }
            @default {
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
                <rect width="20" height="14" x="2" y="3" rx="2" />
                <path d="M8 21h8" />
                <path d="M12 17v4" />
              </svg>
            }
          }
        </button>

        @if (menuOpen()) {
          <div
            id="theme-switcher-menu"
            role="menu"
            aria-label="Color theme"
            class="absolute right-0 mt-2 w-40 bg-bg-elevated border border-border rounded-xl p-1.5 shadow-[var(--ah-shadow-elevated)] z-50"
          >
            @for (option of options; track option.id) {
              <button
                #menuItem
                type="button"
                role="menuitemradio"
                tabindex="-1"
                [attr.aria-checked]="theme.preference() === option.id"
                class="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                [class.bg-primary/10]="theme.preference() === option.id"
                [class.text-pill-active-text]="theme.preference() === option.id"
                [class.text-base-content/75]="theme.preference() !== option.id"
                [class.hover:bg-base-content/[0.06]]="theme.preference() !== option.id"
                [class.hover:text-base-content]="theme.preference() !== option.id"
                (click)="selectTheme(option.id, true)"
                (keydown)="onMenuKeydown($event)"
              >
                <span class="flex items-center gap-2.5">
                  @switch (option.id) {
                    @case ('system') {
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <rect width="20" height="14" x="2" y="3" rx="2" />
                        <path d="M8 21h8" />
                        <path d="M12 17v4" />
                      </svg>
                    }
                    @case ('light') {
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="4" />
                        <path d="M12 2v2" />
                        <path d="M12 20v2" />
                        <path d="m4.93 4.93 1.41 1.41" />
                        <path d="m17.66 17.66 1.41 1.41" />
                        <path d="M2 12h2" />
                        <path d="M20 12h2" />
                        <path d="m6.34 17.66-1.41 1.41" />
                        <path d="m19.07 4.93-1.41 1.41" />
                      </svg>
                    }
                    @case ('dark') {
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                      </svg>
                    }
                  }
                  <span>{{ option.label }}</span>
                </span>

                @if (theme.preference() === option.id) {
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
                    class="text-primary shrink-0"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                }
              </button>
            }
          </div>
        }
      </div>
    }
  `,
})
export class ThemeSwitcherComponent {
  readonly variant = input<'popover' | 'segmented'>('popover');

  protected readonly theme = inject(ThemeService);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);

  protected readonly options = THEME_OPTIONS;
  protected readonly menuOpen = signal(false);

  private readonly triggerButton = viewChild<ElementRef<HTMLButtonElement>>('triggerButton');
  private readonly menuItems = viewChildren<ElementRef<HTMLButtonElement>>('menuItem');

  protected readonly triggerAriaLabel = computed(() => {
    const pref = this.theme.preference();
    const label = pref.charAt(0).toUpperCase() + pref.slice(1);
    return `Switch color theme (current: ${label})`;
  });

  closeMenu(restoreFocus = false): void {
    if (!this.menuOpen()) {
      return;
    }
    this.menuOpen.set(false);
    if (restoreFocus) {
      this.triggerButton()?.nativeElement.focus();
    }
  }

  protected toggleMenu(): void {
    if (this.menuOpen()) {
      this.closeMenu(false);
      return;
    }
    this.openMenuAndFocus();
  }

  protected selectTheme(preference: ThemePreference, closePopover: boolean): void {
    this.theme.setPreference(preference);
    const announcement =
      preference === 'system'
        ? `Theme set to System (${this.theme.resolvedTheme()})`
        : `Theme set to ${preference === 'light' ? 'Light' : 'Dark'}`;
    this.liveAnnouncer.announce(announcement);

    if (closePopover) {
      this.closeMenu(true);
    }
  }

  protected onTriggerKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.openMenuAndFocus(0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.openMenuAndFocus(this.options.length - 1);
    }
  }

  protected onMenuKeydown(event: KeyboardEvent): void {
    const items = this.menuItems();
    if (items.length === 0) {
      return;
    }

    const currentIndex = items.findIndex((item) => item.nativeElement === document.activeElement);

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % items.length : 0;
        items[nextIndex].nativeElement.focus();
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        const prevIndex =
          currentIndex >= 0 ? (currentIndex - 1 + items.length) % items.length : items.length - 1;
        items[prevIndex].nativeElement.focus();
        break;
      }
      case 'Home': {
        event.preventDefault();
        items[0].nativeElement.focus();
        break;
      }
      case 'End': {
        event.preventDefault();
        items[items.length - 1].nativeElement.focus();
        break;
      }
    }
  }

  protected onRadioIndexChange(index: number): void {
    const option = this.options[index];
    if (option) {
      this.selectTheme(option.id, false);
    }
  }

  private openMenuAndFocus(targetIndex?: number): void {
    this.menuOpen.set(true);
    queueMicrotask(() => {
      const items = this.menuItems();
      if (items.length === 0) {
        return;
      }
      const activeIndex =
        targetIndex ?? this.options.findIndex((option) => option.id === this.theme.preference());
      const index = activeIndex >= 0 && activeIndex < items.length ? activeIndex : 0;
      items[index].nativeElement.focus();
    });
  }
}
