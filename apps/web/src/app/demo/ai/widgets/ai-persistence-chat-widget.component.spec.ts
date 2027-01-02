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

  it('retains focus on aria-disabled Send and hands focus off across Edit & Branch, Cancel, and Save & Regenerate', async () => {
    TestBed.configureTestingModule({
      imports: [AiPersistenceChatWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiPersistenceChatWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const sendBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-persist-send-btn"]')!;
      sendBtn.focus();
      expect(document.activeElement).toBe(sendBtn);

      sendBtn.click();
      fixture.detectChanges();

      // Send stays mounted with aria-disabled="true" (never native disabled) and retains focus
      expect(sendBtn.disabled).toBe(false);
      expect(sendBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(sendBtn);

      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(host.querySelectorAll('[data-testid="ai-persist-msg-assistant"]').length).toBe(1);
      });

      // Clicking Edit & Branch unmounts itself and hands focus into the inline edit input
      const editBtn = host.querySelector<HTMLButtonElement>('[data-testid^="ai-edit-msg-btn-"]')!;
      editBtn.focus();
      editBtn.click();
      fixture.detectChanges();

      const editInput = host.querySelector<HTMLInputElement>('[data-testid="ai-edit-msg-input"]')!;
      expect(document.activeElement).toBe(editInput);

      // Clicking Cancel unmounts the form and hands focus back to Edit & Branch
      const cancelBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-edit-msg-cancel-btn"]',
      )!;
      cancelBtn.focus();
      cancelBtn.click();
      fixture.detectChanges();

      const restoredEditBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid^="ai-edit-msg-btn-"]',
      )!;
      expect(document.activeElement).toBe(restoredEditBtn);

      // Clicking Edit & Branch -> Save & Regenerate hands focus cleanly back to Edit & Branch or prompt input
      restoredEditBtn.click();
      fixture.detectChanges();

      const saveBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-edit-msg-save-btn"]',
      )!;
      saveBtn.focus();
      saveBtn.click();
      fixture.detectChanges();

      expect(document.activeElement).not.toBe(document.body);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('toggles tabindex, role="region", and aria-label on scrollable containers based on overflow', () => {
    const observedCallbacks = new Map<Element, ResizeObserverCallback>();
    const originalResizeObserver = globalThis.ResizeObserver;

    class MockResizeObserver {
      constructor(private readonly cb: ResizeObserverCallback) {}
      observe(target: Element): void {
        observedCallbacks.set(target, this.cb);
      }
      unobserve(target: Element): void {
        observedCallbacks.delete(target);
      }
      disconnect(): void {
        observedCallbacks.clear();
      }
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    try {
      TestBed.configureTestingModule({
        imports: [AiPersistenceChatWidgetComponent],
        providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
      });

      const fixture = TestBed.createComponent(AiPersistenceChatWidgetComponent);
      fixture.detectChanges();

      const host = fixture.nativeElement as HTMLElement;
      const containers = [
        {
          el: host.querySelector<HTMLElement>('[data-testid="ai-persist-messages"]')!,
          expectedLabel: 'Persisted conversation messages',
        },
        {
          el: host.querySelector<HTMLElement>('[data-testid="ai-persist-thread-list"]')!,
          expectedLabel: 'Persisted chat thread directory',
        },
      ];

      const controllers = containers.map(({ el, expectedLabel }) => {
        expect(el).toBeTruthy();
        let scrollHeight = 120;
        Object.defineProperty(el, 'clientHeight', { configurable: true, value: 200 });
        Object.defineProperty(el, 'scrollHeight', {
          configurable: true,
          get: () => scrollHeight,
        });
        Object.defineProperty(el, 'clientWidth', { configurable: true, value: 400 });
        Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 400 });
        el.style.overflowY = 'auto';
        el.style.overflowX = 'hidden';

        return {
          el,
          expectedLabel,
          setOverflow(overflowing: boolean): void {
            scrollHeight = overflowing ? 600 : 120;
            const cb = observedCallbacks.get(el);
            expect(cb).toBeDefined();
            cb?.([{ target: el } as ResizeObserverEntry], {} as ResizeObserver);
            fixture.detectChanges();
          },
        };
      });

      // Non-overflowing containers must omit tabindex, role, and aria-label (never label a roleless div)
      for (const ctrl of controllers) {
        ctrl.setOverflow(false);
        expect(ctrl.el.getAttribute('tabindex')).toBeNull();
        expect(ctrl.el.getAttribute('role')).toBeNull();
        expect(ctrl.el.getAttribute('aria-label')).toBeNull();
      }

      // Overflowing containers receive tabindex="0", role="region", and expected aria-label
      for (const ctrl of controllers) {
        ctrl.setOverflow(true);
        expect(ctrl.el.getAttribute('tabindex')).toBe('0');
        expect(ctrl.el.getAttribute('role')).toBe('region');
        expect(ctrl.el.getAttribute('aria-label')).toBe(ctrl.expectedLabel);
      }

      // Returning below overflow threshold removes region attributes
      for (const ctrl of controllers) {
        ctrl.setOverflow(false);
        expect(ctrl.el.getAttribute('tabindex')).toBeNull();
        expect(ctrl.el.getAttribute('role')).toBeNull();
        expect(ctrl.el.getAttribute('aria-label')).toBeNull();
      }

      fixture.destroy();
    } finally {
      vi.stubGlobal('ResizeObserver', originalResizeObserver);
    }
  });
});
