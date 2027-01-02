import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Component, DOCUMENT, PLATFORM_ID, signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { App } from './app';
import {
  RELEASE_BANNER_STORAGE_KEY,
  SPANISH_BANNER_STORAGE_KEY,
} from './core/services/global-banner-coordinator.service';
import { SearchService } from './core/services/search.service';
import { PAGE_RELOAD_FN } from './shared/utils/page-reload';

@Component({ template: '' })
class DummyRouteComponent {}

describe('App', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.style.removeProperty('--app-header-offset');
    window.localStorage.removeItem(RELEASE_BANNER_STORAGE_KEY);
    window.localStorage.removeItem(SPANISH_BANNER_STORAGE_KEY);
    window.sessionStorage.clear();
  });

  it('imports LiveAnnouncerService from /a11y and injectKeyStroke from @angular-helpers/browser-web-apis', () => {
    const appSource = readFileSync(resolve(process.cwd(), 'apps/web/src/app/app.ts'), 'utf-8');

    expect(appSource).toMatch(
      /LiveAnnouncerService[\s\S]*from\s+['"]@angular-helpers\/browser-web-apis\/a11y['"]/,
    );
    expect(appSource).toMatch(
      /injectKeyStroke[\s\S]*from\s+['"]@angular-helpers\/browser-web-apis['"]/,
    );
  });

  it('creates the root flex shell and toggles search on Cmd/Ctrl+K', () => {
    const toggle = vi.fn();

    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen: () => false,
            toggle,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const shell = fixture.nativeElement.querySelector('[data-app-shell]') as HTMLElement;
    expect(shell.className).toContain('min-h-dvh');
    expect(shell.className).toContain('flex');
    expect(shell.className).toContain('flex-col');
    expect(shell.className).not.toMatch(/(^|\s)overflow-hidden(\s|$)/);

    const skipLink = shell.querySelector('a[href="#main-content"]') as HTMLAnchorElement;
    expect(skipLink).not.toBeNull();
    expect(skipLink.getAttribute('lang')).toBe('en');

    const nav = shell.querySelector('app-nav') as HTMLElement;
    expect(nav.className).toContain('sticky');
    expect(nav.className).toContain('top-0');
    const bannerSlot = nav.nextElementSibling as HTMLElement | null;
    expect(bannerSlot?.getAttribute('data-testid')).toBe('global-banner-slot');
    expect(bannerSlot?.querySelector('app-release-announcement-banner')).not.toBeNull();
    expect(shell.querySelectorAll('aside')).toHaveLength(1);

    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(toggle).toHaveBeenCalledTimes(1);

    // Repeat events are deduplicated
    const repeatEvent = new KeyboardEvent('keydown', {
      key: 'k',
      ctrlKey: true,
      repeat: true,
      cancelable: true,
    });
    window.dispatchEvent(repeatEvent);
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('renders only one banner at a time on utm_content=es routes, prioritizing release banner and falling back to Spanish banner on dismissal', async () => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
          { path: 'docs/:pkg', component: DummyRouteComponent },
        ]),
        {
          provide: SearchService,
          useValue: {
            isOpen: () => false,
            toggle: vi.fn(),
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(App);

    await router.navigateByUrl('/docs/getting-started?utm_content=es');
    fixture.detectChanges();

    const shell = fixture.nativeElement.querySelector('[data-app-shell]') as HTMLElement;
    expect(shell.querySelectorAll('aside')).toHaveLength(1);
    expect(shell.querySelector('app-release-announcement-banner')).not.toBeNull();
    expect(shell.querySelector('[data-testid="spanish-orientation-banner"]')).toBeNull();

    // Navigating to /es?utm_content=es localizes skip link and release banner to Spanish
    await router.navigateByUrl('/es?utm_content=es');
    fixture.detectChanges();
    expect(shell.querySelector('a[href="#main-content"]')?.getAttribute('lang')).toBe('es');
    expect(shell.querySelectorAll('aside')).toHaveLength(1);
    expect(shell.querySelector('[data-testid="spanish-orientation-banner"]')).toBeNull();
    expect(shell.querySelector('aside[aria-label="Aviso de lanzamiento"]')).not.toBeNull();

    // Returning to /?utm_content=es shows Release banner first, and dismissing it promotes Spanish banner
    await router.navigateByUrl('/?utm_content=es');
    fixture.detectChanges();
    expect(shell.querySelector('a[href="#main-content"]')?.getAttribute('lang')).toBe('en');
    expect(shell.querySelector('aside[aria-label="Release announcement"]')).not.toBeNull();

    const dismissReleaseBtn = shell.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss release announcement"]',
    );
    dismissReleaseBtn?.click();
    fixture.detectChanges();

    expect(window.localStorage.getItem(RELEASE_BANNER_STORAGE_KEY)).toBe('1');
    expect(shell.querySelectorAll('aside')).toHaveLength(1);
    expect(shell.querySelector('app-release-announcement-banner')).toBeNull();
    expect(shell.querySelector('[data-testid="spanish-orientation-banner"]')).not.toBeNull();

    // Dismissing the Spanish banner leaves no banners rendered
    const dismissSpanishBtn = shell.querySelector<HTMLButtonElement>(
      'button[aria-label="Cerrar aviso en español"]',
    );
    dismissSpanishBtn?.click();
    fixture.detectChanges();

    expect(window.localStorage.getItem(SPANISH_BANNER_STORAGE_KEY)).toBe('1');
    expect(shell.querySelectorAll('aside')).toHaveLength(0);
    expect(shell.querySelector('[data-testid="spanish-orientation-banner"]')).toBeNull();
  });

  it('measures nav and single banner slot height with ResizeObserver and updates --app-header-offset on dismissal and destroy', async () => {
    let resizeCallback: ResizeObserverCallback | undefined;
    const observe = vi.fn();
    const disconnect = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe = observe;
      unobserve = vi.fn();
      disconnect = disconnect;
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen: () => false,
            toggle: vi.fn(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(App);
    const navEl = fixture.nativeElement.querySelector('app-nav') as HTMLElement;
    const bannerSlotEl = fixture.nativeElement.querySelector(
      '[data-testid="global-banner-slot"]',
    ) as HTMLElement;

    let bannerHeight = 44.4;
    vi.spyOn(navEl, 'getBoundingClientRect').mockImplementation(() => ({ height: 56 }) as DOMRect);
    vi.spyOn(bannerSlotEl, 'getBoundingClientRect').mockImplementation(
      () => ({ height: bannerHeight }) as DOMRect,
    );

    fixture.detectChanges();
    await fixture.whenStable();

    const doc = TestBed.inject(DOCUMENT);
    // Math.ceil(56 + 44.4) = 101px prevents sub-pixel overflow
    expect(doc.documentElement.style.getPropertyValue('--app-header-offset')).toBe('101px');
    expect(observe).toHaveBeenCalledWith(navEl);
    expect(observe).toHaveBeenCalledWith(bannerSlotEl);
    expect(observe).toHaveBeenCalledTimes(2);

    // Simulate dismissing the active banner
    bannerHeight = 0;
    resizeCallback?.([], {} as ResizeObserver);
    expect(doc.documentElement.style.getPropertyValue('--app-header-offset')).toBe('56px');

    // Cleanup on destroy disconnects observer and clears inline override
    fixture.destroy();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(doc.documentElement.style.getPropertyValue('--app-header-offset')).toBe('');
  });

  it('skips ResizeObserver setup on server platforms', () => {
    const observerCtor = vi.fn();
    vi.stubGlobal('ResizeObserver', observerCtor);

    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        { provide: PLATFORM_ID, useValue: 'server' },
        {
          provide: SearchService,
          useValue: {
            isOpen: () => false,
            toggle: vi.fn(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    expect(observerCtor).not.toHaveBeenCalled();
    expect(document.documentElement.style.getPropertyValue('--app-header-offset')).toBe('');
  });

  it('renders @loading and @error fallbacks for search modal with Retry remount, Reload Page, Close, and Escape', async () => {
    const isOpen = signal(true);
    const close = vi.fn(() => isOpen.set(false));
    const reloadSpy = vi.fn();

    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Manual,
      imports: [App],
      providers: [
        provideRouter([]),
        { provide: PAGE_RELOAD_FN, useValue: reloadSpy },
        {
          provide: SearchService,
          useValue: {
            isOpen: isOpen.asReadonly(),
            toggle: vi.fn(),
            close,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const [initialDefer] = await fixture.getDeferBlocks();
    expect(initialDefer).toBeTruthy();

    await initialDefer.render(DeferBlockState.Loading);
    const loadingEl = host.querySelector('[data-testid="search-modal-loading"]');
    expect(loadingEl?.getAttribute('role')).toBe('status');
    expect(loadingEl?.getAttribute('aria-live')).toBe('polite');

    await initialDefer.render(DeferBlockState.Error);
    const errorDialog = host.querySelector('[data-testid="search-modal-error-dialog"]');
    expect(errorDialog?.getAttribute('role')).toBe('dialog');
    expect(errorDialog?.querySelector('[role="alert"]')).toBeTruthy();

    // Reload Page triggers document reload
    const reloadBtn = host.querySelector<HTMLButtonElement>('[data-testid="search-error-reload"]')!;
    reloadBtn.click();
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    // Retry remounts the @defer block
    const retryBtn = host.querySelector<HTMLButtonElement>('[data-testid="search-error-retry"]')!;
    retryBtn.click();
    fixture.detectChanges();

    const [remountedDefer] = await fixture.getDeferBlocks();
    expect(remountedDefer).toBeTruthy();
    await remountedDefer.render(DeferBlockState.Error);
    expect(host.querySelector('[data-testid="search-modal-error-dialog"]')).toBeTruthy();

    // Escape closes the search modal and resets isOpen() to false
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(close).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(false);
    expect(host.querySelector('[data-testid="search-modal-error-dialog"]')).toBeNull();

    // Re-open and verify Close button also closes search
    isOpen.set(true);
    fixture.detectChanges();
    const [reopenedDefer] = await fixture.getDeferBlocks();
    await reopenedDefer.render(DeferBlockState.Error);
    const closeBtn = host.querySelector<HTMLButtonElement>('[data-testid="search-error-close"]')!;
    closeBtn.click();
    fixture.detectChanges();
    expect(close).toHaveBeenCalledTimes(2);
    expect(isOpen()).toBe(false);

    fixture.destroy();
  });
});
