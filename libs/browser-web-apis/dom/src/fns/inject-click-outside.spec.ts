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

  it('should match ignored CSS selectors without calling document.querySelectorAll', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const querySelectorAllSpy = vi.spyOn(document, 'querySelectorAll');

    const target = document.createElement('div');
    const ignoredParent = document.createElement('div');
    ignoredParent.className = 'ignore-me';
    const ignoredChild = document.createElement('span');
    ignoredParent.appendChild(ignoredChild);

    const shadowHost = document.createElement('div');
    const shadowRoot = shadowHost.attachShadow({ mode: 'open' });
    const shadowIgnored = document.createElement('button');
    shadowIgnored.className = 'shadow-ignore';
    shadowRoot.appendChild(shadowIgnored);

    const outsideEl = document.createElement('button');
    container.append(target, ignoredParent, shadowHost, outsideEl);

    const handler = vi.fn();

    TestBed.runInInjectionContext(() => {
      injectClickOutside(target, handler, {
        ignore: ['.ignore-me', '.shadow-ignore', ''],
      });

      ignoredParent.click();
      ignoredChild.click();
      shadowIgnored.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      expect(handler).not.toHaveBeenCalled();

      outsideEl.click();
      expect(handler).toHaveBeenCalledTimes(1);
      expect(querySelectorAllSpy).not.toHaveBeenCalled();
    });
  });

  it('should fall back to closest() when composedPath() is empty on synthetic events', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const querySelectorAllSpy = vi.spyOn(document, 'querySelectorAll');

    const target = document.createElement('div');
    const ignoredParent = document.createElement('div');
    ignoredParent.className = 'ignore-me';
    const ignoredChild = document.createElement('span');
    const textNode = document.createTextNode('label');
    ignoredChild.appendChild(textNode);
    ignoredParent.appendChild(ignoredChild);
    const outsideEl = document.createElement('button');
    container.append(target, ignoredParent, outsideEl);

    const handler = vi.fn();

    const dispatchWithEmptyPath = (node: EventTarget): void => {
      const event = new MouseEvent('click', { bubbles: true });
      vi.spyOn(event, 'composedPath').mockReturnValue([]);
      node.dispatchEvent(event);
    };

    TestBed.runInInjectionContext(() => {
      injectClickOutside(target, handler, {
        ignore: ['.ignore-me'],
      });

      dispatchWithEmptyPath(ignoredChild);
      dispatchWithEmptyPath(textNode);
      expect(handler).not.toHaveBeenCalled();

      dispatchWithEmptyPath(outsideEl);
      expect(handler).toHaveBeenCalledTimes(1);
      expect(querySelectorAllSpy).not.toHaveBeenCalled();
    });
  });

  it('should attach outside NgZone and only re-enter NgZone for true outside clicks', () => {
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

    const originalAdd = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation(((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      if (type === 'click') {
        attachedOutsideAngular = insideRunOutside;
      }
      originalAdd(type, listener, options);
    }) as typeof document.addEventListener);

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

    const target = document.createElement('div');
    const ignoredEl = document.createElement('div');
    ignoredEl.className = 'ignore-me';
    const outsideEl = document.createElement('button');
    container.append(target, ignoredEl, outsideEl);

    const targetSignal = signal<Element | null>(null);

    TestBed.runInInjectionContext(() => {
      const handler = vi.fn(() => {
        handlerInsideRunStates.push(insideRun);
      });
      const stop = injectClickOutside(targetSignal, handler, {
        ignore: ['.ignore-me'],
      });

      expect(attachedOutsideAngular).toBe(true);
      runSpy.mockClear();

      // Null target -> 0 NgZone.run calls
      outsideEl.click();
      expect(handler).not.toHaveBeenCalled();
      expect(runSpy).not.toHaveBeenCalled();

      targetSignal.set(target);

      // Inside target -> 0 NgZone.run calls
      target.click();
      // Ignored selector -> 0 NgZone.run calls
      ignoredEl.click();
      expect(handler).not.toHaveBeenCalled();
      expect(runSpy).not.toHaveBeenCalled();

      // True outside click -> 1 NgZone.run call with handler executing inside NgZone.run
      outsideEl.click();
      expect(handler).toHaveBeenCalledTimes(1);
      expect(runSpy).toHaveBeenCalledTimes(1);
      expect(handlerInsideRunStates).toEqual([true]);

      stop();
    });
  });

  it('should work in zoneless environments (NgZone: null) without errors', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: null },
      ],
    });

    const target = document.createElement('div');
    const ignoredEl = document.createElement('div');
    ignoredEl.className = 'ignore-me';
    const outsideEl = document.createElement('button');
    container.append(target, ignoredEl, outsideEl);

    TestBed.runInInjectionContext(() => {
      const handler = vi.fn();
      const stop = injectClickOutside(target, handler, { ignore: ['.ignore-me'] });

      target.click();
      ignoredEl.click();
      expect(handler).not.toHaveBeenCalled();

      outsideEl.click();
      expect(handler).toHaveBeenCalledTimes(1);

      stop();
    });
  });

  it('should ignore pointer drags starting inside target and releasing outside', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    const insideChild = document.createElement('span');
    target.appendChild(insideChild);
    const outsideEl = document.createElement('button');
    container.append(target, outsideEl);

    const handler = vi.fn((_event: MouseEvent | PointerEvent) => {});
    const createPointerDown = (): Event =>
      typeof PointerEvent === 'function'
        ? new PointerEvent('pointerdown', { bubbles: true, composed: true })
        : new MouseEvent('pointerdown', { bubbles: true, composed: true });

    TestBed.runInInjectionContext(() => {
      const stop = injectClickOutside(target, handler);

      // Drag starting inside target and releasing outside should be ignored
      insideChild.dispatchEvent(createPointerDown());
      outsideEl.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(handler).not.toHaveBeenCalled();

      // Guard resets after click, so a subsequent outside click triggers handler
      outsideEl.dispatchEvent(createPointerDown());
      outsideEl.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(handler).toHaveBeenCalledTimes(1);

      stop();
    });
  });

  it('should ignore pointer drags starting on ignored elements or selectors', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    const ignoredEl = document.createElement('div');
    const ignoredBySelector = document.createElement('div');
    ignoredBySelector.className = 'ignore-drag';
    const outsideEl = document.createElement('button');
    container.append(target, ignoredEl, ignoredBySelector, outsideEl);

    const handler = vi.fn();
    const createPointerDown = (): Event =>
      typeof PointerEvent === 'function'
        ? new PointerEvent('pointerdown', { bubbles: true, composed: true })
        : new MouseEvent('pointerdown', { bubbles: true, composed: true });

    TestBed.runInInjectionContext(() => {
      const stop = injectClickOutside(target, handler, {
        ignore: [ignoredEl, '.ignore-drag'],
      });

      ignoredEl.dispatchEvent(createPointerDown());
      outsideEl.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(handler).not.toHaveBeenCalled();

      ignoredBySelector.dispatchEvent(createPointerDown());
      outsideEl.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(handler).not.toHaveBeenCalled();

      outsideEl.dispatchEvent(createPointerDown());
      outsideEl.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(handler).toHaveBeenCalledTimes(1);

      stop();
    });
  });

  it('should preserve keyboard and programmatic clicks with detail === 0 after an inside pointerdown', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    const outsideEl = document.createElement('button');
    container.append(target, outsideEl);

    const handler = vi.fn();
    const createPointerDown = (): Event =>
      typeof PointerEvent === 'function'
        ? new PointerEvent('pointerdown', { bubbles: true, composed: true })
        : new MouseEvent('pointerdown', { bubbles: true, composed: true });

    TestBed.runInInjectionContext(() => {
      const stop = injectClickOutside(target, handler);

      // Inside pointerdown without a matching click leaves shouldListen === false
      target.dispatchEvent(createPointerDown());

      // Keyboard-activated click (detail === 0) on an outside element must still fire
      outsideEl.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
      expect(handler).toHaveBeenCalledTimes(1);

      stop();
    });
  });

  it('should not attach a window blur listener when detectIframe is omitted or false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const windowAddSpy = vi.spyOn(window, 'addEventListener');
    const target = document.createElement('div');
    const iframe = document.createElement('iframe');
    container.append(target, iframe);

    const handler = vi.fn();

    TestBed.runInInjectionContext(() => {
      const stop = injectClickOutside(target, handler);
      expect(windowAddSpy).not.toHaveBeenCalledWith('blur', expect.anything(), expect.anything());
      expect(windowAddSpy).not.toHaveBeenCalledWith('blur', expect.anything());
      stop();
    });
  });

  it('should detect clicks inside outside iframes when detectIframe is true', () => {
    vi.useFakeTimers();
    try {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const target = document.createElement('div');
      const insideIframe = document.createElement('iframe');
      target.appendChild(insideIframe);

      const ignoredIframe = document.createElement('iframe');
      ignoredIframe.className = 'ignored-iframe';

      const outsideIframe = document.createElement('iframe');
      const outsideButton = document.createElement('button');
      container.append(target, ignoredIframe, outsideIframe, outsideButton);

      const receivedEvents: Array<MouseEvent | PointerEvent | FocusEvent> = [];
      const handler = vi.fn((event: MouseEvent | PointerEvent | FocusEvent) => {
        receivedEvents.push(event);
      });

      let mockActiveElement: Element | null = null;
      vi.spyOn(document, 'activeElement', 'get').mockImplementation(() => mockActiveElement);

      TestBed.runInInjectionContext(() => {
        const stop = injectClickOutside(target, handler, {
          detectIframe: true,
          ignore: ['.ignored-iframe'],
        });

        // Non-iframe activeElement -> ignored
        mockActiveElement = outsideButton;
        window.dispatchEvent(new FocusEvent('blur'));
        vi.advanceTimersByTime(0);
        expect(handler).not.toHaveBeenCalled();

        // Iframe inside target -> ignored
        mockActiveElement = insideIframe;
        window.dispatchEvent(new FocusEvent('blur'));
        vi.advanceTimersByTime(0);
        expect(handler).not.toHaveBeenCalled();

        // Ignored iframe -> ignored
        mockActiveElement = ignoredIframe;
        window.dispatchEvent(new FocusEvent('blur'));
        vi.advanceTimersByTime(0);
        expect(handler).not.toHaveBeenCalled();

        // Outside iframe -> triggers handler with FocusEvent
        mockActiveElement = outsideIframe;
        const blurEvent = new FocusEvent('blur');
        window.dispatchEvent(blurEvent);
        expect(handler).not.toHaveBeenCalled();

        vi.advanceTimersByTime(0);
        expect(handler).toHaveBeenCalledTimes(1);
        expect(receivedEvents[0]).toBe(blurEvent);

        stop();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('should traverse open Shadow DOM for detectIframe and ignore iframes inside target shadow root', () => {
    vi.useFakeTimers();
    try {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const targetHost = document.createElement('div');
      const targetShadow = targetHost.attachShadow({ mode: 'open' });
      const targetShadowIframe = document.createElement('iframe');
      targetShadow.appendChild(targetShadowIframe);

      const outsideHost = document.createElement('div');
      const outsideShadow = outsideHost.attachShadow({ mode: 'open' });
      const outsideShadowIframe = document.createElement('iframe');
      outsideShadow.appendChild(outsideShadowIframe);

      container.append(targetHost, outsideHost);

      let mockDocActive: Element | null = null;
      let mockTargetShadowActive: Element | null = null;
      let mockOutsideShadowActive: Element | null = null;
      vi.spyOn(document, 'activeElement', 'get').mockImplementation(() => mockDocActive);
      vi.spyOn(targetShadow, 'activeElement', 'get').mockImplementation(
        () => mockTargetShadowActive,
      );
      vi.spyOn(outsideShadow, 'activeElement', 'get').mockImplementation(
        () => mockOutsideShadowActive,
      );

      const handler = vi.fn();

      TestBed.runInInjectionContext(() => {
        const stop = injectClickOutside(targetHost, handler, { detectIframe: true });

        // Iframe inside target's shadow root -> treated as inside, must not fire
        mockDocActive = targetHost;
        mockTargetShadowActive = targetShadowIframe;
        window.dispatchEvent(new FocusEvent('blur'));
        vi.advanceTimersByTime(0);
        expect(handler).not.toHaveBeenCalled();

        // Iframe inside an outside shadow root -> treated as outside, must fire
        mockDocActive = outsideHost;
        mockTargetShadowActive = null;
        mockOutsideShadowActive = outsideShadowIframe;
        window.dispatchEvent(new FocusEvent('blur'));
        vi.advanceTimersByTime(0);
        expect(handler).toHaveBeenCalledTimes(1);

        stop();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('should attach window blur outside NgZone and only re-enter NgZone for outside iframes', () => {
    vi.useFakeTimers();
    try {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const ngZone = TestBed.inject(NgZone);
      let insideRunOutside = false;
      let blurAttachedOutsideAngular = false;
      let pointerDownAttachedOutsideAngular = false;

      const originalRunOutside = ngZone.runOutsideAngular.bind(ngZone);
      vi.spyOn(ngZone, 'runOutsideAngular').mockImplementation((fn) => {
        insideRunOutside = true;
        try {
          return originalRunOutside(fn);
        } finally {
          insideRunOutside = false;
        }
      });

      const originalWinAdd = window.addEventListener.bind(window);
      vi.spyOn(window, 'addEventListener').mockImplementation(((
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions,
      ) => {
        if (type === 'blur') {
          blurAttachedOutsideAngular = insideRunOutside;
        }
        originalWinAdd(type, listener, options);
      }) as typeof window.addEventListener);

      const originalDocAdd = document.addEventListener.bind(document);
      vi.spyOn(document, 'addEventListener').mockImplementation(((
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions,
      ) => {
        if (type === 'pointerdown') {
          pointerDownAttachedOutsideAngular = insideRunOutside;
        }
        originalDocAdd(type, listener, options);
      }) as typeof document.addEventListener);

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

      const target = document.createElement('div');
      const outsideIframe = document.createElement('iframe');
      const outsideButton = document.createElement('button');
      container.append(target, outsideIframe, outsideButton);

      let mockActiveElement: Element | null = outsideButton;
      vi.spyOn(document, 'activeElement', 'get').mockImplementation(() => mockActiveElement);

      TestBed.runInInjectionContext(() => {
        const handler = vi.fn(() => {
          handlerInsideRunStates.push(insideRun);
        });
        const stop = injectClickOutside(target, handler, { detectIframe: true });

        expect(blurAttachedOutsideAngular).toBe(true);
        expect(pointerDownAttachedOutsideAngular).toBe(true);
        runSpy.mockClear();

        // Blur to non-iframe -> 0 NgZone.run calls
        window.dispatchEvent(new FocusEvent('blur'));
        vi.advanceTimersByTime(0);
        expect(handler).not.toHaveBeenCalled();
        expect(runSpy).not.toHaveBeenCalled();

        // Blur to outside iframe -> 1 NgZone.run call
        mockActiveElement = outsideIframe;
        window.dispatchEvent(new FocusEvent('blur'));
        vi.advanceTimersByTime(0);
        expect(handler).toHaveBeenCalledTimes(1);
        expect(runSpy).toHaveBeenCalledTimes(1);
        expect(handlerInsideRunStates).toEqual([true]);

        stop();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('should cancel pending blur timeout on manual stop() and on DestroyRef destroy', () => {
    vi.useFakeTimers();
    try {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const target = document.createElement('div');
      const outsideIframe = document.createElement('iframe');
      container.append(target, outsideIframe);

      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(outsideIframe);

      // 1. Manual stop() cancels pending blur timeout
      const handler1 = vi.fn();
      TestBed.runInInjectionContext(() => {
        const stop = injectClickOutside(target, handler1, { detectIframe: true });
        window.dispatchEvent(new FocusEvent('blur'));
        stop();
        vi.advanceTimersByTime(0);
        expect(handler1).not.toHaveBeenCalled();
      });

      // 2. DestroyRef destroy cancels pending blur timeout
      const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
      const handler2 = vi.fn();
      injectClickOutside(target, handler2, {
        detectIframe: true,
        injector: childInjector as Injector,
      });

      window.dispatchEvent(new FocusEvent('blur'));
      childInjector.destroy();
      vi.advanceTimersByTime(0);
      expect(handler2).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
