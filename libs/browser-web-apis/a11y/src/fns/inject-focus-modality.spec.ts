import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  NgZone,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectFocusModality } from './inject-focus-modality';

describe('injectFocusModality', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  afterEach(() => {
    root.remove();
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectFocusModality()).toThrow(/injectFocusModality/);
  });

  it('should return static null/false signals during SSR without attaching listeners', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addSpy = vi.spyOn(document, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const ref = injectFocusModality();
      expect(ref.modality()).toBeNull();
      expect(ref.isFocusVisible()).toBe(false);
      expect(addSpy).not.toHaveBeenCalled();
    });
  });

  it('should track keyboard, mouse, touch, programmatic, and null focus modalities', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const btnA = document.createElement('button');
    const btnB = document.createElement('button');
    root.append(btnA, btnB);

    TestBed.runInInjectionContext(() => {
      const ref = injectFocusModality();
      expect(ref.modality()).toBeNull();
      expect(ref.isFocusVisible()).toBe(false);

      // Keyboard navigation
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      btnA.focus();
      expect(ref.modality()).toBe('keyboard');
      expect(ref.isFocusVisible()).toBe(true);

      // Modifier-only key does not change modality
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      btnB.focus();
      expect(ref.modality()).toBe('mouse');
      expect(ref.isFocusVisible()).toBe(false);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
      expect(ref.modality()).toBe('mouse');

      // Programmatic focus (no preceding input event)
      btnA.focus();
      expect(ref.modality()).toBe('programmatic');
      expect(ref.isFocusVisible()).toBe(false);

      // Touch input
      document.dispatchEvent(new Event('touchstart', { bubbles: true }));
      // Compatibility mousedown immediately after touchstart is ignored
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      btnB.focus();
      expect(ref.modality()).toBe('touch');
      expect(ref.isFocusVisible()).toBe(false);

      // Blur to document (relatedTarget: null) resets modality to null
      btnB.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      expect(ref.modality()).toBeNull();
      expect(ref.isFocusVisible()).toBe(false);
    });
  });

  it('should detect focusin across open Shadow DOM boundaries', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowBtn = document.createElement('button');
    shadow.appendChild(shadowBtn);
    root.appendChild(host);

    TestBed.runInInjectionContext(() => {
      const ref = injectFocusModality();

      shadowBtn.focus();
      expect(ref.modality()).toBe('programmatic');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      shadowBtn.focus();
      expect(ref.modality()).toBe('keyboard');
      expect(ref.isFocusVisible()).toBe(true);
    });
  });

  it('should share document listeners across consumers and clean up when the last consumer destroys', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const ngZone = TestBed.inject(NgZone);
    const runOutsideSpy = vi.spyOn(ngZone, 'runOutsideAngular');

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childA = createEnvironmentInjector([], parentInjector);
    const childB = createEnvironmentInjector([], parentInjector);

    const refA = runInInjectionContext(childA as Injector, () => injectFocusModality());
    const initialAddCount = addSpy.mock.calls.length;
    expect(initialAddCount).toBe(6);
    expect(runOutsideSpy).toHaveBeenCalled();

    // Second consumer reuses the same shared document listeners
    const refB = runInInjectionContext(childB as Injector, () => injectFocusModality());
    expect(addSpy.mock.calls.length).toBe(initialAddCount);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(refA.modality()).toBe('keyboard');
    expect(refB.modality()).toBe('keyboard');

    // Destroying first consumer keeps shared listeners active
    childA.destroy();
    expect(removeSpy).not.toHaveBeenCalled();

    document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(refB.modality()).toBe('mouse');

    // Destroying last consumer removes all shared listeners
    childB.destroy();
    expect(removeSpy.mock.calls.length).toBe(6);
  });
});
