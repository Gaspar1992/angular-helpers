import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiRagWidgetComponent } from './ai-rag-widget.component';

describe('AiRagWidgetComponent', () => {
  it('indexes seed documents, retrieves ranked vector matches, and displays withSsrSupport() diagnostics', async () => {
    const announce = vi.fn();

    TestBed.configureTestingModule({
      imports: [AiRagWidgetComponent],
      providers: [
        provideRouter([]),
        provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 }),
        { provide: LiveAnnouncerService, useValue: { announce } },
      ],
    });

    const fixture = TestBed.createComponent(AiRagWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;

    await vi.waitFor(() => {
      fixture.detectChanges();
      const countText = host.querySelector('[data-testid="ai-rag-vector-count"]')?.textContent;
      expect(countText).toMatch(/[1-9]\d*\s+vectors/);
    });

    expect(host.querySelector('[data-testid="ai-ssr-token"]')?.textContent?.trim()).toBe('true');
    expect(host.querySelector('[data-testid="ai-ssr-timeout"]')?.textContent?.trim()).toBe(
      '8000 ms',
    );

    const searchBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-rag-search-btn"]')!;
    searchBtn.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelectorAll('[data-testid="ai-rag-result-item"]').length).toBeGreaterThan(0);
    });

    expect(announce).toHaveBeenCalledWith(expect.stringMatching(/Retrieved \d+ matching chunk/));

    // Index a custom document via chunkText()
    const customInput = host.querySelector<HTMLTextAreaElement>(
      '[data-testid="ai-rag-custom-doc-input"]',
    )!;
    customInput.value =
      'Angular 22 zoneless signals pair cleanly with deterministic in-memory RAG vectors.';
    customInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="ai-rag-chunk-preview"]')?.textContent).toContain(
      '1 chunk(s)',
    );

    host.querySelector<HTMLButtonElement>('[data-testid="ai-rag-index-btn"]')!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(announce).toHaveBeenCalledWith(expect.stringMatching(/Indexed \d+ chunk/));
    });

    fixture.destroy();
  });

  it('uses [appScrollableRegion] and avoids broad aria-live on scroll containers', () => {
    TestBed.configureTestingModule({
      imports: [AiRagWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiRagWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const resultsContainer = host.querySelector<HTMLElement>('[data-testid="ai-rag-results"]');
    const contextPreview = host.querySelector<HTMLElement>(
      '[data-testid="ai-rag-context-preview"]',
    );

    expect(resultsContainer).toBeTruthy();
    expect(contextPreview).toBeTruthy();
    expect(resultsContainer?.getAttribute('aria-live')).toBeNull();
    expect(contextPreview?.getAttribute('aria-live')).toBeNull();

    const scrollableRegions = fixture.debugElement.queryAll(
      By.directive(ScrollableRegionDirective),
    );
    expect(scrollableRegions.length).toBe(2);

    fixture.destroy();
  });

  it('auto-seeds initial ranked matches and grounded context silently and wraps diagnostics header', async () => {
    const announce = vi.fn();

    TestBed.configureTestingModule({
      imports: [AiRagWidgetComponent],
      providers: [
        provideRouter([]),
        provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 }),
        { provide: LiveAnnouncerService, useValue: { announce } },
      ],
    });

    const fixture = TestBed.createComponent(AiRagWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const diagnosticsHeader = host.querySelector<HTMLElement>(
      '[data-testid="ai-rag-ssr-diagnostics"] > div',
    );
    expect(diagnosticsHeader?.classList.contains('flex-wrap')).toBe(true);

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelectorAll('[data-testid="ai-rag-result-item"]').length).toBeGreaterThan(0);
      const contextText =
        host.querySelector('[data-testid="ai-rag-context-preview"]')?.textContent ?? '';
      expect(contextText).not.toContain('appear here');
      expect(contextText.trim().length).toBeGreaterThan(0);
    });

    expect(announce).not.toHaveBeenCalled();

    fixture.destroy();
  });
});
