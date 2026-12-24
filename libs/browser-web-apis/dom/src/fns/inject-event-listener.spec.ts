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
import { describe, it, expect, vi, afterEach } from 'vitest';

import { injectEventListener } from './inject-event-listener';

describe('injectEventListener', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context without an explicit injector', () => {
    expect(() => injectEventListener(window, 'resize', () => {})).toThrow(/injectEventListener/);
  });

  it('should work outside an injection context when an explicit injector is provided', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(Injector);
    const el = document.createElement('button');
    const clicks: number[] = [];

    const stop = injectEventListener(
      el,
      'click',
      (event) => {
        clicks.push(event.clientX);
      },
      { injector },
    );

    el.dispatchEvent(new MouseEvent('click', { clientX: 42 }));
    expect(clicks).toEqual([42]);

    stop();
    el.dispatchEvent(new MouseEvent('click', { clientX: 99 }));
    expect(clicks).toEqual([42]);
  });

  it('should infer typed events for Window, Document, HTMLElement, ElementRef, and custom EventTarget', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const keys: string[] = [];
      const customValues: number[] = [];
      const el = document.createElement('div');
      const elRef = new ElementRef(el);
      const customTarget = new EventTarget();

      const stopDoc = injectEventListener(document, 'keydown', (event) => {
        keys.push(event.key);
      });
      const stopEl = injectEventListener(elRef, 'click', (event) => {
        expect(typeof event.clientX).toBe('number');
      });
      const stopCustom = injectEventListener<CustomEvent<number>>(
        customTarget,
        'my-event',
        (event) => {
          customValues.push(event.detail);
        },
      );

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      el.dispatchEvent(new MouseEvent('click', { clientX: 10 }));
      customTarget.dispatchEvent(new CustomEvent('my-event', { detail: 7 }));

      expect(keys).toEqual(['Escape']);
      expect(customValues).toEqual([7]);

      stopDoc();
      stopEl();
      stopCustom();
    });
  });

  it('should forward AddEventListenerOptions without leaking injector option', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(Injector);
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const stop = injectEventListener(window, 'scroll', () => {}, {
      passive: true,
      capture: true,
      injector,
    });

    expect(addSpy).toHaveBeenCalledWith('scroll', expect.any(Function), {
      passive: true,
      capture: true,
    });

    stop();
    expect(removeSpy).toHaveBeenCalledWith('scroll', expect.any(Function), {
      passive: true,
      capture: true,
    });
  });

  it('should rebind listeners when a reactive Signal target changes and clean up previous target', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el1 = document.createElement('button');
      const el2 = document.createElement('button');
      const targetSignal = signal<HTMLElement | ElementRef<HTMLElement> | null>(null);
      const handler = vi.fn();

      const stop = injectEventListener(targetSignal, 'click', handler);
      TestBed.flushEffects();

      el1.click();
      expect(handler).not.toHaveBeenCalled();

      targetSignal.set(el1);
      TestBed.flushEffects();
      el1.click();
      expect(handler).toHaveBeenCalledTimes(1);

      // Switch to ElementRef(el2): el1 should no longer trigger handler
      targetSignal.set(new ElementRef(el2));
      TestBed.flushEffects();
      el1.click();
      expect(handler).toHaveBeenCalledTimes(1);
      el2.click();
      expect(handler).toHaveBeenCalledTimes(2);

      // Reset to null: el2 should no longer trigger handler
      targetSignal.set(null);
      TestBed.flushEffects();
      el2.click();
      expect(handler).toHaveBeenCalledTimes(2);

      stop();
    });
  });

  it('should automatically clean up listener when DestroyRef is destroyed', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const el = document.createElement('button');
    const handler = vi.fn();

    runInInjectionContext(childInjector, () => {
      injectEventListener(el, 'click', handler);
    });

    el.click();
    expect(handler).toHaveBeenCalledTimes(1);

    childInjector.destroy();
    el.click();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should be a safe no-op during SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');
    const handler = vi.fn();

    TestBed.runInInjectionContext(() => {
      const stop = injectEventListener(window, 'resize', handler);
      expect(addSpy).not.toHaveBeenCalled();
      expect(() => stop()).not.toThrow();
    });
  });
});
