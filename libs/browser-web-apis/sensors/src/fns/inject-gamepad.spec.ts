import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  NgZone,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { injectGamepad } from './inject-gamepad';
import { GamepadService } from '../services/gamepad.service';
import { BrowserCapabilityService } from '@angular-helpers/browser-web-apis/common';
import type { GamepadState } from '../utils/gamepad.utils';

describe('injectGamepad', () => {
  let mockGamepad: any;

  beforeEach(() => {
    mockGamepad = {
      id: 'Pad1',
      index: 0,
      connected: true,
      buttons: [{ pressed: true, value: 1 }],
      axes: [0, 1],
      timestamp: 100,
    };

    vi.stubGlobal('navigator', {
      getGamepads: vi.fn().mockReturnValue([mockGamepad]),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectGamepad(0)).toThrow(/injectGamepad/);
  });

  it('should track gamepad state in browser', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectGamepad(0, 50);
      await new Promise((resolve) => setTimeout(resolve, 60));

      expect(ref.state()).toEqual(mockGamepad);
      expect(ref.connected()).toBe(true);
      expect(ref.buttons().length).toBe(1);
      expect(ref.axes()).toEqual([0, 1]);
    });
  });

  it('should handle disconnected state on server', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectGamepad(0);
      expect(ref.state()).toBeNull();
      expect(ref.connected()).toBe(false);
      expect(ref.buttons()).toEqual([]);
      expect(ref.axes()).toEqual([]);
    });
  });

  it('should register polling inside NgZone.runOutsideAngular and skip ngZone.run on unchanged frames', () => {
    let rafCb: FrameRequestCallback | null = null;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        rafCb = cb;
        return 901;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const runOutsideAngular = vi.fn((fn: () => unknown) => fn());
    const run = vi.fn((fn: () => unknown) => fn());
    const spyZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: spyZone },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const ref = runInInjectionContext(childInjector, () => injectGamepad(0, 16));

    expect(runOutsideAngular).toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();

    // Frame 1: initial snapshot -> enters ngZone.run once
    (rafCb as unknown as () => void)();
    expect(run).toHaveBeenCalledTimes(1);
    expect(ref.connected()).toBe(true);
    expect(ref.state()?.timestamp).toBe(100);

    // Frame 2 & 3: unchanged timestamp -> skips ngZone.run
    (rafCb as unknown as () => void)();
    (rafCb as unknown as () => void)();
    expect(run).toHaveBeenCalledTimes(1);

    // Frame 4: changed timestamp -> enters ngZone.run again
    mockGamepad.timestamp = 200;
    (rafCb as unknown as () => void)();
    expect(run).toHaveBeenCalledTimes(2);
    expect(ref.state()?.timestamp).toBe(200);

    childInjector.destroy();
  });

  it('should work without NgZone in zoneless mode', () => {
    let rafCb: FrameRequestCallback | null = null;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        rafCb = cb;
        return 902;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: null },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const ref = runInInjectionContext(childInjector, () => injectGamepad(0, 16));
    (rafCb as unknown as () => void)();

    expect(ref.connected()).toBe(true);
    expect(ref.state()?.id).toBe('Pad1');

    childInjector.destroy();
  });

  it('should share one polling timer across two injectGamepad callers and one GamepadService.poll caller', () => {
    let rafCb: FrameRequestCallback | null = null;
    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      rafCb = cb;
      return 903;
    });
    const cancelRafSpy = vi.fn();
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);

    const prevSecureContext = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        GamepadService,
        BrowserCapabilityService,
      ],
    });

    try {
      const parentInjector = TestBed.inject(EnvironmentInjector);
      const injector1 = createEnvironmentInjector([], parentInjector);
      const injector2 = createEnvironmentInjector([], parentInjector);
      const service = TestBed.inject(GamepadService);

      const ref1 = runInInjectionContext(injector1, () => injectGamepad(0, 16));
      const ref2 = runInInjectionContext(injector2, () => injectGamepad(0, 16));
      const serviceEmitted: GamepadState[] = [];
      const serviceSub = service.poll(0, 16).subscribe((s) => serviceEmitted.push(s));

      // Only one rAF polling timer is scheduled for all three consumers
      expect(rafSpy).toHaveBeenCalledTimes(1);

      (rafCb as unknown as () => void)();
      expect(ref1.state()?.timestamp).toBe(100);
      expect(ref2.state()?.timestamp).toBe(100);
      expect(serviceEmitted).toHaveLength(1);
      expect(serviceEmitted[0].timestamp).toBe(100);

      // Subsequent change delivers to all three consumers
      mockGamepad.timestamp = 250;
      (rafCb as unknown as () => void)();
      expect(ref1.state()?.timestamp).toBe(250);
      expect(ref2.state()?.timestamp).toBe(250);
      expect(serviceEmitted).toHaveLength(2);
      expect(serviceEmitted[1].timestamp).toBe(250);

      // Tear down all three consumers
      injector1.destroy();
      injector2.destroy();
      expect(cancelRafSpy).not.toHaveBeenCalled();

      serviceSub.unsubscribe();
      expect(cancelRafSpy).toHaveBeenCalledWith(903);
    } finally {
      if (prevSecureContext) {
        Object.defineProperty(window, 'isSecureContext', prevSecureContext);
      } else {
        delete (window as Partial<Window>).isSecureContext;
      }
    }
  });
});
