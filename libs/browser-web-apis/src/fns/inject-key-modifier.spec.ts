import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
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
});
