import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  NgZone,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { describe, it, expect, vi, afterEach } from 'vitest';

import { injectKeyModifier } from './inject-key-modifier';

describe('injectKeyModifier', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context without an explicit injector', () => {
    expect(() => injectKeyModifier('Shift')).toThrow(/injectKeyModifier/);
  });

  it('should track Shift, Control, Alt, Meta, and CapsLock via getModifierState across keydown, keyup, mousedown, and blur', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const shift = injectKeyModifier('Shift');
      const control = injectKeyModifier('Control');
      const alt = injectKeyModifier('Alt');
      const meta = injectKeyModifier('Meta');
      const capsLock = injectKeyModifier('CapsLock');

      expect(shift()).toBe(false);
      expect(control()).toBe(false);
      expect(alt()).toBe(false);
      expect(meta()).toBe(false);
      expect(capsLock()).toBe(false);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
      expect(shift()).toBe(true);
      expect(control()).toBe(false);

      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Control', shiftKey: true, ctrlKey: true }),
      );
      expect(shift()).toBe(true);
      expect(control()).toBe(true);

      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', ctrlKey: true }));
      expect(shift()).toBe(false);
      expect(control()).toBe(true);

      window.dispatchEvent(new MouseEvent('mousedown', { altKey: true, metaKey: true }));
      expect(alt()).toBe(true);
      expect(meta()).toBe(true);
      expect(control()).toBe(false);

      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'CapsLock', modifierCapsLock: true }),
      );
      expect(capsLock()).toBe(true);

      // Blur resets modifier signals to false
      window.dispatchEvent(new Event('blur'));
      expect(shift()).toBe(false);
      expect(control()).toBe(false);
      expect(alt()).toBe(false);
      expect(meta()).toBe(false);
      expect(capsLock()).toBe(false);
    });
  });

  it('should support initial option and return a Pausable KeyModifierRef when controls: true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const ref = runInInjectionContext(child, () =>
      injectKeyModifier('Shift', { controls: true, initial: true, immediate: false }),
    );

    expect(ref.value()).toBe(true);
    expect(ref.isActive()).toBe(false);

    // Events ignored while inactive
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: false }));
    expect(ref.value()).toBe(true);

    ref.resume();
    expect(ref.isActive()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: false }));
    expect(ref.value()).toBe(false);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
    expect(ref.value()).toBe(true);

    ref.pause();
    expect(ref.isActive()).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: false }));
    expect(ref.value()).toBe(true);

    ref.resume();
    child.destroy();
    expect(ref.isActive()).toBe(false);

    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: false }));
    expect(ref.value()).toBe(true);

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
    const meta = injectKeyModifier('Meta', { injector });

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta', metaKey: true }));
    expect(meta()).toBe(true);
  });

  it('should be SSR-safe and return inert signals/controls without touching window or document', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addWindowSpy = vi.spyOn(window, 'addEventListener');
    const addDocSpy = vi.spyOn(document, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const shift = injectKeyModifier('Shift');
      const ctrlRef = injectKeyModifier('Control', { controls: true, initial: true });

      expect(shift()).toBe(false);
      expect(ctrlRef.value()).toBe(true);
      expect(ctrlRef.isActive()).toBe(false);
      expect(addWindowSpy).not.toHaveBeenCalled();
      expect(addDocSpy).not.toHaveBeenCalled();

      ctrlRef.resume();
      expect(ctrlRef.isActive()).toBe(false);
      ctrlRef.pause();
      ctrlRef.stop();
    });
  });

  it('should attach listeners outside NgZone and only re-enter NgZone when modifier state changes', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ngZone = TestBed.inject(NgZone);
    let insideRunOutside = false;
    const attachedOutsideByEvent = new Map<string, boolean>();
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
      attachedOutsideByEvent.set(type, insideRunOutside);
      originalAdd(type, listener, options);
    }) as typeof window.addEventListener);

    const runSpy = vi.spyOn(ngZone, 'run');

    TestBed.runInInjectionContext(() => {
      const ref = injectKeyModifier('Shift', { controls: true });

      expect(attachedOutsideByEvent.get('keydown')).toBe(true);
      expect(attachedOutsideByEvent.get('keyup')).toBe(true);
      expect(attachedOutsideByEvent.get('mousedown')).toBe(true);
      expect(attachedOutsideByEvent.get('blur')).toBe(true);

      runSpy.mockClear();

      // Unchanged false state across keydown, mousedown, and blur -> 0 NgZone.run calls
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', shiftKey: false }));
      window.dispatchEvent(new MouseEvent('mousedown', { shiftKey: false }));
      window.dispatchEvent(new Event('blur'));
      expect(ref.value()).toBe(false);
      expect(runSpy).not.toHaveBeenCalled();

      // Transition false -> true -> 1 NgZone.run call
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
      expect(ref.value()).toBe(true);
      expect(runSpy).toHaveBeenCalledTimes(1);

      // Repeated Shift keydown while already true -> 0 additional NgZone.run calls
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
      window.dispatchEvent(new MouseEvent('mousedown', { shiftKey: true }));
      expect(ref.value()).toBe(true);
      expect(runSpy).toHaveBeenCalledTimes(1);

      // Transition true -> false via keyup -> 1 additional NgZone.run call (total 2)
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: false }));
      expect(ref.value()).toBe(false);
      expect(runSpy).toHaveBeenCalledTimes(2);

      // Transition false -> true, then blur resets true -> false (total 4)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
      expect(runSpy).toHaveBeenCalledTimes(3);
      window.dispatchEvent(new Event('blur'));
      expect(ref.value()).toBe(false);
      expect(runSpy).toHaveBeenCalledTimes(4);

      // Subsequent blur while already false -> 0 additional NgZone.run calls
      window.dispatchEvent(new Event('blur'));
      expect(runSpy).toHaveBeenCalledTimes(4);

      ref.stop();
    });
  });

  it('should work in zoneless environments (NgZone: null) without errors', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: null },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectKeyModifier('Shift', { controls: true });

      expect(ref.value()).toBe(false);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
      expect(ref.value()).toBe(true);

      window.dispatchEvent(new Event('blur'));
      expect(ref.value()).toBe(false);

      ref.stop();
    });
  });
});
