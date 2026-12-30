import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';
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
});
