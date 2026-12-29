import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  afterRenderEffect,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { ApiColumn, ApiRow } from '../../models/doc-meta.model';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';

@Component({
  selector: 'app-docs-api-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective],
  template: `
    <div class="api-table-wrapper">
      <div
        #scrollContainer
        class="api-table-container"
        [appScrollableRegion]="ariaLabel()"
        [alwaysRegion]="true"
        (scroll)="updateScrollCue()"
      >
        <table [class.api-table-wide]="isFourColumn()">
          <colgroup>
            @for (col of columns(); track col.key) {
              <col [style.width]="getColumnWidth(col)" />
            }
          </colgroup>
          <thead>
            <tr>
              @for (col of columns(); track col.key) {
                <th scope="col">{{ col.header }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track $index) {
              <tr>
                @for (col of columns(); track col.key) {
                  <td>
                    @if (col.cellClass !== 'docs-cell-desc') {
                      <code [class]="col.cellClass">{{ row[col.key] }}</code>
                    } @else {
                      <span class="docs-cell-desc" [innerHTML]="row[col.key]"></span>
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (canScrollRight()) {
        <div
          class="api-table-scroll-fade"
          aria-hidden="true"
          data-testid="api-table-scroll-fade"
        ></div>
      }
    </div>
  `,
  styles: [
    `
      .api-table-wrapper {
        position: relative;
        border-radius: var(--ah-radius-xl);
      }

      .api-table-container {
        overflow-x: auto;
        border: 1px solid var(--ah-border);
        border-radius: var(--ah-radius-xl);
        background-color: var(--ah-bg-surface);
        scrollbar-width: thin;
        scrollbar-color: var(--ah-scrollbar-thumb) var(--ah-scrollbar-track);

        &::-webkit-scrollbar {
          height: 6px;
        }

        &::-webkit-scrollbar-track {
          background: var(--ah-scrollbar-track);
          border-radius: var(--ah-radius-full);
        }

        &::-webkit-scrollbar-thumb {
          background: var(--ah-scrollbar-thumb);
          border-radius: var(--ah-radius-full);
        }

        table {
          inline-size: 100%;
          min-inline-size: 30rem;
          table-layout: fixed;
          border-collapse: collapse;
          font-size: var(--ah-fs-base);

          &.api-table-wide {
            min-inline-size: 38rem;
          }

          thead {
            background-color: color-mix(in oklab, var(--ah-bg-surface), white 3%);

            th {
              padding-inline: var(--spacing-3);
              padding-block: var(--spacing-3);
              text-align: start;
              font-size: var(--ah-fs-xs);
              font-weight: 700;
              text-transform: uppercase;
              letter-spacing: 0.1em;
              color: var(--ah-text-muted);
              border-block-end: 1px solid var(--ah-border);
            }
          }

          tbody td {
            padding-inline: var(--spacing-3);
            padding-block: var(--spacing-3);
            border-block-end: 1px solid var(--ah-border-subtle);
            vertical-align: top;
            overflow-wrap: break-word;

            code {
              display: inline-block;
              max-inline-size: 100%;
              background-color: var(--ah-bg-surface);
              color: var(--ah-primary);
              border: 1px solid var(--ah-border-subtle);
              padding-inline: 0.4rem;
              padding-block: 0.2rem;
              border-radius: var(--ah-radius-md);
              font-size: 0.72rem;
              font-family: var(--font-mono);
              font-weight: 600;
              letter-spacing: normal;
              line-height: 1.5;
              white-space: normal;
              overflow-wrap: anywhere;
              word-break: normal;
            }

            .docs-cell-desc {
              display: block;
              font-size: var(--ah-fs-sm);
              color: var(--ah-text-secondary);
              line-height: 1.6;
              overflow-wrap: break-word;
            }
          }

          tr:last-child td {
            border-block-end: none;
          }
          tr:hover td {
            background-color: color-mix(in oklab, var(--ah-text-main), transparent 97%);
          }
        }
      }

      .api-table-scroll-fade {
        position: absolute;
        inset-block: 1px;
        inset-inline-end: 1px;
        inline-size: 2.5rem;
        border-start-end-radius: calc(var(--ah-radius-xl) - 1px);
        border-end-end-radius: calc(var(--ah-radius-xl) - 1px);
        background: linear-gradient(
          to right,
          transparent,
          color-mix(in oklab, var(--ah-bg-surface) 92%, transparent)
        );
        box-shadow: inset -12px 0 16px -12px
          color-mix(in oklab, var(--ah-text-main) 18%, transparent);
        pointer-events: none;
      }
    `,
  ],
})
export class DocsApiTableComponent {
  readonly columns = input.required<ApiColumn[]>();
  readonly rows = input.required<ApiRow[]>();
  readonly ariaLabel = input('API reference');

  private readonly scrollContainer = viewChild<ElementRef<HTMLElement>>('scrollContainer');
  private readonly platformId = inject(PLATFORM_ID);

  protected readonly canScrollRight = signal(false);
  protected readonly isFourColumn = computed(() => this.columns().length >= 4);

  constructor() {
    afterRenderEffect(() => {
      this.columns();
      this.rows();
      this.updateScrollCue();
    });

    if (isPlatformBrowser(this.platformId) && typeof ResizeObserver !== 'undefined') {
      afterRenderEffect((onCleanup) => {
        const el = this.scrollContainer()?.nativeElement;
        if (!el) return;
        const observer = new ResizeObserver(() => this.updateScrollCue());
        observer.observe(el);
        onCleanup(() => observer.disconnect());
      });
    }
  }

  protected updateScrollCue(): void {
    const el = this.scrollContainer()?.nativeElement;
    if (!el) {
      this.canScrollRight.set(false);
      return;
    }
    const remaining = el.scrollWidth - el.clientWidth - el.scrollLeft;
    this.canScrollRight.set(remaining > 2);
  }

  protected getColumnWidth(col: ApiColumn): string {
    const cols = this.columns();
    if (cols.length === 4) {
      switch (col.key) {
        case 'name':
          return '25%';
        case 'signature':
          return '29%';
        case 'returns':
          return '22%';
        case 'type':
          return '25%';
        case 'defaultValue':
          return '17%';
        case 'description':
          return cols.some((c) => c.key === 'defaultValue') ? '33%' : '24%';
        default:
          return '25%';
      }
    }

    if (cols.length === 3) {
      switch (col.key) {
        case 'name':
          return '24%';
        case 'signature':
          return '34%';
        case 'type':
          return '32%';
        case 'returns':
          return '26%';
        case 'description':
          return cols.some((c) => c.key === 'signature') ? '40%' : '44%';
        default:
          return '33.33%';
      }
    }

    return 'auto';
  }
}
