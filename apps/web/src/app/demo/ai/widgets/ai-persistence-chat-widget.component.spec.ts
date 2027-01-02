import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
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

  it('uses [appScrollableRegion], omits broad aria-live on scroll containers, and announces milestones via LiveAnnouncerService', async () => {
    const announce = vi.fn();

    TestBed.configureTestingModule({
      imports: [AiPersistenceChatWidgetComponent],
      providers: [
        provideRouter([]),
        provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 }),
        { provide: LiveAnnouncerService, useValue: { announce } },
      ],
    });

    const fixture = TestBed.createComponent(AiPersistenceChatWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const messagesContainer = host.querySelector<HTMLElement>(
      '[data-testid="ai-persist-messages"]',
    );
    const threadListContainer = host.querySelector<HTMLElement>(
      '[data-testid="ai-persist-thread-list"]',
    );

    expect(messagesContainer).toBeTruthy();
    expect(threadListContainer).toBeTruthy();
    expect(messagesContainer?.getAttribute('aria-live')).toBeNull();
    expect(threadListContainer?.getAttribute('aria-live')).toBeNull();

    const scrollableRegions = fixture.debugElement.queryAll(
      By.directive(ScrollableRegionDirective),
    );
    expect(scrollableRegions.length).toBe(2);

    host.querySelector<HTMLButtonElement>('[data-testid="ai-persist-send-btn"]')!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(announce).toHaveBeenCalledWith('Prompt submitted. Generating response.');
      expect(announce).toHaveBeenCalledWith('Assistant response complete.');
    });

    host.querySelector<HTMLButtonElement>('[data-testid="ai-thread-new-btn"]')!.click();
    fixture.detectChanges();
    expect(announce).toHaveBeenCalledWith('Created new thread Thread #1.');

    fixture.destroy();
  });
});
