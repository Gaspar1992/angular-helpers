import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from './ai-demo-fallback.provider';
import { AiDemoComponent } from './ai-demo.component';

describe('AiDemoComponent', () => {
  it('renders DemoHeroComponent and all three interactive AI widgets', async () => {
    TestBed.configureTestingModule({
      imports: [AiDemoComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiDemoComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-demo-hero')).toBeTruthy();
    expect(host.querySelector('h1')?.textContent).toContain('On-Device AI & Streaming Signals');
    expect(host.querySelector('app-ai-streaming-chat-widget')).toBeTruthy();
    expect(host.querySelector('app-ai-structured-json-widget')).toBeTruthy();
    expect(host.querySelector('app-ai-diagnostics-widget')).toBeTruthy();

    const secondaryGrid = host.querySelector('[data-testid="ai-demo-secondary-grid"]');
    expect(secondaryGrid).toBeTruthy();
    expect(secondaryGrid?.classList.contains('lg:grid-cols-2')).toBe(true);
    expect(secondaryGrid?.classList.contains('items-stretch')).toBe(true);
    expect(secondaryGrid?.querySelector('app-ai-streaming-chat-widget')).toBeNull();
    expect(secondaryGrid?.querySelector('app-ai-structured-json-widget')).toBeTruthy();
    expect(secondaryGrid?.querySelector('app-ai-diagnostics-widget')).toBeTruthy();

    fixture.destroy();
  });

  it('shares live chat context usage with the diagnostics widget and resets on clear', async () => {
    TestBed.configureTestingModule({
      imports: [AiDemoComponent],
      providers: [
        provideRouter([]),
        provideAiDemo({
          tokenDelayMs: 0,
          structuredDelayMs: 0,
          initialContextUsage: 148,
          contextWindow: 4096,
        }),
      ],
    });

    const fixture = TestBed.createComponent(AiDemoComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const contextUsageEl = () =>
      host.querySelector('[data-testid="ai-context-usage"]')?.textContent?.trim();

    expect(contextUsageEl()).toBe('0 / 4096 tokens');

    const chatInput = host.querySelector<HTMLInputElement>('[data-testid="ai-chat-input"]');
    const sendBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-send-btn"]');
    expect(chatInput).toBeTruthy();
    expect(sendBtn).toBeTruthy();

    chatInput!.value = 'How does provideAi() fallback work?';
    chatInput!.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    sendBtn!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      const text = contextUsageEl() ?? '';
      const match = /^(\d+) \/ 4096 tokens$/.exec(text);
      expect(match).not.toBeNull();
      expect(Number(match![1])).toBeGreaterThan(148);
    });

    const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-clear-btn"]');
    expect(clearBtn).toBeTruthy();
    clearBtn!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(contextUsageEl()).toBe('0 / 4096 tokens');
    });

    fixture.destroy();
  });

  it('switches cleanly across all four capability tabs and renders each interactive widget', async () => {
    TestBed.configureTestingModule({
      imports: [AiDemoComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiDemoComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const tabLabels = tabs.map((t) => t.textContent?.trim());
    expect(tabLabels).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Chat & Structured'),
        expect.stringContaining('Agent & Tools'),
        expect.stringContaining('Tasks Suite'),
        expect.stringContaining('Resources & Routing'),
      ]),
    );

    // Switch to Agent & Tools tab
    const agentTab = host.querySelector<HTMLButtonElement>('#ai-tab-agent');
    expect(agentTab).toBeTruthy();
    agentTab!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('app-ai-agent-widget')).toBeTruthy();
    expect(host.querySelector('[data-testid="ai-agent-tools-panel"]')).toBeTruthy();

    // Switch to Tasks Suite tab and run language detection
    const tasksTab = host.querySelector<HTMLButtonElement>('#ai-tab-tasks');
    expect(tasksTab).toBeTruthy();
    tasksTab!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('app-ai-tasks-suite-widget')).toBeTruthy();

    const detectModeBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-task-mode-detect"]',
    );
    detectModeBtn!.click();
    fixture.detectChanges();

    const runTaskBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-run-btn"]');
    runTaskBtn!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-language-detections"]')?.textContent).toContain(
        'es',
      );
    });

    // Switch to Resources & Routing tab and change policy
    const resourcesTab = host.querySelector<HTMLButtonElement>('#ai-tab-resources');
    expect(resourcesTab).toBeTruthy();
    resourcesTab!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('app-ai-resources-routing-widget')).toBeTruthy();

    const fallbackPolicyRadio = host.querySelector<HTMLInputElement>(
      '[data-testid="ai-routing-policy-fallback-first"]',
    );
    expect(fallbackPolicyRadio).toBeTruthy();
    fallbackPolicyRadio!.click();
    fixture.detectChanges();
    expect(
      host.querySelector('[data-testid="ai-resource-policy-badge"]')?.textContent?.trim(),
    ).toBe('policy: fallback-first');

    fixture.destroy();
  });

  it('lazy-loads forms, persistence, and telemetry tabs on demand via @defer', async () => {
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
      imports: [AiDemoComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiDemoComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-ai-forms-widget')).toBeNull();
    expect(host.querySelector('app-ai-persistence-chat-widget')).toBeNull();
    expect(host.querySelector('app-ai-telemetry-widget')).toBeNull();

    // Forms tab
    host.querySelector<HTMLButtonElement>('#ai-tab-forms')!.click();
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('app-ai-forms-widget')).toBeTruthy();
    });

    // Persistence tab
    host.querySelector<HTMLButtonElement>('#ai-tab-persistence')!.click();
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('app-ai-persistence-chat-widget')).toBeTruthy();
    });

    // Telemetry tab
    host.querySelector<HTMLButtonElement>('#ai-tab-telemetry')!.click();
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('app-ai-telemetry-widget')).toBeTruthy();
    });

    fixture.destroy();
  });

  it('renders accessible placeholder and loading status blocks before deferred tab widgets complete', async () => {
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Manual,
      imports: [AiDemoComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiDemoComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const cases = [
      {
        tabId: '#ai-tab-agent',
        panelTestId: 'ai-tab-panel-agent',
        widgetSelector: 'app-ai-agent-widget',
      },
      {
        tabId: '#ai-tab-tasks',
        panelTestId: 'ai-tab-panel-tasks',
        widgetSelector: 'app-ai-tasks-suite-widget',
      },
      {
        tabId: '#ai-tab-resources',
        panelTestId: 'ai-tab-panel-resources',
        widgetSelector: 'app-ai-resources-routing-widget',
      },
    ] as const;

    for (const [index, item] of cases.entries()) {
      host.querySelector<HTMLButtonElement>(item.tabId)!.click();
      fixture.detectChanges();

      const deferBlocks = await fixture.getDeferBlocks();
      expect(deferBlocks).toHaveLength(index + 1);
      const activeDeferBlock = deferBlocks[index]!;

      const panel = host.querySelector(`[data-testid="${item.panelTestId}"]`);
      expect(panel).toBeTruthy();

      await activeDeferBlock.render(DeferBlockState.Placeholder);
      const placeholderStatus = panel?.querySelector('[role="status"][aria-live="polite"]');
      expect(placeholderStatus).toBeTruthy();
      expect(host.querySelector(item.widgetSelector)).toBeNull();

      await activeDeferBlock.render(DeferBlockState.Loading);
      const loadingStatus = panel?.querySelector('[role="status"][aria-live="polite"]');
      expect(loadingStatus).toBeTruthy();
      expect(host.querySelector(item.widgetSelector)).toBeNull();

      await activeDeferBlock.render(DeferBlockState.Complete);
      expect(host.querySelector(item.widgetSelector)).toBeTruthy();
    }

    fixture.destroy();
  });

  it('selects and renders deferred tab widget from ?tab=tasks deep link', async () => {
    const queryParamMap$ = new BehaviorSubject(convertToParamMap({ tab: 'tasks' }));

    TestBed.configureTestingModule({
      imports: [AiDemoComponent],
      providers: [
        provideRouter([]),
        provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 }),
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: queryParamMap$.asObservable(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AiDemoComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('#ai-tab-tasks')?.getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('[data-testid="ai-tab-panel-tasks"]')).toBeTruthy();
    expect(host.querySelector('app-ai-tasks-suite-widget')).toBeTruthy();

    fixture.destroy();
  });

  it('mounts tabs lazily on visit, hides inactive panels with [hidden], and preserves state across tab switches', async () => {
    TestBed.configureTestingModule({
      imports: [AiDemoComponent],
      providers: [
        provideRouter([]),
        provideAiDemo({
          tokenDelayMs: 0,
          structuredDelayMs: 0,
          initialContextUsage: 148,
          contextWindow: 4096,
        }),
      ],
    });

    const fixture = TestBed.createComponent(AiDemoComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;

    // Only chat tab is mounted initially (no eager initialization of unvisited tabs)
    expect(host.querySelector('[data-testid="ai-tab-panel-chat"]')).toBeTruthy();
    expect(host.querySelector<HTMLElement>('[data-testid="ai-tab-panel-chat"]')?.hidden).toBe(
      false,
    );
    expect(host.querySelector('[data-testid="ai-tab-panel-agent"]')).toBeNull();
    expect(host.querySelector('[data-testid="ai-tab-panel-tasks"]')).toBeNull();
    expect(host.querySelector('[data-testid="ai-tab-panel-resources"]')).toBeNull();

    // Send a chat message so context usage updates
    const chatInput = host.querySelector<HTMLInputElement>('[data-testid="ai-chat-input"]')!;
    const sendBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-send-btn"]')!;
    chatInput.value = 'Explain provideAi fallback routing';
    chatInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    sendBtn.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      const usageText = host.querySelector('[data-testid="ai-context-usage"]')?.textContent?.trim();
      const match = /^(\d+) \/ 4096 tokens$/.exec(usageText ?? '');
      expect(match).not.toBeNull();
      expect(Number(match![1])).toBeGreaterThan(148);
    });
    const savedContextUsage = host
      .querySelector('[data-testid="ai-context-usage"]')
      ?.textContent?.trim();

    // Switch to Tasks Suite tab -> chat panel stays mounted but hidden
    host.querySelector<HTMLButtonElement>('#ai-tab-tasks')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector<HTMLElement>('[data-testid="ai-tab-panel-chat"]')?.hidden).toBe(true);
    expect(host.querySelector<HTMLElement>('[data-testid="ai-tab-panel-tasks"]')?.hidden).toBe(
      false,
    );

    host.querySelector<HTMLButtonElement>('[data-testid="ai-task-mode-detect"]')!.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-run-btn"]')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-language-detections"]')?.textContent).toContain(
        'es',
      );
    });

    // Switch to Resources & Routing tab and select fallback-first policy
    host.querySelector<HTMLButtonElement>('#ai-tab-resources')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector<HTMLElement>('[data-testid="ai-tab-panel-tasks"]')?.hidden).toBe(
      true,
    );
    expect(host.querySelector<HTMLElement>('[data-testid="ai-tab-panel-resources"]')?.hidden).toBe(
      false,
    );

    host
      .querySelector<HTMLInputElement>('[data-testid="ai-routing-policy-fallback-first"]')!
      .click();
    fixture.detectChanges();
    expect(
      host.querySelector('[data-testid="ai-resource-policy-badge"]')?.textContent?.trim(),
    ).toBe('policy: fallback-first');

    // Switch back to Chat tab -> chat transcript and context usage are preserved
    host.querySelector<HTMLButtonElement>('#ai-tab-chat')!.click();
    fixture.detectChanges();
    expect(host.querySelector<HTMLElement>('[data-testid="ai-tab-panel-chat"]')?.hidden).toBe(
      false,
    );
    expect(host.querySelector<HTMLElement>('[data-testid="ai-tab-panel-resources"]')?.hidden).toBe(
      true,
    );
    expect(host.querySelector('[data-testid="ai-context-usage"]')?.textContent?.trim()).toBe(
      savedContextUsage,
    );
    expect(host.querySelector('[data-testid="ai-tab-panel-chat"]')?.textContent).toContain(
      'Explain provideAi fallback routing',
    );

    // Switch back to Tasks Suite -> language detection results are still present
    host.querySelector<HTMLButtonElement>('#ai-tab-tasks')!.click();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="ai-language-detections"]')?.textContent).toContain(
      'es',
    );

    // Switch back to Resources & Routing -> selected policy is still present
    host.querySelector<HTMLButtonElement>('#ai-tab-resources')!.click();
    fixture.detectChanges();
    expect(
      host.querySelector('[data-testid="ai-resource-policy-badge"]')?.textContent?.trim(),
    ).toBe('policy: fallback-first');

    fixture.destroy();
  });

  it('renders all 7 capability suites inside a compact single-row scrollable tab strip', async () => {
    TestBed.configureTestingModule({
      imports: [AiDemoComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiDemoComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>(
      '[data-testid="ai-demo-tab-strip"] nav[role="tablist"]',
    );
    expect(tablist).toBeTruthy();
    expect(tablist?.classList.contains('flex-nowrap')).toBe(true);
    expect(tablist?.classList.contains('tab-strip-list--wrap')).toBe(false);

    const tabs = Array.from(tablist!.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs).toHaveLength(8);
    expect(tabs.map((tab) => tab.id)).toEqual([
      'ai-tab-chat',
      'ai-tab-agent',
      'ai-tab-tasks',
      'ai-tab-resources',
      'ai-tab-forms',
      'ai-tab-persistence',
      'ai-tab-telemetry',
      'ai-tab-rag',
    ]);

    const ragTab = host.querySelector<HTMLButtonElement>('#ai-tab-rag');
    expect(ragTab).toBeTruthy();
    ragTab!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="ai-tab-panel-rag"]')).toBeTruthy();

    fixture.destroy();
  });

  it('renders @defer @error fallback with remount retry when a deferred AI tab chunk fails', async () => {
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Manual,
      imports: [AiDemoComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiDemoComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('#ai-tab-agent')!.click();
    fixture.detectChanges();

    const [agentDefer] = await fixture.getDeferBlocks();
    await agentDefer.render(DeferBlockState.Error);

    const panel = host.querySelector('[data-testid="ai-tab-panel-agent"]')!;
    const alert = panel.querySelector('[role="alert"]');
    expect(alert).toBeTruthy();
    expect(alert?.textContent).toContain('Agent & Tools');
    expect(alert?.textContent).toContain('Unable to load this section');
    expect(alert?.textContent).toContain('Reload Page');

    alert!.querySelector<HTMLButtonElement>('button')!.click();
    fixture.detectChanges();

    const [retriedDefer] = await fixture.getDeferBlocks();
    await retriedDefer.render(DeferBlockState.Complete);
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    expect(panel.querySelector('app-ai-agent-widget')).toBeTruthy();

    fixture.destroy();
  });
});
