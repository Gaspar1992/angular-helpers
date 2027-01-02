import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { DOCS_NAV_LIBRARIES } from '../docs/config/docs-nav.data';
import { getRegisteredDocsDemoEntries } from '../docs/services/docs-demo-registry';
import { DialogFocusTrapDirective } from '../shared/directives/dialog-focus-trap.directive';
import { ScrollableRegionDirective } from '../shared/directives/scrollable-region.directive';
import {
  STUDIO_FORM_ITEM_ID,
  STUDIO_MAP_ITEM_ID,
  StudioWorkspaceService,
} from './studio-workspace.service';

export type QuickOpenCategory = 'Workspace' | 'Docs' | 'Live Demo' | 'Action';

export interface QuickOpenEntry {
  readonly id: string;
  readonly category: QuickOpenCategory;
  readonly label: string;
  readonly subtitle: string;
  readonly run: (split: boolean) => void;
}

@Component({
  selector: 'app-studio-quick-open',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogFocusTrapDirective, ScrollableRegionDirective],
  host: {
    '(document:keydown.escape)': 'onEscape($event)',
  },
  template: `
    @if (open()) {
      <div
        class="fixed inset-0 z-[100] flex items-start justify-center bg-base-300/75 px-4 pt-[12vh] backdrop-blur-sm"
        data-testid="studio-quick-open-backdrop"
        [appDialogFocusTrap]="true"
      >
        <button
          type="button"
          class="absolute inset-0 h-full w-full cursor-default border-0 p-0"
          aria-label="Close Quick Open"
          tabindex="-1"
          (click)="closed.emit()"
        ></button>
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick Open"
          data-testid="studio-quick-open-dialog"
          class="relative z-10 flex w-full max-w-xl flex-col overflow-hidden rounded-xl border border-base-300 bg-base-100 text-base-content shadow-2xl"
          (keydown)="onKeydown($event)"
        >
          <div class="flex items-center gap-2 border-b border-base-300 bg-base-200 px-3 py-2.5">
            <svg
              aria-hidden="true"
              class="h-4 w-4 shrink-0 text-base-content/75"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <label class="sr-only" for="studio-quick-open-input">
              Search docs, live demos, items, or commands
            </label>
            <input
              #searchInput
              id="studio-quick-open-input"
              data-testid="studio-quick-open-input"
              type="text"
              class="min-w-0 flex-1 bg-base-100 px-2.5 py-1.5 text-sm rounded-lg border border-base-300 focus-visible:outline-2 focus-visible:outline-primary"
              placeholder="Jump to docs, live demo, workspace item, or action…"
              [value]="query()"
              (input)="onQueryInput($any($event.target).value)"
            />
            <kbd class="kbd kbd-xs shrink-0 font-mono text-base-content/75">Esc</kbd>
          </div>

          <ul
            appScrollableRegion
            role="listbox"
            aria-label="Quick Open results"
            class="m-0 max-h-80 list-none overflow-y-auto p-1.5 space-y-0.5"
          >
            @for (entry of filteredEntries(); track entry.id; let i = $index) {
              <li role="option" [attr.aria-selected]="activeIndex() === i">
                <button
                  type="button"
                  class="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs justify-start font-normal transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                  [class.bg-primary/15]="activeIndex() === i"
                  [class.text-base-content]="activeIndex() === i"
                  [class.hover:bg-base-200]="activeIndex() !== i"
                  (mouseenter)="activeIndex.set(i)"
                  (click)="execute(entry, false)"
                >
                  <div class="min-w-0 flex-1">
                    <div class="truncate font-medium text-base-content">{{ entry.label }}</div>
                    <div class="truncate font-mono text-[11px] text-base-content/75">
                      {{ entry.subtitle }}
                    </div>
                  </div>
                  <span
                    class="badge badge-xs shrink-0 font-mono"
                    [class.badge-primary]="entry.category === 'Docs'"
                    [class.badge-secondary]="entry.category === 'Live Demo'"
                    [class.badge-accent]="entry.category === 'Action'"
                    [class.badge-neutral]="entry.category === 'Workspace'"
                  >
                    {{ entry.category }}
                  </span>
                </button>
              </li>
            } @empty {
              <li class="px-3 py-6 text-center text-xs text-base-content/75">
                No matching items for "{{ query() }}".
              </li>
            }
          </ul>

          <footer
            class="flex flex-wrap items-center justify-between gap-2 border-t border-base-300 bg-base-200 px-3 py-1.5 text-[11px] text-base-content/75"
          >
            <span>↑↓ Navigate · Enter Open · Shift+Enter Split</span>
            <span>{{ filteredEntries().length }} shown</span>
          </footer>
        </div>
      </div>
    }
  `,
})
export class StudioQuickOpenComponent {
  readonly workspace = inject(StudioWorkspaceService);
  readonly open = input.required<boolean>();
  readonly closed = output<void>();

  private readonly searchInputRef = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  readonly query = signal('');
  readonly activeIndex = signal(0);

  private readonly allEntries = computed<readonly QuickOpenEntry[]>(() => {
    const entries: QuickOpenEntry[] = [
      {
        id: 'action:new-chat',
        category: 'Action',
        label: 'New Chat Thread',
        subtitle: 'Create a fresh AI Copilot conversation',
        run: () => {
          this.workspace.createChatThread();
          this.workspace.activateSidebarView('chats');
        },
      },
      {
        id: 'action:new-doc',
        category: 'Action',
        label: 'New Document',
        subtitle: 'Create a Markdown note in the workspace',
        run: (split) => {
          const doc = this.workspace.createDocument(
            'Untitled Note',
            '# New Note\n\nStart writing…',
          );
          this.workspace.openItem('doc', doc.id, { split });
        },
      },
      {
        id: 'action:new-list',
        category: 'Action',
        label: 'New Task List',
        subtitle: 'Create a collaborative Yjs checklist',
        run: (split) => {
          const list = this.workspace.createList('New Checklist');
          this.workspace.openItem('list', list.id, { split });
        },
      },
      {
        id: 'action:split-pane',
        category: 'Action',
        label: 'Split Active Pane',
        subtitle: 'Open another side-by-side pane',
        run: () => this.workspace.splitActivePane(),
      },
      {
        id: 'action:toggle-split',
        category: 'Action',
        label: 'Toggle Split Direction',
        subtitle: 'Switch between Columns and Rows layout',
        run: () => this.workspace.toggleSplitDirection(),
      },
      {
        id: 'action:reset-layout',
        category: 'Action',
        label: 'Reset Workbench Layout',
        subtitle: 'Restore default panes, sizes, and sidebar',
        run: () => this.workspace.resetLayout(),
      },
      {
        id: 'workspace:map',
        category: 'Workspace',
        label: 'Field Map',
        subtitle: `${this.workspace.pins().length} pin(s) · OpenLayers`,
        run: (split) => this.workspace.openItem('map', STUDIO_MAP_ITEM_ID, { split }),
      },
      {
        id: 'workspace:form',
        category: 'Workspace',
        label: 'AI Field Report',
        subtitle: `${this.workspace.reports().length} report(s) · autofill & semantic validation`,
        run: (split) => this.workspace.openItem('form', STUDIO_FORM_ITEM_ID, { split }),
      },
    ];

    for (const doc of this.workspace.docs()) {
      entries.push({
        id: `doc:${doc.id}`,
        category: 'Workspace',
        label: doc.title,
        subtitle: 'Document',
        run: (split) => this.workspace.openItem('doc', doc.id, { split }),
      });
    }

    for (const list of this.workspace.lists()) {
      entries.push({
        id: `list:${list.id}`,
        category: 'Workspace',
        label: list.title,
        subtitle: `Task list · ${list.items.length} item(s)`,
        run: (split) => this.workspace.openItem('list', list.id, { split }),
      });
    }

    for (const demo of getRegisteredDocsDemoEntries()) {
      const key = `${demo.section}/${demo.id}`;
      entries.push({
        id: `demo:${key}`,
        category: 'Live Demo',
        label: `${demo.id} live demo`,
        subtitle: key,
        run: (split) => this.workspace.openItem('demo', key, { split }),
      });
    }

    for (const lib of DOCS_NAV_LIBRARIES) {
      entries.push({
        id: `docs:${lib.overviewRoute}`,
        category: 'Docs',
        label: `${lib.label} Overview`,
        subtitle: lib.overviewRoute,
        run: (split) => this.workspace.openItem('docs', lib.overviewRoute, { split }),
      });
      for (const section of lib.sections) {
        for (const item of section.items) {
          entries.push({
            id: `docs:${item.route}`,
            category: 'Docs',
            label: item.label,
            subtitle: `${lib.label} › ${section.title}`,
            run: (split) => this.workspace.openItem('docs', item.route, { split }),
          });
        }
      }
    }

    return entries;
  });

  readonly filteredEntries = computed<readonly QuickOpenEntry[]>(() => {
    const q = this.query().trim().toLowerCase();
    const all = this.allEntries();
    if (!q) {
      return all.slice(0, 24);
    }
    return all
      .filter(
        (entry) =>
          entry.label.toLowerCase().includes(q) ||
          entry.subtitle.toLowerCase().includes(q) ||
          entry.category.toLowerCase().includes(q),
      )
      .slice(0, 24);
  });

  constructor() {
    effect(() => {
      if (this.open()) {
        this.query.set('');
        this.activeIndex.set(0);
      }
    });

    effect(() => {
      const inputEl = this.searchInputRef()?.nativeElement;
      if (this.open() && inputEl) {
        inputEl.focus();
      }
    });
  }

  onEscape(event: Event): void {
    if (!this.open()) return;
    event.preventDefault();
    this.closed.emit();
  }

  onQueryInput(value: string): void {
    this.query.set(value);
    this.activeIndex.set(0);
  }

  onKeydown(event: KeyboardEvent): void {
    const entries = this.filteredEntries();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closed.emit();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (entries.length > 0) {
        this.activeIndex.update((idx) => (idx + 1) % entries.length);
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (entries.length > 0) {
        this.activeIndex.update((idx) => (idx - 1 + entries.length) % entries.length);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const target = entries[this.activeIndex()];
      if (target) {
        this.execute(target, event.shiftKey);
      }
    }
  }

  execute(entry: QuickOpenEntry, split: boolean): void {
    entry.run(split);
    this.closed.emit();
  }
}
