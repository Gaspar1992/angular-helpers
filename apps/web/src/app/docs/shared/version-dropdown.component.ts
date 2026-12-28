import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  ElementRef,
  viewChild,
} from '@angular/core';
import { DocsVersionService, AngularVersion } from '../services/docs-version.service';
import { PopupDismissDirective } from '../../shared/directives/popup-dismiss.directive';

@Component({
  selector: 'app-version-dropdown',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PopupDismissDirective],
  template: `
    @if (options.length > 1) {
      <div
        class="relative inline-block text-left"
        [appPopupDismiss]="isOpen()"
        [restoreFocusTarget]="trigger"
        (popupDismiss)="closeDropdown()"
      >
        <button
          #trigger
          type="button"
          id="version-combobox-trigger"
          role="combobox"
          [attr.aria-label]="triggerAriaLabel()"
          aria-haspopup="listbox"
          [attr.aria-expanded]="isOpen()"
          [attr.aria-controls]="isOpen() ? 'version-listbox' : null"
          [attr.aria-activedescendant]="
            isOpen() ? 'version-option-' + options[highlightedIndex()].value : null
          "
          (click)="toggleDropdown()"
          (keydown)="onKeydown($event)"
          class="flex items-center justify-between gap-2 min-h-9 lg:min-h-0 bg-base-200/50 backdrop-blur-md text-base-content text-xs font-bold py-1.5 px-3 rounded-full lg:rounded-lg border border-border-subtle hover:border-border transition-all duration-200 cursor-pointer shadow-sm select-none whitespace-nowrap"
        >
          <span>Angular {{ currentVersionDisplay() }}</span>
          <span class="text-[10px] opacity-60" aria-hidden="true">▼</span>
        </button>

        @if (isOpen()) {
          <ul
            id="version-listbox"
            role="listbox"
            aria-label="Angular documentation versions"
            class="surface-elevated absolute right-0 mt-2 w-48 z-50 rounded-xl py-1 focus:outline-none"
          >
            @for (option of options; track option.value; let idx = $index) {
              <li
                role="option"
                tabindex="-1"
                [id]="'version-option-' + option.value"
                [attr.aria-selected]="versionService.version() === option.value"
                (click)="selectOption(option.value)"
                (keydown.enter)="selectOption(option.value)"
                (keydown.space)="$event.preventDefault(); selectOption(option.value)"
                [class.bg-primary/15]="highlightedIndex() === idx"
                [class.text-base-content]="versionService.version() === option.value"
                [class.text-base-content/80]="versionService.version() !== option.value"
                class="px-4 py-2 text-xs font-bold cursor-pointer hover:bg-base-content/10 transition-colors select-none flex items-center justify-between"
              >
                <span>{{ option.label }}</span>
                @if (versionService.version() === option.value) {
                  <span class="text-[10px] text-primary" aria-hidden="true">✓</span>
                }
              </li>
            }
          </ul>
        }
      </div>
    }
  `,
})
export class VersionDropdownComponent {
  protected readonly versionService = inject(DocsVersionService);
  protected readonly isOpen = signal(false);
  protected readonly highlightedIndex = signal(0);

  private readonly popupDismiss = viewChild(PopupDismissDirective);
  protected readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');

  protected readonly options: { value: AngularVersion; label: string }[] = [
    { value: AngularVersion.v22, label: 'Angular v22' },
    { value: AngularVersion.v21, label: 'Angular v21' },
  ];

  protected readonly triggerAriaLabel = computed(
    () => `Angular ${this.currentVersionDisplay()}, select documentation version`,
  );

  protected currentVersionDisplay() {
    const current = this.versionService.version();
    return current === 'v21' ? 'v21' : 'v22';
  }

  protected toggleDropdown() {
    this.isOpen.update((v) => !v);
    if (this.isOpen()) {
      const currentVal = this.versionService.version();
      const currentIdx = this.options.findIndex((o) => o.value === currentVal);
      this.highlightedIndex.set(currentIdx >= 0 ? currentIdx : 0);
    }
  }

  protected selectOption(value: AngularVersion) {
    this.versionService.setVersion(value);
    this.isOpen.set(false);
    setTimeout(() => {
      this.trigger()?.nativeElement.focus();
    });
  }

  protected onKeydown(event: KeyboardEvent) {
    if (!this.isOpen()) {
      if (event.key === 'ArrowDown' || event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        this.isOpen.set(true);
        const currentVal = this.versionService.version();
        const currentIdx = this.options.findIndex((o) => o.value === currentVal);
        this.highlightedIndex.set(currentIdx >= 0 ? currentIdx : 0);
      }
      return;
    }

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.highlightedIndex.update((i) => (i + 1) % this.options.length);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.highlightedIndex.update((i) => (i - 1 + this.options.length) % this.options.length);
        break;
      case 'Home':
        event.preventDefault();
        this.highlightedIndex.set(0);
        break;
      case 'End':
        event.preventDefault();
        this.highlightedIndex.set(this.options.length - 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        this.selectOption(this.options[this.highlightedIndex()].value);
        break;
      case 'Escape':
      case 'Tab':
        this.popupDismiss()?.handleKeydown(event);
        break;
    }
  }

  protected closeDropdown(): void {
    this.isOpen.set(false);
  }
}
