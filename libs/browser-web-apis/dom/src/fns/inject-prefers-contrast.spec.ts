import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
} from '@angular/core';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

import { injectPrefersContrast, type PrefersContrastValue } from './inject-prefers-contrast';

describe('injectPrefersContrast', () => {
  let listenersByQuery: Map<string, ((event: MediaQueryListEvent) => void)[]>;
  let matchesByQuery: Record<string, boolean>;

  beforeEach(() => {
    listenersByQuery = new Map();
    matchesByQuery = {
      '(prefers-contrast: more)': false,
      '(prefers-contrast: less)': false,
      '(prefers-contrast: custom)': false,
    };

    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: matchesByQuery[query] ?? false,
        media: query,
        onchange: null,
        addEventListener: vi
          .fn()
          .mockImplementation((_event: string, listener: (e: MediaQueryListEvent) => void) => {
            const list = listenersByQuery.get(query) ?? [];
            list.push(listener);
            listenersByQuery.set(query, list);
          }),
        removeEventListener: vi
          .fn()
          .mockImplementation((_event: string, listener: (e: MediaQueryListEvent) => void) => {
            const list = listenersByQuery.get(query) ?? [];
            listenersByQuery.set(
              query,
              list.filter((l) => l !== listener),
            );
          }),
        dispatchEvent: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function emitChange(query: string, matches: boolean): void {
    matchesByQuery[query] = matches;
    for (const listener of listenersByQuery.get(query) ?? []) {
      listener({ matches, media: query } as MediaQueryListEvent);
    }
  }

  it('should throw an error when called outside an injection context', () => {
    expect(() => injectPrefersContrast()).toThrow(/injectPrefersContrast/);
  });

  it('should return configurable SSR default values on server platform', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const defaultSig = injectPrefersContrast();
      const moreSig = injectPrefersContrast({ defaultValue: 'more' });
      const lessSig = injectPrefersContrast({ defaultValue: 'less' });
      const customSig = injectPrefersContrast({ defaultValue: 'custom' });

      expect(defaultSig()).toBe('no-preference');
      expect(moreSig()).toBe('more');
      expect(lessSig()).toBe('less');
      expect(customSig()).toBe('custom');
    });
  });

  it('should track prefers-contrast media queries and update reactively', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const contrast = injectPrefersContrast();
      const initial: PrefersContrastValue = contrast();
      expect(initial).toBe('no-preference');

      emitChange('(prefers-contrast: more)', true);
      expect(contrast()).toBe('more');

      emitChange('(prefers-contrast: more)', false);
      emitChange('(prefers-contrast: less)', true);
      expect(contrast()).toBe('less');

      emitChange('(prefers-contrast: less)', false);
      emitChange('(prefers-contrast: custom)', true);
      expect(contrast()).toBe('custom');

      emitChange('(prefers-contrast: custom)', false);
      expect(contrast()).toBe('no-preference');
    });
  });

  it('should support custom injector and remove media query listeners on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const contrast = injectPrefersContrast({ injector: childInjector as Injector });
    expect(contrast()).toBe('no-preference');
    expect(listenersByQuery.get('(prefers-contrast: more)')?.length).toBe(1);
    expect(listenersByQuery.get('(prefers-contrast: less)')?.length).toBe(1);
    expect(listenersByQuery.get('(prefers-contrast: custom)')?.length).toBe(1);

    childInjector.destroy();
    expect(listenersByQuery.get('(prefers-contrast: more)')?.length).toBe(0);
    expect(listenersByQuery.get('(prefers-contrast: less)')?.length).toBe(0);
    expect(listenersByQuery.get('(prefers-contrast: custom)')?.length).toBe(0);
  });
});
