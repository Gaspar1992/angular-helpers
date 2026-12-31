import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
  Injector,
  NgZone,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { describe, it, expect, vi, afterEach } from 'vitest';

import { injectKeyStroke } from './inject-key-stroke';

describe('injectKeyStroke', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context without an explicit injector', () => {
    expect(() => injectKeyStroke('Escape', () => {})).toThrow(/injectKeyStroke/);
  });

  it('should match a single key string on window by default', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const handler = vi.fn();
      const ref = injectKeyStroke('Escape', handler);

      expect(ref.isActive()).toBe(true);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(handler).not.toHaveBeenCalled();

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(handler).toHaveBeenCalledTimes(1);

      ref.stop();
    });
  });

  it('should match an array of keys, a predicate function, or true for all keys', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const arrayHandler = vi.fn();
      const predicateHandler = vi.fn();
      const allHandler = vi.fn();

      const r1 = injectKeyStroke(['ArrowUp', 'ArrowDown'], arrayHandler);
      const r2 = injectKeyStroke(
        (event) => (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k',
        predicateHandler,
      );
      const r3 = injectKeyStroke(true, allHandler);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));

      expect(arrayHandler).toHaveBeenCalledTimes(1);
      expect(predicateHandler).toHaveBeenCalledTimes(1);
      expect(allHandler).toHaveBeenCalledTimes(3);

      r1.stop();
      r2.stop();
      r3.stop();
    });
  });

  it('should support keyup and keypress eventName selection', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const upHandler = vi.fn();
      const pressHandler = vi.fn();

      const upRef = injectKeyStroke('a', upHandler, { eventName: 'keyup' });
      const pressRef = injectKeyStroke('a', pressHandler, { eventName: 'keypress' });

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      expect(upHandler).not.toHaveBeenCalled();
      expect(pressHandler).not.toHaveBeenCalled();

      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'a' }));
      expect(upHandler).toHaveBeenCalledTimes(1);
      expect(pressHandler).not.toHaveBeenCalled();

      window.dispatchEvent(new KeyboardEvent('keypress', { key: 'a' }));
      expect(pressHandler).toHaveBeenCalledTimes(1);

      upRef.stop();
      pressRef.stop();
    });
  });

  it('should filter repeated events when dedupe is true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const handler = vi.fn();
      const ref = injectKeyStroke('k', handler, { dedupe: true });

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', repeat: false }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', repeat: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', repeat: true }));

      expect(handler).toHaveBeenCalledTimes(1);

      ref.stop();
    });
  });

  it('should ignore editable targets (INPUT, TEXTAREA, SELECT, contenteditable) when ignoreInputs is true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const handler = vi.fn();
      const ref = injectKeyStroke('k', handler, { ignoreInputs: true });

      const input = document.createElement('input');
      const textarea = document.createElement('textarea');
      const select = document.createElement('select');
      const editableDiv = document.createElement('div');
      editableDiv.setAttribute('contenteditable', 'true');
      const nestedSpan = document.createElement('span');
      editableDiv.appendChild(nestedSpan);

      const plainEditable = document.createElement('div');
      plainEditable.setAttribute('contenteditable', '');

      const nonEditableChild = document.createElement('span');
      nonEditableChild.setAttribute('contenteditable', 'false');
      editableDiv.appendChild(nonEditableChild);

      const button = document.createElement('button');

      document.body.append(input, textarea, select, editableDiv, plainEditable, button);

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
      select.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
      editableDiv.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
      nestedSpan.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
      plainEditable.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
      expect(handler).not.toHaveBeenCalled();

      nonEditableChild.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
      expect(handler).toHaveBeenCalledTimes(2);

      ref.stop();
      input.remove();
      textarea.remove();
      select.remove();
      editableDiv.remove();
      plainEditable.remove();
      button.remove();
    });
  });

  it('should support custom EventTarget, ElementRef, reactive Signal target, and passive/capture options', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el1 = document.createElement('div');
      const el2 = document.createElement('div');
      const addSpy = vi.spyOn(el1, 'addEventListener');
      const targetSignal = signal<HTMLElement | ElementRef<HTMLElement> | null>(el1);
      const handler = vi.fn();

      const ref = injectKeyStroke('Enter', handler, {
        target: targetSignal,
        passive: true,
        capture: true,
      });
      TestBed.tick();

      expect(addSpy).toHaveBeenCalledWith('keydown', expect.any(Function), {
        passive: true,
        capture: true,
      });

      el1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(handler).toHaveBeenCalledTimes(1);

      targetSignal.set(new ElementRef(el2));
      TestBed.tick();

      el1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(handler).toHaveBeenCalledTimes(1);

      el2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(handler).toHaveBeenCalledTimes(2);

      ref.stop();
    });
  });

  it('should support Pausable pause(), resume(), stop(), immediate: false, and DestroyRef cleanup', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);
    const handler = vi.fn();

    const ref = runInInjectionContext(child, () =>
      injectKeyStroke('a', handler, { immediate: false }),
    );

    expect(ref.isActive()).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(handler).not.toHaveBeenCalled();

    ref.resume();
    expect(ref.isActive()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(handler).toHaveBeenCalledTimes(1);

    ref.pause();
    expect(ref.isActive()).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(handler).toHaveBeenCalledTimes(1);

    ref.resume();
    expect(ref.isActive()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(handler).toHaveBeenCalledTimes(2);

    // Destroy cleans up automatically
    child.destroy();
    expect(ref.isActive()).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(handler).toHaveBeenCalledTimes(2);

    // Idempotent stop and resume after destroy are safe no-ops
    ref.stop();
    ref.stop();
    ref.resume();
    expect(ref.isActive()).toBe(false);
  });

  it('should work with an explicit injector outside an injection context', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(Injector);
    const handler = vi.fn();
    const ref = injectKeyStroke('Escape', handler, { injector });

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(handler).toHaveBeenCalledTimes(1);
    ref.stop();
  });

  it('should be SSR-safe and return an inert Pausable without accessing window or document', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addWindowSpy = vi.spyOn(window, 'addEventListener');
    const addDocSpy = vi.spyOn(document, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const handler = vi.fn();
      const ref = injectKeyStroke('Escape', handler);

      expect(ref.isActive()).toBe(false);
      expect(addWindowSpy).not.toHaveBeenCalled();
      expect(addDocSpy).not.toHaveBeenCalled();

      ref.resume();
      expect(ref.isActive()).toBe(false);
      ref.pause();
      ref.stop();
      expect(handler).not.toHaveBeenCalled();
    });
  });

  it('should attach outside NgZone and only re-enter NgZone when a matching key fires', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ngZone = TestBed.inject(NgZone);
    let insideRunOutside = false;
    let attachedOutsideAngular = false;
    const originalRunOutside = ngZone.runOutsideAngular.bind(ngZone);
    vi.spyOn(ngZone, 'runOutsideAngular').mockImplementation((fn) => {
      insideRunOutside = true;
      try {
        return originalRunOutside(fn);
      } finally {
        insideRunOutside = false;
      }
    });

    const originalAdd = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      if (type === 'keydown') {
        attachedOutsideAngular = insideRunOutside;
      }
      originalAdd(type, listener, options);
    }) as typeof window.addEventListener);

    let insideRun = false;
    const handlerInsideRunStates: boolean[] = [];
    const originalRun = ngZone.run.bind(ngZone);
    const runSpy = vi.spyOn(ngZone, 'run').mockImplementation((fn) => {
      insideRun = true;
      try {
        return originalRun(fn);
      } finally {
        insideRun = false;
      }
    });

    const input = document.createElement('input');
    document.body.appendChild(input);

    TestBed.runInInjectionContext(() => {
      const handler = vi.fn(() => {
        handlerInsideRunStates.push(insideRun);
      });
      const ref = injectKeyStroke('k', handler, { dedupe: true, ignoreInputs: true });

      expect(attachedOutsideAngular).toBe(true);
      runSpy.mockClear();

      // Non-matching key -> 0 NgZone.run calls
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      // Held repeat -> 0 NgZone.run calls
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', repeat: true }));
      // Editable input -> 0 NgZone.run calls
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));

      expect(handler).not.toHaveBeenCalled();
      expect(runSpy).not.toHaveBeenCalled();

      // Matching key -> 1 NgZone.run call with handler executing inside NgZone.run
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', repeat: false }));
      expect(handler).toHaveBeenCalledTimes(1);
      expect(runSpy).toHaveBeenCalledTimes(1);
      expect(handlerInsideRunStates).toEqual([true]);

      ref.stop();
    });

    input.remove();
  });

  it('should work in zoneless environments (NgZone: null) without errors', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: null },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const handler = vi.fn();
      const ref = injectKeyStroke('Escape', handler);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      expect(handler).not.toHaveBeenCalled();

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(handler).toHaveBeenCalledTimes(1);

      ref.stop();
    });
  });
});
