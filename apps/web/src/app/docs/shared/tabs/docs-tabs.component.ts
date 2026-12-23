import { Component, input, output } from '@angular/core';
import { RovingFocusDirective } from '../../../shared/directives/roving-focus.directive';

export interface DocTab {
  id: string;
  label: string;
}

@Component({
  selector: 'app-docs-tabs',
  imports: [RovingFocusDirective],
  template: `
    <div
      class="tabs-container"
      role="tablist"
      [attr.aria-label]="ariaLabel()"
      appRovingFocus="horizontal"
      (activeIndexChange)="onIndexChange($event)"
    >
      @for (tab of tabs(); track tab.id) {
        <button
          role="tab"
          type="button"
          class="tab-btn"
          [class.active]="activeTab() === tab.id"
          [attr.aria-selected]="activeTab() === tab.id"
          [attr.tabindex]="activeTab() === tab.id ? 0 : -1"
          [id]="'tab-' + tab.id"
          [attr.aria-controls]="activeTab() === tab.id ? 'panel-' + tab.id : null"
          (click)="tabChange.emit(tab.id)"
        >
          {{ tab.label }}
        </button>
      }
    </div>
  `,
  styles: [
    `
      .tabs-container {
        display: flex;
        align-items: center;
        gap: var(--spacing-1);
        border-block-end: 2px solid var(--ah-border-subtle);
        margin-block-end: var(--spacing-8);

        .tab-btn {
          padding: var(--spacing-2) var(--spacing-4);
          font-size: var(--ah-fs-sm);
          font-weight: 600;
          color: var(--ah-text-muted);
          background: transparent;
          border: none;
          border-block-end: 2px solid transparent;
          margin-block-end: -2px;
          cursor: pointer;
          transition: all var(--ah-t-fast);
          white-space: nowrap;

          &:hover {
            color: var(--ah-text-main);
            background-color: var(--ah-border-subtle);
          }

          &.active {
            color: var(--ah-text-main);
            border-block-end-color: var(--ah-primary);
          }

          &:focus-visible {
            outline: 2px solid var(--ah-primary);
            outline-offset: -2px;
            border-radius: 4px;
          }
        }
      }
    `,
  ],
})
export class DocsTabsComponent {
  readonly tabs = input.required<DocTab[]>();
  readonly activeTab = input.required<string>();
  readonly ariaLabel = input('Content tabs');
  readonly tabChange = output<string>();

  protected onIndexChange(index: number): void {
    const targetTab = this.tabs()[index];
    if (targetTab) {
      this.tabChange.emit(targetTab.id);
    }
  }
}
