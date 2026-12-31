import { isPlatformServer } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { injectClipboard } from '@angular-helpers/browser-web-apis/clipboard';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import {
  CodeHighlighterService,
  createCodeHighlightKey,
  escapeCodeHtml,
} from './code-highlighter.service';
import {
  formatCodeLines,
  parseHighlightLines,
  type HighlightLinesInput,
} from './code-line-formatter';

const LANGUAGE_ALIASES: Record<string, string> = {
  ts: 'typescript',
  js: 'javascript',
  html: 'xml',
};

@Component({
  selector: 'app-code-block',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective],
  template: `
    <div class="code-block-wrapper">
      <header class="code-header">
        <div class="flex items-center gap-3 min-w-0">
          <div class="hidden sm:flex items-center gap-1.5" aria-hidden="true">
            <span class="w-2.5 h-2.5 rounded-full bg-error/70"></span>
            <span class="w-2.5 h-2.5 rounded-full bg-warning/70"></span>
            <span class="w-2.5 h-2.5 rounded-full bg-success/70"></span>
          </div>
          <span class="lang-badge">{{ displayLanguage() }}</span>
          @if (filename()) {
            <span
              class="filename-badge text-[0.7rem] font-semibold text-base-content/60 font-mono tracking-wide bg-base-content/5 px-2.5 py-0.5 rounded-md border border-border-subtle truncate"
              >{{ filename() }}</span
            >
          }
        </div>
        <div class="code-actions">
          @if (showStackBlitz()) {
            <button
              type="button"
              class="stackblitz-btn"
              (click)="stackBlitzClick.emit()"
              [attr.aria-label]="resolvedStackBlitzAriaLabel()"
            >
              <svg
                class="h-3 w-3 shrink-0"
                fill="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
              </svg>
              <span>Open in StackBlitz</span>
            </button>
          } @else if (stackBlitzBadge(); as badgeText) {
            <span
              class="badge badge-sm badge-warning font-mono shrink-0"
              data-testid="stackblitz-unpublished-badge"
            >
              {{ badgeText }}
            </span>
          }
          <button
            type="button"
            class="copy-btn"
            [class.copied]="copied()"
            [class.copy-failed]="copyFailed()"
            (click)="copy()"
            [attr.aria-label]="
              copied()
                ? 'Copied! ' + displayLanguage() + ' code'
                : copyFailed()
                  ? 'Copy failed for ' + displayLanguage() + ' code'
                  : 'Copy ' + displayLanguage() + ' code'
            "
          >
            {{ copied() ? 'Copied!' : copyFailed() ? 'Copy failed' : 'Copy' }}
          </button>
        </div>
      </header>
      <pre [appScrollableRegion]="(filename() || displayLanguage()) + ' code example'"><code
        class="hljs language-{{ normalizedLanguage() }}"
        [class.has-line-formatting]="hasLineFormatting()"
        [innerHTML]="highlightedCode()"
      ></code></pre>
    </div>
  `,
  styles: [
    `
      @reference "../../../../styles.css";

      .code-block-wrapper {
        background: var(--ah-surface-glass);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border-radius: 1rem;
        overflow: hidden;
        margin-block: var(--spacing-4);
        border: 1px solid var(--ah-border-subtle);
        box-shadow: var(--ah-shadow-card);

        .code-header {
          @apply flex flex-wrap justify-between items-center gap-3 px-4 py-2.5 border-b border-border-subtle;
          background: color-mix(in oklab, var(--ah-bg-main) 50%, transparent);

          .lang-badge {
            @apply text-[0.65rem] font-bold text-primary uppercase tracking-wider bg-primary/10 px-2.5 py-0.5 rounded-full border border-primary/25 font-mono shrink-0;
          }

          .code-actions {
            @apply flex items-center gap-2 shrink-0;
          }

          .stackblitz-btn {
            @apply inline-flex items-center gap-1.5 text-[0.7rem] font-semibold px-3 py-1 bg-primary/10 border border-primary/40 rounded-full text-primary cursor-pointer tracking-wide transition-all duration-150 shrink-0;

            &:hover {
              @apply bg-primary/20 border-primary/60;
            }

            &:focus-visible {
              @apply outline-2 outline-primary outline-offset-2;
            }
          }

          .copy-btn {
            @apply text-[0.7rem] font-bold px-3.5 py-1 bg-base-content/5 border border-border-subtle rounded-full text-base-content/70 cursor-pointer uppercase tracking-wider transition-all duration-150 shrink-0;

            &:hover {
              @apply bg-base-content/10 text-base-content border-base-content/35;
            }

            &.copied {
              @apply bg-success/15 text-success border-success/35;
            }

            &.copy-failed {
              @apply bg-error/15 text-error border-error/35;
            }

            &:focus-visible {
              @apply outline-2 outline-primary outline-offset-2;
            }
          }
        }

        pre {
          margin: 0;
          padding: 0;
          overflow-x: auto;
          background: transparent;
        }

        code.hljs {
          border: none;
          border-radius: 0;
          overflow-x: visible;
          min-width: max-content;
          background: transparent;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: var(--ah-fs-sm);
          line-height: 1.7;
          padding: var(--spacing-4) var(--spacing-6);
          white-space: pre-wrap;
          word-break: break-word;

          @container (width > 600px) {
            font-size: var(--ah-fs-base);
            white-space: pre;
            word-break: normal;
          }

          &.has-line-formatting {
            display: block;
            padding-inline: 0;
          }
        }
      }

      :host ::ng-deep .code-line {
        display: flex;
        align-items: baseline;
        padding-inline: var(--spacing-6);
        min-width: 100%;
      }

      :host ::ng-deep .code-line-number {
        display: inline-block;
        width: 2.5rem;
        flex-shrink: 0;
        text-align: right;
        padding-inline-end: var(--spacing-4);
        color: var(--ah-text-muted);
        opacity: 0.65;
        user-select: none;
        -webkit-user-select: none;
        font-variant-numeric: tabular-nums;
      }

      :host ::ng-deep .code-line-content {
        flex: 1;
        min-width: 0;
        min-height: 1.7em;
      }

      :host ::ng-deep .code-line-highlighted {
        background: color-mix(in oklab, var(--ah-primary) 12%, transparent);
        box-shadow: inset 3px 0 0 var(--ah-primary);
      }

      :host ::ng-deep .code-line-highlighted .code-line-number {
        color: var(--ah-primary);
        opacity: 1;
        font-weight: 600;
      }
    `,
  ],
})
export class CodeBlockComponent {
  readonly code = input.required<string>();
  readonly language = input<string>('typescript');
  readonly filename = input<string | undefined>(undefined);
  readonly showStackBlitz = input<boolean>(false);
  readonly stackBlitzBadge = input<string | undefined>(undefined);
  readonly stackBlitzLabel = input<string | undefined>(undefined);
  readonly showLineNumbers = input<boolean>(false);
  readonly highlightLines = input<HighlightLinesInput>(undefined);
  readonly stackBlitzClick = output<void>();

  protected readonly hasLineFormatting = computed(
    () => this.showLineNumbers() || parseHighlightLines(this.highlightLines()).size > 0,
  );

  protected readonly resolvedStackBlitzAriaLabel = computed(() => {
    const customLabel = this.stackBlitzLabel()?.trim();
    if (customLabel) {
      return customLabel;
    }
    const target = this.filename() || this.displayLanguage();
    return `Open ${target} in StackBlitz`;
  });

  protected normalizedLanguage = computed(() => {
    const lang = this.language();
    return LANGUAGE_ALIASES[lang] ?? lang;
  });

  protected displayLanguage = computed(() => {
    const lang = this.language();
    if (lang === 'ts') return 'TypeScript';
    if (lang === 'js') return 'JavaScript';
    return lang.charAt(0).toUpperCase() + lang.slice(1);
  });

  private readonly clipboard = injectClipboard({ legacy: true, copiedDuring: 2000 });
  private readonly destroyRef = inject(DestroyRef);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly highlighter = inject(CodeHighlighterService);
  private readonly platformId = inject(PLATFORM_ID);
  protected readonly copyFailed = signal(false);
  protected readonly copied = computed(() => this.clipboard.copied() && !this.copyFailed());
  private readonly asyncHighlight = signal<{ key: string; html: string } | null>(null);
  private failureResetTimer: ReturnType<typeof setTimeout> | null = null;
  private isDestroyed = false;

  private readonly highlightRequest = computed(() => {
    const raw = this.code();
    const lang = this.normalizedLanguage();
    const key = createCodeHighlightKey(lang, raw);
    const syncHtml = this.highlighter.getHighlightedSync(raw, lang);
    return { raw, lang, key, syncHtml };
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.isDestroyed = true;
      this.clearFailureResetTimer();
    });

    effect((onCleanup) => {
      const { raw, lang, key, syncHtml } = this.highlightRequest();
      if (syncHtml !== null || isPlatformServer(this.platformId)) {
        return;
      }

      let cancelled = false;
      onCleanup(() => {
        cancelled = true;
      });

      void this.highlighter
        .highlightAsync(raw, lang)
        .then((html) => {
          if (!cancelled && !this.isDestroyed) {
            this.asyncHighlight.set({ key, html });
          }
        })
        .catch(() => {
          // Keep escaped plain code visible if the lazy highlighter chunk fails to load.
        });
    });
  }

  protected readonly highlightedCode = computed(() => {
    const { raw, key, syncHtml } = this.highlightRequest();
    const formatOptions = {
      showLineNumbers: this.showLineNumbers(),
      highlightLines: this.highlightLines(),
    };
    if (syncHtml !== null) {
      return this.sanitizer.bypassSecurityTrustHtml(formatCodeLines(syncHtml, formatOptions));
    }

    const asyncResult = this.asyncHighlight();
    if (asyncResult !== null && asyncResult.key === key) {
      return this.sanitizer.bypassSecurityTrustHtml(
        formatCodeLines(asyncResult.html, formatOptions),
      );
    }

    return this.sanitizer.bypassSecurityTrustHtml(
      formatCodeLines(escapeCodeHtml(raw), formatOptions),
    );
  });

  protected async copy(): Promise<void> {
    if (!this.clipboard.isSupported()) {
      return;
    }
    const success = await this.clipboard.writeText(this.code());
    if (this.isDestroyed) {
      return;
    }
    if (success) {
      this.clearFailureResetTimer();
      this.copyFailed.set(false);
      this.liveAnnouncer.announce(`${this.displayLanguage()} code copied to clipboard`);
      return;
    }
    this.showCopyFailure();
    this.liveAnnouncer.announce(`Failed to copy ${this.displayLanguage()} code to clipboard`);
  }

  private showCopyFailure(): void {
    this.clearFailureResetTimer();
    this.copyFailed.set(true);
    this.failureResetTimer = setTimeout(() => {
      this.copyFailed.set(false);
      this.failureResetTimer = null;
    }, 2000);
  }

  private clearFailureResetTimer(): void {
    if (this.failureResetTimer !== null) {
      clearTimeout(this.failureResetTimer);
      this.failureResetTimer = null;
    }
  }
}
