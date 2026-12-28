import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RELEASE_BANNER_STORAGE_KEY,
  RELEASE_MIGRATION_GUIDE_URL,
  ReleaseAnnouncementBannerComponent,
} from './release-announcement-banner.component';

@Component({ template: '' })
class DummyRouteComponent {}

const MIGRATION_GUIDE_ROUTE_PATH = RELEASE_MIGRATION_GUIDE_URL.replace(/^\/+/, '');
describe('ReleaseAnnouncementBannerComponent', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [ReleaseAnnouncementBannerComponent],
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
          { path: 'docs', component: DummyRouteComponent },
          { path: MIGRATION_GUIDE_ROUTE_PATH, component: DummyRouteComponent },
          { path: '**', component: DummyRouteComponent },
        ]),
      ],
    });
  });

  afterEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  it('renders compact mobile and full desktop announcement copy linking to the 22.4-22.12 migration guide', () => {
    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const aside = host.querySelector('aside[aria-label="Release announcement"]');
    const link = host.querySelector<HTMLAnchorElement>('a');

    expect(aside).not.toBeNull();
    expect(aside?.getAttribute('lang')).toBe('en');
    expect(aside?.textContent).toContain('v22.4–22.12');
    expect(aside?.textContent).toContain('Breaking API cleanups ·');
    expect(aside?.textContent).toContain('Breaking API cleanups landed in');
    expect(aside?.textContent).toContain('security');
    expect(aside?.textContent).toContain('storage');
    expect(aside?.textContent).toContain('browser-web-apis');

    expect(link?.getAttribute('href')).toBe(RELEASE_MIGRATION_GUIDE_URL);
    expect(link?.querySelector('.sm\\:hidden')?.textContent?.trim()).toBe('Migration guide');
    expect(link?.querySelector('.hidden.sm\\:inline')?.textContent?.trim()).toBe(
      'Read migration guide',
    );
    expect(link?.classList.contains('a11y-target-min')).toBe(true);
    expect(link?.classList.contains('inline-flex')).toBe(true);
    expect(link?.classList.contains('items-center')).toBe(true);
    expect(link?.classList.contains('shrink-0')).toBe(true);

    const outerRow = aside?.firstElementChild as HTMLElement;
    expect(outerRow.classList.contains('flex-wrap')).toBe(false);
    expect(outerRow.classList.contains('items-center')).toBe(true);
    expect(outerRow.classList.contains('py-2')).toBe(true);
    expect(outerRow.classList.contains('sm:py-2.5')).toBe(true);

    const contentRow = outerRow.firstElementChild as HTMLElement;
    expect(contentRow.classList.contains('flex-nowrap')).toBe(true);
    expect(contentRow.classList.contains('sm:flex-wrap')).toBe(true);
  });

  it('hides the banner and persists dismissal in localStorage when dismissed', () => {
    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const dismissButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss release announcement"]',
    );
    expect(dismissButton).not.toBeNull();

    dismissButton?.click();
    fixture.detectChanges();

    expect(host.querySelector('aside[aria-label="Release announcement"]')).toBeNull();
    expect(window.localStorage.getItem(RELEASE_BANNER_STORAGE_KEY)).toBe('1');
  });

  it('starts hidden when dismissal flag is already stored in localStorage', () => {
    window.localStorage.setItem(RELEASE_BANNER_STORAGE_KEY, '1');

    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('aside[aria-label="Release announcement"]')).toBeNull();
  });

  it('renders Spanish announcement copy and ARIA labels when on /es', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/es');

    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const aside = host.querySelector('aside[aria-label="Aviso de lanzamiento"]');
    const link = host.querySelector<HTMLAnchorElement>('a');
    const dismissButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Cerrar aviso de lanzamiento"]',
    );

    expect(aside).not.toBeNull();
    expect(aside?.getAttribute('lang')).toBe('es');
    expect(aside?.textContent).toContain('Cambios de API ·');
    expect(aside?.textContent).toContain('Cambios de API en');
    expect(aside?.textContent).toContain('y browser-web-apis.');
    expect(link?.querySelector('.sm\\:hidden')?.textContent?.trim()).toBe('Guía de migración');
    expect(link?.querySelector('.hidden.sm\\:inline')?.textContent?.trim()).toBe(
      'Leer guía de migración',
    );
    expect(dismissButton).not.toBeNull();
  });

  it('hides the banner on the migration guide route and restores it when navigating away', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('aside[aria-label="Release announcement"]')).not.toBeNull();

    await router.navigateByUrl(RELEASE_MIGRATION_GUIDE_URL);
    fixture.detectChanges();
    expect(host.querySelector('aside[aria-label="Release announcement"]')).toBeNull();

    await router.navigateByUrl('/docs');
    fixture.detectChanges();
    expect(host.querySelector('aside[aria-label="Release announcement"]')).not.toBeNull();
  });

  it('hides the banner on the migration guide route with query parameters, hash fragments, or trailing slashes', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;

    await router.navigateByUrl(`${RELEASE_MIGRATION_GUIDE_URL}?ref=banner`);
    fixture.detectChanges();
    expect(host.querySelector('aside[aria-label="Release announcement"]')).toBeNull();

    await router.navigateByUrl('/');
    fixture.detectChanges();
    expect(host.querySelector('aside[aria-label="Release announcement"]')).not.toBeNull();

    await router.navigateByUrl(`${RELEASE_MIGRATION_GUIDE_URL}#breaking-changes`);
    fixture.detectChanges();
    expect(host.querySelector('aside[aria-label="Release announcement"]')).toBeNull();

    await router.navigateByUrl('/');
    fixture.detectChanges();
    expect(host.querySelector('aside[aria-label="Release announcement"]')).not.toBeNull();

    await router.navigateByUrl(`${RELEASE_MIGRATION_GUIDE_URL}/?utm_source=web#di`);
    fixture.detectChanges();
    expect(host.querySelector('aside[aria-label="Release announcement"]')).toBeNull();
  });

  it('starts hidden if already on the migration guide route when initialized', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl(RELEASE_MIGRATION_GUIDE_URL);

    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('aside[aria-label="Release announcement"]')).toBeNull();
  });

  it('remains hidden when navigating away after user dismissal', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const dismissButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss release announcement"]',
    );
    dismissButton?.click();
    fixture.detectChanges();
    expect(host.querySelector('aside[aria-label="Release announcement"]')).toBeNull();

    await router.navigateByUrl(RELEASE_MIGRATION_GUIDE_URL);
    fixture.detectChanges();
    expect(host.querySelector('aside[aria-label="Release announcement"]')).toBeNull();

    await router.navigateByUrl('/docs');
    fixture.detectChanges();
    expect(host.querySelector('aside[aria-label="Release announcement"]')).toBeNull();
  });
});
