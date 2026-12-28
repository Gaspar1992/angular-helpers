import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DOCUMENT, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { App } from './app';
import { SearchService } from './core/services/search.service';

describe('App', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.style.removeProperty('--app-header-offset');
    window.localStorage.removeItem('ah-release-banner-22-12-dismissed');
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
    expect(nav?.nextElementSibling?.tagName.toLowerCase()).toBe('app-release-announcement-banner');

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

  it('measures nav and release banner height with ResizeObserver and updates --app-header-offset on dismissal and destroy', async () => {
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
    const bannerEl = fixture.nativeElement.querySelector(
      'app-release-announcement-banner',
    ) as HTMLElement;

    let bannerHeight = 44.4;
    vi.spyOn(navEl, 'getBoundingClientRect').mockImplementation(() => ({ height: 56 }) as DOMRect);
    vi.spyOn(bannerEl, 'getBoundingClientRect').mockImplementation(
      () => ({ height: bannerHeight }) as DOMRect,
    );

    fixture.detectChanges();
    await fixture.whenStable();

    const doc = TestBed.inject(DOCUMENT);
    // Math.ceil(56 + 44.4) = 101px prevents sub-pixel overflow
    expect(doc.documentElement.style.getPropertyValue('--app-header-offset')).toBe('101px');
    expect(observe).toHaveBeenCalledWith(navEl);
    expect(observe).toHaveBeenCalledWith(bannerEl);

    // Simulate dismissing the release announcement banner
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
});
