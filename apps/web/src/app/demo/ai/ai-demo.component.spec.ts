import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
});
