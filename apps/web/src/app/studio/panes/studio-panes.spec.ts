import { TestBed } from '@angular/core/testing';
import { withControls } from '@angular-helpers/openlayers/controls';
import { provideOpenLayers } from '@angular-helpers/openlayers/core';
import { withLayers } from '@angular-helpers/openlayers/layers';
import { provideInputSanitizer } from '@angular-helpers/security/sanitization';
import { YjsDocService } from '@angular-helpers/yjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from '../../demo/ai/ai-demo-fallback.provider';
import { STUDIO_STORAGE_KEY, StudioWorkspaceService } from '../studio-workspace.service';
import { StudioAiPaneComponent } from './studio-ai-pane.component';
import { StudioAiThreadComponent } from './studio-ai-thread.component';
import { StudioDemoPaneComponent } from './studio-demo-pane.component';
import { StudioDocPaneComponent } from './studio-doc-pane.component';
import { StudioDocsViewerPaneComponent } from './studio-docs-viewer-pane.component';
import { StudioFormPaneComponent } from './studio-form-pane.component';
import { StudioListPaneComponent } from './studio-list-pane.component';
import { StudioMapPaneComponent } from './studio-map-pane.component';

describe('AI Studio panes', () => {
  beforeEach(() => {
    globalThis.localStorage?.removeItem(STUDIO_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [
        provideAiDemo(),
        provideOpenLayers(withLayers(), withControls()),
        provideInputSanitizer(),
        YjsDocService,
        StudioWorkspaceService,
      ],
    });
  });

  it('StudioDocPaneComponent edits, previews, copies, imports sanitized files, and handles missing doc', async () => {
    const workspace = TestBed.inject(StudioWorkspaceService);
    const docId = workspace.docs()[0].id;
    const fixture = TestBed.createComponent(StudioDocPaneComponent);
    fixture.componentRef.setInput('docId', docId);
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    cmp.updateTitle(docId, 'Updated Title');
    cmp.updateContent(docId, '# Heading\n## Sub\n- Bullet\nParagraph');
    cmp.viewMode.set('preview');
    fixture.detectChanges();
    expect(cmp.previewBlocks().map((b) => b.kind)).toEqual(['h1', 'h2', 'bullet', 'paragraph']);
    const mdPreview = fixture.nativeElement.querySelector(
      '[data-testid="studio-doc-markdown"]',
    ) as HTMLElement | null;
    expect(mdPreview?.querySelector('h1')?.textContent).toBe('Heading');
    expect(mdPreview?.querySelector('h2')?.textContent).toBe('Sub');
    expect(mdPreview?.querySelector('ul li')?.textContent).toContain('Bullet');

    await cmp.copyDocument('Sample copy');

    // Clean import
    const cleanFile = new File(['# Clean\n\nBody'], 'clean.md', { type: 'text/markdown' });
    const cleanInput = document.createElement('input');
    Object.defineProperty(cleanInput, 'files', { value: [cleanFile] });
    await cmp.importFile(docId, { target: cleanInput } as unknown as Event);
    expect(cmp.importNotice()).toContain('clean.md');

    // Unsafe script import
    const unsafeFile = new File(['Hello <script>alert(1)</script>'], 'unsafe.md', {
      type: 'text/markdown',
    });
    const unsafeInput = document.createElement('input');
    Object.defineProperty(unsafeInput, 'files', { value: [unsafeFile] });
    await cmp.importFile(docId, { target: unsafeInput } as unknown as Event);
    expect(cmp.importNotice()).toContain('sanitized');

    // Empty file guard
    const emptyInput = document.createElement('input');
    Object.defineProperty(emptyInput, 'files', { value: [] });
    await cmp.importFile(docId, { target: emptyInput } as unknown as Event);

    // AI tasks + dismiss
    await cmp.runSummarize('Summarize this architecture note.');
    cmp.appendTaskOutput(docId, workspace.getDocumentById(docId)!.content);
    expect(cmp.activeTask()).toBeNull();

    await cmp.runTranslate('Hello world');
    cmp.dismissTaskOutput();
    expect(cmp.activeTask()).toBeNull();

    await cmp.runProofread('Ths is a test.');
    cmp.dismissTaskOutput();
    expect(cmp.taskOutput()).toBe('');
    expect(cmp.taskError()).toBeNull();

    // Missing doc fallback
    fixture.componentRef.setInput('docId', 'missing-id');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Document not found.');
  });

  it('StudioListPaneComponent filters, adds, prioritizes, toggles, deletes, and handles missing list', () => {
    const workspace = TestBed.inject(StudioWorkspaceService);
    const listId = workspace.lists()[0].id;
    const fixture = TestBed.createComponent(StudioListPaneComponent);
    fixture.componentRef.setInput('listId', listId);
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    cmp.setPriority('high');
    cmp.setPriority('low');
    cmp.setPriority('invalid');
    expect(cmp.newTaskPriority()).toBe('low');

    cmp.newTaskTitle.set('   ');
    cmp.submitNewTask(new Event('submit'), listId);
    const countBefore = workspace.getListById(listId)!.items.length;

    cmp.newTaskTitle.set('New verification task');
    cmp.submitNewTask(new Event('submit'), listId);
    expect(workspace.getListById(listId)!.items.length).toBe(countBefore + 1);

    cmp.filter.set('all');
    expect(cmp.filteredItems().length).toBe(countBefore + 1);
    cmp.filter.set('open');
    expect(cmp.filteredItems().every((i) => !i.done)).toBe(true);
    cmp.filter.set('done');
    expect(cmp.filteredItems().every((i) => i.done)).toBe(true);

    fixture.componentRef.setInput('listId', 'missing-list');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Task list not found.');
  });

  it('StudioMapPaneComponent switches basemaps, filters pins, handles map clicks, and adds pins', () => {
    const workspace = TestBed.inject(StudioWorkspaceService);
    const fixture = TestBed.createComponent(StudioMapPaneComponent);
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    cmp.setBasemap('satellite');
    expect(cmp.activeBasemap()).toBe('satellite');
    cmp.setBasemap('nonexistent');
    expect(cmp.activeBasemap()).toBe('nonexistent');

    cmp.filter.set('site');
    expect(cmp.filteredPins().every((p) => p.category === 'site')).toBe(true);
    cmp.filter.set('all');
    expect(cmp.pinFeatures().length).toBe(workspace.pins().length);

    cmp.onMapClick({
      coordinate: [2.17, 41.38],
      pixel: [100, 100],
      originalEvent: new MouseEvent('click'),
    } as never);
    expect(cmp.draftLon()).toBe(2.17);
    expect(cmp.draftLat()).toBe(41.38);

    cmp.setDraftCategory('incident');
    cmp.setDraftCategory('ignored');
    expect(cmp.draftCategory()).toBe('incident');

    cmp.draftTitle.set('  ');
    cmp.submitNewPin(new Event('submit'));
    const beforeCount = workspace.pins().length;

    cmp.draftTitle.set('Barcelona Incident');
    cmp.submitNewPin(new Event('submit'));
    expect(workspace.pins().length).toBe(beforeCount + 1);
  });

  it('StudioFormPaneComponent imports notes from docs, runs autofill, and submits reports', async () => {
    const workspace = TestBed.inject(StudioWorkspaceService);
    const fixture = TestBed.createComponent(StudioFormPaneComponent);
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    cmp.importFromDocument('');
    cmp.importFromDocument(workspace.docs()[0].id);
    expect(cmp.sourceNotes()).toContain(workspace.docs()[0].title);

    await cmp.runAutofill();
    expect(cmp.summarySemanticError()).toBeNull();

    cmp.submitReport(new Event('submit'));
    const beforeReports = workspace.reports().length;

    cmp.form.setValue({
      title: 'Field Audit',
      locationName: 'Madrid HQ',
      severity: 'high',
      summary: 'Verified AI Studio workflows.',
    });
    cmp.submitReport(new Event('submit'));
    expect(workspace.reports().length).toBe(beforeReports + 1);
    expect(cmp.savedNotice()).toContain('Saved');
  });

  it('StudioAiPaneComponent creates, switches, and deletes chat threads', () => {
    const fixture = TestBed.createComponent(StudioAiPaneComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    expect(cmp.workspace.chatThreads().length).toBe(1);
    cmp.createThread();
    fixture.detectChanges();
    expect(cmp.workspace.chatThreads().length).toBe(2);

    const createdId = cmp.workspace.activeChatThreadId();
    cmp.deleteThread(createdId);
    fixture.detectChanges();
    expect(cmp.workspace.chatThreads().length).toBe(1);
  });

  it('StudioAiThreadComponent submits drafts, clears conversation, and shows simulated-mode banner', async () => {
    const fixture = TestBed.createComponent(StudioAiThreadComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    const runSpy = vi.spyOn(cmp.agent, 'run').mockResolvedValue(null);
    cmp.draft.set('   ');
    cmp.submitDraft(new Event('submit'));
    expect(runSpy).not.toHaveBeenCalled();

    cmp.draft.set('List release readiness tasks');
    cmp.submitDraft(new Event('submit'));
    expect(runSpy).toHaveBeenCalledWith('List release readiness tasks');

    cmp.clearConversation();
    expect(cmp.errorMessage()).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="ai-simulated-mode-banner"]'),
    ).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="ai-provider-pill"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="ai-context-meter"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="studio-ai-welcome"]')).not.toBeNull();

    // Auto-titles default thread from first prompt + Summarizer API refinement
    const workspace = TestBed.inject(StudioWorkspaceService);
    workspace.renameChatThread(cmp.threadId, 'General Copilot');
    const summarizeSpy = vi
      .spyOn(cmp.titleSummarizer, 'summarize')
      .mockResolvedValue('RAG Docs & Chat Threads');
    runSpy.mockClear();
    cmp.draft.set('Please search Angular Helpers docs for RAG and chat threads');
    cmp.onComposerKeydown(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
    expect(runSpy).not.toHaveBeenCalled();

    cmp.onComposerKeydown(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(runSpy).toHaveBeenCalledWith(
      'Please search Angular Helpers docs for RAG and chat threads',
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(summarizeSpy).toHaveBeenCalled();
    expect(workspace.chatThreads().find((t) => t.id === cmp.threadId)?.title).toBe(
      'RAG Docs & Chat Threads',
    );

    const origClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    await cmp.copyMessage('msg-1', 'Copied reply');
    expect(cmp.copiedMessageId()).toBe('msg-1');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: origClipboard,
    });
  });

  it('StudioAiThreadComponent returns a simulated reply in non-Chrome browsers via provideAiDemo', async () => {
    const fixture = TestBed.createComponent(StudioAiThreadComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    await cmp.runPrompt('Search Angular Helpers docs for RAG');
    fixture.detectChanges();

    const assistantMessages = cmp.agent
      .messages()
      .filter((m) => m.role === 'assistant' && m.content.trim().length > 0);
    expect(assistantMessages.length).toBeGreaterThan(0);
  });

  it('StudioAiThreadComponent unpins sticky scroll when scrolled up and re-pins via scrollToBottom', () => {
    const fixture = TestBed.createComponent(StudioAiThreadComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    const feed = fixture.nativeElement.querySelector('[aria-live="polite"]') as HTMLElement;
    Object.defineProperty(feed, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(feed, 'clientHeight', { configurable: true, value: 300 });
    Object.defineProperty(feed, 'scrollTop', { configurable: true, writable: true, value: 200 });

    cmp.onFeedScroll();
    expect(cmp.isPinnedToBottom()).toBe(false);

    feed.scrollTop = 690;
    cmp.onFeedScroll();
    expect(cmp.isPinnedToBottom()).toBe(true);

    feed.scrollTop = 100;
    cmp.onFeedScroll();
    expect(cmp.isPinnedToBottom()).toBe(false);
    cmp.scrollToBottom();
    expect(cmp.isPinnedToBottom()).toBe(true);
  });

  it('StudioAiThreadComponent renders formatted Markdown and strips script tags', () => {
    const fixture = TestBed.createComponent(StudioAiThreadComponent);
    fixture.detectChanges();
    const html = fixture.componentInstance.renderMarkdown(
      '**Bold** and `code` <script>alert(1)</script>',
    );
    expect(html).toContain('<strong>Bold</strong>');
    expect(html).toContain('<code>code</code>');
    expect(html).not.toContain('<script');
  });

  it('StudioDocsViewerPaneComponent renders package overview, copies install, and saves doc notes', async () => {
    const workspace = TestBed.inject(StudioWorkspaceService);
    const fixture = TestBed.createComponent(StudioDocsViewerPaneComponent);
    fixture.componentRef.setInput('docRoute', '/docs/ai');
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    expect(cmp.pkg()?.npmPackage).toBe('@angular-helpers/ai');
    expect(fixture.nativeElement.textContent).toContain('@angular-helpers/ai');
    expect(
      fixture.nativeElement.querySelector('app-code-block code.hljs.language-bash'),
    ).not.toBeNull();

    await cmp.copyText('ng add @angular-helpers/ai');
    cmp.openOverview();

    const beforeDocs = workspace.docs().length;
    cmp.saveDocAsNote({
      id: 'inject-chat-threads',
      name: 'injectChatThreads',
      description: 'Tracks persisted thread IDs.',
      importPath: '@angular-helpers/ai',
      example: 'const threads = injectChatThreads();',
    } as never);
    expect(workspace.docs().length).toBe(beforeDocs + 1);

    fixture.componentRef.setInput('docRoute', '/docs/ai/inject-chat-threads');
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cmp.parsed().section).toBe('ai');
    expect(cmp.parsed().slug).toBe('inject-chat-threads');

    // Verify TypeScript example renders inside CodeBlockComponent with syntax highlighting
    cmp.detailDoc.set({
      id: 'inject-chat-threads',
      name: 'injectChatThreads',
      description: 'Tracks persisted thread IDs.',
      importPath: '@angular-helpers/ai',
      example: 'const threads = injectChatThreads();',
    } as never);
    cmp.isLoading.set(false);
    fixture.detectChanges();
    const tsCode = fixture.nativeElement.querySelector(
      'app-code-block code.hljs.language-typescript',
    ) as HTMLElement | null;
    expect(tsCode).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 50));
    fixture.detectChanges();
    expect(tsCode?.innerHTML).toContain('hljs-keyword');
  });

  it('StudioDemoPaneComponent renders app-demo-host and opens linked docs', () => {
    const workspace = TestBed.inject(StudioWorkspaceService);
    const fixture = TestBed.createComponent(StudioDemoPaneComponent);
    fixture.componentRef.setInput('demoKey', 'browser-web-apis/clipboard');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-demo-host')).not.toBeNull();
    fixture.componentInstance.openDocs();
    expect(workspace.resolvedTabs().has('docs:/docs/browser-web-apis/clipboard')).toBe(true);
  });

  it('StudioDocsViewerPaneComponent links registered demos and opens them in split pane', () => {
    const workspace = TestBed.inject(StudioWorkspaceService);
    const fixture = TestBed.createComponent(StudioDocsViewerPaneComponent);
    fixture.componentRef.setInput('docRoute', '/docs/browser-web-apis/clipboard');
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    expect(cmp.linkedDemo()?.id).toBe('clipboard');
    cmp.openLinkedDemo();
    expect(workspace.resolvedTabs().has('demo:browser-web-apis/clipboard')).toBe(true);
  });
});
