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
import { RouterLink } from '@angular/router';
import type { ApiColumn, ApiRow, DeprecationInfo } from '../../models/doc-meta.model';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { DocsHeadingAnchorComponent } from '../heading-anchor/docs-heading-anchor.component';
import {
  type ApiSymbolMap,
  type ApiWrappedCodeToken,
  LINKABLE_API_CELL_KEYS,
  buildRowAnchorId,
  formatDescriptionWithWbr,
  splitCodeWrapSegments,
  tokenizeApiCodeWithWrap,
} from './docs-api-symbol.utils';

interface DeprecationSegment {
  readonly text: string;
  readonly segments: readonly string[];
  readonly isCode: boolean;
}

interface ApiRowViewModel {
  readonly id: string;
  readonly label: string;
  readonly cells: Record<string, string>;
  readonly descriptionHtmlByKey: Record<string, string>;
  readonly tokensByKey: Record<string, readonly ApiWrappedCodeToken[]>;
  readonly deprecated: DeprecationInfo | null;
  readonly deprecationSegments: readonly DeprecationSegment[];
  readonly deprecationReplacementSegments: readonly string[];
}

function parseInlineCodeSegments(text: string): DeprecationSegment[] {
  const segments: DeprecationSegment[] = [];
  const regex = /`([^`]+)`/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const plain = text.slice(lastIndex, match.index);
      segments.push({ text: plain, segments: [plain], isCode: false });
    }
    segments.push({
      text: match[1],
      segments: splitCodeWrapSegments(match[1]),
      isCode: true,
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    const tail = text.slice(lastIndex);
    segments.push({ text: tail, segments: [tail], isCode: false });
  }

  return segments;
}

function getRowCellText(row: ApiRow, key: string): string {
  const value = row[key];
  return typeof value === 'string' ? value : '';
}

@Component({
  selector: 'app-docs-api-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective, DocsHeadingAnchorComponent, RouterLink],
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
            @for (rowVm of rowViewModels(); track rowVm.id) {
              <tr
                [id]="rowVm.id"
                class="group"
                [class.api-row-deprecated]="rowVm.deprecated !== null"
                [attr.data-deprecated]="rowVm.deprecated ? 'true' : null"
              >
                @for (col of columns(); track col.key) {
                  <td>
                    @if (col.cellClass !== 'docs-cell-desc') {
                      @if ($first) {
                        <div class="api-row-name-cell">
                          @if (rowVm.tokensByKey[col.key]; as tokens) {
                            <code
                              [class]="col.cellClass"
                              [class.api-symbol-deprecated]="rowVm.deprecated !== null"
                            >
                              @for (token of tokens; track $index) {
                                @if (token.breakBefore) {
                                  <wbr />
                                }
                                @if (token.target; as target) {
                                  <a
                                    class="api-symbol-link"
                                    [routerLink]="target.route"
                                    [fragment]="target.fragment"
                                    [queryParams]="
                                      target.route.length > 0 ? target.queryParams : null
                                    "
                                    [queryParamsHandling]="
                                      target.route.length === 0 ? 'preserve' : null
                                    "
                                  >
                                    @for (seg of token.segments; track $index) {
                                      @if ($index > 0) {
                                        <wbr />
                                      }
                                      <span [textContent]="seg"></span>
                                    }
                                  </a>
                                } @else {
                                  @for (seg of token.segments; track $index) {
                                    @if ($index > 0) {
                                      <wbr />
                                    }
                                    <span [textContent]="seg"></span>
                                  }
                                }
                              }
                            </code>
                          } @else {
                            <code
                              [class]="col.cellClass"
                              [class.api-symbol-deprecated]="rowVm.deprecated !== null"
                              >{{ rowVm.cells[col.key] }}</code
                            >
                          }
                          @if (rowVm.deprecated) {
                            <span
                              class="api-row-deprecated-badge"
                              data-testid="api-row-deprecated-badge"
                              aria-label="Deprecated"
                            >
                              Deprecated
                            </span>
                          }
                          <app-docs-heading-anchor [fragment]="rowVm.id" [label]="rowVm.label" />
                        </div>
                      } @else if (rowVm.tokensByKey[col.key]; as tokens) {
                        <code [class]="col.cellClass">
                          @for (token of tokens; track $index) {
                            @if (token.breakBefore) {
                              <wbr />
                            }
                            @if (token.target; as target) {
                              <a
                                class="api-symbol-link"
                                [routerLink]="target.route"
                                [fragment]="target.fragment"
                                [queryParams]="target.route.length > 0 ? target.queryParams : null"
                                [queryParamsHandling]="
                                  target.route.length === 0 ? 'preserve' : null
                                "
                              >
                                @for (seg of token.segments; track $index) {
                                  @if ($index > 0) {
                                    <wbr />
                                  }
                                  <span [textContent]="seg"></span>
                                }
                              </a>
                            } @else {
                              @for (seg of token.segments; track $index) {
                                @if ($index > 0) {
                                  <wbr />
                                }
                                <span [textContent]="seg"></span>
                              }
                            }
                          }
                        </code>
                      } @else {
                        <code [class]="col.cellClass">{{ rowVm.cells[col.key] }}</code>
                      }
                    } @else {
                      <span
                        class="docs-cell-desc"
                        [innerHTML]="rowVm.descriptionHtmlByKey[col.key]"
                      ></span>
                      @if (rowVm.deprecated; as dep) {
                        <p
                          class="api-row-deprecated-note"
                          data-testid="api-row-deprecated-note"
                          role="note"
                        >
                          <strong>{{
                            dep.since ? 'Deprecated (' + dep.since + '):' : 'Deprecated:'
                          }}</strong>
                          @for (seg of rowVm.deprecationSegments; track $index) {
                            @if (seg.isCode) {
                              <code class="docs-inline-code">
                                @for (part of seg.segments; track $index) {
                                  @if ($index > 0) {
                                    <wbr />
                                  }
                                  <span [textContent]="part"></span>
                                }
                              </code>
                            } @else {
                              {{ seg.text }}
                            }
                          }
                          @if (dep.replacement && !dep.message.includes(dep.replacement)) {
                            Use
                            <code class="docs-inline-code">
                              @for (part of rowVm.deprecationReplacementSegments; track $index) {
                                @if ($index > 0) {
                                  <wbr />
                                }
                                <span [textContent]="part"></span>
                              }
                            </code>
                            instead.
                          }
                        </p>
                      }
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
            min-inline-size: 54rem;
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

          tbody tr[id] {
            scroll-margin-top: 5rem;
          }

          @media (min-width: 1024px) {
            tbody tr[id] {
              scroll-margin-top: 1.5rem;
            }
          }

          tbody td {
            padding-inline: var(--spacing-3);
            padding-block: var(--spacing-3);
            border-block-end: 1px solid var(--ah-border-subtle);
            vertical-align: top;
            overflow-wrap: break-word;

            .api-row-name-cell {
              display: flex;
              flex-wrap: wrap;
              align-items: flex-start;
              gap: 0.375rem;
              min-inline-size: 0;
            }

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
              overflow-wrap: break-word;
              word-break: normal;
            }

            a.api-symbol-link {
              color: inherit;
              text-decoration: underline;
              text-decoration-style: dotted;
              text-decoration-thickness: 1px;
              text-underline-offset: 2px;
              border-radius: 2px;
              transition: text-decoration-style 0.15s ease;

              &:hover {
                text-decoration-style: solid;
              }

              &:focus-visible {
                outline: 2px solid var(--ah-primary);
                outline-offset: 2px;
                text-decoration-style: solid;
              }
            }

            .docs-cell-desc {
              display: block;
              font-size: var(--ah-fs-sm);
              color: var(--ah-text-secondary);
              line-height: 1.6;
              overflow-wrap: break-word;
            }

            code.api-symbol-deprecated {
              text-decoration: line-through;
              color: var(--ah-text-muted);
            }

            .api-row-deprecated-badge {
              display: inline-flex;
              align-items: center;
              padding-inline: 0.45rem;
              padding-block: 0.15rem;
              border-radius: var(--ah-radius-full);
              background-color: var(--color-error);
              color: var(--color-error-content);
              font-family: var(--font-mono);
              font-size: 0.65rem;
              font-weight: 700;
              line-height: 1.25;
              letter-spacing: 0.02em;
              user-select: none;
            }

            .api-row-deprecated-note {
              margin-block-start: 0.5rem;
              margin-block-end: 0;
              padding-inline-start: 0.5rem;
              border-inline-start: 2px solid var(--ah-error);
              font-size: var(--ah-fs-xs);
              line-height: 1.5;
              color: var(--ah-text-main);
              overflow-wrap: break-word;

              strong {
                margin-inline-end: 0.25rem;
                font-weight: 700;
              }
            }
          }

          tbody tr.api-row-deprecated td {
            background-color: color-mix(in oklab, var(--ah-error) 5%, transparent);
          }

          tbody tr.api-row-deprecated td:first-child {
            box-shadow: inset 3px 0 0 color-mix(in oklab, var(--ah-error) 60%, transparent);
          }

          tr:last-child td {
            border-block-end: none;
          }
          tr:hover td {
            background-color: color-mix(in oklab, var(--ah-text-main), transparent 97%);
          }
          tbody tr:target td {
            background-color: color-mix(in oklab, var(--ah-primary) 10%, transparent);
          }
          tbody tr:target td:first-child {
            box-shadow: inset 3px 0 0 var(--ah-primary);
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
  readonly anchorPrefix = input<string>('');
  readonly symbolMap = input<ApiSymbolMap | null>(null);

  private readonly scrollContainer = viewChild<ElementRef<HTMLElement>>('scrollContainer');
  private readonly platformId = inject(PLATFORM_ID);

  protected readonly canScrollRight = signal(false);
  protected readonly isFourColumn = computed(() => this.columns().length >= 4);

  protected readonly rowViewModels = computed<readonly ApiRowViewModel[]>(() => {
    const cols = this.columns();
    const rows = this.rows();
    const prefix = this.anchorPrefix();
    const symbols = this.symbolMap();
    const firstColKey = cols[0]?.key ?? 'name';
    const counts = new Map<string, number>();

    return rows.map((row) => {
      const cells: Record<string, string> = {};
      for (const col of cols) {
        cells[col.key] = getRowCellText(row, col.key);
      }

      const label =
        getRowCellText(row, 'name').trim() ||
        cells[firstColKey]?.trim() ||
        getRowCellText(row, 'signature').trim() ||
        'row';
      const baseId = buildRowAnchorId(label, prefix);
      const seen = counts.get(baseId) ?? 0;
      counts.set(baseId, seen + 1);
      const id = seen === 0 ? baseId : `${baseId}-${seen + 1}`;

      const tokensByKey: Record<string, readonly ApiWrappedCodeToken[]> = {};
      const descriptionHtmlByKey: Record<string, string> = {};
      for (const col of cols) {
        const value = cells[col.key] ?? '';
        if (col.cellClass === 'docs-cell-desc') {
          descriptionHtmlByKey[col.key] = formatDescriptionWithWbr(value);
        } else {
          const activeSymbols =
            symbols && symbols.size > 0 && LINKABLE_API_CELL_KEYS.has(col.key) ? symbols : null;
          tokensByKey[col.key] = tokenizeApiCodeWithWrap(value, activeSymbols);
        }
      }

      const deprecated = row.deprecated ?? null;
      const deprecationSegments = deprecated ? parseInlineCodeSegments(deprecated.message) : [];
      const deprecationReplacementSegments = deprecated?.replacement
        ? splitCodeWrapSegments(deprecated.replacement)
        : [];

      return {
        id,
        label,
        cells,
        descriptionHtmlByKey,
        tokensByKey,
        deprecated,
        deprecationSegments,
        deprecationReplacementSegments,
      };
    });
  });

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
