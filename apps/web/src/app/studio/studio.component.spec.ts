import { TestBed } from '@angular/core/testing';
import { withControls } from '@angular-helpers/openlayers/controls';
import { provideOpenLayers } from '@angular-helpers/openlayers/core';
import { withLayers } from '@angular-helpers/openlayers/layers';
import { provideInputSanitizer } from '@angular-helpers/security/sanitization';
import { YjsDocService } from '@angular-helpers/yjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { provideAiDemo } from '../demo/ai/ai-demo-fallback.provider';
import { StudioComponent } from './studio.component';
import {
  STUDIO_FORM_ITEM_ID,
  STUDIO_MAP_ITEM_ID,
  STUDIO_STORAGE_KEY,
  StudioWorkspaceService,
} from './studio-workspace.service';

describe('StudioComponent', () => {
  beforeEach(() => {
    globalThis.localStorage?.removeItem(STUDIO_STORAGE_KEY);
    TestBed.configureTestingModule({
      imports: [StudioComponent],
      providers: [
        provideAiDemo(),
        provideOpenLayers(withLayers(), withControls()),
        provideInputSanitizer(),
        YjsDocService,
        StudioWorkspaceService,
      ],
    });
  });

  it('renders the VS Code-style multi-pane workbench with 2 panes by default', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('main#main-content')).not.toBeNull();
    expect(host.querySelectorAll('[data-pane-id]').length).toBe(2);
    expect(host.querySelectorAll('[role="tab"]').length).toBe(3);
  });

  it('opens AI Copilot tab when clicked in the Explorer and toggles split direction', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    const workspace = TestBed.inject(StudioWorkspaceService);
    fixture.detectChanges();

    workspace.openItem('ai', 'copilot');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-studio-ai-pane')).not.toBeNull();

    workspace.toggleSplitDirection();
    fixture.detectChanges();
    expect(workspace.splitDirection()).toBe('vertical');
  });

  it('splits into a third pane and hides/shows the Explorer sidebar', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    const workspace = TestBed.inject(StudioWorkspaceService);
    fixture.detectChanges();

    workspace.splitActivePane();
    workspace.toggleSidebar();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-pane-id]').length).toBe(3);
    expect(host.querySelector('#studio-explorer-sidebar')).toBeNull();
  });

  it('opens Field Map and AI Field Report panes inside the workbench', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    const workspace = TestBed.inject(StudioWorkspaceService);
    fixture.detectChanges();

    workspace.openItem('map', STUDIO_MAP_ITEM_ID);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-studio-map-pane')).not.toBeNull();

    workspace.openItem('form', STUDIO_FORM_ITEM_ID);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-studio-form-pane')).not.toBeNull();
  });

  it('renders accessible resize separators and resizes via keyboard arrows', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    const workspace = TestBed.inject(StudioWorkspaceService);
    fixture.detectChanges();

    const sidebarResizer = fixture.nativeElement.querySelector(
      '[data-testid="sidebar-resizer"]',
    ) as HTMLElement;
    const paneResizer = fixture.nativeElement.querySelector(
      '[data-testid="pane-resizer-0"]',
    ) as HTMLElement;
    expect(sidebarResizer).not.toBeNull();
    expect(paneResizer).not.toBeNull();

    const initialSidebar = workspace.sidebarWidth();
    sidebarResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(workspace.sidebarWidth()).toBeGreaterThan(initialSidebar);

    paneResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(workspace.paneSizes()[0]).toBe(55);
  });

  it('switches the Activity Bar to AI Chats sidebar and moves tabs with Shift+ArrowRight', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    const workspace = TestBed.inject(StudioWorkspaceService);
    fixture.detectChanges();

    const chatsBtn = fixture.nativeElement.querySelector(
      '[data-testid="activity-chats"]',
    ) as HTMLButtonElement;
    chatsBtn.click();
    fixture.detectChanges();

    expect(workspace.sidebarView()).toBe('chats');
    expect(
      fixture.nativeElement.querySelector('#studio-explorer-sidebar app-studio-ai-pane'),
    ).not.toBeNull();

    const firstTab = fixture.nativeElement.querySelector('[role="tab"]') as HTMLElement;
    const beforeFirstTabId = workspace.panes()[0].tabIds[0];
    firstTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true }));
    fixture.detectChanges();
    expect(workspace.panes()[0].tabIds[1]).toBe(beforeFirstTabId);

    const movedTab = fixture.nativeElement.querySelector(
      `[role="tab"][data-tab-id="${beforeFirstTabId}"]`,
    ) as HTMLElement;
    movedTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true }));
    fixture.detectChanges();
    expect(workspace.panes()[0].tabIds[0]).toBe(beforeFirstTabId);
  });

  it('handles tab drag-and-drop previews, drops, resizer keys, and toolbar actions', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    const workspace = TestBed.inject(StudioWorkspaceService);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    const [pane1, pane2] = workspace.panes();
    const firstTabId = pane1.tabIds[0];
    const secondTabId = pane1.tabIds[1];

    expect(cmp.dropOverlayClass('split-left')).toContain('left-2');
    expect(cmp.dropOverlayClass('split-right')).toContain('right-2');
    expect(cmp.dropOverlayClass('center')).toBe('inset-2');
    expect(cmp.dropZoneLabel('split-left')).toBe('Split left');
    expect(cmp.dropZoneLabel('split-right')).toBe('Split right');
    expect(cmp.dropZoneLabel('center')).toBe('Move tab here');

    const fakeEvent = (clientX = 50, clientY = 50) =>
      ({
        clientX,
        clientY,
        preventDefault: () => {},
        stopPropagation: () => {},
        dataTransfer: { effectAllowed: '', dropEffect: '', setData: () => {} },
        currentTarget: {
          getBoundingClientRect: () => ({ left: 0, width: 200, top: 0, height: 200 }),
          contains: () => false,
        },
        relatedTarget: null,
      }) as unknown as DragEvent;

    cmp.onTabDragStart(fakeEvent(), pane1.id, firstTabId);
    cmp.onTabDragOver(fakeEvent(), pane1.id, secondTabId);
    cmp.onTabBarDragOver(fakeEvent(), pane2.id);
    cmp.onTabDrop(fakeEvent(), pane1.id, secondTabId);

    cmp.onTabDragStart(fakeEvent(), pane1.id, firstTabId);
    cmp.onPaneDragOver(fakeEvent(10), pane2.id);
    expect(cmp.dropPreview()?.zone).toBe('split-left');
    cmp.onPaneDragOver(fakeEvent(190), pane2.id);
    expect(cmp.dropPreview()?.zone).toBe('split-right');
    cmp.onPaneDragLeave(fakeEvent(), pane2.id);
    expect(cmp.dropPreview()).toBeNull();

    cmp.onPaneDragOver(fakeEvent(100), pane2.id);
    cmp.onPaneDrop(fakeEvent(100), pane2.id);
    expect(cmp.draggedTab()).toBeNull();

    // Keyboard resizer shortcuts
    cmp.onSidebarResizerKeydown(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    cmp.onSidebarResizerKeydown(new KeyboardEvent('keydown', { key: 'Home' }));
    expect(workspace.sidebarWidth()).toBe(180);
    cmp.onSidebarResizerKeydown(new KeyboardEvent('keydown', { key: 'End' }));
    expect(workspace.sidebarWidth()).toBe(420);
    cmp.onSidebarResizerKeydown(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(workspace.sidebarWidth()).toBe(240);

    cmp.onPaneResizerKeydown(new KeyboardEvent('keydown', { key: 'ArrowLeft' }), 0);
    cmp.onPaneResizerKeydown(new KeyboardEvent('keydown', { key: 'ArrowRight' }), 0);
    cmp.onPaneResizerKeydown(new KeyboardEvent('keydown', { key: 'Enter' }), 0);

    // Toolbar actions
    cmp.activateView('explorer');
    cmp.toggleSidebar();
    cmp.toggleSplitDirection();
    cmp.onPaneResizerKeydown(new KeyboardEvent('keydown', { key: 'ArrowUp' }), 0);
    cmp.onPaneResizerKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }), 0);
    cmp.createNewDoc();
    cmp.createNewList();
    cmp.resetSizes();
    cmp.resetLayout();
    expect(workspace.panes().length).toBe(2);
  });

  it('orders Activity Bar as Chats -> Docs -> Items and filters documentation', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    const workspace = TestBed.inject(StudioWorkspaceService);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    const activityButtons = Array.from(
      fixture.nativeElement.querySelectorAll('nav[aria-label="Activity bar"] button'),
    ).map((el) => (el as HTMLElement).getAttribute('data-testid'));
    expect(activityButtons).toEqual(['activity-chats', 'activity-docs', 'activity-explorer']);

    cmp.activateView('docs');
    fixture.detectChanges();
    expect(workspace.sidebarView()).toBe('docs');
    expect(cmp.sidebarAriaLabel()).toBe('Angular Helpers Docs sidebar');

    cmp.docsFilter.set('openlayers');
    fixture.detectChanges();
    expect(cmp.filteredDocsLibs().some((lib) => lib.id === 'openlayers')).toBe(true);
    expect(fixture.nativeElement.querySelectorAll('[data-doc-section]').length).toBeGreaterThan(0);

    // Filter by section title directly
    cmp.docsFilter.set('Built-in AI Tasks');
    fixture.detectChanges();
    const aiLib = cmp.filteredDocsLibs().find((lib) => lib.id === 'ai');
    expect(aiLib).toBeDefined();
    expect(aiLib?.sections.map((s) => s.title)).toContain('Built-in AI Tasks');
    expect(
      fixture.nativeElement.querySelector('[data-doc-section="Built-in AI Tasks"]'),
    ).not.toBeNull();

    cmp.docsFilter.set('zzz-no-match-xyz');
    fixture.detectChanges();
    expect(cmp.filteredDocsLibs().length).toBe(0);

    workspace.openItem('docs', '/docs/ai');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-studio-docs-viewer-pane')).not.toBeNull();
    expect(cmp.tabKindBadge('docs')).toBe('DOCS');

    // Demo pane integration
    expect(cmp.tabKindBadge('demo')).toBe('DEMO');
    expect(cmp.demoKeyForItem('browser-web-apis', '/docs/browser-web-apis/clipboard')).toBe(
      'browser-web-apis/clipboard',
    );
    expect(cmp.demoKeyForItem('browser-web-apis', '/docs/browser-web-apis')).toBeNull();
    cmp.openDemo('browser-web-apis/clipboard', 'Clipboard');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-studio-demo-pane')).not.toBeNull();

    // Quick Open shortcut (Ctrl+Shift+P) and crisp SVG Activity Bar icons
    expect(
      fixture.nativeElement.querySelectorAll('nav[aria-label="Activity bar"] button svg').length,
    ).toBe(3);
    expect(cmp.quickOpenVisible()).toBe(false);
    cmp.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true }));
    fixture.detectChanges();
    expect(cmp.quickOpenVisible()).toBe(true);
    expect(
      fixture.nativeElement.querySelector('[data-testid="studio-quick-open-dialog"]'),
    ).not.toBeNull();
  });
});
