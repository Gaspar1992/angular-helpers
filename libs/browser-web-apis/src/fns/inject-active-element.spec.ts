import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectActiveElement } from './inject-active-element';

describe('injectActiveElement', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectActiveElement()).toThrow(/injectActiveElement/);
  });

  it('should return null during SSR without attaching listeners', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addSpy = vi.spyOn(document, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const active = injectActiveElement();
      expect(active()).toBeNull();
      expect(addSpy).not.toHaveBeenCalled();
    });
  });

  it('should track focusin and focusout changes reactively in the browser', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const input1 = document.createElement('input');
    const input2 = document.createElement('input');
    container.append(input1, input2);

    TestBed.runInInjectionContext(() => {
      const active = injectActiveElement();

      input1.focus();
      document.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(active()).toBe(input1);

      // Moving focus to input2: focusout with relatedTarget should not clear before focusin
      input1.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: input2 }));
      expect(active()).toBe(input1);

      input2.focus();
      document.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(active()).toBe(input2);

      // Blurring completely (relatedTarget: null) updates to current document.activeElement
      input2.blur();
      document.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      expect(active()).toBe(document.body);
    });
  });

  it('should traverse open shadow roots when deep is true and stop at host when deep is false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowInput = document.createElement('input');
    shadow.appendChild(shadowInput);
    container.appendChild(host);

    // Mock document.activeElement -> host and shadow.activeElement -> shadowInput
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(host);
    vi.spyOn(shadow, 'activeElement', 'get').mockReturnValue(shadowInput);

    const injector = TestBed.inject(Injector);
    const deepActive = injectActiveElement({ deep: true, injector });
    const shallowActive = injectActiveElement({ deep: false, injector });

    expect(deepActive()).toBe(shadowInput);
    expect(shallowActive()).toBe(host);
  });

  it('should clean up focusin and focusout listeners on DestroyRef destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));

    runInInjectionContext(childInjector, () => {
      injectActiveElement();
    });

    childInjector.destroy();

    expect(removeSpy).toHaveBeenCalledWith('focusin', expect.any(Function), { passive: true });
    expect(removeSpy).toHaveBeenCalledWith('focusout', expect.any(Function), { passive: true });
  });
});
