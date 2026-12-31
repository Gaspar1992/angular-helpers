import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiResourcesRoutingWidgetComponent } from './ai-resources-routing-widget.component';

describe('AiResourcesRoutingWidgetComponent', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('uses aria-disabled with click guard on Stop button and retains keyboard focus when stopping', () => {
    TestBed.configureTestingModule({
      imports: [AiResourcesRoutingWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 50, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiResourcesRoutingWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const reloadBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-resource-reload-btn"]',
      )!;
      const stopBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-resource-stop-btn"]',
      )!;
      expect(reloadBtn).toBeTruthy();
      expect(stopBtn).toBeTruthy();

      // Trigger reload to ensure activeResource().isLoading() is true
      reloadBtn.click();
      fixture.detectChanges();

      expect(stopBtn.disabled).toBe(false);
      expect(stopBtn.getAttribute('aria-disabled')).toBeNull();

      // Focusing and clicking Stop stops stream, sets aria-disabled="true", and keeps focus
      stopBtn.focus();
      expect(document.activeElement).toBe(stopBtn);

      stopBtn.click();
      fixture.detectChanges();

      expect(stopBtn.disabled).toBe(false);
      expect(stopBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(stopBtn);

      // Repeated activation while aria-disabled="true" is guarded with preventDefault
      const activeResource = (
        fixture.componentInstance as unknown as {
          activeResource: () => { stop: () => void };
        }
      ).activeResource();
      const stopSpy = vi.spyOn(activeResource, 'stop');

      const guardedEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      stopBtn.dispatchEvent(guardedEvent);
      expect(guardedEvent.defaultPrevented).toBe(true);
      expect(stopSpy).not.toHaveBeenCalled();
    } finally {
      fixture.destroy();
      host.remove();
    }
  });
});
