import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { marked } from 'marked';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiStreamingChatWidgetComponent } from './ai-streaming-chat-widget.component';

async function flushMicrotasks(count = 4): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await Promise.resolve();
  }
}

describe('AiStreamingChatWidgetComponent', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders seeded conversation, streams a new prompt, and clears messages', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiTesting({ contextUsage: 148, contextWindow: 4096 })],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-demo-card')).toBeTruthy();
    expect(host.querySelectorAll('[data-testid="ai-chat-user-message"]').length).toBe(1);
    expect(host.querySelectorAll('[data-testid="ai-chat-assistant-message"]').length).toBe(1);

    const input = host.querySelector<HTMLInputElement>('[data-testid="ai-chat-input"]');
    const sendBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-send-btn"]');
    expect(input).toBeTruthy();
    expect(sendBtn).toBeTruthy();

    input!.value = 'How does provideAi() fallback work?';
    input!.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    sendBtn!.click();
    await flushMicrotasks();

    const req = controller.expectOne('How does provideAi() fallback work?');
    req.emitChunk('Progressive ');
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.componentInstance.chat.status()).toBe('streaming');

    const indicatorsWhileStreaming = host.querySelectorAll(
      '[data-testid="ai-chat-assistant-indicator"]',
    );
    expect(indicatorsWhileStreaming.length).toBe(2);
    expect(indicatorsWhileStreaming[0].classList.contains('animate-pulse')).toBe(false);
    expect(indicatorsWhileStreaming[1].classList.contains('animate-pulse')).toBe(true);

    req.emitChunk('enhancement via fallback routing.');
    req.complete();
    await flushMicrotasks();
    await fixture.whenStable();
    fixture.detectChanges();

    const indicatorsAfterComplete = host.querySelectorAll(
      '[data-testid="ai-chat-assistant-indicator"]',
    );
    expect(indicatorsAfterComplete.length).toBe(2);
    expect(indicatorsAfterComplete[0].classList.contains('animate-pulse')).toBe(false);
    expect(indicatorsAfterComplete[1].classList.contains('animate-pulse')).toBe(false);

    const assistantMessages = host.querySelectorAll('[data-testid="ai-chat-assistant-message"]');
    expect(assistantMessages.length).toBe(2);
    expect(assistantMessages[1].textContent).toContain('Progressive enhancement');

    const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-clear-btn"]');
    clearBtn!.click();
    fixture.detectChanges();

    expect(host.querySelectorAll('[data-testid="ai-chat-user-message"]').length).toBe(0);
    expect(host.textContent).toContain('Conversation cleared');

    controller.verify();
    fixture.destroy();
  });

  it('supports mid-stream cancellation via Stop button', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiTesting()],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();
    await flushMicrotasks();

    const host = fixture.nativeElement as HTMLElement;
    const presetButtons = host.querySelectorAll<HTMLButtonElement>(
      '[data-testid="ai-chat-presets"] button',
    );
    expect(presetButtons.length).toBeGreaterThan(0);

    presetButtons[0].click();
    await flushMicrotasks();
    fixture.detectChanges();

    const req = controller.expectOne({ method: 'promptStreaming' });
    req.emitChunk('Partial chunk ');
    await flushMicrotasks();
    fixture.detectChanges();

    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-stop-btn"]');
    expect(stopBtn).toBeTruthy();
    expect(stopBtn!.disabled).toBe(false);
    stopBtn!.click();
    fixture.detectChanges();

    expect(req.aborted).toBe(true);
    expect(fixture.componentInstance.chat.status()).toBe('ready');

    controller.verify();
    fixture.destroy();
  });

  it('renders sanitized Markdown in assistant messages and shows live model/context bar', () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiTesting()],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-testid="ai-chat-status-bar"]')).toBeTruthy();
    const contextMeter = host.querySelector('[data-testid="ai-chat-context-meter"]');
    expect(contextMeter?.textContent?.trim()).toBe('2 seeded messages');
    expect(host.querySelector('[data-testid="ai-chat-webmcp-badge"]')?.textContent).toContain(
      '3 tools',
    );

    const modelLabel = host.querySelector('[data-testid="ai-chat-model-label"]');
    expect(modelLabel).toBeTruthy();
    expect(modelLabel?.classList.contains('truncate')).toBe(false);

    const headerBadges = Array.from(
      host.querySelectorAll('app-demo-card > article > div:first-child .badge'),
    ).map((el) => el.textContent?.trim());
    expect(headerBadges).toEqual(['INJECTCHAT']);

    const markdownEl = host.querySelector('[data-testid="ai-chat-assistant-markdown"]');
    expect(markdownEl?.querySelector('code')?.textContent).toBe('input()');

    const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-clear-btn"]');
    clearBtn?.click();
    fixture.detectChanges();
    expect(contextMeter?.textContent?.trim()).toBe('Context: idle');

    // Untrusted script tags must be stripped by DomSanitizer.
    const sanitized = fixture.componentInstance.renderMarkdown(
      'Hello `world` <script>alert(1)</script>',
    );
    expect(sanitized).toContain('<code>world</code>');
    expect(sanitized).not.toContain('<script');

    controller.verify();
    fixture.destroy();
  });

  it('auto-scrolls while sticky at bottom, pauses when scrolled up, and re-engages near bottom', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiTesting()],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();
    await flushMicrotasks();

    const container = fixture.nativeElement.querySelector(
      '[data-testid="ai-chat-messages"]',
    ) as HTMLDivElement;

    Object.defineProperty(container, 'scrollHeight', { value: 500, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 200, configurable: true });

    // Initial state: sticky at bottom -> scrollTop follows scrollHeight.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(container.scrollTop).toBe(500);

    // User scrolls up away from bottom -> pauses auto-scroll.
    container.scrollTop = 0;
    container.dispatchEvent(new Event('scroll'));
    fixture.componentInstance.chat.clear();
    fixture.detectChanges();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(container.scrollTop).toBe(0);

    // User scrolls back near bottom -> re-engages sticky auto-scroll.
    container.scrollTop = 290;
    container.dispatchEvent(new Event('scroll'));
    const sendPromise = fixture.componentInstance.chat.sendMessage('Back to bottom');
    await flushMicrotasks();
    controller.expectOne('Back to bottom').flush('Scrolled reply');
    await sendPromise;
    fixture.detectChanges();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(container.scrollTop).toBe(500);

    controller.verify();
    fixture.destroy();
  });

  it('memoizes rendered SafeHtml across keystrokes, scroll events, and streaming chunks', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiTesting()],
    });

    const controller = TestBed.inject(AiTestingController);
    const sanitizer = TestBed.inject(DomSanitizer);
    const parseSpy = vi.spyOn(marked, 'parse');
    const sanitizeSpy = vi.spyOn(sanitizer, 'sanitize');

    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();
    await flushMicrotasks();

    // Seeded conversation has 1 assistant message: 1 parse and 1 sanitize (no [innerHTML] double sanitization).
    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(sanitizeSpy).toHaveBeenCalledTimes(1);

    parseSpy.mockClear();
    sanitizeSpy.mockClear();

    const host = fixture.nativeElement as HTMLElement;
    const input = host.querySelector<HTMLInputElement>('[data-testid="ai-chat-input"]')!;
    const container = host.querySelector<HTMLDivElement>('[data-testid="ai-chat-messages"]')!;

    // Idle prompt keystrokes must not reparse or re-sanitize any assistant message.
    for (const draft of ['H', 'He', 'Hel', 'Hell', 'Hello']) {
      input.value = draft;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }
    expect(parseSpy).toHaveBeenCalledTimes(0);
    expect(sanitizeSpy).toHaveBeenCalledTimes(0);

    // Scroll events must not reparse or re-sanitize any assistant message.
    Object.defineProperty(container, 'scrollHeight', { value: 600, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 200, configurable: true });
    for (const top of [100, 250, 400]) {
      container.scrollTop = top;
      container.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
    }
    expect(parseSpy).toHaveBeenCalledTimes(0);
    expect(sanitizeSpy).toHaveBeenCalledTimes(0);

    // Streaming a new reply parses and sanitizes only the active assistant message once per chunk.
    const firstTurn = fixture.componentInstance.chat.sendMessage('First turn');
    await flushMicrotasks();
    const firstReq = controller.expectOne('First turn');

    for (const chunk of ['Chunk 1 ', 'Chunk 2 ', 'Chunk 3']) {
      parseSpy.mockClear();
      sanitizeSpy.mockClear();
      firstReq.emitChunk(chunk);
      await flushMicrotasks();
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
      fixture.detectChanges();
      expect(parseSpy).toHaveBeenCalledTimes(1);
      expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    }

    firstReq.complete();
    await firstTurn;
    fixture.detectChanges();

    // With 2 prior assistant messages in history, streaming a third reply still parses only 1 message per chunk.
    const secondTurn = fixture.componentInstance.chat.sendMessage('Second turn');
    await flushMicrotasks();
    const secondReq = controller.expectOne('Second turn');

    for (const chunk of ['Reply A ', 'Reply B']) {
      parseSpy.mockClear();
      sanitizeSpy.mockClear();
      secondReq.emitChunk(chunk);
      await flushMicrotasks();
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
      fixture.detectChanges();
      expect(parseSpy).toHaveBeenCalledTimes(1);
      expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    }

    secondReq.complete();
    await secondTurn;
    fixture.detectChanges();

    controller.verify();
    fixture.destroy();
  });

  it('caches empty assistant replies and strips XSS payloads from streamed markdown', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiTesting()],
    });

    const controller = TestBed.inject(AiTestingController);
    const parseSpy = vi.spyOn(marked, 'parse');
    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();
    await flushMicrotasks();

    // Stream completes without chunks -> empty assistant message is safely sanitized and cached.
    parseSpy.mockClear();
    const emptyTurn = fixture.componentInstance.chat.sendMessage('Empty response');
    await flushMicrotasks();
    controller.expectOne('Empty response').complete();
    await emptyTurn;
    fixture.detectChanges();
    expect(parseSpy).toHaveBeenCalledTimes(1);

    const host = fixture.nativeElement as HTMLElement;
    const input = host.querySelector<HTMLInputElement>('[data-testid="ai-chat-input"]')!;
    parseSpy.mockClear();
    input.value = 'typing after empty reply';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(parseSpy).toHaveBeenCalledTimes(0);

    // Streamed XSS payload must be stripped before SafeHtml wrapping.
    const xssTurn = fixture.componentInstance.chat.sendMessage('XSS test');
    await flushMicrotasks();
    const xssReq = controller.expectOne('XSS test');
    xssReq.flush('**Safe** `code` <script>alert(1)</script><img src="x" onerror="alert(2)">');
    await xssTurn;
    fixture.detectChanges();

    const markdownNodes = host.querySelectorAll('[data-testid="ai-chat-assistant-markdown"]');
    const lastMarkdown = markdownNodes[markdownNodes.length - 1];
    expect(lastMarkdown.querySelector('strong')?.textContent).toBe('Safe');
    expect(lastMarkdown.querySelector('code')?.textContent).toBe('code');
    expect(lastMarkdown.querySelector('script')).toBeNull();
    expect(lastMarkdown.innerHTML).not.toContain('<script');
    expect(lastMarkdown.innerHTML).not.toContain('onerror');

    // Clearing drops stale cached entries cleanly.
    fixture.componentInstance.chat.clear();
    fixture.detectChanges();
    expect(host.querySelectorAll('[data-testid="ai-chat-assistant-markdown"]').length).toBe(0);

    controller.verify();
    fixture.destroy();
  });

  it('uses semantic list markup, sr-only user speaker labels, and no broad aria-live on the scroll container', () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiTesting()],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const scrollContainer = host.querySelector<HTMLElement>('[data-testid="ai-chat-messages"]');
    expect(scrollContainer).toBeTruthy();
    expect(scrollContainer?.getAttribute('aria-live')).toBeNull();
    expect(scrollContainer?.getAttribute('aria-relevant')).toBeNull();

    const list = scrollContainer?.querySelector<HTMLUListElement>(
      'ul[aria-label="Chat conversation"]',
    );
    expect(list).toBeTruthy();
    expect(list?.getAttribute('role')).toBeNull();
    expect(list?.querySelectorAll(':scope > li').length).toBe(2);

    const userMessage = host.querySelector<HTMLElement>('[data-testid="ai-chat-user-message"]');
    const srSpeaker = userMessage?.querySelector<HTMLElement>('.sr-only');
    expect(srSpeaker?.textContent).toBe('You: ');

    controller.verify();
    fixture.destroy();
  });

  it('announces discrete chat milestones via LiveAnnouncerService without per-chunk flooding or duplicate error announcements', async () => {
    const announce = vi.fn();

    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [
        provideRouter([]),
        provideAiTesting(),
        { provide: LiveAnnouncerService, useValue: { announce } },
      ],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();
    await flushMicrotasks();

    const host = fixture.nativeElement as HTMLElement;
    const input = host.querySelector<HTMLInputElement>('[data-testid="ai-chat-input"]')!;
    const sendBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-send-btn"]')!;
    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-stop-btn"]')!;
    const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-clear-btn"]')!;

    // 1. Submit and stream multiple chunks -> only submit + complete announcements
    input.value = 'Explain signals';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    sendBtn.click();
    await flushMicrotasks();

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenNthCalledWith(1, 'Prompt submitted. Generating response.');

    const req1 = controller.expectOne('Explain signals');
    req1.emitChunk('Chunk 1 ');
    req1.emitChunk('Chunk 2 ');
    req1.emitChunk('Chunk 3');
    await flushMicrotasks();
    fixture.detectChanges();

    // Still only the submit announcement during streaming chunks.
    expect(announce).toHaveBeenCalledTimes(1);

    req1.complete();
    await flushMicrotasks(8);
    fixture.detectChanges();

    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenNthCalledWith(2, 'Assistant response complete.');

    // 2. Stop mid-stream -> announces stopped and does NOT announce completion
    input.value = 'Stop this stream';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    sendBtn.click();
    await flushMicrotasks();

    const req2 = controller.expectOne('Stop this stream');
    req2.emitChunk('Partial ');
    await flushMicrotasks();
    fixture.detectChanges();

    stopBtn.click();
    await flushMicrotasks(8);
    fixture.detectChanges();

    expect(announce).toHaveBeenCalledTimes(4);
    expect(announce).toHaveBeenNthCalledWith(3, 'Prompt submitted. Generating response.');
    expect(announce).toHaveBeenNthCalledWith(4, 'Streaming stopped.');

    // 3. Clear conversation -> announces cleared once
    clearBtn.click();
    fixture.detectChanges();

    expect(announce).toHaveBeenCalledTimes(5);
    expect(announce).toHaveBeenNthCalledWith(5, 'Conversation cleared.');

    // 4. Error -> renders role="alert" without announcing error via LiveAnnouncerService
    input.value = 'Trigger error';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    sendBtn.click();
    await flushMicrotasks();

    const req3 = controller.expectOne('Trigger error');
    req3.error(new Error('Provider failed'));
    await flushMicrotasks(8);
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="ai-chat-error"]')?.getAttribute('role')).toBe('alert');
    expect(host.querySelector('[data-testid="ai-chat-error"]')?.textContent).toContain(
      'Provider failed',
    );
    expect(announce).toHaveBeenCalledTimes(6);
    expect(announce).toHaveBeenNthCalledWith(6, 'Prompt submitted. Generating response.');

    controller.verify();
    fixture.destroy();
  });

  it('applies high-contrast control border classes to preset buttons, Stop button, and context progressbar track', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiTesting({ contextUsage: 148, contextWindow: 4096 })],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;

    const presetButtons = Array.from(
      host.querySelectorAll<HTMLButtonElement>('[data-testid="ai-chat-presets"] button'),
    );
    expect(presetButtons.length).toBeGreaterThan(0);
    for (const btn of presetButtons) {
      expect(btn.getAttribute('type')).toBe('button');
      expect(btn.classList.contains('border')).toBe(true);
      expect(btn.classList.contains('border-border-control')).toBe(true);
      expect(btn.classList.contains('not-aria-disabled:hover:border-primary')).toBe(true);
      expect(btn.classList.contains('border-base-content/15')).toBe(false);
      expect(btn.classList.contains('hover:border-primary/40')).toBe(false);
    }

    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-stop-btn"]');
    expect(stopBtn).toBeTruthy();
    expect(stopBtn!.getAttribute('type')).toBe('button');
    expect(stopBtn!.classList.contains('btn')).toBe(true);
    expect(stopBtn!.classList.contains('btn-outline')).toBe(true);
    expect(stopBtn!.classList.contains('btn-sm')).toBe(true);
    expect(stopBtn!.classList.contains('btn-ghost')).toBe(false);
    expect(stopBtn!.classList.contains('border-base-content/20')).toBe(false);

    // Trigger a prompt so the chat session initializes context metrics and renders the progressbar.
    presetButtons[0].click();
    await flushMicrotasks();
    const req = controller.expectOne({ method: 'promptStreaming' });
    req.flush('Context reply');
    await fixture.whenStable();
    fixture.detectChanges();

    const progressbar = host.querySelector<HTMLElement>(
      '[data-testid="ai-chat-context-meter"] [role="progressbar"]',
    );
    expect(progressbar).toBeTruthy();
    expect(progressbar!.getAttribute('aria-label')).toBe('Context window utilization');
    expect(progressbar!.getAttribute('aria-valuemin')).toBe('0');
    expect(progressbar!.getAttribute('aria-valuemax')).toBe('100');
    expect(Number(progressbar!.getAttribute('aria-valuenow'))).toBeGreaterThan(0);
    expect(progressbar!.classList.contains('h-2')).toBe(true);
    expect(progressbar!.classList.contains('rounded-full')).toBe(true);
    expect(progressbar!.classList.contains('bg-base-100')).toBe(true);
    expect(progressbar!.classList.contains('border')).toBe(true);
    expect(progressbar!.classList.contains('border-border-control')).toBe(true);
    expect(progressbar!.classList.contains('bg-base-content/15')).toBe(false);

    controller.verify();
    fixture.destroy();
  });

  it('applies tabindex, role, and unique aria-label only to horizontally overflowing Markdown pre blocks', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiTesting()],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();
    await flushMicrotasks();

    const markdownWithCodeBlocks = [
      'Here are three code examples:',
      '',
      '```ts',
      'const shortLine = 1;',
      '```',
      '',
      '```ts',
      'const veryLongLineOne = "abcdefghijklmnopqrstuvwxyz0123456789_very_long_code_line_overflow_1";',
      '```',
      '',
      '```ts',
      'const veryLongLineTwo = "abcdefghijklmnopqrstuvwxyz0123456789_very_long_code_line_overflow_2";',
      '```',
    ].join('\n');

    const sendPromise = fixture.componentInstance.chat.sendMessage('Show code blocks');
    await flushMicrotasks();
    controller.expectOne('Show code blocks').flush(markdownWithCodeBlocks);
    await sendPromise;
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const preBlocks = Array.from(host.querySelectorAll<HTMLPreElement>('.ai-markdown pre'));
    expect(preBlocks.length).toBe(3);

    // Block 0 fits; blocks 1 and 2 overflow horizontally
    Object.defineProperty(preBlocks[0], 'clientWidth', { value: 320, configurable: true });
    Object.defineProperty(preBlocks[0], 'scrollWidth', { value: 320, configurable: true });
    Object.defineProperty(preBlocks[1], 'clientWidth', { value: 320, configurable: true });
    Object.defineProperty(preBlocks[1], 'scrollWidth', { value: 640, configurable: true });
    Object.defineProperty(preBlocks[2], 'clientWidth', { value: 320, configurable: true });
    Object.defineProperty(preBlocks[2], 'scrollWidth', { value: 780, configurable: true });

    await new Promise((resolve) => requestAnimationFrame(resolve));
    fixture.detectChanges();

    expect(preBlocks[0].getAttribute('tabindex')).toBeNull();
    expect(preBlocks[0].getAttribute('role')).toBeNull();
    expect(preBlocks[0].getAttribute('aria-label')).toBeNull();

    expect(preBlocks[1].getAttribute('tabindex')).toBe('0');
    expect(preBlocks[1].getAttribute('role')).toBe('region');
    expect(preBlocks[1].getAttribute('aria-label')).toBe('Chat code block 1');

    expect(preBlocks[2].getAttribute('tabindex')).toBe('0');
    expect(preBlocks[2].getAttribute('role')).toBe('region');
    expect(preBlocks[2].getAttribute('aria-label')).toBe('Chat code block 2');

    controller.verify();
    fixture.destroy();
  });

  it('toggles scrollable region attributes on #chatScrollContainer as messages overflow and clear', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiTesting()],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();
    await flushMicrotasks();

    const container = fixture.nativeElement.querySelector(
      '[data-testid="ai-chat-messages"]',
    ) as HTMLDivElement;
    container.style.overflowY = 'auto';

    let scrollHeight = 240;
    Object.defineProperty(container, 'clientHeight', { value: 420, configurable: true });
    Object.defineProperty(container, 'scrollHeight', {
      get: () => scrollHeight,
      configurable: true,
    });

    fixture.detectChanges();
    expect(container.getAttribute('tabindex')).toBeNull();
    expect(container.getAttribute('role')).toBeNull();

    // Appending a message increases scrollHeight past 420px
    scrollHeight = 620;
    const sendPromise = fixture.componentInstance.chat.sendMessage('Longer conversation');
    await flushMicrotasks();
    controller.expectOne('Longer conversation').flush('Detailed response.');
    await sendPromise;
    fixture.detectChanges();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    fixture.detectChanges();

    expect(container.getAttribute('tabindex')).toBe('0');
    expect(container.getAttribute('role')).toBe('region');
    expect(container.getAttribute('aria-label')).toBe('Streaming chat conversation');

    // Clearing messages shrinks scrollHeight back below 420px
    scrollHeight = 160;
    fixture.componentInstance.chat.clear();
    fixture.detectChanges();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    fixture.detectChanges();

    expect(container.getAttribute('tabindex')).toBeNull();
    expect(container.getAttribute('role')).toBeNull();
    expect(container.getAttribute('aria-label')).toBeNull();

    controller.verify();
    fixture.destroy();
  });

  it('renders reasoning trace and source citations emitted by the simulated fallback provider', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const input = host.querySelector<HTMLInputElement>('[data-testid="ai-chat-input"]')!;
    const sendBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-send-btn"]')!;

    input.value = 'How does provideAi() fallback work?';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    sendBtn.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      const reasoningEls = host.querySelectorAll('[data-testid="ai-chat-reasoning"]');
      const citationItems = host.querySelectorAll('[data-testid="ai-chat-citation-item"]');
      expect(reasoningEls.length).toBeGreaterThanOrEqual(2);
      expect(citationItems.length).toBeGreaterThanOrEqual(2);
      const lastReasoning = reasoningEls[reasoningEls.length - 1]?.textContent ?? '';
      expect(lastReasoning).toContain('provideAi()');
    });

    fixture.destroy();
  });

  it('uses aria-disabled instead of native disabled on Send, Stop, Clear, and Preset buttons so keyboard focus is retained', () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-clear-btn"]')!;
    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-stop-btn"]')!;
    const sendBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-send-btn"]')!;

    // Stop and Send are initially aria-disabled (not natively disabled)
    expect(stopBtn.disabled).toBe(false);
    expect(stopBtn.getAttribute('aria-disabled')).toBe('true');
    expect(sendBtn.disabled).toBe(false);
    expect(sendBtn.getAttribute('aria-disabled')).toBe('true');

    // Focusing Clear and activating it empties messages, sets aria-disabled="true", and keeps focus
    document.body.appendChild(host);
    try {
      clearBtn.focus();
      expect(document.activeElement).toBe(clearBtn);

      clearBtn.click();
      fixture.detectChanges();

      expect(clearBtn.disabled).toBe(false);
      expect(clearBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(clearBtn);
      expect(host.querySelectorAll('[data-testid="ai-chat-user-message"]').length).toBe(0);

      // Clicking Send while aria-disabled is a no-op
      sendBtn.click();
      fixture.detectChanges();
      expect(host.querySelectorAll('[data-testid="ai-chat-user-message"]').length).toBe(0);
    } finally {
      host.remove();
      fixture.destroy();
    }
  });
});
