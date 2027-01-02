import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
} from '@angular/core';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

import { injectForcedColors } from './inject-forced-colors';

describe('injectForcedColors', () => {
  let listeners: ((event: MediaQueryListEvent) => void)[] = [];
  let matchesValue = false;

  beforeEach(() => {
    listeners = [];
    matchesValue = false;

    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query === '(forced-colors: active)' ? matchesValue : false,
        media: query,
        onchange: null,
        addEventListener: vi
          .fn()
          .mockImplementation((_event: string, listener: (e: MediaQueryListEvent) => void) => {
            listeners.push(listener);
          }),
        removeEventListener: vi
          .fn()
          .mockImplementation((_event: string, listener: (e: MediaQueryListEvent) => void) => {
            listeners = listeners.filter((l) => l !== listener);
          }),
        dispatchEvent: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should throw an error when called outside an injection context', () => {
    expect(() => injectForcedColors()).toThrow(/injectForcedColors/);
  });

  it('should return default value on server platform', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const forcedDefault = injectForcedColors();
      const forcedCustom = injectForcedColors({ defaultValue: true });
      expect(forcedDefault()).toBe(false);
      expect(forcedCustom()).toBe(true);
    });
  });

  it('should track forced-colors: active and update reactively', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      matchesValue = false;
      const isForced = injectForcedColors();
      expect(isForced()).toBe(false);

      matchesValue = true;
      listeners.forEach((l) => l({ matches: true } as MediaQueryListEvent));
      expect(isForced()).toBe(true);

      matchesValue = false;
      listeners.forEach((l) => l({ matches: false } as MediaQueryListEvent));
      expect(isForced()).toBe(false);
    });
  });

  it('should support custom injector and remove listeners on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const isForced = injectForcedColors({ injector: childInjector as Injector });
    expect(isForced()).toBe(false);
    expect(listeners.length).toBe(1);

    childInjector.destroy();
    expect(listeners.length).toBe(0);
  });
});
