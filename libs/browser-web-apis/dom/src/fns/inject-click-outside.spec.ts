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
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { injectClickOutside } from './inject-click-outside';

describe('injectClickOutside', () => {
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
    const el = document.createElement('div');
    expect(() => injectClickOutside(el, () => {})).toThrow(/injectClickOutside/);
  });

  it('should invoke handler on outside clicks and ignore inside clicks', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    const insideChild = document.createElement('button');
    const outsideEl = document.createElement('button');
    target.appendChild(insideChild);
    container.appendChild(target);
    container.appendChild(outsideEl);

    const handler = vi.fn();

    TestBed.runInInjectionContext(() => {
      const stop = injectClickOutside(new ElementRef(target), handler);

      // Clicking target or its child should not trigger handler
      target.click();
      insideChild.click();
      expect(handler).not.toHaveBeenCalled();

      // Clicking outside should trigger handler
      outsideEl.click();
      expect(handler).toHaveBeenCalledTimes(1);

      // Manual stop should prevent further calls
      stop();
      outsideEl.click();
      expect(handler).toHaveBeenCalledTimes(1);
    });
  });

  it('should support reactive Signal element targets', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el1 = document.createElement('div');
    const el2 = document.createElement('div');
    const outsideEl = document.createElement('div');
    container.append(el1, el2, outsideEl);

    const targetSignal = signal<Element | ElementRef<Element> | null>(null);
    const handler = vi.fn();

    TestBed.runInInjectionContext(() => {
      injectClickOutside(targetSignal, handler);

      // Null target -> no-op
      outsideEl.click();
      expect(handler).not.toHaveBeenCalled();

      targetSignal.set(el1);
      el1.click();
      expect(handler).not.toHaveBeenCalled();
      el2.click();
      expect(handler).toHaveBeenCalledTimes(1);

      // Switch signal target to el2
      targetSignal.set(new ElementRef(el2));
      el2.click();
      expect(handler).toHaveBeenCalledTimes(1);
      el1.click();
      expect(handler).toHaveBeenCalledTimes(2);
    });
  });

  it('should ignore clicks on configured ignore elements, signals, and CSS selectors', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    const ignoredByEl = document.createElement('button');
    const ignoredBySignalEl = document.createElement('button');
    const ignoredBySelector = document.createElement('div');
    ignoredBySelector.className = 'ignore-me';
    const ignoredBySelectorChild = document.createElement('span');
    ignoredBySelector.appendChild(ignoredBySelectorChild);
    const outsideEl = document.createElement('button');

    container.append(target, ignoredByEl, ignoredBySignalEl, ignoredBySelector, outsideEl);

    const ignoredSignal = signal<Element | null>(ignoredBySignalEl);
    const handler = vi.fn();

    TestBed.runInInjectionContext(() => {
      injectClickOutside(target, handler, {
        ignore: [ignoredByEl, ignoredSignal, '.ignore-me'],
      });

      ignoredByEl.click();
      ignoredBySignalEl.click();
      ignoredBySelector.click();
      ignoredBySelectorChild.click();
      expect(handler).not.toHaveBeenCalled();

      outsideEl.click();
      expect(handler).toHaveBeenCalledTimes(1);
    });
  });

  it('should handle Shadow DOM events using composedPath()', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const host = document.createElement('div');
    const shadowRoot = host.attachShadow({ mode: 'open' });
    const shadowInner = document.createElement('button');
    const outsideEl = document.createElement('button');
    shadowRoot.appendChild(shadowInner);
    container.append(host, outsideEl);

    const handler = vi.fn();

    TestBed.runInInjectionContext(() => {
      injectClickOutside(host, handler);

      // Composed click originating inside shadow DOM should be treated as inside
      shadowInner.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      expect(handler).not.toHaveBeenCalled();

      // Click outside the shadow host triggers handler
      outsideEl.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      expect(handler).toHaveBeenCalledTimes(1);
    });
  });

  it('should support custom injector and clean up on DestroyRef destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    const outsideEl = document.createElement('div');
    container.append(target, outsideEl);

    const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const handler = vi.fn();

    injectClickOutside(target, handler, { injector: childInjector as Injector });

    outsideEl.click();
    expect(handler).toHaveBeenCalledTimes(1);

    childInjector.destroy();
    outsideEl.click();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should be a safe no-op during SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addSpy = vi.spyOn(document, 'addEventListener');
    const target = document.createElement('div');
    const handler = vi.fn();

    TestBed.runInInjectionContext(() => {
      const stop = injectClickOutside(target, handler);
      expect(addSpy).not.toHaveBeenCalled();
      expect(() => stop()).not.toThrow();
    });

    runInInjectionContext(TestBed.inject(EnvironmentInjector), () => {
      expect(handler).not.toHaveBeenCalled();
    });
  });
});
