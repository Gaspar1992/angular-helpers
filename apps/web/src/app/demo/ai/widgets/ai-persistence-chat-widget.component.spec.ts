import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiPersistenceChatWidgetComponent } from './ai-persistence-chat-widget.component';

describe('AiPersistenceChatWidgetComponent', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists messages per thread and supports editMessage() history branching', async () => {
    TestBed.configureTestingModule({
      imports: [AiPersistenceChatWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiPersistenceChatWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const sendBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-persist-send-btn"]')!;
    sendBtn.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelectorAll('[data-testid="ai-persist-msg-assistant"]').length).toBe(1);
    });

    // Click Edit & Branch on the user message
    const editBtn = host.querySelector<HTMLButtonElement>('[data-testid^="ai-edit-msg-btn-"]')!;
    expect(editBtn).toBeTruthy();
    editBtn.click();
    fixture.detectChanges();

    const editInput = host.querySelector<HTMLInputElement>('[data-testid="ai-edit-msg-input"]')!;
    editInput.value = 'Compare zoneless Angular vs Zone.js in 2 bullets';
    editInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    host.querySelector<HTMLButtonElement>('[data-testid="ai-edit-msg-save-btn"]')!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      const userMsg = host.querySelector('[data-testid="ai-persist-msg-user"]')?.textContent ?? '';
      expect(userMsg).toContain('Compare zoneless Angular vs Zone.js');
    });

    // Switch threads and verify independent storage
    host
      .querySelector<HTMLButtonElement>('[data-testid="ai-thread-btn-ai-demo-persist-zoneless"]')!
      .click();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="ai-persist-thread-id"]')?.textContent).toContain(
      'ai-demo-persist-zoneless',
    );

    fixture.destroy();
  });
});
