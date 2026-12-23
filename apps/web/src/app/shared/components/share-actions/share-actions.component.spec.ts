import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { ShareActionsComponent } from './share-actions.component';

describe('ShareActionsComponent', () => {
  const originalClipboard = navigator.clipboard;
  let announceMock: ReturnType<typeof vi.fn>;
  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    announceMock = vi.fn();
    writeTextMock = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    TestBed.configureTestingModule({
      imports: [ShareActionsComponent],
      providers: [
        { provide: Router, useValue: { url: '/docs/core/worker-pool?v=22#api' } },
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', {
      value: originalClipboard,
      configurable: true,
    });
  });

  it('builds canonical and LinkedIn share URLs from relative paths and router fallback', () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'WorkerPool');
    fixture.detectChanges();

    const expectedCanonical = 'https://gaspar1992.github.io/angular-helpers/docs/core/worker-pool';
    expect(fixture.componentInstance.canonicalUrl()).toBe(expectedCanonical);

    const link = fixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(
      `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(expectedCanonical)}`,
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('aria-label')).toBe('Share on LinkedIn: WorkerPool');
  });

  it('copies the canonical URL, announces via LiveAnnouncerService, and resets after 2 seconds', async () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'BatteryService');
    fixture.componentRef.setInput('url', '/docs/browser-web-apis/battery');
    fixture.componentRef.setInput('subject', 'documentation page');
    fixture.componentRef.setInput('compact', true);
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;
    expect(copyBtn.textContent?.trim()).toBe('Copy link');
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy link to this documentation page');

    copyBtn.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith(
      'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/battery',
    );
    expect(fixture.componentInstance.copied()).toBe(true);
    expect(copyBtn.textContent?.trim()).toBe('Copied!');
    expect(announceMock).toHaveBeenCalledWith('Documentation page link copied to clipboard.');

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();

    expect(fixture.componentInstance.copied()).toBe(false);
    expect(copyBtn.textContent?.trim()).toBe('Copy link');
  });

  it('appends LinkedIn UTM parameters when utmCampaign is provided while keeping canonicalUrl clean', () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'WorkerPool');
    fixture.componentRef.setInput('url', '/blog/worker-http-performance-boost');
    fixture.componentRef.setInput('utmCampaign', 'blog-share');
    fixture.detectChanges();

    const expectedCanonical =
      'https://gaspar1992.github.io/angular-helpers/blog/worker-http-performance-boost';
    const expectedShareTarget = `${expectedCanonical}?utm_source=linkedin&utm_medium=social&utm_campaign=blog-share`;

    expect(fixture.componentInstance.canonicalUrl()).toBe(expectedCanonical);
    expect(fixture.componentInstance.linkedInShareUrl()).toBe(
      `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(expectedShareTarget)}`,
    );
  });

  it('guards against missing navigator.clipboard in SSR or insecure contexts', () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });

    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'Battery Demo');
    fixture.componentRef.setInput('url', '/demo/browser-apis');
    fixture.detectChanges();

    expect(() => fixture.componentInstance.copyLink()).not.toThrow();
    expect(fixture.componentInstance.copied()).toBe(false);
    expect(announceMock).not.toHaveBeenCalled();
  });
});
