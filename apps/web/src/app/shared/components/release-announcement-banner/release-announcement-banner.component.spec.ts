import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RELEASE_BANNER_STORAGE_KEY,
  RELEASE_MIGRATION_GUIDE_URL,
  ReleaseAnnouncementBannerComponent,
} from './release-announcement-banner.component';

describe('ReleaseAnnouncementBannerComponent', () => {
  beforeEach(() => {
    window.localStorage.clear();
    TestBed.configureTestingModule({
      imports: [ReleaseAnnouncementBannerComponent],
      providers: [provideRouter([])],
    });
  });

  afterEach(() => {
    window.localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('renders scoped migration announcement copy with current release version and links to the migration guide', () => {
    const fixture = TestBed.createComponent(ReleaseAnnouncementBannerComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const aside = host.querySelector('aside[aria-label="Release announcement"]');
    const badge = aside?.querySelector('span');
    const link = host.querySelector<HTMLAnchorElement>('a');

    expect(aside).not.toBeNull();
    expect(badge?.textContent?.trim()).toBe('Migration');
    expect(aside?.textContent).toContain('Upgrading to v22.13 from v22.4–v22.12?');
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
});
