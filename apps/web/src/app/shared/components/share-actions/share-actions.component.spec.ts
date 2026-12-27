import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { AnalyticsService } from '../../../core/services/analytics.service';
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

  it('renders icon-only pills below xl with matching titles and swaps copy icon to check icon when copied', async () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'Browser Web APIs Demo');
    fixture.componentRef.setInput('url', '/demo/browser-apis');
    fixture.componentRef.setInput('subject', 'demo');
    fixture.componentRef.setInput('compact', true);
    fixture.componentRef.setInput('iconOnlyBelowXl', true);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const shareLink = host.querySelector<HTMLAnchorElement>('[data-testid="share-linkedin"]');
    const copyBtn = host.querySelector<HTMLButtonElement>('[data-testid="share-copy-link"]');

    expect(shareLink?.getAttribute('aria-label')).toBe('Share on LinkedIn: Browser Web APIs Demo');
    expect(shareLink?.getAttribute('title')).toBe('Share on LinkedIn: Browser Web APIs Demo');
    expect(shareLink?.classList.contains('w-7')).toBe(true);
    expect(shareLink?.querySelector('[data-testid="share-linkedin-icon"]')).not.toBeNull();
    const shareLabel = shareLink?.querySelector('span');
    expect(shareLabel?.classList.contains('hidden')).toBe(true);
    expect(shareLabel?.classList.contains('xl:inline')).toBe(true);
    expect(shareLabel?.textContent?.trim()).toBe('Share');

    expect(copyBtn?.getAttribute('aria-label')).toBe('Copy link to this demo');
    expect(copyBtn?.getAttribute('title')).toBe('Copy link to this demo');
    expect(copyBtn?.classList.contains('w-7')).toBe(true);
    expect(copyBtn?.querySelector('[data-testid="share-copy-icon"]')).not.toBeNull();
    expect(copyBtn?.querySelector('[data-testid="share-copied-icon"]')).toBeNull();
    const copyLabel = copyBtn?.querySelector('span');
    expect(copyLabel?.classList.contains('hidden')).toBe(true);
    expect(copyLabel?.classList.contains('xl:inline')).toBe(true);
    expect(copyLabel?.textContent?.trim()).toBe('Copy link');

    copyBtn?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(copyBtn?.querySelector('[data-testid="share-copy-icon"]')).toBeNull();
    expect(copyBtn?.querySelector('[data-testid="share-copied-icon"]')).not.toBeNull();
    expect(copyBtn?.getAttribute('aria-label')).toBe('Link copied! Demo URL copied to clipboard');
    expect(copyBtn?.getAttribute('title')).toBe('Link copied! Demo URL copied to clipboard');
    expect(announceMock).toHaveBeenCalledWith('Demo link copied to clipboard.');

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();

    expect(copyBtn?.querySelector('[data-testid="share-copy-icon"]')).not.toBeNull();
    expect(copyBtn?.querySelector('[data-testid="share-copied-icon"]')).toBeNull();
    expect(copyBtn?.getAttribute('aria-label')).toBe('Copy link to this demo');
  });

  it('tracks share_linkedin on LinkedIn click and share_copy_link on link copy', async () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'WorkerPool');
    fixture.componentRef.setInput('url', '/docs/core/worker-pool');
    fixture.componentRef.setInput('subject', 'documentation page');
    fixture.componentRef.setInput('utmCampaign', 'docs-share');
    fixture.detectChanges();

    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');

    const link = fixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    link.addEventListener('click', (e) => e.preventDefault());
    link.click();

    expect(trackEventSpy).toHaveBeenCalledWith('share_linkedin', {
      channel: 'linkedin',
      title: 'WorkerPool',
      subject: 'documentation page',
      url: 'https://gaspar1992.github.io/angular-helpers/docs/core/worker-pool',
      campaign: 'docs-share',
    });

    const copyBtn = fixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();

    expect(trackEventSpy).toHaveBeenCalledWith('share_copy_link', {
      channel: 'copy_link',
      title: 'WorkerPool',
      subject: 'documentation page',
      url: 'https://gaspar1992.github.io/angular-helpers/docs/core/worker-pool',
    });
  });
});
