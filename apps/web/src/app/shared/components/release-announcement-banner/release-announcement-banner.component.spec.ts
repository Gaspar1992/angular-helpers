import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RELEASE_BANNER_STORAGE_KEY,
  RELEASE_MIGRATION_GUIDE_URL,
  ReleaseAnnouncementBannerComponent,
} from './release-announcement-banner.component';

@Component({ template: '' })
class DummyRouteComponent {}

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
        ]),
      ],
    });
  });

  afterEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  it('renders announcement copy and links to the 22.4-22.12 migration guide', () => {
    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const aside = host.querySelector('aside[aria-label="Release announcement"]');
    const link = host.querySelector<HTMLAnchorElement>('a');

    expect(aside).not.toBeNull();
    expect(aside?.textContent).toContain('v22.4–22.12');
    expect(aside?.textContent).toContain('Breaking API cleanups landed in');
    expect(link?.getAttribute('href')).toBe(RELEASE_MIGRATION_GUIDE_URL);
    expect(link?.textContent?.trim()).toBe('Read migration guide');
    expect(link?.classList.contains('a11y-target-min')).toBe(true);
    expect(link?.classList.contains('inline-flex')).toBe(true);
    expect(link?.classList.contains('items-center')).toBe(true);

    const outerRow = aside?.firstElementChild as HTMLElement;
    expect(outerRow.classList.contains('flex-wrap')).toBe(false);
    expect(outerRow.classList.contains('items-start')).toBe(true);
    expect(outerRow.classList.contains('sm:items-center')).toBe(true);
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
    expect(aside?.textContent).toContain('Cambios de API en');
    expect(aside?.textContent).toContain('y browser-web-apis.');
    expect(link?.textContent?.trim()).toBe('Leer guía de migración');
    expect(dismissButton).not.toBeNull();
  });
});
