import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  computed,
  inject,
  viewChild,
} from '@angular/core';
import { injectLiveAnnouncer } from '@angular-helpers/browser-web-apis/a11y';
import { ScrollableRegionDirective } from '../shared/directives/scrollable-region.directive';
import { StudioAiPaneComponent } from './panes/studio-ai-pane.component';
import { StudioDocPaneComponent } from './panes/studio-doc-pane.component';
import { StudioFormPaneComponent } from './panes/studio-form-pane.component';
import { StudioListPaneComponent } from './panes/studio-list-pane.component';
import { StudioMapPaneComponent } from './panes/studio-map-pane.component';
import { StudioTruncatedTitleDirective } from './studio-truncated-title.directive';
import {
  STUDIO_AI_ITEM_ID,
  STUDIO_FORM_ITEM_ID,
  STUDIO_MAP_ITEM_ID,
  STUDIO_MAX_PANES,
  STUDIO_PANE_MIN_PERCENT,
  STUDIO_SIDEBAR_MAX_PX,
  STUDIO_SIDEBAR_MIN_PX,
  StudioWorkspaceService,
} from './studio-workspace.service';
import type { StudioItemKind, StudioPane, StudioTab } from './studio.models';

@Component({
  selector: 'app-studio',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ScrollableRegionDirective,
    StudioTruncatedTitleDirective,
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
            (click)="toggleSidebar()"
          >
            {{ workspace.sidebarOpen() ? 'Hide Explorer' : 'Show Explorer' }}
          </button>
          <button
            type="button"
            class="btn btn-xs btn-outline focus-visible:outline-2 focus-visible:outline-primary"
            [disabled]="workspace.panes().length >= maxPanes"
            (click)="splitActivePane()"
          >
            Split Pane
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-primary"
            (click)="toggleSplitDirection()"
          >
            Layout: {{ workspace.splitDirection() === 'horizontal' ? 'Columns' : 'Rows' }}
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-primary"
            (click)="resetSizes()"
          >
            Reset Sizes
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-primary"
            (click)="resetLayout()"
          >
            Reset Layout
          </button>
        </div>
      </header>

      <div class="flex min-h-0 flex-1 flex-col lg:flex-row overflow-hidden">
        @if (workspace.sidebarOpen()) {
          <aside
            id="studio-explorer-sidebar"
            class="w-full shrink-0 border-b lg:border-b-0 lg:border-r border-base-300 bg-base-200 flex flex-col overflow-y-auto lg:w-[var(--studio-sidebar-w)]"
            [style.--studio-sidebar-w.px]="workspace.sidebarWidth()"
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
                      [appStudioTruncatedTitle]="doc.title"
                      (click)="workspace.openItem('doc', doc.id)"
                    >
                      {{ doc.title }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost px-1 shrink-0 focus-visible:outline-2 focus-visible:outline-primary"
                      [attr.aria-label]="'Open ' + doc.title + ' in split pane'"
                      title="Open in split pane"
                      (click)="openInSplit('doc', doc.id, doc.title)"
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
                      [appStudioTruncatedTitle]="list.title + ' (' + list.items.length + ')'"
                      (click)="workspace.openItem('list', list.id)"
                    >
                      {{ list.title }} ({{ list.items.length }})
                    </button>
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost px-1 shrink-0 focus-visible:outline-2 focus-visible:outline-primary"
                      [attr.aria-label]="'Open ' + list.title + ' in split pane'"
                      title="Open in split pane"
                      (click)="openInSplit('list', list.id, list.title)"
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
                    [appStudioTruncatedTitle]="'Field Map (' + workspace.pins().length + ')'"
                    (click)="workspace.openItem('map', mapItemId)"
                  >
                    Field Map ({{ workspace.pins().length }})
                  </button>
                  <button
                    type="button"
                    class="btn btn-xs btn-ghost px-1 shrink-0 focus-visible:outline-2 focus-visible:outline-primary"
                    aria-label="Open Field Map in split pane"
                    title="Open in split pane"
                    (click)="openInSplit('map', mapItemId, 'Field Map')"
                  >
                    ◫
                  </button>
                </li>
                <li class="flex items-center gap-1 rounded hover:bg-base-300 px-1 py-0.5">
                  <button
                    type="button"
                    class="min-w-0 flex-1 truncate text-left text-xs py-1 focus-visible:outline-2 focus-visible:outline-primary"
                    [appStudioTruncatedTitle]="
                      'AI Field Report (' + workspace.reports().length + ')'
                    "
                    (click)="workspace.openItem('form', formItemId)"
                  >
                    AI Field Report ({{ workspace.reports().length }})
                  </button>
                  <button
                    type="button"
                    class="btn btn-xs btn-ghost px-1 shrink-0 focus-visible:outline-2 focus-visible:outline-primary"
                    aria-label="Open AI Field Report in split pane"
                    title="Open in split pane"
                    (click)="openInSplit('form', formItemId, 'AI Field Report')"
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
                  (click)="openInSplit('ai', aiItemId, 'AI Copilot')"
                >
                  ◫
                </button>
              </div>
            </section>
          </aside>

          <button
            type="button"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize explorer sidebar"
            [attr.aria-valuemin]="sidebarMinPx"
            [attr.aria-valuemax]="sidebarMaxPx"
            [attr.aria-valuenow]="workspace.sidebarWidth()"
            data-testid="sidebar-resizer"
            class="hidden lg:block w-1.5 shrink-0 cursor-col-resize bg-base-300 hover:bg-primary/60 focus-visible:bg-primary focus-visible:outline-2 focus-visible:outline-primary"
            (pointerdown)="startSidebarResize($event)"
            (keydown)="onSidebarResizerKeydown($event)"
          ></button>
        }

        <section
          #paneContainer
          class="flex min-h-0 flex-1 overflow-hidden bg-base-300"
          [class]="containerClass()"
          aria-label="Workbench panes"
        >
          @for (pane of workspace.panes(); track pane.id; let i = $index; let last = $last) {
            <div
              class="flex min-h-0 min-w-0 flex-col bg-base-100 flex-1 lg:flex-none"
              [style.flex-basis.%]="paneSize(i)"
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
                        [appStudioTruncatedTitle]="tab.title"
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
                        (click)="closeTab($event, pane.id, tab.id, tab.title)"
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

            @if (!last) {
              <button
                type="button"
                role="separator"
                [attr.aria-orientation]="
                  workspace.splitDirection() === 'horizontal' ? 'vertical' : 'horizontal'
                "
                [attr.aria-label]="'Resize pane ' + (i + 1) + ' and pane ' + (i + 2)"
                [attr.aria-valuemin]="paneMinPercent"
                [attr.aria-valuemax]="100 - paneMinPercent"
                [attr.aria-valuenow]="paneSize(i)"
                [attr.data-testid]="'pane-resizer-' + i"
                class="hidden lg:block shrink-0 bg-base-300 hover:bg-primary/60 focus-visible:bg-primary focus-visible:outline-2 focus-visible:outline-primary"
                [class.w-1.5]="workspace.splitDirection() === 'horizontal'"
                [class.cursor-col-resize]="workspace.splitDirection() === 'horizontal'"
                [class.h-1.5]="workspace.splitDirection() === 'vertical'"
                [class.cursor-row-resize]="workspace.splitDirection() === 'vertical'"
                (pointerdown)="startPaneResize($event, i)"
                (keydown)="onPaneResizerKeydown($event, i)"
              ></button>
            }
          }
        </section>
      </div>

      <footer
        class="flex flex-wrap items-center justify-between gap-2 border-t border-base-300 bg-base-200 px-3 py-1 text-[11px] text-base-content/80"
        aria-label="Workbench status bar"
      >
        <div class="flex flex-wrap items-center gap-3">
          <span>
            Yjs: <strong>{{ workspace.syncStatusLabel() }}</strong>
          </span>
          <span>
            RAG chunks: <strong>{{ workspace.indexedChunkCount() }}</strong>
          </span>
          <span>
            Panes: <strong>{{ workspace.panes().length }}/{{ maxPanes }}</strong>
          </span>
          <span>Security: <strong>Sanitized</strong></span>
          <span>A11y: <strong>LiveAnnouncer · WCAG 1.4.13</strong></span>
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
  private readonly liveAnnouncer = injectLiveAnnouncer();
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly paneContainerRef = viewChild<ElementRef<HTMLElement>>('paneContainer');

  readonly aiItemId = STUDIO_AI_ITEM_ID;
  readonly mapItemId = STUDIO_MAP_ITEM_ID;
  readonly formItemId = STUDIO_FORM_ITEM_ID;
  readonly maxPanes = STUDIO_MAX_PANES;
  readonly sidebarMinPx = STUDIO_SIDEBAR_MIN_PX;
  readonly sidebarMaxPx = STUDIO_SIDEBAR_MAX_PX;
  readonly paneMinPercent = STUDIO_PANE_MIN_PERCENT;

  private activeDragCleanup: (() => void) | null = null;

  readonly containerClass = computed(() =>
    this.workspace.splitDirection() === 'horizontal' ? 'flex-col lg:flex-row' : 'flex-col',
  );

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.activeDragCleanup?.();
      this.activeDragCleanup = null;
    });
  }

  paneSize(index: number): number {
    const sizes = this.workspace.paneSizes();
    return (
      sizes[index] ?? Math.round((100 / Math.max(1, this.workspace.panes().length)) * 100) / 100
    );
  }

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

  toggleSidebar(): void {
    this.workspace.toggleSidebar();
    this.liveAnnouncer.announce(
      this.workspace.sidebarOpen() ? 'Explorer sidebar shown.' : 'Explorer sidebar hidden.',
    );
  }

  splitActivePane(): void {
    this.workspace.splitActivePane();
    this.liveAnnouncer.announce(`Split view updated to ${this.workspace.panes().length} panes.`);
  }

  toggleSplitDirection(): void {
    this.workspace.toggleSplitDirection();
    this.liveAnnouncer.announce(
      `Pane layout switched to ${this.workspace.splitDirection() === 'horizontal' ? 'columns' : 'rows'}.`,
    );
  }

  resetSizes(): void {
    this.workspace.resetPaneSizes();
    this.liveAnnouncer.announce('Explorer and pane sizes reset to defaults.');
  }

  resetLayout(): void {
    this.workspace.resetLayout();
    this.liveAnnouncer.announce('Workbench layout reset to defaults.');
  }

  openInSplit(kind: StudioItemKind, itemId: string, label: string): void {
    this.workspace.openItem(kind, itemId, { split: true });
    this.liveAnnouncer.announce(`Opened ${label} in a split pane.`);
  }

  selectTab(event: Event, pane: StudioPane, tabId: string): void {
    event.stopPropagation();
    this.workspace.selectTab(pane.id, tabId);
  }

  closeTab(event: Event, paneId: string, tabId: string, title: string): void {
    event.stopPropagation();
    this.workspace.closeTab(paneId, tabId);
    this.liveAnnouncer.announce(`Closed tab ${title}.`);
  }

  createNewDoc(): void {
    const nextNumber = this.workspace.docs().length + 1;
    this.workspace.createDocument(`Untitled Note ${nextNumber}`);
    this.liveAnnouncer.announce(`Created Untitled Note ${nextNumber}.`);
  }

  createNewList(): void {
    const nextNumber = this.workspace.lists().length + 1;
    this.workspace.createList(`Checklist ${nextNumber}`);
    this.liveAnnouncer.announce(`Created Checklist ${nextNumber}.`);
  }

  startSidebarResize(event: PointerEvent): void {
    if (!this.isBrowser) return;
    event.preventDefault();
    this.activeDragCleanup?.();

    const startX = event.clientX;
    const startWidth = this.workspace.sidebarWidth();

    const onMove = (moveEvent: PointerEvent) => {
      this.workspace.setSidebarWidth(startWidth + (moveEvent.clientX - startX));
    };
    const onUp = () => {
      this.activeDragCleanup?.();
      this.activeDragCleanup = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    this.activeDragCleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }

  onSidebarResizerKeydown(event: KeyboardEvent): void {
    const step = event.shiftKey ? 32 : 16;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.workspace.setSidebarWidth(this.workspace.sidebarWidth() - step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.workspace.setSidebarWidth(this.workspace.sidebarWidth() + step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      this.workspace.setSidebarWidth(this.sidebarMinPx);
    } else if (event.key === 'End') {
      event.preventDefault();
      this.workspace.setSidebarWidth(this.sidebarMaxPx);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.resetSizes();
    }
  }

  startPaneResize(event: PointerEvent, leftIndex: number): void {
    if (!this.isBrowser) return;
    const container = this.paneContainerRef()?.nativeElement;
    if (!container) return;

    event.preventDefault();
    this.activeDragCleanup?.();

    const isHorizontal = this.workspace.splitDirection() === 'horizontal';
    const rect = container.getBoundingClientRect();
    const axisSize = isHorizontal ? rect.width : rect.height;
    if (axisSize <= 0) return;

    let lastCoord = isHorizontal ? event.clientX : event.clientY;
    const onMove = (moveEvent: PointerEvent) => {
      const nextCoord = isHorizontal ? moveEvent.clientX : moveEvent.clientY;
      const deltaPercent = ((nextCoord - lastCoord) / axisSize) * 100;
      lastCoord = nextCoord;
      this.workspace.resizePanePair(leftIndex, deltaPercent);
    };
    const onUp = () => {
      this.activeDragCleanup?.();
      this.activeDragCleanup = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    this.activeDragCleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }

  onPaneResizerKeydown(event: KeyboardEvent, leftIndex: number): void {
    const isHorizontal = this.workspace.splitDirection() === 'horizontal';
    const step = event.shiftKey ? 10 : 5;
    if ((isHorizontal && event.key === 'ArrowLeft') || (!isHorizontal && event.key === 'ArrowUp')) {
      event.preventDefault();
      this.workspace.resizePanePair(leftIndex, -step);
    } else if (
      (isHorizontal && event.key === 'ArrowRight') ||
      (!isHorizontal && event.key === 'ArrowDown')
    ) {
      event.preventDefault();
      this.workspace.resizePanePair(leftIndex, step);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.resetSizes();
    }
  }
}
