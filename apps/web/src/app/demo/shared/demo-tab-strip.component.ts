import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';

export interface DemoTabItem<T extends string = string> {
  readonly id: T;
  readonly label: string;
  readonly icon?: string;
}

@Component({
  selector: 'app-demo-tab-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RovingFocusDirective],
  template: `
    <div
      class="flex items-stretch max-w-full rounded-2xl bg-base-200/60 backdrop-blur-md border border-base-content/10 overflow-hidden"
      [class.w-fit]="centered()"
      [class.mx-auto]="centered()"
    >
      @if (hasOverflow()) {
        <button
          type="button"
          class="w-10 shrink-0 flex items-center justify-center border-r border-base-content/10 bg-base-100/70 text-base-content/80 transition-colors hover:bg-base-content/10 hover:text-base-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:opacity-35 disabled:bg-base-200/40 disabled:cursor-not-allowed cursor-pointer"
          data-testid="tab-scroll-left"
          aria-label="Scroll tabs left"
          [disabled]="!canScrollLeft()"
          (click)="scrollTabs('left')"
        >
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.25"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
      }

      <nav
        #tabList
        class="tabs-container flex-1 min-w-0 flex items-center justify-start flex-nowrap sm:flex-wrap gap-1.5 p-1.5 overflow-x-auto no-scrollbar scroll-smooth"
        role="tablist"
        [attr.aria-label]="ariaLabel()"
        appRovingFocus="horizontal"
        (activeIndexChange)="onRovingActiveIndexChange($event)"
        (scroll)="updateScrollState()"
      >
        @for (tab of tabs(); track tab.id) {
          <button
            #tabButton
            type="button"
            role="tab"
            [id]="tabIdPrefix() + tab.id"
            [attr.aria-selected]="activeTab() === tab.id"
            [attr.tabindex]="activeTab() === tab.id ? 0 : -1"
            [attr.aria-controls]="activeTab() === tab.id ? panelIdPrefix() + tab.id : null"
            class="flex items-center font-bold whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer border border-transparent scroll-mx-1.5"
            [class.gap-1.5]="compact()"
            [class.px-3.5]="compact()"
            [class.py-2]="compact()"
            [class.rounded-lg]="compact()"
            [class.text-xs]="compact()"
            [class.gap-2]="!compact()"
            [class.px-4]="!compact()"
            [class.py-2]="!compact()"
            [class.sm:py-2.5]="!compact()"
            [class.rounded-xl]="!compact()"
            [class.text-[13px]]="!compact()"
            [class.bg-primary]="activeTab() === tab.id"
            [class.text-primary-content]="activeTab() === tab.id"
            [class.shadow-md]="activeTab() === tab.id && compact()"
            [class.shadow-lg]="activeTab() === tab.id && !compact()"
            [class.shadow-primary/20]="activeTab() === tab.id"
            [class.text-base-content/65]="activeTab() !== tab.id"
            [class.hover:text-base-content]="activeTab() !== tab.id"
            [class.hover:bg-base-content/5]="activeTab() !== tab.id"
            (click)="selectTab(tab.id)"
          >
            @if (tab.icon) {
              <span
                [class.text-base]="!compact()"
                [class.leading-none]="!compact()"
                aria-hidden="true"
                >{{ tab.icon }}</span
              >
            }
            <span>{{ tab.label }}</span>
          </button>
        }
      </nav>

      @if (hasOverflow()) {
        <button
          type="button"
          class="w-10 shrink-0 flex items-center justify-center border-l border-base-content/10 bg-base-100/70 text-base-content/80 transition-colors hover:bg-base-content/10 hover:text-base-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:opacity-35 disabled:bg-base-200/40 disabled:cursor-not-allowed cursor-pointer"
          data-testid="tab-scroll-right"
          aria-label="Scroll tabs right"
          [disabled]="!canScrollRight()"
          (click)="scrollTabs('right')"
        >
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.25"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      }
    </div>
  `,
})
export class DemoTabStripComponent<T extends string = string> {
  readonly tabs = input.required<readonly DemoTabItem<T>[]>();
  readonly activeTab = input.required<T>();
  readonly ariaLabel = input.required<string>();
  readonly tabIdPrefix = input<string>('tab-');
  readonly panelIdPrefix = input<string>('panel-');
  readonly centered = input<boolean>(false);
  readonly compact = input<boolean>(false);

  readonly tabChange = output<T>();

  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly tabListRef = viewChild<ElementRef<HTMLElement>>('tabList');
  private readonly tabButtons = viewChildren<ElementRef<HTMLButtonElement>>('tabButton');

  protected readonly hasOverflow = signal(false);
  protected readonly canScrollLeft = signal(false);
  protected readonly canScrollRight = signal(false);

  constructor() {
    effect(() => {
      const currentTab = this.activeTab();
      const buttons = this.tabButtons();
      if (!this.isBrowser) return;

      const tabIndex = this.tabs().findIndex((item) => item.id === currentTab);
      const activeButton = buttons[tabIndex]?.nativeElement;
      if (activeButton && typeof activeButton.scrollIntoView === 'function') {
        activeButton.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      this.updateScrollState();
    });

    effect((onCleanup) => {
      const container = this.tabListRef()?.nativeElement;
      this.tabs();
      this.tabButtons();
      if (!this.isBrowser || !container) return;

      this.updateScrollState();

      if (typeof ResizeObserver === 'undefined') return;

      const observer = new ResizeObserver(() => {
        this.updateScrollState();
      });
      observer.observe(container);

      onCleanup(() => {
        observer.disconnect();
      });
    });
  }

  protected selectTab(id: T): void {
    this.tabChange.emit(id);
  }

  protected onRovingActiveIndexChange(index: number): void {
    const tab = this.tabs()[index];
    if (tab) {
      this.tabChange.emit(tab.id);
    }
  }

  protected scrollTabs(direction: 'left' | 'right'): void {
    if (!this.isBrowser) return;
    const container = this.tabListRef()?.nativeElement;
    if (!container) return;

    const step = Math.max(120, Math.round(container.clientWidth * 0.7));
    const delta = direction === 'right' ? step : -step;

    if (typeof container.scrollBy === 'function') {
      container.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
      container.scrollLeft = Math.max(0, Math.min(maxScrollLeft, container.scrollLeft + delta));
    }

    this.scheduleScrollStateUpdate();
  }

  protected updateScrollState(): void {
    if (!this.isBrowser) return;
    const container = this.tabListRef()?.nativeElement;
    if (!container) {
      this.hasOverflow.set(false);
      this.canScrollLeft.set(false);
      this.canScrollRight.set(false);
      return;
    }

    const tolerance = 1;
    const overflowing = container.scrollWidth > container.clientWidth + tolerance;
    this.hasOverflow.set(overflowing);
    this.canScrollLeft.set(overflowing && container.scrollLeft > tolerance);
    this.canScrollRight.set(
      overflowing &&
        container.scrollLeft + container.clientWidth < container.scrollWidth - tolerance,
    );
  }

  private scheduleScrollStateUpdate(): void {
    this.updateScrollState();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => this.updateScrollState());
    }
  }
}
