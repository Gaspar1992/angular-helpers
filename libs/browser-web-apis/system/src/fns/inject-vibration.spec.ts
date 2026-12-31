import { TestBed } from '@angular/core/testing';
import { createEnvironmentInjector, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATOR } from '@angular-helpers/core';
import { injectVibration } from './inject-vibration';

describe('injectVibration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectVibration()).toThrow(/injectVibration/);
  });

  it('should trigger vibration patterns and presets in browser environment', () => {
    const vibrateMock = vi.fn().mockReturnValue(true);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { vibrate: vibrateMock } },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const vib = injectVibration();
      expect(vib.isSupported()).toBe(true);

      expect(vib.vibrate()).toBe(true);
      expect(vibrateMock).toHaveBeenCalledWith(200);

      expect(vib.vibrate([100, 50])).toBe(true);
      expect(vibrateMock).toHaveBeenCalledWith([100, 50]);

      expect(vib.success()).toBe(true);
      expect(vibrateMock).toHaveBeenCalledWith(vib.presets.success);

      expect(vib.error()).toBe(true);
      expect(vibrateMock).toHaveBeenCalledWith(vib.presets.error);

      expect(vib.notification()).toBe(true);
      expect(vibrateMock).toHaveBeenCalledWith(vib.presets.notification);

      expect(vib.doubleTap()).toBe(true);
      expect(vibrateMock).toHaveBeenCalledWith(vib.presets.doubleTap);

      expect(vib.stop()).toBe(true);
      expect(vibrateMock).toHaveBeenCalledWith(0);
    });
  });

  it('should return false when Vibration API is unsupported', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: {} },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const vib = injectVibration();
      expect(vib.isSupported()).toBe(false);
      expect(vib.vibrate(100)).toBe(false);
      expect(vib.success()).toBe(false);
      expect(vib.stop()).toBe(false);
    });
  });

  it('should be SSR-safe on server platform and support custom injector', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const vib = injectVibration({ injector: child });
    expect(vib.isSupported()).toBe(false);
    expect(vib.vibrate(50)).toBe(false);
    expect(vib.error()).toBe(false);

    child.destroy();
  });
});
