import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectWindowSize } from './inject-window-size';

describe('injectWindowSize', () => {
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectWindowSize()).toThrow(/injectWindowSize/);
  });

  it('should return initial fallback values on server platform without attaching listeners', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const defaultSize = injectWindowSize();
      expect(defaultSize.width()).toBe(0);
      expect(defaultSize.height()).toBe(0);

      const customSize = injectWindowSize({ initialWidth: 1280, initialHeight: 720 });
      expect(customSize.width()).toBe(1280);
      expect(customSize.height()).toBe(720);

      expect(addSpy).not.toHaveBeenCalled();
    });
  });

  it('should read current viewport size and update reactively on resize and orientationchange', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const { width, height } = injectWindowSize();

      expect(width()).toBe(1024);
      expect(height()).toBe(768);
      expect(addSpy).toHaveBeenCalledWith('resize', expect.any(Function), { passive: true });
      expect(addSpy).toHaveBeenCalledWith('orientationchange', expect.any(Function), {
        passive: true,
      });

      vi.stubGlobal('innerWidth', 1440);
      vi.stubGlobal('innerHeight', 900);
      window.dispatchEvent(new Event('resize'));

      expect(width()).toBe(1440);
      expect(height()).toBe(900);

      vi.stubGlobal('innerWidth', 390);
      vi.stubGlobal('innerHeight', 844);
      window.dispatchEvent(new Event('orientationchange'));

      expect(width()).toBe(390);
      expect(height()).toBe(844);
    });
  });

  it('should respect listenOrientation: false and includeScrollbar: false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1008);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(752);

    const injector = TestBed.inject(Injector);
    const { width, height } = injectWindowSize({
      listenOrientation: false,
      includeScrollbar: false,
      injector,
    });

    expect(width()).toBe(1008);
    expect(height()).toBe(752);
    expect(addSpy).toHaveBeenCalledWith('resize', expect.any(Function), { passive: true });
    expect(addSpy).not.toHaveBeenCalledWith(
      'orientationchange',
      expect.any(Function),
      expect.anything(),
    );
  });

  it('should clean up listeners when DestroyRef is destroyed', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));

    let width!: () => number;
    runInInjectionContext(childInjector, () => {
      const size = injectWindowSize();
      width = size.width;
    });

    expect(width()).toBe(1024);
    childInjector.destroy();

    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function), { passive: true });
    expect(removeSpy).toHaveBeenCalledWith('orientationchange', expect.any(Function), {
      passive: true,
    });

    vi.stubGlobal('innerWidth', 500);
    window.dispatchEvent(new Event('resize'));
    expect(width()).toBe(1024);
  });
});
