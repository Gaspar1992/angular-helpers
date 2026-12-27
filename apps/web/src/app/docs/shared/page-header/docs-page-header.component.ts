import { Component, input, inject, computed } from '@angular/core';
import { Router } from '@angular/router';
import { ShareActionsComponent } from '../../../shared/components/share-actions/share-actions.component';
import { DocsHistoryService } from '../../services/docs-history.service';

@Component({
  selector: 'app-docs-page-header',
  imports: [ShareActionsComponent],
  template: `
    <header class="docs-page-header">
      <div class="header-top">
        <div class="header-title-group min-w-0 w-full">
          <h1 [class]="'docs-page-title' + (titleMono() ? ' title-mono' : '')">
            {{ title() }}
          </h1>

          @if (badge()) {
            @if (badgeHref(); as href) {
              <a
                [href]="href"
                target="_blank"
                rel="noopener noreferrer"
                [attr.aria-label]="badgeAriaLabel() ?? badge() + ' (opens in a new tab)'"
                class="badge badge-primary font-mono no-underline min-h-6 hover:brightness-110 transition-all focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                <span>{{ badge() }}</span>
                <span aria-hidden="true">↗</span>
              </a>
            } @else {
              <span class="badge badge-primary font-mono select-none">
                {{ badge() }}
              </span>
            }
          }
        </div>
      </div>

      <p class="docs-page-lead" [innerHTML]="formattedLead()"></p>

      <div class="header-meta-bar flex flex-wrap items-center justify-between gap-3 mt-5">
        @if (scopeLabel() || requiresSecureContext()) {
          <div class="header-meta flex flex-wrap items-center gap-2.5">
            @if (scopeLabel(); as label) {
              <span
                class="badge badge-primary scope-badge select-none"
                [class.font-mono]="scope() === 'root'"
              >
                {{ label }}
              </span>
            }
            @if (requiresSecureContext()) {
              <span class="badge badge-warning font-mono select-none">🔒 Requires HTTPS</span>
            }
          </div>
        }

        <div class="header-actions sm:ms-auto">
          @if (showShareActions()) {
            <app-share-actions
              [title]="title()"
              [url]="shareUrl() ?? ''"
              subject="documentation page"
              [compact]="true"
              utmCampaign="docs-share"
            />
          }

          <button
            type="button"
            class="btn btn-ghost btn-circle bookmark-btn"
            (click)="toggleBookmark()"
            [attr.aria-label]="isBookmarked() ? 'Remove from bookmarks' : 'Add to bookmarks'"
            id="bookmark-toggle"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              [class.filled]="isBookmarked()"
              class="star-icon"
            >
              <path
                d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"
              />
            </svg>
          </button>
        </div>
      </div>
    </header>
  `,
  styles: [
    `
      @reference "../../../../styles.css";

      .docs-page-header {
        margin-block-end: var(--spacing-8);
        padding-block-end: var(--spacing-6);
        border-bottom: 1px solid var(--ah-border-subtle);

        .header-top {
          width: 100%;
        }

        .header-title-group {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: var(--spacing-3);
        }

        .docs-page-title {
          margin-block-end: 0;
          min-width: 0;
          max-width: 100%;
          overflow-wrap: break-word;
          line-height: 1.15;
          font-weight: 800;
          letter-spacing: -0.025em;
          font-size: var(--ah-fs-h1);
          background: linear-gradient(
            to right,
            var(--ah-text-main),
            var(--ah-primary),
            var(--ah-accent)
          );
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
          -webkit-text-fill-color: transparent;

          @media (min-width: 1024px) {
            overflow-wrap: normal;
          }

          @media (forced-colors: active) {
            background: none;
            color: CanvasText;
            -webkit-text-fill-color: CanvasText;
          }
        }

        .header-actions {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: var(--spacing-2);
          flex-shrink: 0;
        }

        .scope-badge {
          text-transform: none;
          letter-spacing: 0.02em;
        }

        .bookmark-btn {
          color: var(--ah-warning);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 36px;
          height: 36px;
          border-radius: 9999px;
          background: transparent;
          border: none;
          transition: background-color 0.2s;

          &:hover {
            background-color: color-mix(in oklab, var(--ah-text-main) 6%, transparent);
          }
        }

        .star-icon {
          width: var(--spacing-5);
          height: var(--spacing-5);
          fill: none;
          stroke: currentColor;
          stroke-width: 2;
          transition:
            fill 0.2s,
            transform 0.2s;

          &.filled {
            fill: currentColor;
          }
        }

        .docs-page-lead {
          margin-block-start: var(--spacing-4);
          color: var(--ah-text-secondary);
          font-size: var(--ah-fs-lg);
          max-inline-size: 65ch;
          line-height: 1.6;
          text-wrap: pretty;
        }
      }
    `,
  ],
})
export class DocsPageHeaderComponent {
  readonly title = input.required<string>();
  readonly badge = input<string>();
  readonly badgeVariant = input<'npm' | 'import'>('npm');
  readonly badgeHref = input<string>();
  readonly badgeAriaLabel = input<string>();
  readonly lead = input.required<string>();
  readonly scope = input<string>();
  readonly requiresSecureContext = input(false);
  readonly showShareActions = input(false);
  readonly shareUrl = input<string>();

  private readonly router = inject(Router);
  private readonly historyService = inject(DocsHistoryService);

  protected readonly formattedLead = computed(() =>
    this.lead().replace(/`([^`]+)`/g, '<code class="docs-inline-code">$1</code>'),
  );

  protected readonly scopeLabel = computed<string | null>(() => {
    const raw = this.scope()?.trim();
    if (!raw) {
      return null;
    }

    switch (raw) {
      case 'root':
        return "providedIn: 'root'";
      case 'component':
        return 'Component Scoped';
      case 'provided':
      case 'injection-context':
        return 'Injection Context';
      case 'helper':
        return 'Standalone Helper';
      default:
        return raw;
    }
  });

  private getCleanPath(): string {
    return this.router.url.split(/[?#]/)[0];
  }

  isBookmarked(): boolean {
    return this.historyService.isBookmarked(this.getCleanPath());
  }

  toggleBookmark(): void {
    this.historyService.toggleBookmark(this.getCleanPath());
  }
}
