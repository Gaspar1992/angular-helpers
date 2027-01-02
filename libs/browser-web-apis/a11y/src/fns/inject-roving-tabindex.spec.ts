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

import { injectRovingTabindex } from './inject-roving-tabindex';

function dispatchKeyOn(
  target: EventTarget,
  key: string,
  options: KeyboardEventInit = {},
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    composed: true,
    ...options,
  });
  target.dispatchEvent(event);
  return event;
}

describe('injectRovingTabindex', () => {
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
    const toolbar = document.createElement('div');
    expect(() => injectRovingTabindex(toolbar)).toThrow(/injectRovingTabindex/);
  });

  it('should return a safe no-op handle during SSR without attaching listeners', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const toolbar = document.createElement('div');
    const addSpy = vi.spyOn(toolbar, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const roving = injectRovingTabindex(toolbar, { initialIndex: 1 });
      expect(roving.activeIndex()).toBe(1);
      expect(() => roving.next()).not.toThrow();
      expect(() => roving.previous()).not.toThrow();
      expect(() => roving.first()).not.toThrow();
      expect(() => roving.last()).not.toThrow();
      expect(() => roving.setActiveIndex(0)).not.toThrow();
      expect(() => roving.focusActive()).not.toThrow();
      expect(() => roving.syncTabindex()).not.toThrow();
      expect(addSpy).not.toHaveBeenCalled();
    });
  });

  it('should manage horizontal arrow keys, Home/End, wrapping, and disabled item skipping', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const toolbar = document.createElement('div');
    const btn0 = document.createElement('button');
    const btn1 = document.createElement('button');
    btn1.disabled = true;
    const btn2 = document.createElement('button');
    btn2.setAttribute('aria-disabled', 'true');
    const btn3 = document.createElement('button');
    toolbar.append(btn0, btn1, btn2, btn3);
    root.appendChild(toolbar);

    const onChange = vi.fn();

    TestBed.runInInjectionContext(() => {
      const roving = injectRovingTabindex(toolbar, {
        orientation: 'horizontal',
        onActiveIndexChange: onChange,
      });

      expect(roving.activeIndex()).toBe(0);
      expect(btn0.getAttribute('tabindex')).toBe('0');
      expect(btn1.getAttribute('tabindex')).toBe('-1');
      expect(btn2.getAttribute('tabindex')).toBe('-1');
      expect(btn3.getAttribute('tabindex')).toBe('-1');

      // ArrowRight skips disabled btn1 and aria-disabled btn2 -> lands on btn3
      const rightEvent = dispatchKeyOn(btn0, 'ArrowRight');
      expect(rightEvent.defaultPrevented).toBe(true);
      expect(roving.activeIndex()).toBe(3);
      expect(document.activeElement).toBe(btn3);
      expect(btn0.getAttribute('tabindex')).toBe('-1');
      expect(btn3.getAttribute('tabindex')).toBe('0');
      expect(onChange).toHaveBeenCalledWith(3, btn3);

      // ArrowRight wraps back to btn0
      dispatchKeyOn(btn3, 'ArrowRight');
      expect(roving.activeIndex()).toBe(0);
      expect(document.activeElement).toBe(btn0);

      // ArrowLeft wraps to btn3
      dispatchKeyOn(btn0, 'ArrowLeft');
      expect(roving.activeIndex()).toBe(3);
      expect(document.activeElement).toBe(btn3);

      // Home -> first enabled (btn0), End -> last enabled (btn3)
      dispatchKeyOn(btn3, 'Home');
      expect(roving.activeIndex()).toBe(0);
      expect(document.activeElement).toBe(btn0);

      dispatchKeyOn(btn0, 'End');
      expect(roving.activeIndex()).toBe(3);
      expect(document.activeElement).toBe(btn3);

      // Vertical arrows are ignored in horizontal orientation
      const downEvent = dispatchKeyOn(btn3, 'ArrowDown');
      expect(downEvent.defaultPrevented).toBe(false);
      expect(roving.activeIndex()).toBe(3);

      // Modified keys (e.g. Alt+ArrowLeft) are ignored
      const altLeft = dispatchKeyOn(btn3, 'ArrowLeft', { altKey: true });
      expect(altLeft.defaultPrevented).toBe(false);
      expect(roving.activeIndex()).toBe(3);
    });
  });

  it('should support vertical orientation and loop: false clamping', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const menu = document.createElement('div');
    const items = [0, 1, 2].map(() => {
      const btn = document.createElement('button');
      menu.appendChild(btn);
      return btn;
    });
    root.appendChild(menu);

    TestBed.runInInjectionContext(() => {
      const roving = injectRovingTabindex(menu, {
        orientation: 'vertical',
        loop: false,
      });

      expect(roving.activeIndex()).toBe(0);

      // ArrowUp at 0 with loop: false stays at 0
      dispatchKeyOn(items[0], 'ArrowUp');
      expect(roving.activeIndex()).toBe(0);

      dispatchKeyOn(items[0], 'ArrowDown');
      expect(roving.activeIndex()).toBe(1);

      dispatchKeyOn(items[1], 'ArrowDown');
      expect(roving.activeIndex()).toBe(2);

      // ArrowDown at last with loop: false stays at 2
      dispatchKeyOn(items[2], 'ArrowDown');
      expect(roving.activeIndex()).toBe(2);

      // Horizontal arrows ignored in vertical mode
      const rightEv = dispatchKeyOn(items[2], 'ArrowRight');
      expect(rightEv.defaultPrevented).toBe(false);
    });
  });

  it('should support grid orientation with columns signal', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const grid = document.createElement('div');
    const cells = Array.from({ length: 6 }, () => {
      const cell = document.createElement('button');
      grid.appendChild(cell);
      return cell;
    });
    root.appendChild(grid);

    const cols = signal(3);

    TestBed.runInInjectionContext(() => {
      const roving = injectRovingTabindex(grid, {
        orientation: 'grid',
        columns: cols,
      });

      expect(roving.activeIndex()).toBe(0);

      // Move right in row 0
      dispatchKeyOn(cells[0], 'ArrowRight');
      expect(roving.activeIndex()).toBe(1);

      // Move down by 3 columns -> index 4
      dispatchKeyOn(cells[1], 'ArrowDown');
      expect(roving.activeIndex()).toBe(4);
      expect(document.activeElement).toBe(cells[4]);

      // Move up by 3 columns -> index 1
      dispatchKeyOn(cells[4], 'ArrowUp');
      expect(roving.activeIndex()).toBe(1);

      // Wrapping down from 4 wraps to 1
      dispatchKeyOn(cells[1], 'ArrowDown');
      dispatchKeyOn(cells[4], 'ArrowDown');
      expect(roving.activeIndex()).toBe(1);
    });
  });

  it('should reverse horizontal arrow keys in RTL direction', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const toolbar = document.createElement('div');
    toolbar.setAttribute('dir', 'rtl');
    const btn0 = document.createElement('button');
    const btn1 = document.createElement('button');
    const btn2 = document.createElement('button');
    toolbar.append(btn0, btn1, btn2);
    root.appendChild(toolbar);

    TestBed.runInInjectionContext(() => {
      const roving = injectRovingTabindex(toolbar, {
        orientation: 'horizontal',
        direction: 'auto',
      });

      expect(roving.activeIndex()).toBe(0);

      // In RTL, ArrowLeft advances (+1)
      dispatchKeyOn(btn0, 'ArrowLeft');
      expect(roving.activeIndex()).toBe(1);
      expect(document.activeElement).toBe(btn1);

      // In RTL, ArrowRight goes backwards (-1)
      dispatchKeyOn(btn1, 'ArrowRight');
      expect(roving.activeIndex()).toBe(0);
      expect(document.activeElement).toBe(btn0);
    });
  });

  it('should sync activeIndex on focusin, support Shadow DOM, and expose programmatic controls', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const btn0 = document.createElement('button');
    const btn1 = document.createElement('button');
    const btn2 = document.createElement('button');
    shadow.append(btn0, btn1, btn2);
    root.appendChild(host);

    TestBed.runInInjectionContext(() => {
      const roving = injectRovingTabindex(new ElementRef(host));

      expect(roving.activeIndex()).toBe(0);
      expect(btn0.getAttribute('tabindex')).toBe('0');

      // Focusing btn2 directly updates activeIndex via focusin
      btn2.focus();
      expect(roving.activeIndex()).toBe(2);
      expect(btn2.getAttribute('tabindex')).toBe('0');
      expect(btn0.getAttribute('tabindex')).toBe('-1');

      // Programmatic helpers
      roving.first();
      expect(roving.activeIndex()).toBe(0);
      expect(shadow.activeElement).toBe(btn0);

      roving.next();
      expect(roving.activeIndex()).toBe(1);

      roving.previous();
      expect(roving.activeIndex()).toBe(0);

      roving.last();
      expect(roving.activeIndex()).toBe(2);

      roving.setActiveIndex(1, { focus: true });
      expect(roving.activeIndex()).toBe(1);
      expect(shadow.activeElement).toBe(btn1);
    });
  });

  it('should attach listeners outside NgZone by default and clean up on DestroyRef', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ngZone = TestBed.inject(NgZone);
    const runOutsideSpy = vi.spyOn(ngZone, 'runOutsideAngular');
    const runInsideSpy = vi.spyOn(ngZone, 'run');

    const toolbar = document.createElement('div');
    const btn0 = document.createElement('button');
    const btn1 = document.createElement('button');
    toolbar.append(btn0, btn1);
    root.appendChild(toolbar);

    const removeSpy = vi.spyOn(toolbar, 'removeEventListener');
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const roving = runInInjectionContext(childInjector as Injector, () =>
      injectRovingTabindex(toolbar),
    );

    expect(runOutsideSpy).toHaveBeenCalled();

    dispatchKeyOn(btn0, 'ArrowRight');
    expect(roving.activeIndex()).toBe(1);
    expect(runInsideSpy).toHaveBeenCalled();

    childInjector.destroy();
    expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('focusin', expect.any(Function));
  });
});
