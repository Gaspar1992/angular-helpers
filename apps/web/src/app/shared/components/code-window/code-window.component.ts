import {
  Component,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
  untracked,
  viewChild,
  viewChildren,
  type ElementRef,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { RovingFocusDirective } from '../../directives/roving-focus.directive';

export interface CodeTab {
  title: string;
  html: string;
  raw?: string;
  npmPackage?: string;
  installCmd?: string;
  docsLink?: string;
  demoLink?: string;
}

@Component({
  selector: 'app-code-window',
  imports: [RouterLink, RovingFocusDirective],
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onEscapeKey($event)',
  },
  template: `
    <div class="code-window-container group" [class.attached-footer]="attachedFooter()">
      <!-- Glossy Top Highlight -->
      <div class="glossy-highlight" aria-hidden="true"></div>

      <!-- Header -->
      <header>
        <!-- Mac Buttons & Tabs -->
        <div class="header-main">
          <div class="mac-buttons" aria-hidden="true">
            <span class="dot close"></span>
            <span class="dot minimize"></span>
            <span class="dot maximize"></span>
          </div>

          <div
            #tabsContainer
            class="code-tabs"
            [class.fade-left]="canScrollLeft()"
            [class.fade-right]="canScrollRight()"
            role="tablist"
            aria-label="Code examples"
            appRovingFocus="horizontal"
            (activeIndexChange)="activeTab.set($event)"
            (scroll)="onTabsScroll()"
          >
            @for (tab of tabs(); track tab.title; let i = $index) {
              <button
                #tabBtn
                type="button"
                role="tab"
                class="tab-btn"
                [id]="uid + '-tab-' + i"
                [class.active]="activeTab() === i"
                [attr.aria-selected]="activeTab() === i"
                [attr.tabindex]="activeTab() === i ? 0 : -1"
                [attr.aria-controls]="uid + '-panel'"
                (click)="activeTab.set(i)"
              >
                {{ tab.title }}
              </button>
            }
          </div>
        </div>

        <!-- Inline Overflow Controls & Copy Button -->
        <div class="header-controls">
          @if (hasOverflow()) {
            <button
              type="button"
              class="scroll-btn"
              data-testid="tabs-scroll-left"
              aria-label="Scroll tabs left"
              [disabled]="!canScrollLeft()"
              (click)="scrollTabs('left')"
            >
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="m15 18-6-6 6-6"></path>
              </svg>
            </button>

            <button
              type="button"
              class="scroll-btn"
              data-testid="tabs-scroll-right"
              aria-label="Scroll tabs right"
              [disabled]="!canScrollRight()"
              (click)="scrollTabs('right')"
            >
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="m9 18 6-6-6-6"></path>
              </svg>
            </button>

            <div #overflowMenuAnchor class="overflow-menu-anchor">
              <button
                #overflowTrigger
                type="button"
                class="overflow-trigger-btn"
                data-testid="tabs-overflow-trigger"
                aria-haspopup="menu"
                [attr.aria-expanded]="overflowMenuOpen()"
                [attr.aria-controls]="uid + '-overflow-menu'"
                [attr.aria-label]="
                  '+' + hiddenCount() + ' more code tabs, show all ' + tabs().length
                "
                (click)="toggleOverflowMenu()"
              >
                <span>+{{ hiddenCount() }}</span>
                <svg
                  aria-hidden="true"
                  class="overflow-chevron"
                  [class.open]="overflowMenuOpen()"
                  xmlns="http://www.w3.org/2000/svg"
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="m6 9 6 6 6-6"></path>
                </svg>
              </button>

              @if (overflowMenuOpen()) {
                <div
                  [id]="uid + '-overflow-menu'"
                  class="overflow-menu"
                  data-testid="tabs-overflow-menu"
                  role="menu"
                  aria-label="All code examples"
                  appRovingFocus="vertical"
                  [manageTabindex]="true"
                >
                  @for (tab of tabs(); track tab.title; let i = $index) {
                    <button
                      #overflowMenuItem
                      type="button"
                      role="menuitem"
                      class="overflow-menu-item"
                      [class.active]="activeTab() === i"
                      [attr.aria-current]="activeTab() === i ? 'true' : null"
                      [attr.tabindex]="activeTab() === i ? 0 : -1"
                      (click)="selectFromOverflowMenu(i)"
                    >
                      <span class="overflow-menu-label">{{ tab.title }}</span>
                      @if (activeTab() === i) {
                        <svg
                          aria-hidden="true"
                          class="overflow-menu-check"
                          xmlns="http://www.w3.org/2000/svg"
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        >
                          <path d="m5 13 4 4L19 7"></path>
                        </svg>
                      }
                    </button>
                  }
                </div>
              }
            </div>
          }

          <!-- Copy Button -->
          <button
            type="button"
            class="copy-btn a11y-target-min"
            (click)="copyCode()"
            [title]="copied() ? 'Copied!' : 'Copy to clipboard'"
            [attr.aria-label]="copied() ? 'Copied! Code copied to clipboard' : 'Copy code'"
          >
            @if (copied()) {
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                class="text-success"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            } @else {
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
              </svg>
            }
          </button>
        </div>
      </header>

      <!-- Content -->
      <div
        class="code-content"
        role="tabpanel"
        [id]="uid + '-panel'"
        [attr.aria-labelledby]="uid + '-tab-' + activeTab()"
      >
        <div class="noise-overlay" aria-hidden="true"></div>
        <pre
          class="no-scrollbar"
          tabindex="0"
          role="region"
          [attr.aria-label]="currentTab().title + ' code snippet'"
        ><code [innerHTML]="currentTab().html"></code></pre>
      </div>

      <!-- Contextual Footer -->
      @if (currentTab().docsLink || currentTab().demoLink) {
        <footer class="code-footer" data-testid="code-window-footer">
          @if (currentTab().npmPackage; as pkg) {
            <span class="code-footer-pkg">{{ pkg }}</span>
          }
          <div class="code-footer-links">
            @if (currentTab().docsLink; as docsLink) {
              <a [routerLink]="docsLink" class="code-footer-link">View Docs</a>
            }
            @if (currentTab().demoLink; as demoLink) {
              <a [routerLink]="demoLink" class="code-footer-link code-footer-demo">
                <span>Try Live Demo</span>
                <span aria-hidden="true">→</span>
              </a>
            }
          </div>
        </footer>
      }
    </div>
  `,
  styles: [
    `
      .code-window-container {
        container-type: inline-size;
        background-color: var(--ah-bg-surface);
        border: 1px solid var(--ah-border);
        border-radius: var(--radius-xl);
        overflow: visible;
        display: flex;
        flex-direction: column;
        block-size: 100%;
        position: relative;
        box-shadow: 0 20px 50px light-dark(rgba(0, 0, 0, 0.1), rgba(0, 0, 0, 0.4));
        transition: transform var(--ah-t-fast);

        &:hover {
          box-shadow: 0 30px 60px light-dark(rgba(0, 0, 0, 0.15), rgba(0, 0, 0, 0.6));
        }

        &.attached-footer {
          border: none;
          border-radius: 0;
          box-shadow: none;

          &:hover {
            box-shadow: none;
          }

          header {
            min-block-size: 2.5rem;
            border-radius: 0;
          }

          .code-content,
          .code-footer {
            border-radius: 0;
          }

          .code-content pre {
            padding: 1rem 1.25rem;
            max-block-size: 18rem;
            overflow: auto;
          }

          .code-content code {
            font-size: 0.78125rem;
            line-height: 1.5;
          }
        }
      }

      .glossy-highlight {
        position: absolute;
        inset-block-start: 0;
        inset-inline: 0;
        block-size: 1px;
        border-start-start-radius: inherit;
        border-start-end-radius: inherit;
        pointer-events: none;
        background: linear-gradient(
          to right,
          transparent,
          color-mix(in oklab, white, transparent 80%),
          transparent
        );
        z-index: 20;
      }

      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--spacing-2);
        padding-inline: var(--spacing-3);
        background: color-mix(in oklab, var(--ah-bg-surface), black 2%);
        border-block-end: 1px solid var(--ah-border-subtle);
        border-radius: calc(var(--radius-xl) - 1px) calc(var(--radius-xl) - 1px) 0 0;
        user-select: none;
        position: relative;
        z-index: 15;
        min-block-size: var(--spacing-12);
      }

      .header-main {
        display: flex;
        align-items: center;
        gap: var(--spacing-3);
        min-inline-size: 0;
        flex: 1;
      }

      .mac-buttons {
        display: flex;
        gap: var(--spacing-1-5);
        flex-shrink: 0;
      }

      .dot {
        inline-size: 10px;
        block-size: 10px;
        border-radius: var(--radius-full);
        background-color: var(--ah-border);
        transition: background-color var(--ah-t-fast);

        &.close:hover {
          background-color: var(--ah-error);
        }
        &.minimize:hover {
          background-color: var(--ah-warning);
        }
        &.maximize:hover {
          background-color: var(--ah-success);
        }
      }

      .code-tabs {
        display: flex;
        flex-wrap: nowrap;
        gap: var(--spacing-1);
        overflow-x: auto;
        scrollbar-width: none;
        min-inline-size: 0;
        flex: 1;

        &::-webkit-scrollbar {
          display: none;
        }

        &.fade-right:not(.fade-left) {
          --tab-fade-mask: linear-gradient(to right, black calc(100% - 1.5rem), transparent);
        }

        &.fade-left:not(.fade-right) {
          --tab-fade-mask: linear-gradient(to right, transparent, black 1.5rem);
        }

        &.fade-left.fade-right {
          --tab-fade-mask: linear-gradient(
            to right,
            transparent,
            black 1.5rem,
            black calc(100% - 1.5rem),
            transparent
          );
        }

        &.fade-left,
        &.fade-right {
          -webkit-mask-image: var(--tab-fade-mask);
          mask-image: var(--tab-fade-mask);
        }
      }

      .tab-btn {
        padding: var(--spacing-2) var(--spacing-3);
        font: 11px var(--font-mono);
        color: var(--ah-text-secondary);
        background: transparent;
        border: none;
        border-block-end: 2px solid transparent;
        cursor: pointer;
        transition: all var(--ah-t-fast);
        white-space: nowrap;
        flex-shrink: 0;

        &:hover {
          color: var(--ah-text-main);
          background-color: var(--ah-border-subtle);
        }

        &.active {
          color: var(--ah-text-main);
          border-block-end-color: var(--ah-primary);
        }
      }

      .header-controls {
        display: flex;
        align-items: center;
        gap: var(--spacing-1);
        flex-shrink: 0;
      }

      .scroll-btn,
      .copy-btn,
      .overflow-trigger-btn {
        min-inline-size: 28px;
        min-block-size: 28px;
        border-radius: var(--radius-md);
        cursor: pointer;
        transition: all var(--ah-t-fast);
        display: inline-flex;
        align-items: center;
        justify-content: center;

        &:focus-visible {
          outline: var(--ah-focus-ring-width) solid var(--ah-focus-ring-color);
          outline-offset: var(--ah-focus-ring-offset);
        }
      }

      .scroll-btn,
      .copy-btn {
        border: 1px solid transparent;
        background: transparent;

        &:hover:not(:disabled) {
          color: var(--ah-text-main);
          background-color: var(--ah-border-subtle);
          border-color: var(--ah-border);
        }
      }

      .scroll-btn {
        color: var(--ah-text-secondary);
        padding: 0;

        &:disabled {
          color: var(--ah-text-muted);
          opacity: 0.35;
          cursor: not-allowed;
        }
      }

      .copy-btn {
        color: var(--ah-text-muted);
        padding: var(--spacing-1-5);

        &:active {
          transform: scale(0.95);
        }
      }

      .overflow-menu-anchor {
        position: relative;
        display: inline-flex;
        align-items: center;
      }

      .overflow-trigger-btn {
        gap: 0.25rem;
        padding: 0 0.5rem;
        border: 1px solid var(--ah-border);
        background-color: var(--ah-border-subtle);
        color: var(--ah-text-main);
        font: 500 11px/1 var(--font-mono);

        &:hover {
          background-color: color-mix(in oklab, var(--ah-border) 80%, transparent);
          border-color: var(--ah-border-hover);
        }
      }

      .overflow-chevron {
        color: var(--ah-text-secondary);
        transition: transform var(--ah-t-fast);

        &.open {
          transform: rotate(180deg);
        }
      }

      .overflow-menu {
        position: absolute;
        inset-inline-end: 0;
        inset-block-start: calc(100% + var(--spacing-2));
        min-inline-size: 11.5rem;
        max-inline-size: min(16rem, calc(100vw - 2rem));
        max-block-size: 18rem;
        overflow-y: auto;
        padding-block: var(--spacing-1-5);
        border-radius: var(--radius-lg);
        background-color: var(--ah-bg-elevated);
        border: 1px solid var(--ah-border);
        box-shadow: var(--ah-shadow-elevated);
        z-index: 30;
        display: flex;
        flex-direction: column;
      }

      .overflow-menu-item {
        inline-size: 100%;
        min-block-size: 32px;
        padding: var(--spacing-1-5) var(--spacing-3);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--spacing-2);
        background: transparent;
        border: none;
        color: var(--ah-text-secondary);
        font: 12px var(--font-mono);
        text-align: start;
        cursor: pointer;
        transition:
          background-color var(--ah-t-fast),
          color var(--ah-t-fast);

        &:hover,
        &:focus-visible {
          background-color: var(--ah-border-subtle);
          color: var(--ah-text-main);
        }

        &:focus-visible {
          outline: var(--ah-focus-ring-width) solid var(--ah-focus-ring-color);
          outline-offset: -2px;
        }

        &.active {
          color: var(--ah-text-main);
          font-weight: 600;
        }
      }

      .overflow-menu-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .overflow-menu-check {
        color: var(--ah-primary);
        flex-shrink: 0;
      }

      .code-content {
        position: relative;
        flex: 1;
        background-color: var(--ah-bg-main);
        overflow: hidden;

        &:last-child {
          border-end-start-radius: calc(var(--radius-xl) - 1px);
          border-end-end-radius: calc(var(--radius-xl) - 1px);
        }

        pre {
          margin: 0;
          padding: 1.125rem 1.25rem;
          overflow: auto;
          max-block-size: 26rem;
          block-size: 100%;
        }

        code {
          font-family: var(--font-mono);
          font-size: 0.8125rem;
          line-height: 1.55;
          color: var(--ah-text-main);
        }
      }

      .noise-overlay {
        position: absolute;
        inset: 0;
        opacity: 0.02;
        mix-blend-mode: overlay;
        pointer-events: none;
        background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
      }

      .code-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--spacing-3);
        padding: 0.625rem var(--spacing-4);
        background-color: color-mix(in oklab, var(--ah-bg-surface), black 4%);
        border-block-start: 1px solid var(--ah-border-subtle);
        border-end-start-radius: calc(var(--radius-xl) - 1px);
        border-end-end-radius: calc(var(--radius-xl) - 1px);
        font-size: var(--ah-fs-xs);
      }

      .code-footer-pkg {
        font-family: var(--font-mono);
        color: var(--ah-text-muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-inline-size: 0;
      }

      .code-footer-links {
        display: flex;
        align-items: center;
        gap: var(--spacing-4);
        margin-inline-start: auto;
        flex-shrink: 0;
      }

      .code-footer-link {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        min-block-size: 28px;
        color: var(--ah-text-secondary);
        text-decoration: none;
        font-weight: 500;
        border-radius: var(--radius-sm);
        transition: color var(--ah-t-fast);

        &:hover {
          color: var(--ah-text-main);
        }
      }

      .code-footer-demo {
        color: var(--ah-primary);
        font-weight: 600;

        &:hover {
          color: color-mix(in oklab, var(--ah-primary) 80%, white);
        }
      }

      @container (inline-size < 400px) {
        header {
          padding-inline: var(--spacing-2);
        }

        .header-main {
          gap: var(--spacing-2);
        }

        .mac-buttons {
          display: none;
        }
      }
    `,
  ],
})
export class CodeWindowComponent {
  private static nextId = 0;
  protected readonly uid = `code-window-${++CodeWindowComponent.nextId}`;

  readonly tabs = input.required<readonly CodeTab[]>();
  readonly attachedFooter = input(false);

  readonly activeTab = model(0);
  protected readonly currentTab = computed(() => this.tabs()[this.activeTab()]);
  private readonly tabsContainer = viewChild<ElementRef<HTMLDivElement>>('tabsContainer');
  private readonly tabButtons = viewChildren<ElementRef<HTMLButtonElement>>('tabBtn');
  private readonly overflowMenuAnchor = viewChild<ElementRef<HTMLDivElement>>('overflowMenuAnchor');
  private readonly overflowTrigger = viewChild<ElementRef<HTMLButtonElement>>('overflowTrigger');
  private readonly overflowMenuItems =
    viewChildren<ElementRef<HTMLButtonElement>>('overflowMenuItem');
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private lastActiveTab: number | null = null;

  protected readonly hasOverflow = signal(false);
  protected readonly canScrollLeft = signal(false);
  protected readonly canScrollRight = signal(false);
  protected readonly hiddenCount = signal(0);
  protected readonly overflowMenuOpen = signal(false);

  copied = signal(false);
  private readonly clipboard = injectClipboard();
  private readonly liveAnnouncer = inject(LiveAnnouncerService);

  constructor() {
    effect(() => {
      const idx = this.activeTab();
      const buttons = this.tabButtons();
      if (!this.isBrowser) return;
      if (this.lastActiveTab !== null && this.lastActiveTab !== idx) {
        const el = buttons[idx]?.nativeElement;
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }
      this.lastActiveTab = idx;
      this.scheduleOverflowMeasure();
    });

    effect((onCleanup) => {
      const container = this.tabsContainer()?.nativeElement;
      // Re-measure when the list of tabs changes.
      this.tabs();
      this.tabButtons();
      if (!this.isBrowser || !container) return;

      this.updateOverflowState();

      if (typeof ResizeObserver === 'undefined') return;

      const observer = new ResizeObserver(() => {
        this.updateOverflowState();
      });
      observer.observe(container);

      onCleanup(() => {
        observer.disconnect();
      });
    });

    effect(() => {
      const isOpen = this.overflowMenuOpen();
      const items = this.overflowMenuItems();
      if (!this.isBrowser || !isOpen || items.length === 0) return;

      const activeIdx = untracked(() => this.activeTab());
      const target = items[activeIdx]?.nativeElement ?? items[0]?.nativeElement;
      target?.focus();
    });
  }

  protected onTabsScroll(): void {
    this.updateOverflowState();
  }

  protected scrollTabs(direction: 'left' | 'right'): void {
    if (!this.isBrowser) return;
    const container = this.tabsContainer()?.nativeElement;
    if (!container) return;

    const step = Math.max(120, Math.round(container.clientWidth * 0.7));
    const delta = direction === 'right' ? step : -step;

    if (typeof container.scrollBy === 'function') {
      container.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
      container.scrollLeft = Math.max(0, Math.min(maxScrollLeft, container.scrollLeft + delta));
    }

    this.scheduleOverflowMeasure();
  }

  protected toggleOverflowMenu(): void {
    this.overflowMenuOpen.update((open) => !open);
  }

  protected closeOverflowMenu(restoreFocus = false): void {
    if (!this.overflowMenuOpen()) return;
    this.overflowMenuOpen.set(false);
    if (restoreFocus && this.isBrowser) {
      this.overflowTrigger()?.nativeElement.focus();
    }
  }

  protected selectFromOverflowMenu(index: number): void {
    this.activeTab.set(index);
    this.overflowMenuOpen.set(false);

    if (this.isBrowser) {
      const btn = this.tabButtons()[index]?.nativeElement;
      if (btn) {
        if (typeof btn.scrollIntoView === 'function') {
          btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        btn.focus();
      }
      this.scheduleOverflowMeasure();
    }
  }

  protected onDocumentClick(event: Event): void {
    if (!this.overflowMenuOpen()) return;
    const anchor = this.overflowMenuAnchor()?.nativeElement;
    const target = event.target;
    if (anchor && target instanceof Node && anchor.contains(target)) {
      return;
    }
    this.overflowMenuOpen.set(false);
  }

  protected onEscapeKey(event: Event): void {
    if (!this.overflowMenuOpen()) return;
    event.preventDefault();
    this.closeOverflowMenu(true);
  }

  updateOverflowState(): void {
    if (!this.isBrowser) return;
    const container = this.tabsContainer()?.nativeElement;
    if (!container) return;

    const scrollWidth = container.scrollWidth;
    const clientWidth = container.clientWidth;
    const scrollLeft = container.scrollLeft;

    const overflowing = scrollWidth > clientWidth + 1;
    const left = overflowing && scrollLeft > 1;
    const right = overflowing && scrollLeft + clientWidth < scrollWidth - 1;

    this.hasOverflow.set(overflowing);
    this.canScrollLeft.set(left);
    this.canScrollRight.set(right);

    if (!overflowing) {
      this.hiddenCount.set(0);
      if (this.overflowMenuOpen()) {
        this.overflowMenuOpen.set(false);
      }
      return;
    }

    this.hiddenCount.set(this.computeHiddenTabCount(container));
  }

  private computeHiddenTabCount(container: HTMLDivElement): number {
    const buttons = this.tabButtons();
    const total = buttons.length;
    if (total <= 1) return 0;

    const containerRect = container.getBoundingClientRect();
    if (containerRect.width > 0) {
      let measuredAny = false;
      let clipped = 0;

      for (const ref of buttons) {
        const rect = ref.nativeElement.getBoundingClientRect();
        if (rect.width > 0) {
          measuredAny = true;
          if (rect.left < containerRect.left - 2 || rect.right > containerRect.right + 2) {
            clipped++;
          }
        }
      }

      if (measuredAny) {
        return Math.max(1, clipped);
      }
    }

    // Fallback when layout geometry is mocked without bounding rects (e.g. jsdom).
    const hiddenRatio = Math.max(0, 1 - container.clientWidth / container.scrollWidth);
    return Math.max(1, Math.min(total - 1, Math.round(total * hiddenRatio)));
  }

  private scheduleOverflowMeasure(): void {
    if (!this.isBrowser) return;
    this.updateOverflowState();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => this.updateOverflowState());
    }
  }

  async copyCode(): Promise<void> {
    const active = this.tabs()[this.activeTab()];
    const rawCode = active?.raw;
    if (!rawCode) return;

    const ok = await this.clipboard.writeText(rawCode);
    if (ok) {
      this.copied.set(true);
      this.liveAnnouncer.announce(`${active.title} code copied to clipboard`);
      setTimeout(() => this.copied.set(false), 2000);
    }
  }
}
