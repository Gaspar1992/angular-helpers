import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, provideRouter, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { AnalyticsService } from '../../../core/services/analytics.service';
import {
  GlobalBannerCoordinatorService,
  RELEASE_BANNER_STORAGE_KEY,
  SPANISH_BANNER_STORAGE_KEY,
} from '../../../core/services/global-banner-coordinator.service';
import { LocaleService, SPANISH_ORIGIN_STORAGE_KEY } from '../../../core/services/locale.service';
import { ShareActionsComponent } from './share-actions.component';

@Component({ template: '' })
class DummyRouteComponent {}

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
    window.sessionStorage.removeItem(SPANISH_ORIGIN_STORAGE_KEY);
    Object.defineProperty(navigator, 'clipboard', {
      value: originalClipboard,
      configurable: true,
    });
  });

  it('builds canonical and LinkedIn share URLs from relative paths and router fallback preserving query and fragment', () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'WorkerPool');
    fixture.detectChanges();

    const expectedCanonical =
      'https://gaspar1992.github.io/angular-helpers/docs/core/worker-pool?v=22#api';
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

  it('guards against SSR without touching clipboard or scheduling timers', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ShareActionsComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: Router, useValue: { url: '/demo/browser-apis' } },
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'Battery Demo');
    fixture.componentRef.setInput('url', '/demo/browser-apis');
    fixture.detectChanges();
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

    expect(() => fixture.componentInstance.copyLink()).not.toThrow();
    expect(fixture.componentInstance.copied()).toBe(false);
    expect(fixture.componentInstance.copyFailed()).toBe(false);
    expect(announceMock).not.toHaveBeenCalled();
    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });

  it('falls back to legacy execCommand when navigator.clipboard is missing', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });
    const execCommandMock = vi.fn().mockReturnValue(true);
    const originalExecCommand = document.execCommand;
    Object.defineProperty(document, 'execCommand', {
      value: execCommandMock,
      configurable: true,
      writable: true,
    });

    try {
      const fixture = TestBed.createComponent(ShareActionsComponent);
      fixture.componentRef.setInput('title', 'Battery Demo');
      fixture.componentRef.setInput('url', '/demo/browser-apis');
      fixture.detectChanges();

      fixture.componentInstance.copyLink();
      await Promise.resolve();
      await Promise.resolve();
      fixture.detectChanges();

      expect(execCommandMock).toHaveBeenCalledWith('copy');
      expect(fixture.componentInstance.copied()).toBe(true);
      expect(announceMock).toHaveBeenCalledWith('Page link copied to clipboard.');
    } finally {
      Object.defineProperty(document, 'execCommand', {
        value: originalExecCommand,
        configurable: true,
        writable: true,
      });
    }
  });

  it('shows Copy failed and announces failure in English when writeText rejects, clearing prior copied state', async () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'WorkerPool');
    fixture.componentRef.setInput('url', '/docs/core/worker-pool');
    fixture.componentRef.setInput('subject', 'documentation page');
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;

    // First click succeeds
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(fixture.componentInstance.copied()).toBe(true);

    // Second click rejects
    writeTextMock.mockRejectedValueOnce(new Error('Clipboard denied'));
    vi.advanceTimersByTime(500);
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(fixture.componentInstance.copied()).toBe(false);
    expect(fixture.componentInstance.copyFailed()).toBe(true);
    expect(copyBtn.textContent?.trim()).toBe('Copy failed');
    expect(copyBtn.getAttribute('aria-label')).toBe(
      'Copy failed. Could not copy link to this documentation page',
    );
    expect(announceMock).toHaveBeenCalledWith(
      'Failed to copy documentation page link to clipboard.',
    );

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(fixture.componentInstance.copyFailed()).toBe(false);
    expect(copyBtn.textContent?.trim()).toBe('Copy link');
  });

  it('shows Error al copiar and announces Spanish failure when locale="es" and cleans up timers on destroy', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    writeTextMock.mockRejectedValueOnce(new Error('Clipboard denied'));

    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'Angular Helpers en español');
    fixture.componentRef.setInput('url', '/es');
    fixture.componentRef.setInput('subject', 'página en español');
    fixture.componentRef.setInput('locale', 'es');
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;

    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(fixture.componentInstance.copyFailed()).toBe(true);
    expect(copyBtn.textContent?.trim()).toBe('Error al copiar');
    expect(copyBtn.getAttribute('aria-label')).toBe(
      'Error al copiar el enlace de esta página en español',
    );
    expect(announceMock).toHaveBeenCalledWith(
      'Error al copiar el enlace de página en español al portapapeles.',
    );

    clearTimeoutSpy.mockClear();
    fixture.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();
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
      locale: 'en',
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
    await Promise.resolve();

    expect(trackEventSpy).toHaveBeenCalledWith('share_copy_link', {
      channel: 'copy_link',
      locale: 'en',
      title: 'WorkerPool',
      subject: 'documentation page',
      url: 'https://gaspar1992.github.io/angular-helpers/docs/core/worker-pool',
    });
  });

  it('renders localized Spanish labels, ARIA text, and live announcements when locale="es"', async () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'Angular Helpers en español');
    fixture.componentRef.setInput('url', '/es');
    fixture.componentRef.setInput('subject', 'página en español');
    fixture.componentRef.setInput('locale', 'es');
    fixture.componentRef.setInput('utmCampaign', 'es-hub-share');
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    const copyBtn = fixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;

    expect(link.textContent).toContain('Compartir en LinkedIn');
    expect(link.getAttribute('aria-label')).toBe(
      'Compartir en LinkedIn: Angular Helpers en español',
    );
    expect(copyBtn.textContent?.trim()).toBe('Copiar enlace');
    expect(copyBtn.getAttribute('aria-label')).toBe('Copiar enlace de esta página en español');

    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith('https://gaspar1992.github.io/angular-helpers/es');
    expect(copyBtn.textContent?.trim()).toBe('¡Enlace copiado!');
    expect(copyBtn.getAttribute('aria-label')).toBe(
      '¡Enlace copiado! URL de página en español copiada al portapapeles',
    );
    expect(announceMock).toHaveBeenCalledWith(
      'Enlace de página en español copiado al portapapeles.',
    );

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();

    expect(copyBtn.textContent?.trim()).toBe('Copiar enlace');
  });

  it('reactively tracks Router NavigationEnd updates when no explicit url input is provided', async () => {
    const routerEvents$ = new Subject<NavigationEnd>();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ShareActionsComponent],
      providers: [
        {
          provide: Router,
          useValue: {
            url: '/docs/browser-web-apis/clipboard?v=21&tab=api',
            events: routerEvents$.asObservable(),
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });

    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'ClipboardService');
    fixture.componentRef.setInput('utmCampaign', 'docs-share');
    fixture.detectChanges();

    expect(fixture.componentInstance.canonicalUrl()).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/clipboard?v=21&tab=api',
    );

    routerEvents$.next(
      new NavigationEnd(
        2,
        '/docs/browser-web-apis/clipboard?v=21&tab=demo&variant=fn',
        '/docs/browser-web-apis/clipboard?v=21&tab=demo&variant=fn',
      ),
    );
    fixture.detectChanges();

    const expectedAfterNav =
      'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/clipboard?v=21&tab=demo&variant=fn';
    expect(fixture.componentInstance.canonicalUrl()).toBe(expectedAfterNav);

    fixture.componentInstance.copyLink();
    await Promise.resolve();
    await Promise.resolve();
    expect(writeTextMock).toHaveBeenCalledWith(expectedAfterNav);

    const link = fixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    const sharedTarget = decodeURIComponent(
      new URL(link.getAttribute('href') ?? '').searchParams.get('url') ?? '',
    );
    expect(sharedTarget).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/clipboard?v=21&tab=demo&variant=fn&utm_source=linkedin&utm_medium=social&utm_campaign=docs-share',
    );
  });

  it('preserves query parameters and fragments for demo and overview URLs while keeping LinkedIn UTM params before the fragment', async () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'Browser Web APIs Demo');
    fixture.componentRef.setInput(
      'url',
      '/demo/browser-apis?tab=realtime&service=web-transport#web-transport',
    );
    fixture.componentRef.setInput('utmCampaign', 'demo-share');
    fixture.detectChanges();

    const expectedDemoUrl =
      'https://gaspar1992.github.io/angular-helpers/demo/browser-apis?tab=realtime&service=web-transport#web-transport';
    expect(fixture.componentInstance.canonicalUrl()).toBe(expectedDemoUrl);

    fixture.componentInstance.copyLink();
    await Promise.resolve();
    await Promise.resolve();
    expect(writeTextMock).toHaveBeenCalledWith(expectedDemoUrl);

    const link = fixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    const sharedTarget = decodeURIComponent(
      new URL(link.getAttribute('href') ?? '').searchParams.get('url') ?? '',
    );
    expect(sharedTarget).toBe(
      'https://gaspar1992.github.io/angular-helpers/demo/browser-apis?tab=realtime&service=web-transport&utm_source=linkedin&utm_medium=social&utm_campaign=demo-share#web-transport',
    );

    fixture.componentRef.setInput('url', '/docs/browser-web-apis?v=21#group-clipboard');
    fixture.detectChanges();
    expect(fixture.componentInstance.canonicalUrl()).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis?v=21#group-clipboard',
    );
  });

  it('strips tracking parameters (utm_*, fbclid, gclid) and trailing slashes while preserving functional state', async () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'ClipboardService');
    fixture.componentRef.setInput(
      'url',
      '/docs/browser-web-apis/clipboard/?v=21&utm_source=linkedin&utm_medium=social&utm_campaign=old-campaign&utm_content=cta&fbclid=fb123&gclid=g456#api',
    );
    fixture.componentRef.setInput('utmCampaign', 'docs-share');
    fixture.detectChanges();

    const expectedSanitized =
      'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/clipboard?v=21#api';
    expect(fixture.componentInstance.canonicalUrl()).toBe(expectedSanitized);

    fixture.componentInstance.copyLink();
    await Promise.resolve();
    await Promise.resolve();
    expect(writeTextMock).toHaveBeenCalledWith(expectedSanitized);

    const link = fixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    const sharedTarget = new URL(
      decodeURIComponent(new URL(link.getAttribute('href') ?? '').searchParams.get('url') ?? ''),
    );
    expect(sharedTarget.pathname).toBe('/angular-helpers/docs/browser-web-apis/clipboard');
    expect(sharedTarget.searchParams.get('v')).toBe('21');
    expect(sharedTarget.searchParams.getAll('utm_source')).toEqual(['linkedin']);
    expect(sharedTarget.searchParams.getAll('utm_medium')).toEqual(['social']);
    expect(sharedTarget.searchParams.getAll('utm_campaign')).toEqual(['docs-share']);
    expect(sharedTarget.searchParams.has('utm_content')).toBe(false);
    expect(sharedTarget.searchParams.has('fbclid')).toBe(false);
    expect(sharedTarget.searchParams.has('gclid')).toBe(false);
    expect(sharedTarget.hash).toBe('#api');
  });

  it('sanitizes absolute URLs while preserving explicit static URLs without trailing slashes', () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'Blog Post');
    fixture.componentRef.setInput(
      'url',
      'https://gaspar1992.github.io/angular-helpers/blog/signals/?utm_source=twitter&gclid=1#intro',
    );
    fixture.detectChanges();

    expect(fixture.componentInstance.canonicalUrl()).toBe(
      'https://gaspar1992.github.io/angular-helpers/blog/signals#intro',
    );
  });

  it('emits actionCompleted for linkedin click and copy success, and does not emit on clipboard failure', async () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'Browser Web APIs Demo');
    fixture.componentRef.setInput('url', '/demo/browser-apis');
    fixture.componentRef.setInput('layout', 'menu');
    fixture.detectChanges();

    const emitted: Array<'linkedin' | 'copy'> = [];
    fixture.componentInstance.actionCompleted.subscribe((action) => emitted.push(action));

    const link = fixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    link.addEventListener('click', (e) => e.preventDefault());
    link.click();
    expect(emitted).toEqual(['linkedin']);

    const copyBtn = fixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(emitted).toEqual(['linkedin', 'copy']);

    writeTextMock.mockRejectedValueOnce(new Error('Clipboard denied'));
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(fixture.componentInstance.copyFailed()).toBe(true);
    expect(emitted).toEqual(['linkedin', 'copy']);
  });

  it('appends utm_content=es to linkedInShareUrl when locale="es", omits it for locale="en", and passes locale to trackEvent', async () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'Angular Helpers en español');
    fixture.componentRef.setInput('url', '/es');
    fixture.componentRef.setInput('subject', 'página en español');
    fixture.componentRef.setInput('locale', 'es');
    fixture.componentRef.setInput('utmCampaign', 'es-hub-share');
    fixture.detectChanges();

    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');

    const link = fixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    const sharedTarget = new URL(
      decodeURIComponent(new URL(link.getAttribute('href') ?? '').searchParams.get('url') ?? ''),
    );
    expect(sharedTarget.searchParams.get('utm_source')).toBe('linkedin');
    expect(sharedTarget.searchParams.get('utm_medium')).toBe('social');
    expect(sharedTarget.searchParams.get('utm_campaign')).toBe('es-hub-share');
    expect(sharedTarget.searchParams.get('utm_content')).toBe('es');

    link.addEventListener('click', (e) => e.preventDefault());
    link.click();
    expect(trackEventSpy).toHaveBeenCalledWith('share_linkedin', {
      channel: 'linkedin',
      locale: 'es',
      title: 'Angular Helpers en español',
      subject: 'página en español',
      url: 'https://gaspar1992.github.io/angular-helpers/es',
      campaign: 'es-hub-share',
    });

    const copyBtn = fixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(trackEventSpy).toHaveBeenCalledWith('share_copy_link', {
      channel: 'copy_link',
      locale: 'es',
      title: 'Angular Helpers en español',
      subject: 'página en español',
      url: 'https://gaspar1992.github.io/angular-helpers/es',
    });

    // Also appends utm_content=es even when utmCampaign is empty
    fixture.componentRef.setInput('utmCampaign', '');
    fixture.detectChanges();
    const sharedWithoutCampaign = new URL(
      decodeURIComponent(new URL(link.getAttribute('href') ?? '').searchParams.get('url') ?? ''),
    );
    expect(sharedWithoutCampaign.searchParams.get('utm_content')).toBe('es');

    // Switching back to locale="en" omits utm_content
    fixture.componentRef.setInput('locale', 'en');
    fixture.componentRef.setInput('utmCampaign', 'docs-share');
    fixture.detectChanges();
    const englishTarget = new URL(
      decodeURIComponent(new URL(link.getAttribute('href') ?? '').searchParams.get('url') ?? ''),
    );
    expect(englishTarget.searchParams.has('utm_content')).toBe(false);
  });

  it('triggers LocaleService Spanish origin and spanishOrientationEligible on English docs and demo routes when opening a Spanish-shared LinkedIn URL', async () => {
    window.localStorage.removeItem(SPANISH_BANNER_STORAGE_KEY);
    window.localStorage.removeItem(RELEASE_BANNER_STORAGE_KEY);
    window.sessionStorage.removeItem(SPANISH_ORIGIN_STORAGE_KEY);

    try {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [ShareActionsComponent],
        providers: [
          provideRouter([
            { path: '', component: DummyRouteComponent },
            { path: 'es', component: DummyRouteComponent },
            { path: 'docs/:pkg', component: DummyRouteComponent },
            { path: 'demo/:pkg', component: DummyRouteComponent },
          ]),
          {
            provide: LiveAnnouncerService,
            useValue: { announce: announceMock, clear: vi.fn() },
          },
        ],
      });

      const fixture = TestBed.createComponent(ShareActionsComponent);
      fixture.componentRef.setInput('title', 'Core Docs');
      fixture.componentRef.setInput('url', '/docs/core');
      fixture.componentRef.setInput('locale', 'es');
      fixture.componentRef.setInput('utmCampaign', 'es-docs-share');
      fixture.detectChanges();

      const sharedTarget = new URL(
        decodeURIComponent(
          new URL(fixture.componentInstance.linkedInShareUrl()).searchParams.get('url') ?? '',
        ),
      );
      const relativeTarget = `${sharedTarget.pathname.replace(/^\/angular-helpers/, '')}${sharedTarget.search}`;

      const router = TestBed.inject(Router);
      const locale = TestBed.inject(LocaleService);
      const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

      await router.navigateByUrl(relativeTarget);
      expect(locale.hasSpanishOrigin()).toBe(true);
      expect(coordinator.spanishOrientationEligible()).toBe(true);

      await router.navigateByUrl('/demo/core');
      expect(locale.hasSpanishOrigin()).toBe(true);
      expect(coordinator.spanishOrientationEligible()).toBe(true);
    } finally {
      window.localStorage.removeItem(SPANISH_BANNER_STORAGE_KEY);
      window.localStorage.removeItem(RELEASE_BANNER_STORAGE_KEY);
      window.sessionStorage.removeItem(SPANISH_ORIGIN_STORAGE_KEY);
    }
  });

  it('renders circular icon-only Share and Copy link controls with preserved aria-label, title, and copied/failed feedback', async () => {
    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'AI Demo');
    fixture.componentRef.setInput('url', '/demo/ai');
    fixture.componentRef.setInput('subject', 'demo');
    fixture.componentRef.setInput('compact', true);
    fixture.componentRef.setInput('iconOnly', true);
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    const copyBtn = fixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;

    expect(link.textContent?.trim()).toBe('');
    expect(link.getAttribute('aria-label')).toBe('Share on LinkedIn: AI Demo');
    expect(link.getAttribute('title')).toBe('Share');
    expect(link.classList.contains('w-8')).toBe(true);
    expect(link.classList.contains('h-8')).toBe(true);
    expect(link.classList.contains('rounded-full')).toBe(true);

    expect(copyBtn.textContent?.trim()).toBe('');
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy link to this demo');
    expect(copyBtn.getAttribute('title')).toBe('Copy link');
    expect(copyBtn.querySelector('[data-testid="share-copy-icon-link"]')).toBeTruthy();

    // Successful copy updates icon, title, aria-label, and LiveAnnouncerService
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(copyBtn.querySelector('[data-testid="share-copy-icon-copied"]')).toBeTruthy();
    expect(copyBtn.getAttribute('title')).toBe('Copied!');
    expect(copyBtn.getAttribute('aria-label')).toBe('Link copied! Demo URL copied to clipboard');
    expect(announceMock).toHaveBeenCalledWith('Demo link copied to clipboard.');

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(copyBtn.querySelector('[data-testid="share-copy-icon-link"]')).toBeTruthy();
    expect(copyBtn.getAttribute('title')).toBe('Copy link');

    // Failed copy shows error icon, title, aria-label, and failure announcement
    writeTextMock.mockRejectedValueOnce(new Error('Clipboard denied'));
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(copyBtn.querySelector('[data-testid="share-copy-icon-failed"]')).toBeTruthy();
    expect(copyBtn.getAttribute('title')).toBe('Copy failed');
    expect(copyBtn.getAttribute('aria-label')).toBe(
      'Copy failed. Could not copy link to this demo',
    );
    expect(announceMock).toHaveBeenCalledWith('Failed to copy demo link to clipboard.');
  });

  it('derives Spanish labels, ARIA, analytics, and utm_content=es from LocaleService.hasSpanishOrigin() on docs and demo routes when locale is omitted', async () => {
    window.sessionStorage.setItem(SPANISH_ORIGIN_STORAGE_KEY, '1');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ShareActionsComponent],
      providers: [
        provideRouter([
          { path: 'docs/:pkg/:page', component: DummyRouteComponent },
          { path: 'demo/:pkg', component: DummyRouteComponent },
        ]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const localeService = TestBed.inject(LocaleService);
    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');

    await router.navigateByUrl('/docs/core/worker-pool');
    expect(localeService.isSpanish()).toBe(false);
    expect(localeService.hasSpanishOrigin()).toBe(true);

    const docsFixture = TestBed.createComponent(ShareActionsComponent);
    docsFixture.componentRef.setInput('title', 'WorkerPool');
    docsFixture.componentRef.setInput('subject', 'documentation page');
    docsFixture.componentRef.setInput('compact', true);
    docsFixture.componentRef.setInput('utmCampaign', 'docs-share');
    docsFixture.detectChanges();

    const docsLink = docsFixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    const docsCopyBtn = docsFixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;

    expect(docsFixture.componentInstance.effectiveLocale()).toBe('es');
    expect(docsLink.textContent).toContain('Compartir');
    expect(docsLink.getAttribute('aria-label')).toBe('Compartir en LinkedIn: WorkerPool');
    expect(docsCopyBtn.textContent?.trim()).toBe('Copiar enlace');
    expect(docsCopyBtn.getAttribute('aria-label')).toBe(
      'Copiar enlace de esta página de documentación',
    );

    const docsSharedTarget = new URL(
      decodeURIComponent(
        new URL(docsLink.getAttribute('href') ?? '').searchParams.get('url') ?? '',
      ),
    );
    expect(docsSharedTarget.searchParams.get('utm_campaign')).toBe('docs-share');
    expect(docsSharedTarget.searchParams.get('utm_content')).toBe('es');

    docsLink.addEventListener('click', (e) => e.preventDefault());
    docsLink.click();
    expect(trackEventSpy).toHaveBeenCalledWith('share_linkedin', {
      channel: 'linkedin',
      locale: 'es',
      title: 'WorkerPool',
      subject: 'documentation page',
      url: 'https://gaspar1992.github.io/angular-helpers/docs/core/worker-pool',
      campaign: 'docs-share',
    });

    docsCopyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    docsFixture.detectChanges();

    expect(docsCopyBtn.textContent?.trim()).toBe('¡Copiado!');
    expect(docsCopyBtn.getAttribute('aria-label')).toBe(
      '¡Enlace copiado! URL de página de documentación copiada al portapapeles',
    );
    expect(announceMock).toHaveBeenCalledWith(
      'Enlace de página de documentación copiado al portapapeles.',
    );
    expect(trackEventSpy).toHaveBeenCalledWith('share_copy_link', {
      channel: 'copy_link',
      locale: 'es',
      title: 'WorkerPool',
      subject: 'documentation page',
      url: 'https://gaspar1992.github.io/angular-helpers/docs/core/worker-pool',
    });

    // Demo route with omitted locale
    await router.navigateByUrl('/demo/core');
    const demoFixture = TestBed.createComponent(ShareActionsComponent);
    demoFixture.componentRef.setInput('title', 'Core Demo');
    demoFixture.componentRef.setInput('url', '/demo/core');
    demoFixture.componentRef.setInput('subject', 'demo');
    demoFixture.componentRef.setInput('compact', true);
    demoFixture.componentRef.setInput('utmCampaign', 'demo-share');
    demoFixture.detectChanges();

    const demoLink = demoFixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    const demoCopyBtn = demoFixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;

    expect(demoFixture.componentInstance.effectiveLocale()).toBe('es');
    expect(demoLink.textContent).toContain('Compartir');
    expect(demoLink.getAttribute('aria-label')).toBe('Compartir en LinkedIn: Core Demo');
    expect(demoCopyBtn.textContent?.trim()).toBe('Copiar enlace');
    expect(demoCopyBtn.getAttribute('aria-label')).toBe('Copiar enlace de esta demo');

    const demoSharedTarget = new URL(
      decodeURIComponent(
        new URL(demoLink.getAttribute('href') ?? '').searchParams.get('url') ?? '',
      ),
    );
    expect(demoSharedTarget.searchParams.get('utm_campaign')).toBe('demo-share');
    expect(demoSharedTarget.searchParams.get('utm_content')).toBe('es');

    demoLink.addEventListener('click', (e) => e.preventDefault());
    demoLink.click();
    expect(trackEventSpy).toHaveBeenCalledWith('share_linkedin', {
      channel: 'linkedin',
      locale: 'es',
      title: 'Core Demo',
      subject: 'demo',
      url: 'https://gaspar1992.github.io/angular-helpers/demo/core',
      campaign: 'demo-share',
    });
  });

  it('respects explicit locale="en" override even when LocaleService.hasSpanishOrigin() is true', async () => {
    window.sessionStorage.setItem(SPANISH_ORIGIN_STORAGE_KEY, '1');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ShareActionsComponent],
      providers: [
        provideRouter([{ path: 'blog/:slug', component: DummyRouteComponent }]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const localeService = TestBed.inject(LocaleService);
    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');

    await router.navigateByUrl('/blog/angular-signals');
    expect(localeService.hasSpanishOrigin()).toBe(true);

    const fixture = TestBed.createComponent(ShareActionsComponent);
    fixture.componentRef.setInput('title', 'Angular Signals Guide');
    fixture.componentRef.setInput('url', '/blog/angular-signals');
    fixture.componentRef.setInput('subject', 'article');
    fixture.componentRef.setInput('locale', 'en');
    fixture.componentRef.setInput('utmCampaign', 'blog-share');
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector(
      '[data-testid="share-linkedin"]',
    ) as HTMLAnchorElement;
    const copyBtn = fixture.nativeElement.querySelector(
      '[data-testid="share-copy-link"]',
    ) as HTMLButtonElement;

    expect(fixture.componentInstance.effectiveLocale()).toBe('en');
    expect(link.textContent).toContain('Share on LinkedIn');
    expect(link.getAttribute('aria-label')).toBe('Share on LinkedIn: Angular Signals Guide');
    expect(copyBtn.textContent?.trim()).toBe('Copy link');
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy link to this article');

    const sharedTarget = new URL(
      decodeURIComponent(new URL(link.getAttribute('href') ?? '').searchParams.get('url') ?? ''),
    );
    expect(sharedTarget.searchParams.get('utm_campaign')).toBe('blog-share');
    expect(sharedTarget.searchParams.has('utm_content')).toBe(false);

    link.addEventListener('click', (e) => e.preventDefault());
    link.click();
    expect(trackEventSpy).toHaveBeenCalledWith('share_linkedin', {
      channel: 'linkedin',
      locale: 'en',
      title: 'Angular Signals Guide',
      subject: 'article',
      url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-signals',
      campaign: 'blog-share',
    });

    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(trackEventSpy).toHaveBeenCalledWith('share_copy_link', {
      channel: 'copy_link',
      locale: 'en',
      title: 'Angular Signals Guide',
      subject: 'article',
      url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-signals',
    });
  });
});
