import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ScrollableRegionDirective } from '../shared/directives/scrollable-region.directive';
import { StudioAiPaneComponent } from './panes/studio-ai-pane.component';
import { StudioDocPaneComponent } from './panes/studio-doc-pane.component';
import { StudioFormPaneComponent } from './panes/studio-form-pane.component';
import { StudioListPaneComponent } from './panes/studio-list-pane.component';
import { StudioMapPaneComponent } from './panes/studio-map-pane.component';
import {
  STUDIO_AI_ITEM_ID,
  STUDIO_FORM_ITEM_ID,
  STUDIO_MAP_ITEM_ID,
  STUDIO_MAX_PANES,
  StudioWorkspaceService,
} from './studio-workspace.service';
import type { StudioItemKind, StudioPane, StudioTab } from './studio.models';

@Component({
  selector: 'app-studio',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ScrollableRegionDirective,
    StudioDocPaneComponent,
    StudioListPaneComponent,
    StudioAiPaneComponent,
    StudioMapPaneComponent,
    StudioFormPaneComponent,
  ],
  template: `
    <main
      id="main-content"
      class="flex h-[calc(100dvh-4rem)] min-h-[34rem] flex-col bg-base-100 text-base-content"
      aria-label="AI Studio workbench"
    >
      <header
        class="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 bg-base-200 px-3 py-2"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="badge badge-sm badge-primary font-mono">AI Studio</span>
          <h1 class="text-sm font-semibold m-0 truncate">
            Multi-pane workspace · @angular-helpers/ai RC
          </h1>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-primary"
            [attr.aria-expanded]="workspace.sidebarOpen()"
            aria-controls="studio-explorer-sidebar"
            (click)="workspace.toggleSidebar()"
          >
            {{ workspace.sidebarOpen() ? 'Hide Explorer' : 'Show Explorer' }}
          </button>
          <button
            type="button"
            class="btn btn-xs btn-outline focus-visible:outline-2 focus-visible:outline-primary"
            [disabled]="workspace.panes().length >= maxPanes"
            (click)="workspace.splitActivePane()"
          >
            Split Pane
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-primary"
            (click)="workspace.toggleSplitDirection()"
          >
            Layout: {{ workspace.splitDirection() === 'horizontal' ? 'Columns' : 'Rows' }}
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-primary"
            (click)="workspace.resetLayout()"
          >
            Reset Layout
          </button>
        </div>
      </header>

      <div class="flex min-h-0 flex-1 overflow-hidden">
        @if (workspace.sidebarOpen()) {
          <aside
            id="studio-explorer-sidebar"
            class="w-60 shrink-0 border-r border-base-300 bg-base-200 flex flex-col overflow-y-auto"
            aria-label="Workspace explorer"
          >
            <section class="p-2.5 border-b border-base-300">
              <div class="flex items-center justify-between mb-1.5">
                <h2 class="text-[11px] font-bold uppercase tracking-wider text-base-content/75 m-0">
                  Documents
                </h2>
                <button
                  type="button"
                  class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-primary"
                  aria-label="Create new document"
                  (click)="createNewDoc()"
                >
                  + Doc
                </button>
              </div>
              <ul class="m-0 p-0 list-none space-y-0.5">
                @for (doc of workspace.docs(); track doc.id) {
                  <li class="flex items-center gap-1 rounded hover:bg-base-300 px-1 py-0.5">
                    <button
                      type="button"
                      class="min-w-0 flex-1 truncate text-left text-xs py-1 focus-visible:outline-2 focus-visible:outline-primary"
                      (click)="workspace.openItem('doc', doc.id)"
                    >
                      {{ doc.title }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost px-1 shrink-0 focus-visible:outline-2 focus-visible:outline-primary"
                      [attr.aria-label]="'Open ' + doc.title + ' in split pane'"
                      title="Open in split pane"
                      (click)="workspace.openItem('doc', doc.id, { split: true })"
                    >
                      ◫
                    </button>
                  </li>
                }
              </ul>
            </section>

            <section class="p-2.5 border-b border-base-300">
              <div class="flex items-center justify-between mb-1.5">
                <h2 class="text-[11px] font-bold uppercase tracking-wider text-base-content/75 m-0">
                  Lists
                </h2>
                <button
                  type="button"
                  class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-primary"
                  aria-label="Create new task list"
                  (click)="createNewList()"
                >
                  + List
                </button>
              </div>
              <ul class="m-0 p-0 list-none space-y-0.5">
                @for (list of workspace.lists(); track list.id) {
                  <li class="flex items-center gap-1 rounded hover:bg-base-300 px-1 py-0.5">
                    <button
                      type="button"
                      class="min-w-0 flex-1 truncate text-left text-xs py-1 focus-visible:outline-2 focus-visible:outline-primary"
                      (click)="workspace.openItem('list', list.id)"
                    >
                      {{ list.title }} ({{ list.items.length }})
                    </button>
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost px-1 shrink-0 focus-visible:outline-2 focus-visible:outline-primary"
                      [attr.aria-label]="'Open ' + list.title + ' in split pane'"
                      title="Open in split pane"
                      (click)="workspace.openItem('list', list.id, { split: true })"
                    >
                      ◫
                    </button>
                  </li>
                }
              </ul>
            </section>

            <section class="p-2.5 border-b border-base-300">
              <h2
                class="text-[11px] font-bold uppercase tracking-wider text-base-content/75 m-0 mb-1.5"
              >
                Views
              </h2>
              <ul class="m-0 p-0 list-none space-y-0.5">
                <li class="flex items-center gap-1 rounded hover:bg-base-300 px-1 py-0.5">
                  <button
                    type="button"
                    class="min-w-0 flex-1 truncate text-left text-xs py-1 focus-visible:outline-2 focus-visible:outline-primary"
                    (click)="workspace.openItem('map', mapItemId)"
                  >
                    Field Map ({{ workspace.pins().length }})
                  </button>
                  <button
                    type="button"
                    class="btn btn-xs btn-ghost px-1 shrink-0 focus-visible:outline-2 focus-visible:outline-primary"
                    aria-label="Open Field Map in split pane"
                    title="Open in split pane"
                    (click)="workspace.openItem('map', mapItemId, { split: true })"
                  >
                    ◫
                  </button>
                </li>
                <li class="flex items-center gap-1 rounded hover:bg-base-300 px-1 py-0.5">
                  <button
                    type="button"
                    class="min-w-0 flex-1 truncate text-left text-xs py-1 focus-visible:outline-2 focus-visible:outline-primary"
                    (click)="workspace.openItem('form', formItemId)"
                  >
                    AI Field Report ({{ workspace.reports().length }})
                  </button>
                  <button
                    type="button"
                    class="btn btn-xs btn-ghost px-1 shrink-0 focus-visible:outline-2 focus-visible:outline-primary"
                    aria-label="Open AI Field Report in split pane"
                    title="Open in split pane"
                    (click)="workspace.openItem('form', formItemId, { split: true })"
                  >
                    ◫
                  </button>
                </li>
              </ul>
            </section>

            <section class="p-2.5">
              <h2
                class="text-[11px] font-bold uppercase tracking-wider text-base-content/75 m-0 mb-1.5"
              >
                Assistant
              </h2>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  class="btn btn-xs btn-primary flex-1 justify-start focus-visible:outline-2 focus-visible:outline-primary"
                  (click)="workspace.openItem('ai', aiItemId)"
                >
                  AI Copilot
                </button>
                <button
                  type="button"
                  class="btn btn-xs btn-ghost px-1.5 focus-visible:outline-2 focus-visible:outline-primary"
                  aria-label="Open AI Copilot in split pane"
                  title="Open in split pane"
                  (click)="workspace.openItem('ai', aiItemId, { split: true })"
                >
                  ◫
                </button>
              </div>
            </section>
          </aside>
        }

        <section
          class="grid min-h-0 flex-1 gap-px bg-base-300 overflow-hidden"
          [class]="gridClass()"
          aria-label="Workbench panes"
        >
          @for (pane of workspace.panes(); track pane.id) {
            <div
              class="flex min-h-0 min-w-0 flex-col bg-base-100"
              [class.ring-1]="workspace.activePaneId() === pane.id"
              [class.ring-inset]="workspace.activePaneId() === pane.id"
              [class.ring-primary]="workspace.activePaneId() === pane.id"
              tabindex="-1"
              (click)="workspace.focusPane(pane.id)"
              (focusin)="workspace.focusPane(pane.id)"
              (keydown.enter)="workspace.focusPane(pane.id)"
              [attr.data-pane-id]="pane.id"
            >
              <div
                appScrollableRegion
                class="flex items-center gap-1 overflow-x-auto border-b border-base-300 bg-base-200 px-1.5 py-1"
                role="tablist"
                [attr.aria-label]="'Pane tabs ' + pane.id"
              >
                @for (tabId of pane.tabIds; track tabId) {
                  @if (getTab(tabId); as tab) {
                    <div
                      class="flex shrink-0 items-center rounded border text-xs"
                      [class.bg-base-100]="pane.activeTabId === tab.id"
                      [class.border-primary]="pane.activeTabId === tab.id"
                      [class.bg-base-200]="pane.activeTabId !== tab.id"
                      [class.border-base-300]="pane.activeTabId !== tab.id"
                    >
                      <button
                        type="button"
                        role="tab"
                        class="flex items-center gap-1.5 px-2.5 py-1 max-w-44 truncate focus-visible:outline-2 focus-visible:outline-primary"
                        [attr.aria-selected]="pane.activeTabId === tab.id"
                        (click)="selectTab($event, pane, tab.id)"
                      >
                        <span class="badge badge-xs badge-ghost uppercase">{{
                          tabKindBadge(tab.kind)
                        }}</span>
                        <span class="truncate">{{ tab.title }}</span>
                      </button>
                      <button
                        type="button"
                        class="px-1.5 py-1 text-base-content/75 hover:text-error focus-visible:outline-2 focus-visible:outline-primary"
                        [attr.aria-label]="'Close tab ' + tab.title"
                        (click)="closeTab($event, pane.id, tab.id)"
                      >
                        ✕
                      </button>
                    </div>
                  }
                }
              </div>

              <div class="min-h-0 flex-1 overflow-hidden">
                @if (getActiveTab(pane); as activeTab) {
                  @switch (activeTab.kind) {
                    @case ('doc') {
                      <app-studio-doc-pane [docId]="activeTab.itemId" />
                    }
                    @case ('list') {
                      <app-studio-list-pane [listId]="activeTab.itemId" />
                    }
                    @case ('ai') {
                      <app-studio-ai-pane />
                    }
                    @case ('map') {
                      <app-studio-map-pane />
                    }
                    @case ('form') {
                      <app-studio-form-pane />
                    }
                  }
                } @else {
                  <div
                    class="flex h-full items-center justify-center p-6 text-xs text-base-content/75"
                  >
                    Select an item from the Explorer to open it here.
                  </div>
                }
              </div>
            </div>
          }
        </section>
      </div>

      <footer
        class="flex flex-wrap items-center justify-between gap-2 border-t border-base-300 bg-base-200 px-3 py-1 text-[11px] text-base-content/80"
        aria-label="Workbench status bar"
      >
        <div class="flex flex-wrap items-center gap-3">
          <span
            >Yjs BroadcastChannel: <strong>{{ workspace.syncStatusLabel() }}</strong></span
          >
          <span
            >RAG chunks: <strong>{{ workspace.indexedChunkCount() }}</strong></span
          >
          <span
            >Panes: <strong>{{ workspace.panes().length }}/{{ maxPanes }}</strong></span
          >
        </div>
        <div class="flex items-center gap-3">
          <span>Layout saved via @angular-helpers/storage</span>
          <span>
            {{ workspace.docs().length }} docs · {{ workspace.lists().length }} lists ·
            {{ workspace.pins().length }} pins · {{ workspace.reports().length }} reports
          </span>
        </div>
      </footer>
    </main>
  `,
})
export class StudioComponent {
  readonly workspace = inject(StudioWorkspaceService);
  readonly aiItemId = STUDIO_AI_ITEM_ID;
  readonly mapItemId = STUDIO_MAP_ITEM_ID;
  readonly formItemId = STUDIO_FORM_ITEM_ID;
  readonly maxPanes = STUDIO_MAX_PANES;

  readonly gridClass = computed(() => {
    const count = this.workspace.panes().length;
    if (this.workspace.splitDirection() === 'vertical') {
      return count === 1 ? 'grid-rows-1' : count === 2 ? 'grid-rows-2' : 'grid-rows-3';
    }
    if (count === 1) return 'grid-cols-1';
    if (count === 2) return 'grid-cols-1 lg:grid-cols-2';
    return 'grid-cols-1 lg:grid-cols-3';
  });

  getTab(tabId: string): StudioTab | undefined {
    return this.workspace.resolvedTabs().get(tabId);
  }

  getActiveTab(pane: StudioPane): StudioTab | undefined {
    if (!pane.activeTabId) return undefined;
    return this.workspace.resolvedTabs().get(pane.activeTabId);
  }

  tabKindBadge(kind: StudioItemKind): string {
    switch (kind) {
      case 'doc':
        return 'DOC';
      case 'list':
        return 'LIST';
      case 'map':
        return 'MAP';
      case 'form':
        return 'FORM';
      default:
        return 'AI';
    }
  }

  selectTab(event: Event, pane: StudioPane, tabId: string): void {
    event.stopPropagation();
    this.workspace.selectTab(pane.id, tabId);
  }

  closeTab(event: Event, paneId: string, tabId: string): void {
    event.stopPropagation();
    this.workspace.closeTab(paneId, tabId);
  }

  createNewDoc(): void {
    const nextNumber = this.workspace.docs().length + 1;
    this.workspace.createDocument(`Untitled Note ${nextNumber}`);
  }

  createNewList(): void {
    const nextNumber = this.workspace.lists().length + 1;
    this.workspace.createList(`Checklist ${nextNumber}`);
  }
}
