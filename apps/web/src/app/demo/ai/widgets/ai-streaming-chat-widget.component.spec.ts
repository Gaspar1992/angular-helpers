import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { AiStreamingChatWidgetComponent } from './ai-streaming-chat-widget.component';

async function flushMicrotasks(count = 4): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await Promise.resolve();
  }
}

describe('AiStreamingChatWidgetComponent', () => {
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

    req.emitChunk('enhancement via fallback routing.');
    req.complete();
    await fixture.whenStable();
    fixture.detectChanges();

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
    expect(host.querySelector('[data-testid="ai-chat-context-meter"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="ai-chat-webmcp-badge"]')?.textContent).toContain(
      '3 tools',
    );

    const markdownEl = host.querySelector('[data-testid="ai-chat-assistant-markdown"]');
    expect(markdownEl?.querySelector('code')?.textContent).toBe('input()');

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
});
