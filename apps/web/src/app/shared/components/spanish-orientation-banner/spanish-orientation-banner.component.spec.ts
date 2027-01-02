import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { README_ES_GITHUB_URL } from '../../../es/es-packages.data';
import {
  SPANISH_BANNER_STORAGE_KEY,
  SpanishOrientationBannerComponent,
} from './spanish-orientation-banner.component';

@Component({ template: '' })
class DummyRouteComponent {}

@Component({
  imports: [SpanishOrientationBannerComponent],
  template: `
    <div data-testid="global-banner-slot">
      <app-spanish-orientation-banner />
    </div>
    <main id="main-content">Main content</main>
  `,
})
class SpanishBannerHostComponent {}

describe('SpanishOrientationBannerComponent', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [SpanishOrientationBannerComponent],
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
          { path: 'docs', component: DummyRouteComponent },
          { path: 'docs/:pkg', component: DummyRouteComponent },
          { path: 'demo', component: DummyRouteComponent },
          { path: 'blog/:slug', component: DummyRouteComponent },
        ]),
      ],
    });
  });

  afterEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  it('stays hidden on English routes without utm_content=es', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(SpanishOrientationBannerComponent);
    await router.navigateByUrl('/docs/security');
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="spanish-orientation-banner"]'),
    ).toBeNull();
  });

  it('shows on /docs/* and /blog/* routes when utm_content=es is present and links to /es and README.es.md', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(SpanishOrientationBannerComponent);

    await router.navigateByUrl('/docs/security?utm_content=es');
    fixture.detectChanges();

    const banner = fixture.nativeElement.querySelector(
      '[data-testid="spanish-orientation-banner"]',
    ) as HTMLElement | null;
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute('lang')).toBe('es');

    const esLink = banner?.querySelector<HTMLAnchorElement>('a[href="/es"]');
    const readmeLink = banner?.querySelector<HTMLAnchorElement>(
      `a[href="${README_ES_GITHUB_URL}"]`,
    );
    expect(esLink).not.toBeNull();
    expect(readmeLink).not.toBeNull();
    expect(readmeLink?.getAttribute('rel')).toBe('noopener noreferrer');

    await router.navigateByUrl('/blog/core-router-signal-primitives?utm_content=es');
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="spanish-orientation-banner"]'),
    ).not.toBeNull();
  });

  it('hides on /es even when utm_content=es is present', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(SpanishOrientationBannerComponent);

    await router.navigateByUrl('/es?utm_content=es');
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="spanish-orientation-banner"]'),
    ).toBeNull();
  });

  it('persists dismissal in localStorage across reloads', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(SpanishOrientationBannerComponent);

    await router.navigateByUrl('/docs/security?utm_content=es');
    fixture.detectChanges();

    const dismissBtn = fixture.nativeElement.querySelector<HTMLButtonElement>(
      'button[aria-label="Cerrar aviso en español"]',
    );
    expect(dismissBtn).not.toBeNull();

    dismissBtn?.click();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="spanish-orientation-banner"]'),
    ).toBeNull();
    expect(window.localStorage.getItem(SPANISH_BANNER_STORAGE_KEY)).toBe('1');

    // Recreate component simulating a reload
    const reloadedFixture = TestBed.createComponent(SpanishOrientationBannerComponent);
    reloadedFixture.detectChanges();
    expect(
      reloadedFixture.nativeElement.querySelector('[data-testid="spanish-orientation-banner"]'),
    ).toBeNull();
  });

  it('shows on /docs, secondary doc pages, and /demo after navigating from /es without utm_content=es', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(SpanishOrientationBannerComponent);

    await router.navigateByUrl('/es');
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="spanish-orientation-banner"]'),
    ).toBeNull();

    await router.navigateByUrl('/docs');
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="spanish-orientation-banner"]'),
    ).not.toBeNull();

    await router.navigateByUrl('/docs/security');
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="spanish-orientation-banner"]'),
    ).not.toBeNull();

    await router.navigateByUrl('/demo');
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="spanish-orientation-banner"]'),
    ).not.toBeNull();
  });

  it('stays hidden on server platforms (SSR-safe)', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SpanishOrientationBannerComponent],
      providers: [provideRouter([]), { provide: PLATFORM_ID, useValue: 'server' }],
    });

    const fixture = TestBed.createComponent(SpanishOrientationBannerComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="spanish-orientation-banner"]'),
    ).toBeNull();
  });

  it('hands keyboard focus to #main-content on dismissal instead of dropping to document.body', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/docs/security?utm_content=es');

    const fixture = TestBed.createComponent(SpanishBannerHostComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const dismissBtn = host.querySelector<HTMLButtonElement>(
        'button[aria-label="Cerrar aviso en español"]',
      )!;
      const main = host.querySelector<HTMLElement>('#main-content')!;

      dismissBtn.focus();
      expect(document.activeElement).toBe(dismissBtn);

      dismissBtn.click();
      fixture.detectChanges();

      expect(host.querySelector('[data-testid="spanish-orientation-banner"]')).toBeNull();
      expect(main.getAttribute('tabindex')).toBe('-1');
      expect(document.activeElement).toBe(main);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });
});
