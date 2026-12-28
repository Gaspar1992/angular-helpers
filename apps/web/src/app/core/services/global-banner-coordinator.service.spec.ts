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

@Component({ template: '' })
class DummyRouteComponent {}

describe('GlobalBannerCoordinatorService', () => {
  beforeEach(() => {
    window.localStorage.removeItem(SPANISH_BANNER_STORAGE_KEY);
    window.localStorage.removeItem(RELEASE_BANNER_STORAGE_KEY);
    window.sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
          { path: 'docs/:pkg', component: DummyRouteComponent },
        ]),
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.removeItem(SPANISH_BANNER_STORAGE_KEY);
    window.localStorage.removeItem(RELEASE_BANNER_STORAGE_KEY);
    window.sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  it('defines explicit priority with spanish-orientation ahead of release-announcement', () => {
    expect(GLOBAL_BANNER_PRIORITY).toEqual(['spanish-orientation', 'release-announcement']);
  });

  it('selects release-announcement by default when utm_content=es is absent', async () => {
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/docs/getting-started');
    expect(coordinator.activeBanner()).toBe('release-announcement');
  });

  it('prioritizes spanish-orientation over release-announcement on non-/es routes with utm_content=es', async () => {
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/?utm_content=es');
    expect(coordinator.activeBanner()).toBe('spanish-orientation');

    await router.navigateByUrl('/docs/getting-started?utm_content=es');
    expect(coordinator.activeBanner()).toBe('spanish-orientation');
  });

  it('persists dismissal in localStorage and promotes the next eligible banner', async () => {
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/?utm_content=es');
    expect(coordinator.activeBanner()).toBe('spanish-orientation');

    coordinator.dismiss('spanish-orientation');
    expect(window.localStorage.getItem(SPANISH_BANNER_STORAGE_KEY)).toBe('1');
    expect(coordinator.activeBanner()).toBe('release-announcement');

    coordinator.dismiss('release-announcement');
    expect(window.localStorage.getItem(RELEASE_BANNER_STORAGE_KEY)).toBe('1');
    expect(coordinator.activeBanner()).toBeNull();
  });

  it('returns null after dismissing spanish-orientation if release-announcement was already dismissed', async () => {
    window.localStorage.setItem(RELEASE_BANNER_STORAGE_KEY, '1');
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/docs/getting-started?utm_content=es');
    expect(coordinator.activeBanner()).toBe('spanish-orientation');

    coordinator.dismiss('spanish-orientation');
    expect(coordinator.activeBanner()).toBeNull();
  });

  it('promotes release-announcement when navigating to /es?utm_content=es and restores spanish-orientation when returning', async () => {
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/docs/getting-started?utm_content=es');
    expect(coordinator.activeBanner()).toBe('spanish-orientation');

    await router.navigateByUrl('/es?utm_content=es');
    expect(coordinator.spanishOrientationEligible()).toBe(false);
    expect(coordinator.activeBanner()).toBe('release-announcement');

    await router.navigateByUrl('/docs/getting-started?utm_content=es');
    expect(coordinator.activeBanner()).toBe('spanish-orientation');
  });

  it('activates spanish-orientation on clean English routes after visiting /es', async () => {
    const router = TestBed.inject(Router);
    const coordinator = TestBed.inject(GlobalBannerCoordinatorService);

    await router.navigateByUrl('/es');
    expect(coordinator.spanishOrientationEligible()).toBe(false);
    expect(coordinator.activeBanner()).toBe('release-announcement');

    await router.navigateByUrl('/docs/getting-started');
    expect(coordinator.spanishOrientationEligible()).toBe(true);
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

    expect(coordinator.spanishOrientationEligible()).toBe(false);
    expect(coordinator.activeBanner()).toBe('release-announcement');
    expect(getItemSpy).not.toHaveBeenCalled();

    coordinator.dismiss('release-announcement');
    expect(coordinator.activeBanner()).toBeNull();
    expect(setItemSpy).not.toHaveBeenCalled();
  });
});
