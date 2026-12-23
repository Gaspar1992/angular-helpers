import { TestBed } from '@angular/core/testing';
import {
  PLATFORM_ID,
  EnvironmentInjector,
  NgZone,
  createEnvironmentInjector,
  runInInjectionContext,
} from '@angular/core';
import { WINDOW } from '@angular-helpers/core';
import { injectMousePosition } from './inject-mouse-position';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

describe('injectMousePosition', () => {
  let addEventListenerSpy: ReturnType<typeof vi.spyOn>;
  let removeEventListenerSpy: ReturnType<typeof vi.spyOn>;
  let eventListeners: Record<string, Array<(event?: unknown) => void>> = {};
  let rafCallbacks: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let rafSpy: ReturnType<typeof vi.fn>;
  let cancelRafSpy: ReturnType<typeof vi.fn>;

  const flushAnimationFrames = (timestamp = 16) => {
    const callbacks = Array.from(rafCallbacks.entries());
    rafCallbacks.clear();
    for (const [, cb] of callbacks) {
      cb(timestamp);
    }
  };

  beforeEach(() => {
    eventListeners = {};
    rafCallbacks = new Map();
    nextRafId = 1;

    addEventListenerSpy = vi
      .spyOn(window, 'addEventListener')
      .mockImplementation((event, listener) => {
        if (!eventListeners[event]) {
          eventListeners[event] = [];
        }
        eventListeners[event].push(listener as (event?: unknown) => void);
      });

    removeEventListenerSpy = vi
      .spyOn(window, 'removeEventListener')
      .mockImplementation((event, listener) => {
        if (eventListeners[event]) {
          eventListeners[event] = eventListeners[event].filter((l) => l !== listener);
        }
      });

    rafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    cancelRafSpy = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });

    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('should throw an error when called outside an injection context', () => {
    expect(() => injectMousePosition()).toThrow(/injectMousePosition/);
  });

  it('should return initial zeros on server platform without touching window or rAF', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const position = injectMousePosition();
      expect(position()).toEqual({
        x: 0,
        y: 0,
        clientX: 0,
        clientY: 0,
        pageX: 0,
        pageY: 0,
        screenX: 0,
        screenY: 0,
      });
      expect(addEventListenerSpy).not.toHaveBeenCalled();
      expect(rafSpy).not.toHaveBeenCalled();
    });
  });

  it('should track mouse position reactively with a passive listener and animation-frame coalescing', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const position = injectMousePosition();
      expect(position()).toEqual({
        x: 0,
        y: 0,
        clientX: 0,
        clientY: 0,
        pageX: 0,
        pageY: 0,
        screenX: 0,
        screenY: 0,
      });

      expect(addEventListenerSpy).toHaveBeenCalledWith('mousemove', expect.any(Function), {
        passive: true,
      });

      const mockEvent = {
        clientX: 10,
        clientY: 20,
        pageX: 15,
        pageY: 25,
        screenX: 100,
        screenY: 200,
      };

      eventListeners['mousemove']?.forEach((l) => l(mockEvent));

      // Coalesced: signal updates on the next animation frame
      expect(position()).toEqual({
        x: 0,
        y: 0,
        clientX: 0,
        clientY: 0,
        pageX: 0,
        pageY: 0,
        screenX: 0,
        screenY: 0,
      });
      expect(rafSpy).toHaveBeenCalledTimes(1);

      flushAnimationFrames();

      expect(position()).toEqual({
        x: 10,
        y: 20,
        clientX: 10,
        clientY: 20,
        pageX: 15,
        pageY: 25,
        screenX: 100,
        screenY: 200,
      });
    });
  });

  it('should share 1 passive out-of-zone listener across 20 callers and coalesce 100 events into 1 NgZone.run', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjectors = Array.from({ length: 20 }, () =>
      createEnvironmentInjector([], parentInjector),
    );

    const signals = childInjectors.map((injector) =>
      runInInjectionContext(injector, () => injectMousePosition()),
    );

    expect(addEventListenerSpy).toHaveBeenCalledTimes(1);
    expect(addEventListenerSpy).toHaveBeenCalledWith('mousemove', expect.any(Function), {
      passive: true,
    });
    expect(runOutsideAngular).toHaveBeenCalledTimes(1);

    for (let i = 1; i <= 100; i++) {
      eventListeners['mousemove']?.forEach((l) =>
        l({
          clientX: i,
          clientY: i * 2,
          pageX: i + 1,
          pageY: i * 2 + 1,
          screenX: i + 10,
          screenY: i * 2 + 10,
        }),
      );
    }

    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(runOutsideAngular).toHaveBeenCalledTimes(2); // 1 listener registration + 1 rAF schedule
    expect(run).not.toHaveBeenCalled();

    flushAnimationFrames();

    expect(run).toHaveBeenCalledTimes(1);
    const expected = {
      x: 100,
      y: 200,
      clientX: 100,
      clientY: 200,
      pageX: 101,
      pageY: 201,
      screenX: 110,
      screenY: 210,
    };
    for (const sig of signals) {
      expect(sig()).toEqual(expected);
    }

    childInjectors.forEach((injector) => injector.destroy());
  });

  it('should skip signal writes and NgZone.run when coordinates match previous emitted values', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const position = injectMousePosition();
      const initialRef = position();

      // Move away and back to initial zeros within one frame
      eventListeners['mousemove']?.forEach((l) =>
        l({ clientX: 50, clientY: 60, pageX: 50, pageY: 60, screenX: 50, screenY: 60 }),
      );
      eventListeners['mousemove']?.forEach((l) =>
        l({ clientX: 0, clientY: 0, pageX: 0, pageY: 0, screenX: 0, screenY: 0 }),
      );

      flushAnimationFrames();

      expect(run).not.toHaveBeenCalled();
      expect(position()).toBe(initialRef);
    });
  });

  it('should keep listener active while callers remain and remove listener + cancel pending rAF on last destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjectors = Array.from({ length: 20 }, () =>
      createEnvironmentInjector([], parentInjector),
    );

    childInjectors.forEach((injector) => {
      runInInjectionContext(injector, () => {
        injectMousePosition();
      });
    });

    expect(addEventListenerSpy).toHaveBeenCalledTimes(1);

    // Queue a pending rAF
    eventListeners['mousemove']?.forEach((l) =>
      l({ clientX: 12, clientY: 34, pageX: 12, pageY: 34, screenX: 12, screenY: 34 }),
    );
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Destroy 19 of 20 callers
    for (let i = 0; i < 19; i++) {
      childInjectors[i].destroy();
    }
    expect(removeEventListenerSpy).not.toHaveBeenCalled();
    expect(cancelRafSpy).not.toHaveBeenCalled();

    // Destroy the 20th caller
    childInjectors[19].destroy();
    expect(removeEventListenerSpy).toHaveBeenCalledTimes(1);
    expect(removeEventListenerSpy).toHaveBeenCalledWith('mousemove', expect.any(Function));
    expect(cancelRafSpy).toHaveBeenCalledWith(1);
  });

  it('should work without errors in zoneless mode when NgZone is null', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: null },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const position = injectMousePosition();
      eventListeners['mousemove']?.forEach((l) =>
        l({ clientX: 42, clientY: 84, pageX: 42, pageY: 84, screenX: 42, screenY: 84 }),
      );
      flushAnimationFrames();

      expect(position()).toEqual({
        x: 42,
        y: 84,
        clientX: 42,
        clientY: 84,
        pageX: 42,
        pageY: 84,
        screenX: 42,
        screenY: 84,
      });
    });
  });

  it('should support opting out of animation-frame coalescing and out-of-zone execution', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const position = injectMousePosition({ coalesce: false, runOutsideAngular: false });
      expect(runOutsideAngular).not.toHaveBeenCalled();

      eventListeners['mousemove']?.forEach((l) =>
        l({ clientX: 7, clientY: 9, pageX: 7, pageY: 9, screenX: 7, screenY: 9 }),
      );

      // Updated synchronously without rAF or extra NgZone.run
      expect(rafSpy).not.toHaveBeenCalled();
      expect(run).not.toHaveBeenCalled();
      expect(position()).toEqual({
        x: 7,
        y: 9,
        clientX: 7,
        clientY: 9,
        pageX: 7,
        pageY: 9,
        screenX: 7,
        screenY: 9,
      });
    });
  });

  it('should isolate listeners per Window instance', () => {
    const secondListeners: Array<(event?: unknown) => void> = [];
    const secondWindow = {
      addEventListener: vi.fn((event: string, listener: EventListener) => {
        if (event === 'mousemove') {
          secondListeners.push(listener as (event?: unknown) => void);
        }
      }),
      removeEventListener: vi.fn(),
      requestAnimationFrame: rafSpy,
      cancelAnimationFrame: cancelRafSpy,
    } as unknown as Window;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WINDOW, useValue: secondWindow },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const position = runInInjectionContext(childInjector, () => injectMousePosition());

    expect(secondWindow.addEventListener).toHaveBeenCalledTimes(1);
    expect(addEventListenerSpy).not.toHaveBeenCalled();

    secondListeners.forEach((l) =>
      l({ clientX: 5, clientY: 6, pageX: 5, pageY: 6, screenX: 5, screenY: 6 }),
    );
    flushAnimationFrames();

    expect(position().x).toBe(5);
    expect(position().y).toBe(6);

    childInjector.destroy();
    expect(secondWindow.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it('should support controls: true with immediate: false, pause, resume, and stop', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectMousePosition({ controls: true, immediate: false, coalesce: false });

      expect(ref.isActive()).toBe(false);
      expect(ref.value().x).toBe(0);
      expect(addEventListenerSpy).not.toHaveBeenCalled();

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(addEventListenerSpy).toHaveBeenCalledTimes(1);

      eventListeners['mousemove']?.forEach((l) =>
        l({ clientX: 5, clientY: 10, pageX: 5, pageY: 10, screenX: 5, screenY: 10 }),
      );
      expect(ref.value().x).toBe(5);
      expect(ref.value().y).toBe(10);

      ref.pause();
      expect(ref.isActive()).toBe(false);
      expect(removeEventListenerSpy).toHaveBeenCalledTimes(1);

      eventListeners['mousemove']?.forEach((l) =>
        l({ clientX: 99, clientY: 99, pageX: 99, pageY: 99, screenX: 99, screenY: 99 }),
      );
      expect(ref.value().x).toBe(5);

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
      const ref = injectMousePosition({ controls: true });
      expect(ref.value().x).toBe(0);
      expect(ref.isActive()).toBe(false);
      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(addEventListenerSpy).not.toHaveBeenCalled();
    });
  });
});
