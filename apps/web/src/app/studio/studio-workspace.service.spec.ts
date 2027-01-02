import { TestBed } from '@angular/core/testing';
import { YjsDocService } from '@angular-helpers/yjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { provideAiDemo } from '../demo/ai/ai-demo-fallback.provider';
import { createStudioTools } from './studio-tools';
import {
  STUDIO_AI_ITEM_ID,
  STUDIO_MAX_PANES,
  STUDIO_STORAGE_KEY,
  StudioWorkspaceService,
} from './studio-workspace.service';

describe('StudioWorkspaceService', () => {
  beforeEach(() => {
    globalThis.localStorage?.removeItem(STUDIO_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [provideAiDemo(), YjsDocService, StudioWorkspaceService],
    });
  });

  it('seeds initial documents, task list, and opens 2 side-by-side panes by default', () => {
    const service = TestBed.inject(StudioWorkspaceService);
    expect(service.docs().length).toBe(2);
    expect(service.lists().length).toBe(1);
    expect(service.panes().length).toBe(2);
    expect(service.splitDirection()).toBe('horizontal');
  });

  it('supports opening items in split panes up to STUDIO_MAX_PANES and closing empty panes', () => {
    const service = TestBed.inject(StudioWorkspaceService);
    service.openItem('ai', STUDIO_AI_ITEM_ID, { split: true });
    expect(service.panes().length).toBe(STUDIO_MAX_PANES);

    // Extra split should cap at STUDIO_MAX_PANES
    service.openItem('ai', STUDIO_AI_ITEM_ID, { split: true });
    expect(service.panes().length).toBe(STUDIO_MAX_PANES);

    const lastPane = service.panes()[2];
    service.closeTab(lastPane.id, lastPane.tabIds[0]);
    expect(service.panes().length).toBe(2);
  });

  it('creates, updates, and deletes documents and task items via Yjs', () => {
    const service = TestBed.inject(StudioWorkspaceService);
    const createdDoc = service.createDocument('Scratchpad', '# Scratchpad\n\nHello studio');
    expect(service.getDocumentById(createdDoc.id)?.title).toBe('Scratchpad');

    service.updateDocument(createdDoc.id, { title: 'Updated Scratchpad' });
    expect(service.getDocumentById(createdDoc.id)?.title).toBe('Updated Scratchpad');

    const listId = service.lists()[0].id;
    const task = service.addTask(listId, 'Verify split panes', 'high');
    expect(task).not.toBeNull();
    expect(service.toggleTask(listId, task!.id)).toBe(true);
    expect(service.getListById(listId)?.items.find((i) => i.id === task!.id)?.done).toBe(true);

    service.deleteTask(listId, task!.id);
    expect(service.getListById(listId)?.items.some((i) => i.id === task!.id)).toBe(false);

    service.deleteDocument(createdDoc.id);
    expect(service.getDocumentById(createdDoc.id)).toBeUndefined();
  });

  it('exposes working RAG search and workspace AI tools', async () => {
    const service = TestBed.inject(StudioWorkspaceService);
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 20));

    const tools = createStudioTools(service);
    const searchTool = tools.find((t) => t.name === 'search_workspace_docs')!;
    const searchResult = (await searchTool.execute({ query: 'architecture RAG' })) as {
      count: number;
      hits: readonly { title: string }[];
    };
    expect(searchResult.count).toBeGreaterThan(0);

    const addTaskTool = tools.find((t) => t.name === 'add_task_item')!;
    const taskResult = (await addTaskTool.execute({
      title: 'Added by tool',
      priority: 'high',
    })) as { added: boolean };
    expect(taskResult.added).toBe(true);

    const toggleTool = tools.find((t) => t.name === 'toggle_task_item')!;
    const toggleResult = (await toggleTool.execute({ query: 'Added by tool' })) as {
      toggled: boolean;
      done: boolean;
    };
    expect(toggleResult.toggled).toBe(true);
    expect(toggleResult.done).toBe(true);
  });

  it('supports Yjs map pins, field reports, and Phase 2 AI tools', async () => {
    const service = TestBed.inject(StudioWorkspaceService);
    expect(service.pins().length).toBe(3);
    expect(service.reports().length).toBe(1);

    const tools = createStudioTools(service);
    const addPinTool = tools.find((t) => t.name === 'add_map_pin')!;
    const pinResult = (await addPinTool.execute({
      title: 'Barcelona Office',
      lon: 2.1734,
      lat: 41.3851,
      category: 'site',
    })) as { added: boolean; pin: { id: string } };
    expect(pinResult.added).toBe(true);
    expect(service.pins().length).toBe(4);
    expect(service.selectedPinId()).toBe(pinResult.pin.id);

    const focusTool = tools.find((t) => t.name === 'focus_map_pin')!;
    const focusResult = (await focusTool.execute({ query: 'Madrid' })) as { focused: boolean };
    expect(focusResult.focused).toBe(true);

    service.deleteMapPin(pinResult.pin.id);
    expect(service.pins().length).toBe(3);

    const report = service.saveFieldReport({
      title: 'RC Verification',
      locationName: 'Madrid HQ',
      severity: 'medium',
      summary: 'Verified OpenLayers and AI Forms panes.',
    });
    expect(service.reports()[0].id).toBe(report.id);

    const openFormTool = tools.find((t) => t.name === 'open_field_report_form')!;
    const formResult = (await openFormTool.execute({ split: false })) as { opened: boolean };
    expect(formResult.opened).toBe(true);
  });

  it('clamps resizable sidebar width and pane percentages while keeping total at 100%', () => {
    const service = TestBed.inject(StudioWorkspaceService);
    service.setSidebarWidth(999);
    expect(service.sidebarWidth()).toBe(420);

    service.setSidebarWidth(50);
    expect(service.sidebarWidth()).toBe(180);

    expect(service.paneSizes()).toEqual([50, 50]);
    service.resizePanePair(0, 15);
    expect(service.paneSizes()).toEqual([65, 35]);

    service.resizePanePair(0, 100);
    expect(service.paneSizes()).toEqual([80, 20]);

    service.resetPaneSizes();
    expect(service.sidebarWidth()).toBe(240);
    expect(service.paneSizes()).toEqual([50, 50]);
  });

  it('switches sidebar view between explorer and chats and supports tab drag/move/split', async () => {
    const service = TestBed.inject(StudioWorkspaceService);
    expect(service.sidebarView()).toBe('explorer');

    service.activateSidebarView('chats');
    expect(service.sidebarView()).toBe('chats');
    expect(service.sidebarOpen()).toBe(true);

    // Clicking active view toggles sidebar closed
    service.activateSidebarView('chats');
    expect(service.sidebarOpen()).toBe(false);

    const [pane1, pane2] = service.panes();
    const firstTab = pane1.tabIds[0];
    const secondTab = pane1.tabIds[1];

    // Same-pane reorder
    service.moveTab(pane1.id, firstTab, pane1.id, 1);
    expect(service.panes()[0].tabIds).toEqual([secondTab, firstTab]);

    // Split tab into a new pane on the right
    service.splitTabToPane(pane1.id, firstTab, pane2.id, 'right');
    expect(service.panes().length).toBe(3);
    expect(service.panes()[2].tabIds).toEqual([firstTab]);
    const sourceAfterSplit = service.panes().find((p) => p.id === pane1.id)!;
    expect(sourceAfterSplit.activeTabId).not.toBeNull();
    expect(sourceAfterSplit.tabIds).toContain(sourceAfterSplit.activeTabId);

    // Keyboard step move back left moves into neighbor pane and cleans empty pane
    const msg = service.moveTabByStep(service.panes()[2].id, firstTab, -1);
    expect(msg).toContain('pane');
    expect(service.panes().length).toBe(2);

    // Move left out of bounds returns null
    expect(
      service.moveTabByStep(service.panes()[0].id, service.panes()[0].tabIds[0], -1),
    ).toBeNull();
    // Invalid moveTab / setSidebarView / splitTabToPane left
    service.setSidebarView('chats');
    expect(service.sidebarView()).toBe('chats');
    service.moveTab('missing', 'tab', pane1.id);
    service.splitTabToPane(
      service.panes()[0].id,
      service.panes()[0].tabIds[0],
      service.panes()[0].id,
      'left',
    );
    expect(service.panes().length).toBeGreaterThanOrEqual(2);

    // Cover remaining studio-tools branches
    const tools = createStudioTools(service);
    const createDoc = tools.find((t) => t.name === 'create_document')!;
    const created = (await createDoc.execute({ title: 'Tool Note', content: 'Body' })) as {
      opened: boolean;
    };
    expect(created.opened).toBe(true);

    const openPane = tools.find((t) => t.name === 'open_workspace_pane')!;
    expect(((await openPane.execute({ kind: 'map' })) as { opened: boolean }).opened).toBe(true);
    expect(((await openPane.execute({ kind: 'form' })) as { opened: boolean }).opened).toBe(true);
    expect(
      (
        (await openPane.execute({ kind: 'doc', query: 'Tool Note', split: false })) as {
          opened: boolean;
        }
      ).opened,
    ).toBe(true);
    expect(
      ((await openPane.execute({ kind: 'doc', query: 'nonexistent-doc' })) as { opened: boolean })
        .opened,
    ).toBe(false);
    expect(
      (
        (await openPane.execute({ kind: 'list', query: 'Release', split: false })) as {
          opened: boolean;
        }
      ).opened,
    ).toBe(true);
    expect(
      ((await openPane.execute({ kind: 'list', query: 'nonexistent-list' })) as { opened: boolean })
        .opened,
    ).toBe(false);

    const toggleTask = tools.find((t) => t.name === 'toggle_task_item')!;
    expect(((await toggleTask.execute({ query: 'nope' })) as { toggled: boolean }).toggled).toBe(
      false,
    );

    const focusPin = tools.find((t) => t.name === 'focus_map_pin')!;
    expect(((await focusPin.execute({ query: 'nope' })) as { focused: boolean }).focused).toBe(
      false,
    );
  });

  it('indexes real Angular Helpers docs, manages chat threads, and reports geocoding limitation', async () => {
    const service = TestBed.inject(StudioWorkspaceService);
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 30));

    // Real docs RAG search
    const tools = createStudioTools(service);
    const docsTool = tools.find((t) => t.name === 'search_angular_helpers_docs')!;
    const docsResult = (await docsTool.execute({ query: 'OpenLayers map' })) as {
      count: number;
      hits: readonly { source?: string; route?: string }[];
    };
    expect(docsResult.count).toBeGreaterThan(0);
    expect(docsResult.hits[0].source).toBe('angular-helpers-docs');
    expect(docsResult.hits[0].route).toContain('/docs/');

    // Resilient when small on-device models omit `query`
    const emptyDocsResult = (await docsTool.execute({})) as { count: number };
    expect(emptyDocsResult.count).toBeGreaterThan(0);

    const workspaceSearchTool = tools.find((t) => t.name === 'search_workspace_docs')!;
    const emptyWorkspaceResult = (await workspaceSearchTool.execute({})) as { count: number };
    expect(emptyWorkspaceResult.count).toBeGreaterThan(0);

    // Honest geocoding limitation on dummy or missing coords
    const addPinTool = tools.find((t) => t.name === 'add_map_pin')!;
    const dummyZero = (await addPinTool.execute({ title: 'Tokio', lon: 0, lat: 0 })) as {
      added: boolean;
      limitation?: string;
    };
    expect(dummyZero.added).toBe(false);
    expect(dummyZero.limitation).toContain('geocoder');

    const dummyThree = (await addPinTool.execute({ title: 'Paris', lon: 3, lat: 3 })) as {
      added: boolean;
      limitation?: string;
    };
    expect(dummyThree.added).toBe(false);

    const missingCoords = (await addPinTool.execute({ title: 'Rome' })) as { added: boolean };
    expect(missingCoords.added).toBe(false);

    // Multi-chat thread CRUD
    expect(service.chatThreads().length).toBe(1);
    const thread2 = service.createChatThread('RAG Questions');
    expect(service.chatThreads().length).toBe(2);
    expect(service.activeChatThreadId()).toBe(thread2.id);

    service.selectChatThread(service.chatThreads()[0].id);
    expect(service.activeChatThreadId()).toBe(service.chatThreads()[0].id);

    service.renameChatThread(thread2.id, '  "RAG & Summarizer Setup."  ');
    expect(service.chatThreads().find((t) => t.id === thread2.id)?.title).toBe(
      'RAG & Summarizer Setup',
    );
    service.renameChatThread(thread2.id, '   ');
    expect(service.chatThreads().find((t) => t.id === thread2.id)?.title).toBe(
      'RAG & Summarizer Setup',
    );
    service.renameChatThread('missing-thread-id', 'Ignored');

    service.deleteChatThread(thread2.id);
    expect(service.chatThreads().length).toBe(1);
    // Cannot delete last remaining thread
    service.deleteChatThread(service.chatThreads()[0].id);
    expect(service.chatThreads().length).toBe(1);
  });

  it('resolves Angular Helpers doc routes and opens docs in-pane via AI tools', async () => {
    const service = TestBed.inject(StudioWorkspaceService);
    expect(service.resolveDocRoute('ai')?.route).toBe('/docs/ai');
    expect(service.resolveDocRoute('@angular-helpers/openlayers')?.route).toBe('/docs/openlayers');
    expect(service.resolveDocRoute('   ')).toBeNull();
    expect(service.resolveDocRoute('nonexistent-xyz-package')).toBeNull();

    service.activateSidebarView('docs');
    expect(service.sidebarView()).toBe('docs');

    const tools = createStudioTools(service);
    const openDocTool = tools.find((t) => t.name === 'open_angular_helpers_doc')!;
    const openedDefault = (await openDocTool.execute({})) as { opened: boolean; route: string };
    expect(openedDefault.opened).toBe(true);
    expect(openedDefault.route).toBe('/docs/ai');

    const missing = (await openDocTool.execute({ query: 'nonexistent-xyz-package' })) as {
      opened: boolean;
    };
    expect(missing.opened).toBe(false);

    const openPaneTool = tools.find((t) => t.name === 'open_workspace_pane')!;
    const openedViaPane = (await openPaneTool.execute({ kind: 'docs', query: 'yjs' })) as {
      opened: boolean;
      kind: string;
    };
    expect(openedViaPane.opened).toBe(true);
    expect(openedViaPane.kind).toBe('docs');
  });

  it('resolves interactive demo targets and opens demo panes via AI tools', async () => {
    const service = TestBed.inject(StudioWorkspaceService);
    expect(service.resolveDemoTarget('clipboard')?.key).toBe('browser-web-apis/clipboard');
    expect(service.resolveDemoTarget('browser-web-apis/clipboard')?.section).toBe(
      'browser-web-apis',
    );
    expect(service.resolveDemoTarget('injectChat')?.key).toBe('ai/inject-chat');
    expect(service.resolveDemoTarget('injectChatThreads')?.key).toBe('ai/inject-chat');
    expect(service.resolveDemoTarget('   ')).toBeNull();
    expect(service.resolveDemoTarget('nonexistent-xyz-demo')).toBeNull();

    service.openItem('demo', 'browser-web-apis/clipboard');
    expect(service.resolvedTabs().get('demo:browser-web-apis/clipboard')?.title).toBe(
      'Demo: clipboard',
    );

    const tools = createStudioTools(service);
    const openDemoTool = tools.find((t) => t.name === 'open_angular_helpers_demo')!;
    const openedDefault = (await openDemoTool.execute({})) as {
      opened: boolean;
      key: string;
    };
    expect(openedDefault.opened).toBe(true);
    expect(openedDefault.key).toBe('browser-web-apis/clipboard');

    const missing = (await openDemoTool.execute({ query: 'nonexistent-xyz-demo' })) as {
      opened: boolean;
    };
    expect(missing.opened).toBe(false);

    const openPaneTool = tools.find((t) => t.name === 'open_workspace_pane')!;
    const openedViaPane = (await openPaneTool.execute({ kind: 'demo', query: 'clipboard' })) as {
      opened: boolean;
      kind: string;
    };
    expect(openedViaPane.opened).toBe(true);
    expect(openedViaPane.kind).toBe('demo');
  });
});
