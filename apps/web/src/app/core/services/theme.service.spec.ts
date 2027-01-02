import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY, ThemeService } from './theme.service';

describe('ThemeService', () => {
  let mediaListeners: ((event: MediaQueryListEvent) => void)[];
  let mediaMatches: boolean;
  let originalMatchMedia: typeof window.matchMedia;
  let colorSchemeMeta: HTMLMetaElement;
  let themeColorMeta: HTMLMetaElement;

  const installMatchMediaMock = (initialDark: boolean) => {
    mediaMatches = initialDark;
    mediaListeners = [];

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        get matches() {
          return query.includes('dark') ? mediaMatches : !mediaMatches;
        },
        media: query,
        onchange: null,
        addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
          if (typeof listener === 'function') {
            mediaListeners.push(listener as (event: MediaQueryListEvent) => void);
          }
        },
        removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
          mediaListeners = mediaListeners.filter((cb) => cb !== listener);
        },
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  };

  beforeEach(() => {
    window.localStorage.removeItem(THEME_STORAGE_KEY);
    delete document.documentElement.dataset['theme'];

    originalMatchMedia = window.matchMedia;

    colorSchemeMeta = document.createElement('meta');
    colorSchemeMeta.setAttribute('name', 'color-scheme');
    colorSchemeMeta.setAttribute('content', 'dark light');
    document.head.appendChild(colorSchemeMeta);

    themeColorMeta = document.createElement('meta');
    themeColorMeta.setAttribute('name', 'theme-color');
    themeColorMeta.setAttribute('content', '#09090b');
    document.head.appendChild(themeColorMeta);
  });

  afterEach(() => {
    window.localStorage.removeItem(THEME_STORAGE_KEY);
    delete document.documentElement.dataset['theme'];
    colorSchemeMeta.remove();
    themeColorMeta.remove();

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
    vi.restoreAllMocks();
  });

  it('defaults to system preference and tracks OS prefers-color-scheme live', () => {
    installMatchMediaMock(false);

    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    TestBed.tick();

    expect(service.preference()).toBe('system');
    expect(service.resolvedTheme()).toBe('light');
    expect(service.daisyTheme()).toBe('angular-helpers-light');
    expect(document.documentElement.dataset['theme']).toBe('angular-helpers-light');
    expect(colorSchemeMeta.getAttribute('content')).toBe('light');
    expect(themeColorMeta.getAttribute('content')).toBe('#f9f9ff');

    // Simulate OS switching to dark mode while System preference is active
    mediaMatches = true;
    for (const listener of mediaListeners) {
      listener({ matches: true } as MediaQueryListEvent);
    }
    TestBed.tick();

    expect(service.resolvedTheme()).toBe('dark');
    expect(service.daisyTheme()).toBe('angular-helpers');
    expect(document.documentElement.dataset['theme']).toBe('angular-helpers');
    expect(colorSchemeMeta.getAttribute('content')).toBe('dark');
    expect(themeColorMeta.getAttribute('content')).toBe('#09090b');
  });

  it('persists explicit light and dark overrides in localStorage and updates DOM', () => {
    installMatchMediaMock(true);

    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    TestBed.tick();

    expect(service.resolvedTheme()).toBe('dark');

    service.setPreference('light');
    TestBed.tick();

    expect(service.preference()).toBe('light');
    expect(service.resolvedTheme()).toBe('light');
    expect(service.daisyTheme()).toBe('angular-helpers-light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.dataset['theme']).toBe('angular-helpers-light');
    expect(colorSchemeMeta.getAttribute('content')).toBe('light');
    expect(themeColorMeta.getAttribute('content')).toBe('#f9f9ff');

    service.setPreference('dark');
    TestBed.tick();

    expect(service.preference()).toBe('dark');
    expect(service.resolvedTheme()).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.dataset['theme']).toBe('angular-helpers');
    expect(colorSchemeMeta.getAttribute('content')).toBe('dark');
    expect(themeColorMeta.getAttribute('content')).toBe('#09090b');
  });

  it('hydrates stored preference from localStorage after initial render without clobbering pre-paint theme', () => {
    installMatchMediaMock(true);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    document.documentElement.dataset['theme'] = 'angular-helpers-light';

    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);

    // Before afterNextRender, signal state matches SSR defaults while pre-paint theme stays intact
    expect(service.preference()).toBe('system');
    expect(service.resolvedTheme()).toBe('dark');
    expect(document.documentElement.dataset['theme']).toBe('angular-helpers-light');

    TestBed.tick();

    expect(service.preference()).toBe('light');
    expect(service.resolvedTheme()).toBe('light');
    expect(document.documentElement.dataset['theme']).toBe('angular-helpers-light');
  });

  it('falls back to system when localStorage contains an invalid value', () => {
    installMatchMediaMock(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'neon-purple');

    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    TestBed.tick();

    expect(service.preference()).toBe('system');
    expect(service.resolvedTheme()).toBe('light');
  });

  it('is SSR-safe when PLATFORM_ID is server', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const service = TestBed.inject(ThemeService);
    TestBed.tick();

    expect(service.preference()).toBe('system');
    expect(service.resolvedTheme()).toBe('dark');
    expect(service.daisyTheme()).toBe('angular-helpers');
    expect(document.documentElement.dataset['theme']).toBeUndefined();

    service.setPreference('light');
    TestBed.tick();

    expect(service.preference()).toBe('light');
    expect(service.resolvedTheme()).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });
});
