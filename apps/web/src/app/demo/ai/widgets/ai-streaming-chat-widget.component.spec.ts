import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiStreamingChatWidgetComponent } from './ai-streaming-chat-widget.component';

describe('AiStreamingChatWidgetComponent', () => {
  it('renders seeded conversation, streams a new prompt, and clears messages', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0 })],
    });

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

    fixture.destroy();
  });

  it('supports mid-stream cancellation via Stop button', async () => {
    TestBed.configureTestingModule({
      imports: [AiStreamingChatWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 30 })],
    });

    const fixture = TestBed.createComponent(AiStreamingChatWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const presetButtons = host.querySelectorAll<HTMLButtonElement>(
      '[data-testid="ai-chat-presets"] button',
    );
    expect(presetButtons.length).toBeGreaterThan(0);

    presetButtons[0].click();
    fixture.detectChanges();

    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-chat-stop-btn"]');
    expect(stopBtn).toBeTruthy();
    stopBtn!.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.chat.status()).toBe('ready');
    fixture.destroy();
  });
});
