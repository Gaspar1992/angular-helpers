import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GENERATED_METADATA } from '../../../core/config/packages.generated';
import { GlobalBannerCoordinatorService } from '../../../core/services/global-banner-coordinator.service';
import { SpanishOrientationBannerComponent } from '../spanish-orientation-banner/spanish-orientation-banner.component';
import {
  RELEASE_BANNER_STORAGE_KEY,
  RELEASE_MIGRATION_GUIDE_URL,
  ReleaseAnnouncementBannerComponent,
} from './release-announcement-banner.component';

@Component({ template: '' })
class DummyRouteComponent {}

@Component({
  imports: [ReleaseAnnouncementBannerComponent, SpanishOrientationBannerComponent],
  template: `
    <div data-testid="global-banner-slot">
      @switch (bannerCoordinator.activeBanner()) {
        @case ('spanish-orientation') {
          <app-spanish-orientation-banner />
        }
        @case ('release-announcement') {
          <app-release-announcement-banner />
        }
      }
    </div>
    <main id="main-content">Main content</main>
  `,
})
class BannerSlotHostComponent {
  protected readonly bannerCoordinator = inject(GlobalBannerCoordinatorService);
}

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
          { path: 'docs', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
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

  it('renders scoped migration announcement copy with current release version and links to the migration guide', () => {
    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const aside = host.querySelector('aside[aria-label="Release announcement"]');
    const badge = aside?.querySelector('span');
    const link = host.querySelector<HTMLAnchorElement>('a');

    const versionMatch = /^(\d+)\.(\d+)\.0$/.exec(GENERATED_METADATA.version.trim());
    const expectedReleaseTag = versionMatch
      ? `v${versionMatch[1]}.${versionMatch[2]}`
      : `v${GENERATED_METADATA.version.trim()}`;

    expect(aside).not.toBeNull();
    expect(aside?.getAttribute('lang')).toBe('en');
    expect(badge?.textContent?.trim()).toBe('Migration');
    expect(aside?.textContent).toContain(expectedReleaseTag);
    expect(aside?.textContent).toContain('Breaking API cleanups landed in');
    expect(aside?.textContent).toContain('security');
    expect(aside?.textContent).toContain('storage');
    expect(aside?.textContent).toContain('browser-web-apis');

    expect(link?.getAttribute('href')).toBe(RELEASE_MIGRATION_GUIDE_URL);
    expect(link?.textContent?.trim()).toBe('Read migration guide');
    expect(link?.classList.contains('a11y-target-min')).toBe(true);
    expect(link?.classList.contains('inline-flex')).toBe(true);
    expect(link?.classList.contains('items-center')).toBe(true);
    expect(link?.classList.contains('shrink-0')).toBe(true);

    const paragraphs = aside?.querySelectorAll('p') ?? [];
    expect(paragraphs.length).toBe(1);
    const announcementParagraph = paragraphs[0];
    expect(announcementParagraph.classList.contains('truncate')).toBe(false);
    expect(announcementParagraph.classList.contains('hidden')).toBe(false);
    expect(announcementParagraph.classList.contains('sm:hidden')).toBe(false);
    expect(announcementParagraph.textContent).toContain(expectedReleaseTag);
    expect(announcementParagraph.textContent).toContain('Breaking API cleanups landed in');
    expect(announcementParagraph.textContent).toContain('security');
    expect(announcementParagraph.textContent).toContain('storage');
    expect(announcementParagraph.textContent).toContain('browser-web-apis');

    const outerRow = aside?.firstElementChild as HTMLElement;
    expect(outerRow.classList.contains('flex-wrap')).toBe(false);
    expect(outerRow.classList.contains('items-start')).toBe(true);
    expect(outerRow.classList.contains('sm:items-center')).toBe(true);
    expect(outerRow.classList.contains('items-center')).toBe(false);
    expect(outerRow.classList.contains('py-2')).toBe(true);
    expect(outerRow.classList.contains('sm:py-2.5')).toBe(true);

    const contentRow = outerRow.firstElementChild as HTMLElement;
    expect(contentRow.classList.contains('flex-wrap')).toBe(true);
    expect(contentRow.classList.contains('flex-nowrap')).toBe(false);
    expect(contentRow.classList.contains('gap-x-2')).toBe(true);
    expect(contentRow.classList.contains('gap-y-1')).toBe(true);
    expect(contentRow.classList.contains('sm:gap-3')).toBe(true);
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

  it('renders Spanish announcement copy and ARIA labels when on /es', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/es');

    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const aside = host.querySelector('aside[aria-label="Aviso de lanzamiento"]');
    const badge = aside?.querySelector('span');
    const link = host.querySelector<HTMLAnchorElement>('a');
    const dismissButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Cerrar aviso de lanzamiento"]',
    );

    const paragraphs = aside?.querySelectorAll('p') ?? [];
    expect(paragraphs.length).toBe(1);
    const announcementParagraph = paragraphs[0];
    expect(announcementParagraph.classList.contains('truncate')).toBe(false);
    expect(announcementParagraph.classList.contains('hidden')).toBe(false);
    expect(announcementParagraph.classList.contains('sm:hidden')).toBe(false);

    expect(aside).not.toBeNull();
    expect(aside?.getAttribute('lang')).toBe('es');
    expect(badge?.textContent?.trim()).toBe('Migración');
    expect(announcementParagraph.textContent).toContain('Cambios de API en');
    expect(announcementParagraph.textContent).toContain('security');
    expect(announcementParagraph.textContent).toContain('storage');
    expect(announcementParagraph.textContent).toContain('y browser-web-apis.');
    expect(link?.textContent?.trim()).toBe('Leer guía de migración');
    expect(dismissButton).not.toBeNull();
  });

  it('hands keyboard focus to SpanishOrientationBannerComponent when eligible after dismissal', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/docs?utm_content=es');

    const fixture = TestBed.createComponent(BannerSlotHostComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const dismissButton = host.querySelector<HTMLButtonElement>(
        'button[aria-label="Dismiss release announcement"]',
      )!;
      expect(dismissButton).not.toBeNull();

      dismissButton.focus();
      expect(document.activeElement).toBe(dismissButton);

      dismissButton.click();
      fixture.detectChanges();

      const spanishBanner = host.querySelector('[data-testid="spanish-orientation-banner"]');
      expect(spanishBanner).not.toBeNull();
      expect(spanishBanner?.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(document.body);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('hands keyboard focus to #main-content when dismissed and no other banner remains', () => {
    const fixture = TestBed.createComponent(BannerSlotHostComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const dismissButton = host.querySelector<HTMLButtonElement>(
        'button[aria-label="Dismiss release announcement"]',
      )!;
      const main = host.querySelector<HTMLElement>('#main-content')!;

      dismissButton.focus();
      dismissButton.click();
      fixture.detectChanges();

      expect(main.getAttribute('tabindex')).toBe('-1');
      expect(document.activeElement).toBe(main);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });
});
