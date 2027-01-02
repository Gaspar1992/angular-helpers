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
});
