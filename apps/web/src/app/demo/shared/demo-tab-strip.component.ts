import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  input,
  output,
  viewChild,
  viewChildren,
} from '@angular/core';
import { HorizontalScrollButtonDirective } from '../../shared/directives/horizontal-scroll-button.directive';
import { HorizontalScrollStripDirective } from '../../shared/directives/horizontal-scroll-strip.directive';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';

export interface DemoTabItem<T extends string = string> {
  readonly id: T;
  readonly label: string;
  readonly icon?: string;
}

@Component({
  selector: 'app-demo-tab-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RovingFocusDirective, HorizontalScrollStripDirective, HorizontalScrollButtonDirective],
  template: `
    <div
      class="flex items-stretch max-w-full bg-base-200/60 backdrop-blur-md border border-base-content/10 shadow-xs overflow-hidden"
      [class.rounded-xl]="compact()"
      [class.rounded-2xl]="!compact()"
      [class.w-fit]="centered()"
      [class.mx-auto]="centered()"
    >
      @if (tabScroll.hasOverflow()) {
        <button
          type="button"
          class="w-10 shrink-0 flex items-center justify-center border-r border-base-content/10 bg-base-100/75 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:cursor-not-allowed cursor-pointer"
          data-testid="tab-scroll-left"
          aria-label="Scroll tabs left"
          [appHorizontalScrollButton]="tabScroll"
          direction="left"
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
        appHorizontalScroll
        #tabScroll="appHorizontalScroll"
        class="tabs-container flex-1 min-w-0 flex items-center justify-start flex-nowrap overflow-x-auto no-scrollbar scroll-smooth"
        [class.tab-strip-list--wrap]="!scrollable()"
        [class.gap-1]="compact()"
        [class.p-1]="compact()"
        [class.gap-1.5]="!compact()"
        [class.p-1.5]="!compact()"
        [class.tab-strip-scroll--fade-right]="
          tabScroll.canScrollRight() && !tabScroll.canScrollLeft()
        "
        [class.tab-strip-scroll--fade-left]="
          tabScroll.canScrollLeft() && !tabScroll.canScrollRight()
        "
        [class.tab-strip-scroll--fade-both]="
          tabScroll.canScrollLeft() && tabScroll.canScrollRight()
        "
        role="tablist"
        [attr.aria-label]="ariaLabel()"
        appRovingFocus="horizontal"
        (activeIndexChange)="onRovingActiveIndexChange($event)"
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
            class="flex items-center whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer border border-transparent scroll-mx-1.5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
            [class.gap-1.5]="compact()"
            [class.px-3]="compact()"
            [class.py-2]="compact()"
            [class.sm:py-1.5]="compact()"
            [class.min-h-[44px]]="compact()"
            [class.sm:min-h-[34px]]="compact()"
            [class.rounded-lg]="compact()"
            [class.text-xs]="compact()"
            [class.gap-2]="!compact()"
            [class.px-4]="!compact()"
            [class.py-2]="!compact()"
            [class.sm:py-2.5]="!compact()"
            [class.rounded-xl]="!compact()"
            [class.text-[13px]]="!compact()"
            [class.font-bold]="activeTab() === tab.id"
            [class.font-semibold]="activeTab() !== tab.id"
            [class.bg-primary]="activeTab() === tab.id"
            [class.text-primary-content]="activeTab() === tab.id"
            [class.shadow-sm]="activeTab() === tab.id && compact()"
            [class.shadow-lg]="activeTab() === tab.id && !compact()"
            [class.shadow-primary/20]="activeTab() === tab.id"
            [class.text-base-content/75]="activeTab() !== tab.id"
            [class.hover:text-base-content]="activeTab() !== tab.id"
            [class.hover:bg-base-content/8]="activeTab() !== tab.id"
            (click)="selectTab(tab.id)"
          >
            @if (tab.icon) {
              <span
                class="leading-none"
                [class.text-sm]="compact()"
                [class.text-base]="!compact()"
                aria-hidden="true"
                >{{ tab.icon }}</span
              >
            }
            <span>{{ tab.label }}</span>
          </button>
        }
      </nav>

      @if (tabScroll.hasOverflow()) {
        <button
          type="button"
          class="w-10 shrink-0 flex items-center justify-center border-l border-base-content/10 bg-base-100/75 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:cursor-not-allowed cursor-pointer"
          data-testid="tab-scroll-right"
          aria-label="Scroll tabs right"
          [appHorizontalScrollButton]="tabScroll"
          direction="right"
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
  styles: [
    `
      @media (min-width: 640px) {
        .tab-strip-list--wrap {
          flex-wrap: wrap;
        }
      }

      .tab-strip-scroll--fade-right {
        mask-image: linear-gradient(to right, black calc(100% - 24px), transparent);
      }

      .tab-strip-scroll--fade-left {
        mask-image: linear-gradient(to right, transparent, black 24px);
      }

      .tab-strip-scroll--fade-both {
        mask-image: linear-gradient(
          to right,
          transparent,
          black 24px,
          black calc(100% - 24px),
          transparent
        );
      }

      @media (forced-colors: active) {
        .tab-strip-scroll--fade-right,
        .tab-strip-scroll--fade-left,
        .tab-strip-scroll--fade-both {
          mask-image: none;
        }
      }
    `,
  ],
})
export class DemoTabStripComponent<T extends string = string> {
  readonly tabs = input.required<readonly DemoTabItem<T>[]>();
  readonly activeTab = input.required<T>();
  readonly ariaLabel = input.required<string>();
  readonly tabIdPrefix = input<string>('tab-');
  readonly panelIdPrefix = input<string>('panel-');
  readonly centered = input<boolean>(false);
  readonly compact = input<boolean>(false);
  readonly scrollable = input<boolean>(false);

  readonly tabChange = output<T>();

  private readonly tabScroll = viewChild<HorizontalScrollStripDirective>('tabScroll');
  private readonly tabButtons = viewChildren<ElementRef<HTMLButtonElement>>('tabButton');

  constructor() {
    effect(() => {
      const currentTab = this.activeTab();
      const buttons = this.tabButtons();
      const strip = this.tabScroll();
      if (!strip) return;

      const tabIndex = this.tabs().findIndex((item) => item.id === currentTab);
      const activeButton = buttons[tabIndex]?.nativeElement;
      if (activeButton) {
        strip.scrollElementIntoView(activeButton);
      } else {
        strip.refresh();
      }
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
}
