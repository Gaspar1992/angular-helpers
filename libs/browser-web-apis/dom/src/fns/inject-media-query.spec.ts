import { TestBed } from '@angular/core/testing';
import {
  PLATFORM_ID,
  EnvironmentInjector,
  createEnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { injectMediaQuery } from './inject-media-query';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

describe('injectMediaQuery', () => {
  let listeners: Function[] = [];
  let matchesValue = false;
  let addEventListenerSpy: any;
  let removeEventListenerSpy: any;

  beforeEach(() => {
    listeners = [];
    matchesValue = false;
    addEventListenerSpy = vi.fn((event, listener) => {
      listeners.push(listener);
    });
    removeEventListenerSpy = vi.fn((event, listener) => {
      listeners = listeners.filter((l) => l !== listener);
    });

    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query) => ({
        matches: matchesValue,
        media: query,
        onchange: null,
        addEventListener: addEventListenerSpy,
        removeEventListener: removeEventListenerSpy,
        dispatchEvent: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should throw an error when called outside an injection context', () => {
    expect(() => injectMediaQuery('(min-width: 768px)')).toThrow(/injectMediaQuery/);
  });

  it('should return defaultValue on server platform', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const signalDefault = injectMediaQuery('(min-width: 768px)');
      const signalCustom = injectMediaQuery('(min-width: 768px)', { defaultValue: true });
      expect(signalDefault()).toBe(false);
      expect(signalCustom()).toBe(true);
    });
  });

  it('should evaluate media query and update signal when change is fired', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      matchesValue = false;
      const mediaSignal = injectMediaQuery('(min-width: 768px)');
      expect(mediaSignal()).toBe(false);
      expect(addEventListenerSpy).toHaveBeenCalled();

      // Simulate viewport change
      matchesValue = true;
      listeners.forEach((l) => l({ matches: true } as MediaQueryListEvent));
      expect(mediaSignal()).toBe(true);
    });
  });

  it('should cleanup the listener on destroy', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    runInInjectionContext(childInjector, () => {
      const mediaSignal = injectMediaQuery('(min-width: 768px)');
      expect(mediaSignal).toBeDefined();
    });

    expect(addEventListenerSpy).toHaveBeenCalled();
    expect(removeEventListenerSpy).not.toHaveBeenCalled();

    childInjector.destroy();
    expect(removeEventListenerSpy).toHaveBeenCalled();
  });

  it('should react to Signal<string> query updates and clean up prior listener', () => {
    const queryMatches: Record<string, boolean> = {
      '(min-width: 768px)': false,
      '(min-width: 1024px)': true,
    };

    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: queryMatches[query] ?? false,
        media: query,
        onchange: null,
        addEventListener: addEventListenerSpy,
        removeEventListener: removeEventListenerSpy,
        dispatchEvent: vi.fn(),
      })),
    );

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const querySig = signal('(min-width: 768px)');
      const mediaSignal = injectMediaQuery(querySig);

      expect(mediaSignal()).toBe(false);
      expect(addEventListenerSpy).toHaveBeenCalledTimes(1);

      querySig.set('(min-width: 1024px)');
      TestBed.flushEffects();

      expect(removeEventListenerSpy).toHaveBeenCalledTimes(1);
      expect(addEventListenerSpy).toHaveBeenCalledTimes(2);
      expect(mediaSignal()).toBe(true);
    });
  });

  it('should support controls: true with immediate: false, pause, resume, and stop', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      matchesValue = true;
      const ref = injectMediaQuery('(min-width: 768px)', {
        controls: true,
        immediate: false,
      });

      expect(ref.isSupported()).toBe(true);
      expect(ref.isActive()).toBe(false);
      expect(ref.value()).toBe(false);
      expect(addEventListenerSpy).not.toHaveBeenCalled();

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(ref.value()).toBe(true);
      expect(addEventListenerSpy).toHaveBeenCalledTimes(1);

      ref.pause();
      expect(ref.isActive()).toBe(false);
      expect(removeEventListenerSpy).toHaveBeenCalledTimes(1);

      // Events after pause do not update value
      listeners.forEach((l) => l({ matches: false } as MediaQueryListEvent));
      expect(ref.value()).toBe(true);

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(addEventListenerSpy).toHaveBeenCalledTimes(2);

      ref.stop();
      expect(ref.isActive()).toBe(false);
      expect(removeEventListenerSpy).toHaveBeenCalledTimes(2);

      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(addEventListenerSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('should keep isActive false during SSR with controls: true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectMediaQuery('(min-width: 768px)', {
        controls: true,
        defaultValue: true,
      });

      expect(ref.value()).toBe(true);
      expect(ref.isSupported()).toBe(false);
      expect(ref.isActive()).toBe(false);
      ref.resume();
      expect(ref.isActive()).toBe(false);
    });
  });
});
