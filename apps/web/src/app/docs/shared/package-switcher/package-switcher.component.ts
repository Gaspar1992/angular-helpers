import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import type { LibraryNav } from '../../config/docs-nav.data';
import { DocsVersionService } from '../../services/docs-version.service';
import { PackageIconComponent } from '../../../shared/components/package-icon/package-icon.component';
import { PopupDismissDirective } from '../../../shared/directives/popup-dismiss.directive';
import { handleComboboxKeydown } from '../../../shared/utils/combobox-keyboard';

interface SwitcherOption {
  readonly id: string;
  readonly label: string;
  readonly route: string;
  readonly iconPkg: string;
}

@Component({
  selector: 'app-package-switcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PackageIconComponent, PopupDismissDirective],
  template: `
    <div
      class="relative w-full"
      [appPopupDismiss]="isOpen()"
      [restoreFocusTarget]="trigger"
      (popupDismiss)="closeDropdown()"
    >
      <button
        #trigger
        type="button"
        id="package-switcher-trigger"
        role="combobox"
        [attr.aria-label]="triggerAriaLabel()"
        aria-haspopup="listbox"
        [attr.aria-expanded]="isOpen()"
        [attr.aria-controls]="isOpen() ? 'package-switcher-listbox' : null"
        [attr.aria-activedescendant]="isOpen() ? activeDescendantId() : null"
        (click)="toggleDropdown()"
        (keydown)="onKeydown($event)"
        class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-base-200/70 hover:bg-base-200 border border-border-control hover:border-border-control-primary transition-colors text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        [class.border-border-control-primary]="isOpen()"
      >
        <span class="flex items-center gap-2.5 min-w-0">
          <app-package-icon [pkg]="activeOption().iconPkg" [size]="18" />
          <span class="text-[13px] font-bold text-base-content truncate">
            {{ activeOption().label }}
          </span>
        </span>
        <span class="flex items-center gap-1.5 shrink-0">
          @if (isUnavailableInVersion()) {
            <span
              data-testid="package-switcher-version-badge"
              class="inline-flex items-center rounded-full border border-warning/30 bg-warning/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-warning"
            >
              v22
            </span>
          }
          <svg
            aria-hidden="true"
            class="w-3.5 h-3.5 text-text-muted shrink-0 transition-transform duration-150"
            [class.rotate-180]="isOpen()"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M19 9l-7 7-7-7"
            />
          </svg>
        </span>
      </button>

      @if (isOpen()) {
        <ul
          id="package-switcher-listbox"
          role="listbox"
          aria-label="Documentation packages"
          class="surface-elevated absolute left-0 right-0 mt-1.5 z-50 rounded-xl py-1.5 max-h-[65vh] overflow-y-auto shadow-xl focus:outline-none"
        >
          @for (option of options(); track option.id; let idx = $index) {
            <li
              role="option"
              tabindex="-1"
              [id]="'package-option-' + option.id"
              [attr.aria-selected]="activeOption().id === option.id"
              (click)="selectOption(option)"
              (keydown.enter)="selectOption(option)"
              (keydown.space)="$event.preventDefault(); selectOption(option)"
              [class.bg-primary/15]="highlightedIndex() === idx"
              [class.text-base-content]="activeOption().id === option.id"
              [class.text-base-content/80]="activeOption().id !== option.id"
              class="px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-base-content/10 transition-colors select-none flex items-center justify-between gap-2"
            >
              <span class="flex items-center gap-2.5 min-w-0">
                <app-package-icon [pkg]="option.iconPkg" [size]="16" />
                <span class="truncate">{{ option.label }}</span>
              </span>
              @if (activeOption().id === option.id) {
                <span class="text-[10px] text-primary shrink-0" aria-hidden="true">✓</span>
              }
            </li>
          }
        </ul>
      }
    </div>
  `,
})
export class PackageSwitcherComponent {
  private readonly router = inject(Router);
  private readonly versionService = inject(DocsVersionService);

  readonly libraries = input.required<readonly LibraryNav[]>();
  readonly activeLibrary = input<LibraryNav | null>(null);
  readonly isUnavailableInVersion = input<boolean>(false);
  readonly isGettingStarted = input<boolean>(false);
  readonly isApiExplorer = input<boolean>(false);
  readonly navigate = output<void>();

  protected readonly isOpen = signal(false);
  protected readonly highlightedIndex = signal(0);

  private readonly popupDismiss = viewChild(PopupDismissDirective);
  protected readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');

  protected readonly options = computed<readonly SwitcherOption[]>(() => [
    {
      id: 'all-packages',
      label: 'All Packages',
      route: '/docs',
      iconPkg: 'home',
    },
    {
      id: 'getting-started',
      label: 'Getting Started',
      route: '/docs/getting-started',
      iconPkg: 'getting-started',
    },
    {
      id: 'api-explorer',
      label: 'API Explorer',
      route: '/docs/api',
      iconPkg: 'api-explorer',
    },
    ...this.libraries().map((lib) => ({
      id: lib.id,
      label: lib.label,
      route: lib.overviewRoute,
      iconPkg: lib.id,
    })),
  ]);

  protected readonly activeOption = computed<SwitcherOption>(() => {
    const opts = this.options();
    if (this.isGettingStarted()) {
      return opts.find((o) => o.id === 'getting-started') ?? opts[0];
    }
    if (this.isApiExplorer()) {
      return opts.find((o) => o.id === 'api-explorer') ?? opts[0];
    }
    const active = this.activeLibrary();
    if (!active) {
      return opts[0];
    }
    return (
      opts.find((o) => o.id === active.id) ?? {
        id: active.id,
        label: active.label,
        route: active.overviewRoute,
        iconPkg: active.id,
      }
    );
  });

  protected readonly triggerAriaLabel = computed(() => {
    const suffix = this.isUnavailableInVersion() ? ' (v22 only)' : '';
    return `${this.activeOption().label}${suffix}, switch documentation package`;
  });

  protected readonly activeDescendantId = computed(() => {
    const opts = this.options();
    const option = opts[this.highlightedIndex()];
    return option ? `package-option-${option.id}` : null;
  });

  protected toggleDropdown(): void {
    const opening = !this.isOpen();
    this.isOpen.set(opening);
    if (opening) {
      this.syncHighlightToActive();
    }
  }

  protected selectOption(option: SwitcherOption): void {
    this.isOpen.set(false);
    void this.router.navigate([option.route], {
      queryParams: this.versionService.versionQueryParams(),
    });
    this.navigate.emit();
    this.trigger()?.nativeElement.focus();
  }

  protected onKeydown(event: KeyboardEvent): void {
    const opts = this.options();
    handleComboboxKeydown(event, {
      isOpen: this.isOpen(),
      optionCount: opts.length,
      highlightedIndex: this.highlightedIndex(),
      onOpen: () => {
        this.isOpen.set(true);
        this.syncHighlightToActive();
      },
      onHighlightChange: (index) => this.highlightedIndex.set(index),
      onSelect: (index) => {
        const selected = opts[index];
        if (selected) {
          this.selectOption(selected);
        }
      },
      onDismiss: (dismissEvent) => this.popupDismiss()?.handleKeydown(dismissEvent),
    });
  }

  protected closeDropdown(): void {
    this.isOpen.set(false);
  }

  private syncHighlightToActive(): void {
    const activeId = this.activeOption().id;
    const idx = this.options().findIndex((o) => o.id === activeId);
    this.highlightedIndex.set(idx >= 0 ? idx : 0);
  }
}
