import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { ApiColumn, ApiRow } from '../../models/doc-meta.model';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';

@Component({
  selector: 'app-docs-api-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective],
  template: `
    <div
      class="api-table-container no-scrollbar"
      [appScrollableRegion]="ariaLabel()"
      [alwaysRegion]="true"
    >
      <table>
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
  `,
  styles: [
    `
      .api-table-container {
        overflow-x: auto;
        border: 1px solid var(--ah-border);
        border-radius: var(--ah-radius-xl);
        background-color: var(--ah-bg-surface);

        table {
          inline-size: 100%;
          border-collapse: collapse;
          font-size: var(--ah-fs-base);

          thead {
            background-color: color-mix(in oklab, var(--ah-bg-surface), white 3%);

            th {
              padding-inline: var(--spacing-4);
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
            padding: var(--spacing-4);
            border-block-end: 1px solid var(--ah-border-subtle);
            vertical-align: top;

            code {
              background-color: var(--ah-bg-surface);
              color: var(--ah-primary);
              border: 1px solid var(--ah-border-subtle);
              padding-inline: 0.5rem;
              padding-block: 0.2rem;
              border-radius: var(--ah-radius-md);
              font-size: 0.8rem;
              font-family: var(--font-mono);
              font-weight: 600;
              letter-spacing: normal;
            }

            .docs-cell-desc {
              font-size: var(--ah-fs-sm);
              color: var(--ah-text-secondary);
              line-height: 1.6;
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
    `,
  ],
})
export class DocsApiTableComponent {
  readonly columns = input.required<ApiColumn[]>();
  readonly rows = input.required<ApiRow[]>();
  readonly ariaLabel = input('API reference');
}
