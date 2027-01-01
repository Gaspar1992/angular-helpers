import {
  ApplicationRef,
  createEnvironmentInjector,
  DOCUMENT,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectViewTransition, type ViewTransitionUpdateCallback } from './inject-view-transition';

interface Deferred<T = void> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface MockTransitionControl {
  transition: {
    finished: Promise<void>;
    ready: Promise<void>;
    updateCallbackDone: Promise<void>;
    skipTransition: ReturnType<typeof vi.fn>;
  };
  finishedDeferred: Deferred<void>;
  readyDeferred: Deferred<void>;
  updateCallbackDoneDeferred: Deferred<void>;
}

function createMockTransition(runCallback: () => Promise<void> | void): MockTransitionControl {
  const finishedDeferred = createDeferred<void>();
  const readyDeferred = createDeferred<void>();
  const updateCallbackDoneDeferred = createDeferred<void>();

  Promise.resolve()
    .then(() => runCallback())
    .then(
      () => updateCallbackDoneDeferred.resolve(),
      (err) => updateCallbackDoneDeferred.reject(err),
    );

  const skipTransition = vi.fn();

  return {
    transition: {
      finished: finishedDeferred.promise,
      ready: readyDeferred.promise,
      updateCallbackDone: updateCallbackDoneDeferred.promise,
      skipTransition,
    },
    finishedDeferred,
    readyDeferred,
    updateCallbackDoneDeferred,
  };
}

describe('injectViewTransition', () => {
  let mediaListeners: Array<(event: MediaQueryListEvent) => void> = [];
  let reducedMotionMatches = false;
  let originalStartViewTransitionDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    mediaListeners = [];
    reducedMotionMatches = false;

    const doc = TestBed.inject(DOCUMENT);
    originalStartViewTransitionDescriptor = Object.getOwnPropertyDescriptor(
      doc,
      'startViewTransition',
    );

    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)' ? reducedMotionMatches : false,
        media: query,
        onchange: null,
        addEventListener: vi.fn((_event: string, listener: (e: MediaQueryListEvent) => void) => {
          mediaListeners.push(listener);
        }),
        removeEventListener: vi.fn((_event: string, listener: (e: MediaQueryListEvent) => void) => {
          mediaListeners = mediaListeners.filter((l) => l !== listener);
        }),
        dispatchEvent: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    const doc = TestBed.inject(DOCUMENT);
    if (originalStartViewTransitionDescriptor) {
      Object.defineProperty(doc, 'startViewTransition', originalStartViewTransitionDescriptor);
    } else {
      Reflect.deleteProperty(doc, 'startViewTransition');
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context without an explicit injector', () => {
    expect(() => injectViewTransition()).toThrow(/injectViewTransition/);
  });

  it('should work outside an injection context when an explicit injector is provided', async () => {
    const doc = TestBed.inject(DOCUMENT);
    let control!: MockTransitionControl;
    const startMock = vi.fn((cb: ViewTransitionUpdateCallback) => {
      control = createMockTransition(cb);
      return control.transition;
    });
    Object.defineProperty(doc, 'startViewTransition', {
      value: startMock,
      configurable: true,
      writable: true,
    });

    const injector = TestBed.inject(Injector);
    const vt = injectViewTransition({ injector });

    expect(vt.isSupported()).toBe(true);
    expect(vt.isTransitioning()).toBe(false);

    let updated = false;
    const handle = vt.start(() => {
      updated = true;
    });

    expect(startMock).toHaveBeenCalledTimes(1);
    expect(vt.isTransitioning()).toBe(true);

    await handle.updateCallbackDone;
    expect(updated).toBe(true);

    control.finishedDeferred.resolve();
    await handle.finished;
    expect(vt.isTransitioning()).toBe(false);
  });

  it('should coordinate ApplicationRef.tick() after updateCallback completes', async () => {
    const doc = TestBed.inject(DOCUMENT);
    const appRef = TestBed.inject(ApplicationRef);
    const tickSpy = vi.spyOn(appRef, 'tick');
    const order: string[] = [];

    tickSpy.mockImplementation(() => {
      order.push('tick');
    });

    let control!: MockTransitionControl;
    Object.defineProperty(doc, 'startViewTransition', {
      value: vi.fn((cb: ViewTransitionUpdateCallback) => {
        control = createMockTransition(cb);
        return control.transition;
      }),
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const vt = injectViewTransition();
      const handle = vt.start(async () => {
        await Promise.resolve();
        order.push('update');
      });

      await handle.updateCallbackDone;
      expect(order).toEqual(['update', 'tick']);

      control.finishedDeferred.resolve();
      await handle.finished;
    });
  });

  it('should reset isTransitioning when finished rejects', async () => {
    const doc = TestBed.inject(DOCUMENT);
    let control!: MockTransitionControl;
    Object.defineProperty(doc, 'startViewTransition', {
      value: vi.fn((cb: ViewTransitionUpdateCallback) => {
        control = createMockTransition(cb);
        return control.transition;
      }),
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const vt = injectViewTransition();
      const handle = vt.start(() => {});
      expect(vt.isTransitioning()).toBe(true);

      const err = new Error('Transition aborted');
      control.finishedDeferred.reject(err);

      await expect(handle.finished).rejects.toThrow('Transition aborted');
      expect(vt.isTransitioning()).toBe(false);
    });
  });

  it('should fall back to direct callback execution on unsupported browsers', async () => {
    const doc = TestBed.inject(DOCUMENT);
    Reflect.deleteProperty(doc, 'startViewTransition');

    await TestBed.runInInjectionContext(async () => {
      const vt = injectViewTransition();
      expect(vt.isSupported()).toBe(false);
      expect(vt.isTransitioning()).toBe(false);

      let updated = false;
      const handle = vt.start(() => {
        updated = true;
      });

      // Fallback executes immediately without throwing
      expect(updated).toBe(true);
      expect(vt.isTransitioning()).toBe(false);

      await expect(handle.updateCallbackDone).resolves.toBeUndefined();
      await expect(handle.ready).resolves.toBeUndefined();
      await expect(handle.finished).resolves.toBeUndefined();

      expect(() => handle.skipTransition()).not.toThrow();
      expect(() => vt.skipTransition()).not.toThrow();
    });
  });

  it('should fall back to direct callback execution and report unsupported on SSR', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const vt = injectViewTransition();
      expect(vt.isSupported()).toBe(false);
      expect(vt.isTransitioning()).toBe(false);

      let updated = false;
      const handle = vt.start(() => {
        updated = true;
      });

      expect(updated).toBe(true);
      expect(vt.isTransitioning()).toBe(false);
      await expect(handle.finished).resolves.toBeUndefined();
      expect(() => vt.skipTransition()).not.toThrow();
    });
  });

  it('should bypass document.startViewTransition when reduced motion is active by default', async () => {
    reducedMotionMatches = true;
    const doc = TestBed.inject(DOCUMENT);
    const startMock = vi.fn();
    Object.defineProperty(doc, 'startViewTransition', {
      value: startMock,
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const vt = injectViewTransition();
      expect(vt.isSupported()).toBe(true);

      let updated = false;
      const handle = vt.start(() => {
        updated = true;
      });

      expect(updated).toBe(true);
      expect(startMock).not.toHaveBeenCalled();
      expect(vt.isTransitioning()).toBe(false);
      await expect(handle.finished).resolves.toBeUndefined();
    });
  });

  it('should react to runtime prefers-reduced-motion changes', async () => {
    reducedMotionMatches = false;
    const doc = TestBed.inject(DOCUMENT);
    let control!: MockTransitionControl;
    const startMock = vi.fn((cb: ViewTransitionUpdateCallback) => {
      control = createMockTransition(cb);
      return control.transition;
    });
    Object.defineProperty(doc, 'startViewTransition', {
      value: startMock,
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const vt = injectViewTransition();

      const first = vt.start(() => {});
      expect(startMock).toHaveBeenCalledTimes(1);
      control.finishedDeferred.resolve();
      await first.finished;

      // Enable reduced motion at runtime
      reducedMotionMatches = true;
      for (const listener of mediaListeners) {
        listener({ matches: true } as MediaQueryListEvent);
      }

      let directRan = false;
      const second = vt.start(() => {
        directRan = true;
      });
      expect(directRan).toBe(true);
      expect(startMock).toHaveBeenCalledTimes(1);
      await second.finished;
    });
  });

  it('should still run transitions when respectReducedMotion is false', async () => {
    reducedMotionMatches = true;
    const doc = TestBed.inject(DOCUMENT);
    let control!: MockTransitionControl;
    const startMock = vi.fn((cb: ViewTransitionUpdateCallback) => {
      control = createMockTransition(cb);
      return control.transition;
    });
    Object.defineProperty(doc, 'startViewTransition', {
      value: startMock,
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const vt = injectViewTransition({ respectReducedMotion: false });
      const handle = vt.start(() => {});

      expect(startMock).toHaveBeenCalledTimes(1);
      expect(vt.isTransitioning()).toBe(true);

      control.finishedDeferred.resolve();
      await handle.finished;
      expect(vt.isTransitioning()).toBe(false);
    });
  });

  it('should pass types via options object when supported and fall back to callback-only overload when unsupported', async () => {
    const doc = TestBed.inject(DOCUMENT);
    let control!: MockTransitionControl;
    const level2Mock = vi.fn(
      (
        arg:
          | ViewTransitionUpdateCallback
          | { update: ViewTransitionUpdateCallback; types: string[] },
      ) => {
        const cb = typeof arg === 'function' ? arg : arg.update;
        control = createMockTransition(cb);
        return control.transition;
      },
    );
    Object.defineProperty(doc, 'startViewTransition', {
      value: level2Mock,
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const vt = injectViewTransition();
      const handle = vt.start(() => {}, { types: ['slide-left', 'fade'] });

      expect(level2Mock).toHaveBeenCalledTimes(1);
      const firstArg = level2Mock.mock.calls[0]?.[0];
      expect(typeof firstArg).toBe('object');
      expect((firstArg as { types: string[] }).types).toEqual(['slide-left', 'fade']);

      control.finishedDeferred.resolve();
      await handle.finished;
    });

    // Simulate Level 1 browser that throws TypeError for options-object overload
    const level1Mock = vi.fn(
      (
        arg:
          | ViewTransitionUpdateCallback
          | { update: ViewTransitionUpdateCallback; types: string[] },
      ) => {
        if (typeof arg !== 'function') {
          throw new TypeError("parameter 1 is not of type 'Function'");
        }
        control = createMockTransition(arg);
        return control.transition;
      },
    );
    Object.defineProperty(doc, 'startViewTransition', {
      value: level1Mock,
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const vt = injectViewTransition();
      let updated = false;
      const handle = vt.start(
        () => {
          updated = true;
        },
        { types: ['slide-right'] },
      );

      expect(level1Mock).toHaveBeenCalledTimes(2);
      expect(typeof level1Mock.mock.calls[0]?.[0]).toBe('object');
      expect(typeof level1Mock.mock.calls[1]?.[0]).toBe('function');

      await handle.updateCallbackDone;
      expect(updated).toBe(true);

      control.finishedDeferred.resolve();
      await handle.finished;
    });
  });

  it('should skip active transition via skipTransition() and reset isTransitioning', () => {
    const doc = TestBed.inject(DOCUMENT);
    let control!: MockTransitionControl;
    Object.defineProperty(doc, 'startViewTransition', {
      value: vi.fn((cb: ViewTransitionUpdateCallback) => {
        control = createMockTransition(cb);
        return control.transition;
      }),
      configurable: true,
      writable: true,
    });

    TestBed.runInInjectionContext(() => {
      const vt = injectViewTransition();
      vt.start(() => {});
      expect(vt.isTransitioning()).toBe(true);

      vt.skipTransition();
      expect(control.transition.skipTransition).toHaveBeenCalledTimes(1);
      expect(vt.isTransitioning()).toBe(false);
    });
  });

  it('should keep isTransitioning true for a newer transition when an older transition settles', async () => {
    const doc = TestBed.inject(DOCUMENT);
    const controls: MockTransitionControl[] = [];
    Object.defineProperty(doc, 'startViewTransition', {
      value: vi.fn((cb: ViewTransitionUpdateCallback) => {
        const next = createMockTransition(cb);
        controls.push(next);
        return next.transition;
      }),
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const vt = injectViewTransition();
      const first = vt.start(() => {});
      const second = vt.start(() => {});

      expect(vt.isTransitioning()).toBe(true);

      controls[0].finishedDeferred.resolve();
      await first.finished;
      expect(vt.isTransitioning()).toBe(true);

      controls[1].finishedDeferred.resolve();
      await second.finished;
      expect(vt.isTransitioning()).toBe(false);
    });
  });

  it('should cancel active transition and reset isTransitioning when DestroyRef runs', () => {
    const doc = TestBed.inject(DOCUMENT);
    let control!: MockTransitionControl;
    Object.defineProperty(doc, 'startViewTransition', {
      value: vi.fn((cb: ViewTransitionUpdateCallback) => {
        control = createMockTransition(cb);
        return control.transition;
      }),
      configurable: true,
      writable: true,
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parent);

    const vt = runInInjectionContext(childInjector, () => injectViewTransition());
    vt.start(() => {});
    expect(vt.isTransitioning()).toBe(true);

    childInjector.destroy();

    expect(control.transition.skipTransition).toHaveBeenCalledTimes(1);
    expect(vt.isTransitioning()).toBe(false);
  });
});
