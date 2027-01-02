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
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectFocusWithin } from './inject-focus-within';

describe('injectFocusWithin', () => {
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
    const container = document.createElement('div');
    expect(() => injectFocusWithin(container)).toThrow(/injectFocusWithin/);
  });

  it('should return false during SSR without attaching listeners', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const container = document.createElement('div');
    const addSpy = vi.spyOn(container, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const focusedWithin = injectFocusWithin(container);
      expect(focusedWithin()).toBe(false);
      expect(addSpy).not.toHaveBeenCalled();
    });
  });

  it('should track focus entering, moving within, and leaving a container', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const container = document.createElement('div');
    const btnA = document.createElement('button');
    const btnB = document.createElement('button');
    const outside = document.createElement('button');
    container.append(btnA, btnB);
    root.append(container, outside);

    TestBed.runInInjectionContext(() => {
      const focusedWithin = injectFocusWithin(container);
      expect(focusedWithin()).toBe(false);

      btnA.focus();
      expect(focusedWithin()).toBe(true);

      // Moving focus to another child inside container keeps it true
      btnA.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: btnB }));
      expect(focusedWithin()).toBe(true);
      btnB.focus();
      expect(focusedWithin()).toBe(true);

      // Moving focus outside sets it to false
      outside.focus();
      expect(focusedWithin()).toBe(false);
    });
  });

  it('should handle focus within open Shadow DOM trees', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowBtnA = document.createElement('button');
    const shadowBtnB = document.createElement('button');
    shadow.append(shadowBtnA, shadowBtnB);

    const outside = document.createElement('button');
    root.append(host, outside);

    // Pre-focus inside shadow root before calling injectFocusWithin
    shadowBtnA.focus();

    TestBed.runInInjectionContext(() => {
      const focusedWithin = injectFocusWithin(new ElementRef(host));
      expect(focusedWithin()).toBe(true);

      // Internal focus transfer within shadow root stays true
      host.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: shadowBtnB }));
      expect(focusedWithin()).toBe(true);

      // Leaving to outside element sets false
      host.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
      expect(focusedWithin()).toBe(false);
    });
  });

  it('should support reactive Signal targets, NgZone.runOutsideAngular, and DestroyRef cleanup', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ngZone = TestBed.inject(NgZone);
    const runOutsideSpy = vi.spyOn(ngZone, 'runOutsideAngular');

    const containerA = document.createElement('div');
    const btnA = document.createElement('button');
    containerA.appendChild(btnA);

    const containerB = document.createElement('div');
    const btnB = document.createElement('button');
    containerB.appendChild(btnB);

    root.append(containerA, containerB);

    const removeASpy = vi.spyOn(containerA, 'removeEventListener');
    const removeBSpy = vi.spyOn(containerB, 'removeEventListener');
    const targetSig = signal<Element | null>(containerA);

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const focusedWithin = runInInjectionContext(childInjector as Injector, () =>
      injectFocusWithin(targetSig),
    );

    expect(runOutsideSpy).toHaveBeenCalled();

    btnA.focus();
    expect(focusedWithin()).toBe(true);

    targetSig.set(containerB);
    TestBed.tick();
    expect(removeASpy).toHaveBeenCalledWith('focusin', expect.any(Function));
    expect(focusedWithin()).toBe(false);

    btnB.focus();
    expect(focusedWithin()).toBe(true);

    childInjector.destroy();
    expect(removeBSpy).toHaveBeenCalledWith('focusin', expect.any(Function));
    expect(removeBSpy).toHaveBeenCalledWith('focusout', expect.any(Function));
  });
});
