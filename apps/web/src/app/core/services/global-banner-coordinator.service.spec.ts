import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GLOBAL_BANNER_PRIORITY,
  GlobalBannerCoordinatorService,
  RELEASE_BANNER_STORAGE_KEY,
  SPANISH_BANNER_STORAGE_KEY,
} from './global-banner-coordinator.service';
import { LocaleService, SPANISH_ORIGIN_STORAGE_KEY } from './locale.service';

@Component({ template: '' })
class DummyRouteComponent {}

describe('GlobalBannerCoordinatorService', () => {
  beforeEach(() => {
    window.localStorage.removeItem(SPANISH_BANNER_STORAGE_KEY);
    window.localStorage.removeItem(RELEASE_BANNER_STORAGE_KEY);
    window.sessionStorage.removeItem(SPANISH_ORIGIN_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
          { path: 'docs/:pkg', component: DummyRouteComponent },
          { path: 'demo/:pkg', component: DummyRouteComponent },
          { path: 'blog', component: DummyRouteComponent },
        ]),
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.removeItem(SPANISH_BANNER_STORAGE_KEY);
    window.localStorage.removeItem(RELEASE_BANNER_STORAGE_KEY);
    window.sessionStorage.removeItem(SPANISH_ORIGIN_STORAGE_KEY);
    TestBed.resetTestingModule();
  });

  it('defines explicit priority with release-announcement ahead of spanish-orientation', () => {
    expect(GLOBAL_BANNER_PRIORITY).toEqual(['release-announcement', 'spanish-orientation']);
  });

  it('selects release-announcement by default when utm_content=es is absent', async () => {
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/docs/getting-started');
    expect(coordinator.activeBanner()).toBe('release-announcement');
  });

  it('prioritizes release-announcement over spanish-orientation on English routes with utm_content=es or Spanish origin', async () => {
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/es');
    expect(coordinator.activeBanner()).toBe('release-announcement');

    for (const url of ['/', '/docs/getting-started', '/demo/ai', '/blog']) {
      await router.navigateByUrl(url);
      expect(coordinator.spanishOrientationEligible()).toBe(true);
      expect(coordinator.activeBanner()).toBe('release-announcement');
    }

    await router.navigateByUrl('/docs/getting-started?utm_content=es');
    expect(coordinator.spanishOrientationEligible()).toBe(true);
    expect(coordinator.activeBanner()).toBe('release-announcement');
  });

  it('persists dismissal in localStorage and promotes spanish-orientation when eligible', async () => {
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/?utm_content=es');
    expect(coordinator.activeBanner()).toBe('release-announcement');

    coordinator.dismiss('release-announcement');
    expect(window.localStorage.getItem(RELEASE_BANNER_STORAGE_KEY)).toBe('1');
    expect(coordinator.activeBanner()).toBe('spanish-orientation');

    coordinator.dismiss('spanish-orientation');
    expect(window.localStorage.getItem(SPANISH_BANNER_STORAGE_KEY)).toBe('1');
    expect(coordinator.activeBanner()).toBeNull();
  });

  it('does not promote spanish-orientation after release dismissal if Spanish origin was cleared', async () => {
    const router = TestBed.inject(Router);
    const locale = TestBed.inject(LocaleService);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/es');
    locale.clearSpanishOrigin();
    await router.navigateByUrl('/docs/getting-started');

    expect(coordinator.activeBanner()).toBe('release-announcement');
    coordinator.dismiss('release-announcement');
    expect(coordinator.spanishOrientationEligible()).toBe(false);
    expect(coordinator.activeBanner()).toBeNull();
  });

  it('returns null after dismissing spanish-orientation if release-announcement was already dismissed', async () => {
    window.localStorage.setItem(RELEASE_BANNER_STORAGE_KEY, '1');
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/docs/getting-started?utm_content=es');
    // Before afterNextRender, initial state matches SSR defaults
    expect(coordinator.activeBanner()).toBe('release-announcement');

    TestBed.tick();
    expect(coordinator.activeBanner()).toBe('spanish-orientation');

    coordinator.dismiss('spanish-orientation');
    expect(coordinator.activeBanner()).toBeNull();
  });

  it('hides spanish-orientation on /es?utm_content=es and restores it on English routes when release-announcement is dismissed', async () => {
    window.localStorage.setItem(RELEASE_BANNER_STORAGE_KEY, '1');
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/docs/getting-started?utm_content=es');
    TestBed.tick();
    expect(coordinator.activeBanner()).toBe('spanish-orientation');

    await router.navigateByUrl('/es?utm_content=es');
    expect(coordinator.spanishOrientationEligible()).toBe(false);
    expect(coordinator.activeBanner()).toBeNull();

    await router.navigateByUrl('/docs/getting-started?utm_content=es');
    expect(coordinator.activeBanner()).toBe('spanish-orientation');
  });

  it('stays SSR-safe on server platforms without reading window.localStorage or window.location', () => {
    TestBed.resetTestingModule();

    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: PLATFORM_ID, useValue: 'server' }],
    });

    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);
    TestBed.tick();

    expect(coordinator.spanishOrientationEligible()).toBe(false);
    expect(coordinator.activeBanner()).toBe('release-announcement');
    expect(getItemSpy).not.toHaveBeenCalled();

    coordinator.dismiss('release-announcement');
    expect(coordinator.activeBanner()).toBeNull();
    expect(setItemSpy).not.toHaveBeenCalled();
  });
});
