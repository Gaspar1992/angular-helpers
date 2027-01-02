import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { injectLiveAnnouncer } from '@angular-helpers/browser-web-apis/a11y';
import { DOCS_NAV_LIBRARIES } from '../docs/config/docs-nav.data';
import { DOCS_DEMO_RESOLVER, type DocsDemoSection } from '../docs/services/docs-demo-registry';
import { PackageIconComponent } from '../shared/components/package-icon/package-icon.component';
import { ScrollableRegionDirective } from '../shared/directives/scrollable-region.directive';
import { TruncatedTitleDirective } from '../shared/directives/truncated-title.directive';
import { StudioAiPaneComponent } from './panes/studio-ai-pane.component';
import { StudioDemoPaneComponent } from './panes/studio-demo-pane.component';
import { StudioDocPaneComponent } from './panes/studio-doc-pane.component';
import { StudioDocsViewerPaneComponent } from './panes/studio-docs-viewer-pane.component';
import { StudioFormPaneComponent } from './panes/studio-form-pane.component';
import { StudioListPaneComponent } from './panes/studio-list-pane.component';
import { StudioMapPaneComponent } from './panes/studio-map-pane.component';
import { StudioIconComponent } from './studio-icon.component';
import { StudioQuickOpenComponent } from './studio-quick-open.component';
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
import type {
  StudioDropZone,
  StudioItemKind,
  StudioPane,
  StudioSidebarView,
  StudioTab,
} from './studio.models';

interface DraggedTabState {
  readonly paneId: string;
  readonly tabId: string;
}

interface DropPreviewState {
  readonly paneId: string;
  readonly zone: StudioDropZone;
  readonly beforeTabId?: string;
}

@Component({
  selector: 'app-studio',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ScrollableRegionDirective,
    TruncatedTitleDirective,
    StudioDemoPaneComponent,
    StudioDocPaneComponent,
    StudioDocsViewerPaneComponent,
    StudioListPaneComponent,
    StudioAiPaneComponent,
    StudioMapPaneComponent,
    StudioFormPaneComponent,
    StudioIconComponent,
    PackageIconComponent,
    StudioQuickOpenComponent,
  ],
  host: {
    '(window:keydown)': 'onGlobalKeydown($event)',
  },
  template: `
    <main
      id="main-content"
      class="font-sans antialiased flex h-[calc(100dvh-4rem)] min-h-[34rem] flex-col bg-base-100 text-base-content"
      aria-label="AI Studio workbench"
    >
      <header
        class="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 bg-base-200 px-3 py-2"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="badge badge-sm badge-primary font-mono tracking-tight">AI Studio</span>
          <h1 class="text-[13px] font-medium tracking-tight m-0 truncate text-base-content">
            Multi-pane workspace · @angular-helpers/ai RC
          </h1>
        </div>
        <div class="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="studio-quick-open-trigger"
            class="btn btn-xs btn-outline gap-1.5 font-normal focus-visible:outline-2 focus-visible:outline-primary"
            (click)="quickOpenVisible.set(true)"
          >
            <app-studio-icon name="search" [size]="13" />
            <span>Quick Open</span>
            <kbd class="kbd kbd-xs font-mono text-base-content/75">Ctrl+Shift+P</kbd>
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost gap-1 font-normal focus-visible:outline-2 focus-visible:outline-primary"
            [attr.aria-expanded]="workspace.sidebarOpen()"
            aria-controls="studio-explorer-sidebar"
            (click)="toggleSidebar()"
          >
            <app-studio-icon name="sidebar" [size]="13" />
            <span>{{ workspace.sidebarOpen() ? 'Hide Sidebar' : 'Show Sidebar' }}</span>
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost gap-1 font-normal focus-visible:outline-2 focus-visible:outline-primary"
            [disabled]="workspace.panes().length >= maxPanes"
            (click)="splitActivePane()"
          >
            <app-studio-icon name="split" [size]="13" />
            <span>Split Pane</span>
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost gap-1 font-normal focus-visible:outline-2 focus-visible:outline-primary"
            (click)="toggleSplitDirection()"
          >
            <app-studio-icon name="layout" [size]="13" />
            <span>{{ workspace.splitDirection() === 'horizontal' ? 'Columns' : 'Rows' }}</span>
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost gap-1 font-normal focus-visible:outline-2 focus-visible:outline-primary"
            (click)="resetSizes()"
          >
            <app-studio-icon name="reset" [size]="13" />
            <span>Reset Sizes</span>
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost font-normal focus-visible:outline-2 focus-visible:outline-primary"
            (click)="resetLayout()"
          >
            Reset Layout
          </button>
        </div>
      </header>

      <div class="flex min-h-0 flex-1 flex-col lg:flex-row overflow-hidden">
        <nav
          class="flex shrink-0 flex-row lg:flex-col items-center gap-1 border-b lg:border-b-0 lg:border-r border-base-300 bg-base-200 p-1 lg:w-16"
          aria-label="Activity bar"
        >
          <button
            type="button"
            data-testid="activity-chats"
            class="flex flex-col items-center justify-center gap-1.5 min-h-[54px] w-auto lg:w-full rounded-lg px-2.5 py-2.5 border-b-2 lg:border-b-0 lg:border-l-2 transition-colors focus-visible:outline-2 focus-visible:outline-primary"
            [class.border-primary]="workspace.sidebarOpen() && workspace.sidebarView() === 'chats'"
            [class.bg-primary/15]="workspace.sidebarOpen() && workspace.sidebarView() === 'chats'"
            [class.text-primary]="workspace.sidebarOpen() && workspace.sidebarView() === 'chats'"
            [class.border-transparent]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'chats')
            "
            [class.text-base-content/75]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'chats')
            "
            [class.hover:bg-base-300]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'chats')
            "
            [class.hover:text-base-content]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'chats')
            "
            [attr.aria-pressed]="workspace.sidebarOpen() && workspace.sidebarView() === 'chats'"
            aria-controls="studio-explorer-sidebar"
            (click)="activateView('chats')"
          >
            <app-studio-icon name="chats" [size]="18" />
            <span class="text-[10px] font-medium leading-none">Chats</span>
          </button>
          <button
            type="button"
            data-testid="activity-docs"
            class="flex flex-col items-center justify-center gap-1.5 min-h-[54px] w-auto lg:w-full rounded-lg px-2.5 py-2.5 border-b-2 lg:border-b-0 lg:border-l-2 transition-colors focus-visible:outline-2 focus-visible:outline-primary"
            [class.border-primary]="workspace.sidebarOpen() && workspace.sidebarView() === 'docs'"
            [class.bg-primary/15]="workspace.sidebarOpen() && workspace.sidebarView() === 'docs'"
            [class.text-primary]="workspace.sidebarOpen() && workspace.sidebarView() === 'docs'"
            [class.border-transparent]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'docs')
            "
            [class.text-base-content/75]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'docs')
            "
            [class.hover:bg-base-300]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'docs')
            "
            [class.hover:text-base-content]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'docs')
            "
            [attr.aria-pressed]="workspace.sidebarOpen() && workspace.sidebarView() === 'docs'"
            aria-controls="studio-explorer-sidebar"
            (click)="activateView('docs')"
          >
            <app-studio-icon name="docs" [size]="18" />
            <span class="text-[10px] font-medium leading-none">Docs</span>
          </button>
          <button
            type="button"
            data-testid="activity-explorer"
            class="flex flex-col items-center justify-center gap-1.5 min-h-[54px] w-auto lg:w-full rounded-lg px-2.5 py-2.5 border-b-2 lg:border-b-0 lg:border-l-2 transition-colors focus-visible:outline-2 focus-visible:outline-primary"
            [class.border-primary]="
              workspace.sidebarOpen() && workspace.sidebarView() === 'explorer'
            "
            [class.bg-primary/15]="
              workspace.sidebarOpen() && workspace.sidebarView() === 'explorer'
            "
            [class.text-primary]="workspace.sidebarOpen() && workspace.sidebarView() === 'explorer'"
            [class.border-transparent]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'explorer')
            "
            [class.text-base-content/75]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'explorer')
            "
            [class.hover:bg-base-300]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'explorer')
            "
            [class.hover:text-base-content]="
              !(workspace.sidebarOpen() && workspace.sidebarView() === 'explorer')
            "
            [attr.aria-pressed]="workspace.sidebarOpen() && workspace.sidebarView() === 'explorer'"
            aria-controls="studio-explorer-sidebar"
            (click)="activateView('explorer')"
          >
            <app-studio-icon name="items" [size]="18" />
            <span class="text-[10px] font-medium leading-none">Items</span>
          </button>
        </nav>

        @if (workspace.sidebarOpen()) {
          <aside
            id="studio-explorer-sidebar"
            class="w-full shrink-0 border-b lg:border-b-0 lg:border-r border-base-300 bg-base-200 flex flex-col min-h-0 overflow-hidden lg:w-[var(--studio-sidebar-w)]"
            [style.--studio-sidebar-w.px]="workspace.sidebarWidth()"
            [attr.aria-label]="sidebarAriaLabel()"
          >
            @switch (workspace.sidebarView()) {
              @case ('explorer') {
                <div appScrollableRegion class="flex-1 min-h-0 overflow-y-auto">
                  <section class="p-2.5 border-b border-base-300">
                    <div class="flex items-center justify-between mb-1.5">
                      <h2
                        class="text-[11px] font-semibold uppercase tracking-wider text-base-content/75 m-0"
                      >
                        Documents
                      </h2>
                      <button
                        type="button"
                        class="btn btn-xs btn-ghost gap-1 font-normal focus-visible:outline-2 focus-visible:outline-primary"
                        aria-label="Create new document"
                        (click)="createNewDoc()"
                      >
                        <app-studio-icon name="plus" [size]="12" />
                        <span>Doc</span>
                      </button>
                    </div>
                    <ul class="m-0 p-0 list-none space-y-0.5">
                      @for (doc of workspace.docs(); track doc.id) {
                        <li
                          class="flex items-center gap-1.5 rounded-md hover:bg-base-300 px-1.5 py-0.5 transition-colors"
                        >
                          <app-studio-icon name="doc" [size]="13" class="text-base-content/75" />
                          <button
                            type="button"
                            class="block min-w-0 flex-1 truncate justify-start text-left text-[12.5px] font-normal py-1 focus-visible:outline-2 focus-visible:outline-primary"
                            [appTruncatedTitle]="doc.title"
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
                            <app-studio-icon name="split" [size]="12" />
                          </button>
                        </li>
                      }
                    </ul>
                  </section>

                  <section class="p-2.5 border-b border-base-300">
                    <div class="flex items-center justify-between mb-1.5">
                      <h2
                        class="text-[11px] font-semibold uppercase tracking-wider text-base-content/75 m-0"
                      >
                        Lists
                      </h2>
                      <button
                        type="button"
                        class="btn btn-xs btn-ghost gap-1 font-normal focus-visible:outline-2 focus-visible:outline-primary"
                        aria-label="Create new task list"
                        (click)="createNewList()"
                      >
                        <app-studio-icon name="plus" [size]="12" />
                        <span>List</span>
                      </button>
                    </div>
                    <ul class="m-0 p-0 list-none space-y-0.5">
                      @for (list of workspace.lists(); track list.id) {
                        <li
                          class="flex items-center gap-1.5 rounded-md hover:bg-base-300 px-1.5 py-0.5 transition-colors"
                        >
                          <app-studio-icon name="list" [size]="13" class="text-base-content/75" />
                          <button
                            type="button"
                            class="block min-w-0 flex-1 truncate justify-start text-left text-[12.5px] font-normal py-1 focus-visible:outline-2 focus-visible:outline-primary"
                            [appTruncatedTitle]="list.title + ' (' + list.items.length + ')'"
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
                            <app-studio-icon name="split" [size]="12" />
                          </button>
                        </li>
                      }
                    </ul>
                  </section>

                  <section class="p-2.5">
                    <h2
                      class="text-[11px] font-semibold uppercase tracking-wider text-base-content/75 m-0 mb-1.5"
                    >
                      Views
                    </h2>
                    <ul class="m-0 p-0 list-none space-y-0.5">
                      <li
                        class="flex items-center gap-1.5 rounded-md hover:bg-base-300 px-1.5 py-0.5 transition-colors"
                      >
                        <app-studio-icon name="map" [size]="13" class="text-base-content/75" />
                        <button
                          type="button"
                          class="block min-w-0 flex-1 truncate justify-start text-left text-[12.5px] font-normal py-1 focus-visible:outline-2 focus-visible:outline-primary"
                          [appTruncatedTitle]="'Field Map (' + workspace.pins().length + ')'"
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
                          <app-studio-icon name="split" [size]="12" />
                        </button>
                      </li>
                      <li
                        class="flex items-center gap-1.5 rounded-md hover:bg-base-300 px-1.5 py-0.5 transition-colors"
                      >
                        <app-studio-icon name="form" [size]="13" class="text-base-content/75" />
                        <button
                          type="button"
                          class="block min-w-0 flex-1 truncate justify-start text-left text-[12.5px] font-normal py-1 focus-visible:outline-2 focus-visible:outline-primary"
                          [appTruncatedTitle]="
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
                          <app-studio-icon name="split" [size]="12" />
                        </button>
                      </li>
                    </ul>
                  </section>
                </div>
              }
              @case ('docs') {
                <div class="border-b border-base-300 bg-base-200 p-2.5 space-y-1.5">
                  <span
                    class="text-[11px] font-bold uppercase tracking-wider text-base-content/75 block"
                  >
                    Angular Helpers Docs
                  </span>
                  <label class="sr-only" for="studio-docs-filter">Filter documentation</label>
                  <input
                    id="studio-docs-filter"
                    type="search"
                    class="input input-xs input-bordered w-full bg-base-100"
                    placeholder="Filter packages or APIs…"
                    [value]="docsFilter()"
                    (input)="docsFilter.set($any($event.target).value)"
                  />
                </div>
                <div appScrollableRegion class="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
                  @for (lib of filteredDocsLibs(); track lib.id) {
                    <details
                      class="rounded-md"
                      [open]="hasDocsFilter()"
                      [attr.data-doc-lib]="lib.id"
                    >
                      <summary
                        class="flex cursor-pointer items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] font-medium hover:bg-base-300 transition-colors"
                      >
                        <span class="flex items-center gap-1.5 min-w-0">
                          <app-package-icon [pkg]="lib.id" [size]="16" />
                          <span class="truncate">{{ lib.label }}</span>
                        </span>
                        <span class="text-[10.5px] text-base-content/70 font-mono shrink-0">{{
                          lib.totalItems
                        }}</span>
                      </summary>
                      <div class="ml-2.5 border-l border-base-300 pl-1.5 py-0.5 space-y-0.5">
                        <div
                          class="flex items-center gap-1 rounded-md hover:bg-base-300 px-1.5 py-0.5 transition-colors"
                        >
                          <app-studio-icon name="docs" [size]="12" class="text-base-content/75" />
                          <button
                            type="button"
                            class="block min-w-0 flex-1 truncate justify-start text-left text-[12px] font-medium py-0.5 focus-visible:outline-2 focus-visible:outline-primary"
                            (click)="workspace.openItem('docs', lib.overviewRoute)"
                          >
                            Overview
                          </button>
                          <button
                            type="button"
                            class="btn btn-xs btn-ghost px-1 shrink-0"
                            [attr.aria-label]="'Open ' + lib.label + ' overview in split pane'"
                            (click)="openInSplit('docs', lib.overviewRoute, lib.label)"
                          >
                            <app-studio-icon name="split" [size]="12" />
                          </button>
                        </div>
                        @for (section of lib.sections; track section.title) {
                          <details
                            class="ml-1 border-l border-base-300 pl-1.5"
                            [open]="hasDocsFilter()"
                            [attr.data-doc-section]="section.title"
                          >
                            <summary
                              class="flex cursor-pointer items-center justify-between gap-1 rounded-md px-1.5 py-1 text-[11.5px] font-medium text-base-content/85 hover:bg-base-300 transition-colors"
                            >
                              <span class="flex items-center gap-1.5 min-w-0">
                                <app-studio-icon
                                  name="folder"
                                  [size]="12"
                                  class="text-base-content/75"
                                />
                                <span class="truncate">{{ section.title }}</span>
                              </span>
                              <span class="text-[10px] text-base-content/70 font-mono shrink-0">{{
                                section.items.length
                              }}</span>
                            </summary>
                            <div class="ml-1 border-l border-base-300 pl-1.5 space-y-0.5 pt-0.5">
                              @for (item of section.items; track item.route) {
                                <div
                                  class="flex items-center gap-1 rounded-md hover:bg-base-300 px-1 py-0.5 transition-colors"
                                >
                                  <app-studio-icon
                                    name="doc"
                                    [size]="12"
                                    class="text-base-content/70"
                                  />
                                  <button
                                    type="button"
                                    class="block min-w-0 flex-1 truncate justify-start text-left text-[11.5px] font-normal py-0.5 font-mono focus-visible:outline-2 focus-visible:outline-primary"
                                    [appTruncatedTitle]="item.label"
                                    (click)="workspace.openItem('docs', item.route)"
                                  >
                                    {{ item.label }}
                                  </button>
                                  @if (demoKeyForItem(lib.id, item.route); as demoKey) {
                                    <button
                                      type="button"
                                      class="btn btn-xs btn-ghost px-1 shrink-0 text-primary"
                                      [attr.aria-label]="'Run ' + item.label + ' live demo'"
                                      title="Run live demo"
                                      (click)="openDemo(demoKey, item.label)"
                                    >
                                      <app-studio-icon name="play" [size]="11" />
                                    </button>
                                  }
                                  <button
                                    type="button"
                                    class="btn btn-xs btn-ghost px-1 shrink-0"
                                    [attr.aria-label]="'Open ' + item.label + ' in split pane'"
                                    (click)="openInSplit('docs', item.route, item.label)"
                                  >
                                    <app-studio-icon name="split" [size]="11" />
                                  </button>
                                </div>
                              }
                            </div>
                          </details>
                        }
                      </div>
                    </details>
                  } @empty {
                    <p class="px-2 py-4 text-center text-xs text-base-content/75 m-0">
                      No docs match "{{ docsFilter() }}".
                    </p>
                  }
                </div>
              }
              @default {
                <div
                  class="flex items-center justify-between gap-2 border-b border-base-300 bg-base-200 px-3 py-2"
                >
                  <span class="text-[11px] font-bold uppercase tracking-wider text-base-content/75">
                    AI Chats
                  </span>
                  <button
                    type="button"
                    class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-primary"
                    aria-label="Pop out AI Copilot into a main pane"
                    title="Open in main pane"
                    (click)="openInSplit('ai', aiItemId, 'AI Copilot')"
                  >
                    ◫ Pop-out
                  </button>
                </div>
                <app-studio-ai-pane class="block min-h-0 flex-1" />
              }
            }
          </aside>

          <button
            type="button"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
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
                class="flex items-center gap-1.5 overflow-x-auto border-b border-base-300 bg-base-200 px-2 py-1.5"
                role="tablist"
                [attr.aria-label]="'Pane tabs ' + pane.id"
                (dragover)="onTabBarDragOver($event, pane.id)"
                (drop)="onPaneDrop($event, pane.id)"
              >
                @for (tabId of pane.tabIds; track tabId) {
                  @if (getTab(tabId); as tab) {
                    <div
                      draggable="true"
                      class="flex shrink-0 items-center rounded-t border border-t-2 text-xs cursor-grab active:cursor-grabbing transition-colors"
                      [class.bg-base-100]="pane.activeTabId === tab.id"
                      [class.text-base-content]="pane.activeTabId === tab.id"
                      [class.font-semibold]="pane.activeTabId === tab.id"
                      [class.border-t-primary]="pane.activeTabId === tab.id"
                      [class.border-base-300]="true"
                      [class.bg-base-200]="pane.activeTabId !== tab.id"
                      [class.text-base-content/75]="pane.activeTabId !== tab.id"
                      [class.border-t-transparent]="pane.activeTabId !== tab.id"
                      [class.border-l-4]="
                        dropPreview()?.beforeTabId === tab.id && dropPreview()?.paneId === pane.id
                      "
                      [class.border-l-primary]="
                        dropPreview()?.beforeTabId === tab.id && dropPreview()?.paneId === pane.id
                      "
                      [class.opacity-50]="
                        draggedTab()?.tabId === tab.id && draggedTab()?.paneId === pane.id
                      "
                      (dragstart)="onTabDragStart($event, pane.id, tab.id)"
                      (dragend)="onTabDragEnd()"
                      (dragover)="onTabDragOver($event, pane.id, tab.id)"
                      (drop)="onTabDrop($event, pane.id, tab.id)"
                    >
                      <button
                        type="button"
                        role="tab"
                        class="flex items-center gap-1.5 px-2.5 py-1.5 max-w-48 truncate text-[12.5px] focus-visible:outline-2 focus-visible:outline-primary"
                        [attr.aria-selected]="pane.activeTabId === tab.id"
                        [attr.data-tab-id]="tab.id"
                        [appTruncatedTitle]="tab.title"
                        (click)="selectTab($event, pane, tab.id)"
                        (keydown)="onTabKeydown($event, pane.id, tab.id)"
                      >
                        <app-studio-icon
                          [name]="tab.kind"
                          [size]="13"
                          class="text-base-content/75"
                        />
                        <span class="truncate">{{ tab.title }}</span>
                      </button>
                      <button
                        type="button"
                        class="px-1.5 py-1 text-base-content/75 hover:text-error focus-visible:outline-2 focus-visible:outline-primary"
                        [attr.aria-label]="'Close tab ' + tab.title"
                        (click)="closeTab($event, pane.id, tab.id, tab.title)"
                      >
                        <app-studio-icon name="close" [size]="12" />
                      </button>
                    </div>
                  }
                }
              </div>

              <div
                class="relative min-h-0 flex-1 overflow-hidden"
                (dragover)="onPaneDragOver($event, pane.id)"
                (dragleave)="onPaneDragLeave($event, pane.id)"
                (drop)="onPaneDrop($event, pane.id)"
              >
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
                    @case ('docs') {
                      <app-studio-docs-viewer-pane [docRoute]="activeTab.itemId" />
                    }
                    @case ('demo') {
                      <app-studio-demo-pane [demoKey]="activeTab.itemId" />
                    }
                  }
                } @else {
                  <div
                    class="flex h-full items-center justify-center p-6 text-xs text-base-content/75"
                  >
                    Select an item from the Explorer or drop a tab here.
                  </div>
                }

                @if (dropPreview(); as preview) {
                  @if (preview.paneId === pane.id && !preview.beforeTabId) {
                    <div
                      data-testid="drop-zone-preview"
                      aria-hidden="true"
                      class="pointer-events-none absolute z-30 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/15"
                      [class]="dropOverlayClass(preview.zone)"
                    >
                      <span class="badge badge-primary font-semibold">
                        {{ dropZoneLabel(preview.zone) }}
                      </span>
                    </div>
                  }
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
          <span>A11y: <strong>LiveAnnouncer · WCAG 1.4.13 · Shift+←/→ Tabs</strong></span>
        </div>
        <div class="flex items-center gap-3">
          <span>Layout saved via @angular-helpers/storage</span>
          <span>
            {{ workspace.docs().length }} docs · {{ workspace.lists().length }} lists ·
            {{ workspace.pins().length }} pins · {{ workspace.reports().length }} reports
          </span>
        </div>
      </footer>
      <app-studio-quick-open [open]="quickOpenVisible()" (closed)="quickOpenVisible.set(false)" />
    </main>
  `,
})
export class StudioComponent {
  readonly workspace = inject(StudioWorkspaceService);
  private readonly demoResolver = inject(DOCS_DEMO_RESOLVER);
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

  readonly draggedTab = signal<DraggedTabState | null>(null);
  readonly dropPreview = signal<DropPreviewState | null>(null);
  readonly docsFilter = signal('');
  readonly quickOpenVisible = signal(false);

  onGlobalKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'p') {
      event.preventDefault();
      this.quickOpenVisible.update((visible) => !visible);
    }
  }

  readonly sidebarAriaLabel = computed(() => {
    const view = this.workspace.sidebarView();
    if (view === 'chats') return 'AI Chats sidebar';
    if (view === 'docs') return 'Angular Helpers Docs sidebar';
    return 'Workspace explorer';
  });

  readonly hasDocsFilter = computed(() => this.docsFilter().trim().length > 0);

  readonly filteredDocsLibs = computed(() => {
    const q = this.docsFilter().trim().toLowerCase();
    return DOCS_NAV_LIBRARIES.map((lib) => {
      if (!q) {
        const totalItems = lib.sections.reduce((acc, s) => acc + s.items.length, 0);
        return {
          id: lib.id,
          label: lib.label,
          overviewRoute: lib.overviewRoute,
          sections: lib.sections,
          totalItems,
        };
      }
      const libMatches = lib.label.toLowerCase().includes(q) || lib.id.toLowerCase().includes(q);
      const matchingSections = libMatches
        ? lib.sections
        : lib.sections
            .map((section) => {
              const sectionMatches = section.title.toLowerCase().includes(q);
              const items = sectionMatches
                ? section.items
                : section.items.filter(
                    (item) =>
                      item.label.toLowerCase().includes(q) || item.route.toLowerCase().includes(q),
                  );
              if (!sectionMatches && items.length === 0) {
                return null;
              }
              return { title: section.title, items };
            })
            .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
      if (!libMatches && matchingSections.length === 0) {
        return null;
      }
      const totalItems = matchingSections.reduce((acc, s) => acc + s.items.length, 0);
      return {
        id: lib.id,
        label: lib.label,
        overviewRoute: lib.overviewRoute,
        sections: matchingSections,
        totalItems,
      };
    }).filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  });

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

  dropOverlayClass(zone: StudioDropZone): string {
    if (zone === 'split-left') return 'inset-y-2 left-2 right-1/2';
    if (zone === 'split-right') return 'inset-y-2 left-1/2 right-2';
    return 'inset-2';
  }

  dropZoneLabel(zone: StudioDropZone): string {
    if (zone === 'split-left') return 'Split left';
    if (zone === 'split-right') return 'Split right';
    return 'Move tab here';
  }

  getTab(tabId: string): StudioTab | undefined {
    return this.workspace.resolvedTabs().get(tabId);
  }

  getActiveTab(pane: StudioPane): StudioTab | undefined {
    const resolved = this.workspace.resolvedTabs();
    if (pane.activeTabId) {
      const match = resolved.get(pane.activeTabId);
      if (match) return match;
    }
    for (const tabId of pane.tabIds) {
      const fallback = resolved.get(tabId);
      if (fallback) return fallback;
    }
    return undefined;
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
      case 'docs':
        return 'DOCS';
      case 'demo':
        return 'DEMO';
      default:
        return 'AI';
    }
  }

  demoKeyForItem(section: string, route: string): string | null {
    const clean = route.replace(/^\/+/, '').replace(/\/+$/, '');
    const parts = clean.split('/');
    const slug = parts[2];
    if (!slug) return null;
    const entry = this.demoResolver(section as DocsDemoSection, slug);
    return entry ? `${section}/${slug}` : null;
  }

  openDemo(demoKey: string, label: string): void {
    this.workspace.openItem('demo', demoKey, { split: true });
    this.liveAnnouncer.announce(`Opened ${label} live demo.`);
  }

  activateView(view: StudioSidebarView): void {
    this.workspace.activateSidebarView(view);
    if (!this.workspace.sidebarOpen()) {
      this.liveAnnouncer.announce('Sidebar hidden.');
    } else {
      this.liveAnnouncer.announce(
        view === 'explorer'
          ? 'Items sidebar active.'
          : view === 'docs'
            ? 'Docs sidebar active.'
            : 'AI Chats sidebar active.',
      );
    }
  }

  toggleSidebar(): void {
    this.workspace.toggleSidebar();
    this.liveAnnouncer.announce(
      this.workspace.sidebarOpen() ? 'Sidebar shown.' : 'Sidebar hidden.',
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
    this.liveAnnouncer.announce('Sidebar and pane sizes reset to defaults.');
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

  onTabDragStart(event: DragEvent, paneId: string, tabId: string): void {
    this.draggedTab.set({ paneId, tabId });
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', tabId);
    }
  }

  onTabDragEnd(): void {
    this.draggedTab.set(null);
    this.dropPreview.set(null);
  }

  onTabDragOver(event: DragEvent, paneId: string, beforeTabId: string): void {
    const dragged = this.draggedTab();
    if (!dragged || (dragged.paneId === paneId && dragged.tabId === beforeTabId)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.dropPreview.set({ paneId, zone: 'center', beforeTabId });
  }

  onTabBarDragOver(event: DragEvent, paneId: string): void {
    if (!this.draggedTab()) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.dropPreview.set({ paneId, zone: 'center' });
  }

  onTabDrop(event: DragEvent, targetPaneId: string, beforeTabId: string): void {
    const dragged = this.draggedTab();
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();

    const targetPane = this.workspace.panes().find((p) => p.id === targetPaneId);
    const targetIndex = targetPane?.tabIds.indexOf(beforeTabId) ?? 0;
    this.workspace.moveTab(dragged.paneId, dragged.tabId, targetPaneId, Math.max(0, targetIndex));
    this.liveAnnouncer.announce('Moved tab.');
    this.onTabDragEnd();
  }

  onPaneDragOver(event: DragEvent, paneId: string): void {
    if (!this.draggedTab()) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    const target = event.currentTarget as HTMLElement | null;
    if (!target) {
      this.dropPreview.set({ paneId, zone: 'center' });
      return;
    }

    const canSplit = this.workspace.panes().length < this.maxPanes;
    let zone: StudioDropZone = 'center';
    if (canSplit) {
      const rect = target.getBoundingClientRect();
      const relX = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
      if (relX <= 0.28) {
        zone = 'split-left';
      } else if (relX >= 0.72) {
        zone = 'split-right';
      }
    }
    this.dropPreview.set({ paneId, zone });
  }

  onPaneDragLeave(event: DragEvent, paneId: string): void {
    const current = event.currentTarget as HTMLElement | null;
    const related = event.relatedTarget as Node | null;
    if (current && related && current.contains(related)) {
      return;
    }
    if (this.dropPreview()?.paneId === paneId) {
      this.dropPreview.set(null);
    }
  }

  onPaneDrop(event: DragEvent, targetPaneId: string): void {
    const dragged = this.draggedTab();
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();

    const preview = this.dropPreview();
    const zone = preview?.paneId === targetPaneId ? preview.zone : 'center';
    if (zone === 'split-left' || zone === 'split-right') {
      this.workspace.splitTabToPane(
        dragged.paneId,
        dragged.tabId,
        targetPaneId,
        zone === 'split-left' ? 'left' : 'right',
      );
      this.liveAnnouncer.announce(
        `Split tab into new pane on the ${zone === 'split-left' ? 'left' : 'right'}.`,
      );
    } else {
      this.workspace.moveTab(dragged.paneId, dragged.tabId, targetPaneId);
      this.liveAnnouncer.announce('Moved tab into pane.');
    }
    this.onTabDragEnd();
  }

  onTabKeydown(event: KeyboardEvent, paneId: string, tabId: string): void {
    if (!event.shiftKey) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const msg = this.workspace.moveTabByStep(paneId, tabId, -1);
      if (msg) {
        this.liveAnnouncer.announce(msg);
        this.refocusTab(tabId);
      }
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      const msg = this.workspace.moveTabByStep(paneId, tabId, 1);
      if (msg) {
        this.liveAnnouncer.announce(msg);
        this.refocusTab(tabId);
      }
    }
  }

  private refocusTab(tabId: string): void {
    if (!this.isBrowser) return;
    const focusTarget = () => {
      const container = this.paneContainerRef()?.nativeElement;
      const tabs = container?.querySelectorAll<HTMLButtonElement>('[role="tab"][data-tab-id]');
      if (!tabs) return;
      for (const tabEl of tabs) {
        if (tabEl.dataset['tabId'] === tabId) {
          tabEl.focus();
          break;
        }
      }
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(focusTarget);
    } else {
      setTimeout(focusTarget, 0);
    }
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
