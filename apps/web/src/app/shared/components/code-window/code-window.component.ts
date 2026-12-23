import {
  Component,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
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
            class="code-tabs"
            role="tablist"
            aria-label="Code examples"
            appRovingFocus="horizontal"
            (activeIndexChange)="activeTab.set($event)"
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
        overflow: hidden;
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
          }

          .code-content {
            pre {
              padding: 1rem 1.25rem;
              max-block-size: 18rem;
              overflow: auto;
            }

            code {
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
          padding-inline: var(--spacing-4);
          background-color: color-mix(in oklab, var(--ah-bg-surface), black 2%);
          border-block-end: 1px solid var(--ah-border-subtle);
          user-select: none;
          z-index: 10;
          min-block-size: var(--spacing-12);

          .header-main {
            display: flex;
            align-items: center;
            gap: var(--spacing-4);
            min-inline-size: 0;
            flex: 1;

            .mac-buttons {
              display: flex;
              gap: var(--spacing-1-5);
              flex-shrink: 0;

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
            }

            .code-tabs {
              display: flex;
              flex-wrap: nowrap;
              gap: var(--spacing-1);
              overflow-x: auto;
              scrollbar-width: none;
              min-inline-size: 0;
              flex: 1;
              padding-inline-end: 1.5rem;
              -webkit-mask-image: linear-gradient(
                to right,
                black calc(100% - 1.5rem),
                transparent 100%
              );
              mask-image: linear-gradient(to right, black calc(100% - 1.5rem), transparent 100%);

              &::-webkit-scrollbar {
                display: none;
              }

              .tab-btn {
                padding-inline: var(--spacing-3);
                padding-block: var(--spacing-2);
                font-family: var(--font-mono);
                font-size: 11px;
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
            }
          }

          .copy-btn {
            color: var(--ah-text-muted);
            padding: var(--spacing-1-5);
            min-inline-size: 24px;
            min-block-size: 24px;
            border-radius: var(--radius-md);
            border: 1px solid transparent;
            background: transparent;
            cursor: pointer;
            transition: all var(--ah-t-fast);
            display: flex;
            align-items: center;
            justify-content: center;

            &:hover {
              color: var(--ah-text-main);
              background-color: var(--ah-border-subtle);
              border-color: var(--ah-border);
            }

            &:active {
              transform: scale(0.95);
            }
          }
        }

        .code-content {
          position: relative;
          flex: 1;
          background-color: var(--ah-bg-main);

          .noise-overlay {
            position: absolute;
            inset: 0;
            opacity: 0.02;
            mix-blend-mode: overlay;
            pointer-events: none;
            background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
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

        .code-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: var(--spacing-3);
          padding: 0.625rem var(--spacing-4);
          background-color: color-mix(in oklab, var(--ah-bg-surface), black 4%);
          border-block-start: 1px solid var(--ah-border-subtle);
          font-size: var(--ah-fs-xs);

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
        }

        /* Container Query for small widths */
        @container (inline-size < 400px) {
          header .header-main {
            gap: var(--spacing-2);
            .mac-buttons {
              display: none;
            }
          }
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
  private readonly tabButtons = viewChildren<ElementRef<HTMLButtonElement>>('tabBtn');
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  copied = signal(false);
  private readonly clipboard = injectClipboard();
  private readonly liveAnnouncer = inject(LiveAnnouncerService);

  constructor() {
    effect(() => {
      const idx = this.activeTab();
      const buttons = this.tabButtons();
      if (!this.isBrowser) return;
      const el = buttons[idx]?.nativeElement;
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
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
