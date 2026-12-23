import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectElementBounding } from './inject-element-bounding';

function createDomRect(
  rect: Partial<
    Record<'x' | 'y' | 'top' | 'right' | 'bottom' | 'left' | 'width' | 'height', number>
  >,
): DOMRect {
  const x = rect.x ?? rect.left ?? 0;
  const y = rect.y ?? rect.top ?? 0;
  const width = rect.width ?? 0;
  const height = rect.height ?? 0;
  const top = rect.top ?? y;
  const left = rect.left ?? x;
  const right = rect.right ?? left + width;
  const bottom = rect.bottom ?? top + height;

  return {
    x,
    y,
    top,
    right,
    bottom,
    left,
    width,
    height,
    toJSON: () => ({ x, y, top, right, bottom, left, width, height }),
  };
}

describe('injectElementBounding', () => {
  let roCallback: ResizeObserverCallback | undefined;
  let roObserve: ReturnType<typeof vi.fn>;
  let roUnobserve: ReturnType<typeof vi.fn>;
  let roDisconnect: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    roCallback = undefined;
    roObserve = vi.fn();
    roUnobserve = vi.fn();
    roDisconnect = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallback = cb;
      }
      observe = roObserve;
      unobserve = roUnobserve;
      disconnect = roDisconnect;
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('should throw when called outside an injection context', () => {
    const el = document.createElement('div');
    expect(() => injectElementBounding(el)).toThrow(/injectElementBounding/);
  });

  it('should compute initial DOMRect and update on ResizeObserver, window resize, window scroll, and manual update()', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = document.createElement('div');
    let currentRect = createDomRect({ x: 10, y: 20, width: 200, height: 100 });
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => currentRect);

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(new ElementRef(el));

      expect(ref.x()).toBe(10);
      expect(ref.y()).toBe(20);
      expect(ref.top()).toBe(20);
      expect(ref.left()).toBe(10);
      expect(ref.right()).toBe(210);
      expect(ref.bottom()).toBe(120);
      expect(ref.width()).toBe(200);
      expect(ref.height()).toBe(100);
      expect(roObserve).toHaveBeenCalledWith(el);

      // Element resize via ResizeObserver
      currentRect = createDomRect({ x: 10, y: 20, width: 320, height: 160 });
      roCallback?.([], {} as ResizeObserver);
      expect(ref.width()).toBe(320);
      expect(ref.height()).toBe(160);
      expect(ref.right()).toBe(330);
      expect(ref.bottom()).toBe(180);

      // Window scroll
      currentRect = createDomRect({ x: 10, y: 80, width: 320, height: 160 });
      window.dispatchEvent(new Event('scroll'));
      expect(ref.top()).toBe(80);
      expect(ref.y()).toBe(80);
      expect(ref.bottom()).toBe(240);

      // Window resize
      currentRect = createDomRect({ x: 50, y: 80, width: 400, height: 160 });
      window.dispatchEvent(new Event('resize'));
      expect(ref.left()).toBe(50);
      expect(ref.x()).toBe(50);
      expect(ref.width()).toBe(400);

      // Manual update()
      currentRect = createDomRect({ x: 5, y: 15, width: 100, height: 50 });
      ref.update();
      expect(ref.x()).toBe(5);
      expect(ref.y()).toBe(15);
      expect(ref.width()).toBe(100);
      expect(ref.height()).toBe(50);
    });
  });

  it('should allow disabling windowScroll, windowResize, and immediate calculation', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');
    const el = document.createElement('div');
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ x: 30, y: 40, width: 150, height: 75 }),
    );

    const injector = TestBed.inject(Injector);
    const ref = injectElementBounding(el, {
      windowScroll: false,
      windowResize: false,
      immediate: false,
      injector,
    });

    // immediate: false -> stays 0 until update() or ResizeObserver
    expect(ref.width()).toBe(0);
    expect(ref.height()).toBe(0);
    expect(addSpy).not.toHaveBeenCalledWith('scroll', expect.any(Function), expect.anything());
    expect(addSpy).not.toHaveBeenCalledWith('resize', expect.any(Function), expect.anything());

    ref.update();
    expect(ref.width()).toBe(150);
    expect(ref.height()).toBe(75);
  });

  it('should react to Signal element target changes and reset when target becomes null', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el1 = document.createElement('div');
    vi.spyOn(el1, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ x: 10, y: 10, width: 100, height: 50 }),
    );
    const el2 = document.createElement('div');
    vi.spyOn(el2, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ x: 25, y: 35, width: 250, height: 125 }),
    );

    const elSignal = signal<Element | null>(null);

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(elSignal);
      TestBed.flushEffects();
      expect(ref.width()).toBe(0);

      elSignal.set(el1);
      TestBed.flushEffects();
      expect(ref.width()).toBe(100);
      expect(roObserve).toHaveBeenCalledWith(el1);

      elSignal.set(el2);
      TestBed.flushEffects();
      expect(roUnobserve).toHaveBeenCalledWith(el1);
      expect(roDisconnect).toHaveBeenCalledTimes(1);
      expect(roObserve).toHaveBeenCalledWith(el2);
      expect(ref.width()).toBe(250);
      expect(ref.top()).toBe(35);

      elSignal.set(null);
      TestBed.flushEffects();
      expect(ref.width()).toBe(0);
      expect(ref.top()).toBe(0);
    });
  });

  it('should disconnect ResizeObserver and remove window listeners on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const el = document.createElement('div');
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ x: 0, y: 0, width: 100, height: 100 }),
    );

    runInInjectionContext(childInjector, () => {
      injectElementBounding(el);
    });

    expect(roObserve).toHaveBeenCalledWith(el);
    childInjector.destroy();

    expect(roUnobserve).toHaveBeenCalledWith(el);
    expect(roDisconnect).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledWith('scroll', expect.any(Function), {
      capture: true,
      passive: true,
    });
    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function), { passive: true });
  });

  it('should return zeros and be a safe no-op during SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');
    const el = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(el);
      expect(ref.x()).toBe(0);
      expect(ref.y()).toBe(0);
      expect(ref.top()).toBe(0);
      expect(ref.right()).toBe(0);
      expect(ref.bottom()).toBe(0);
      expect(ref.left()).toBe(0);
      expect(ref.width()).toBe(0);
      expect(ref.height()).toBe(0);
      expect(roObserve).not.toHaveBeenCalled();
      expect(addSpy).not.toHaveBeenCalled();
      expect(() => ref.update()).not.toThrow();
    });
  });
});
