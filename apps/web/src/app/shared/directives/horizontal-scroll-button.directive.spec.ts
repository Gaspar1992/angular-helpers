import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HorizontalScrollButtonDirective } from './horizontal-scroll-button.directive';
import {
  HorizontalScrollStripDirective,
  type HorizontalScrollDirection,
} from './horizontal-scroll-strip.directive';

function mockHorizontalScrollMetrics(
  el: HTMLElement,
  metrics: { clientWidth: number; scrollWidth: number; scrollLeft: number },
): void {
  Object.defineProperty(el, 'clientWidth', {
    configurable: true,
    value: metrics.clientWidth,
  });
  Object.defineProperty(el, 'scrollWidth', {
    configurable: true,
    value: metrics.scrollWidth,
  });
  Object.defineProperty(el, 'scrollLeft', {
    configurable: true,
    writable: true,
    value: metrics.scrollLeft,
  });
}

@Component({
  imports: [HorizontalScrollStripDirective, HorizontalScrollButtonDirective],
  template: `
    <button
      type="button"
      data-testid="scroll-left"
      aria-label="Scroll strip left"
      [appHorizontalScrollButton]="strip"
      direction="left"
    >
      Left
    </button>

    <div #stripEl appHorizontalScroll #strip="appHorizontalScroll">
      <span>Item 1</span>
      <span>Item 2</span>
    </div>

    <button
      type="button"
      data-testid="scroll-right"
      aria-label="Scroll strip right"
      [appHorizontalScrollButton]="strip"
      direction="right"
    >
      Right
    </button>

    <button
      type="button"
      data-testid="scroll-dynamic"
      aria-label="Scroll strip dynamically"
      [appHorizontalScrollButton]="strip"
      [direction]="dynamicDirection()"
    >
      Dynamic
    </button>
  `,
})
class TestHostComponent {
  readonly dynamicDirection = signal<HorizontalScrollDirection>('right');
  readonly stripDirective = viewChild.required<HorizontalScrollStripDirective>('strip');
}

describe('HorizontalScrollButtonDirective', () => {
  const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reactively toggles aria-disabled without ever setting native disabled', async () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const stripEl = el.querySelector('div') as HTMLElement;
    const leftBtn = el.querySelector<HTMLButtonElement>('[data-testid="scroll-left"]')!;
    const rightBtn = el.querySelector<HTMLButtonElement>('[data-testid="scroll-right"]')!;

    // No overflow initially -> both aria-disabled="true", never native disabled
    mockHorizontalScrollMetrics(stripEl, { clientWidth: 300, scrollWidth: 250, scrollLeft: 0 });
    fixture.componentInstance.stripDirective().refresh();
    fixture.detectChanges();

    expect(leftBtn.disabled).toBe(false);
    expect(leftBtn.hasAttribute('disabled')).toBe(false);
    expect(leftBtn.getAttribute('aria-disabled')).toBe('true');
    expect(leftBtn.getAttribute('aria-label')).toBe('Scroll strip left');
    expect(leftBtn.type).toBe('button');

    expect(rightBtn.disabled).toBe(false);
    expect(rightBtn.hasAttribute('disabled')).toBe(false);
    expect(rightBtn.getAttribute('aria-disabled')).toBe('true');
    expect(rightBtn.getAttribute('aria-label')).toBe('Scroll strip right');
    expect(rightBtn.type).toBe('button');

    // Overflow at start -> left aria-disabled, right enabled
    mockHorizontalScrollMetrics(stripEl, { clientWidth: 200, scrollWidth: 500, scrollLeft: 0 });
    stripEl.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(leftBtn.disabled).toBe(false);
    expect(leftBtn.getAttribute('aria-disabled')).toBe('true');
    expect(rightBtn.disabled).toBe(false);
    expect(rightBtn.getAttribute('aria-disabled')).toBeNull();

    // Mid-scroll -> both enabled
    stripEl.scrollLeft = 150;
    stripEl.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(leftBtn.getAttribute('aria-disabled')).toBeNull();
    expect(rightBtn.getAttribute('aria-disabled')).toBeNull();

    // End boundary -> left enabled, right aria-disabled
    stripEl.scrollLeft = 300;
    stripEl.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(leftBtn.getAttribute('aria-disabled')).toBeNull();
    expect(rightBtn.disabled).toBe(false);
    expect(rightBtn.hasAttribute('disabled')).toBe(false);
    expect(rightBtn.getAttribute('aria-disabled')).toBe('true');
  });

  it('guards clicks at boundaries with preventDefault and calls scrollByDirection only when scrollable', async () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const stripEl = el.querySelector('div') as HTMLElement;
    const leftBtn = el.querySelector<HTMLButtonElement>('[data-testid="scroll-left"]')!;
    const rightBtn = el.querySelector<HTMLButtonElement>('[data-testid="scroll-right"]')!;
    const stripDirective = fixture.componentInstance.stripDirective();

    mockHorizontalScrollMetrics(stripEl, { clientWidth: 200, scrollWidth: 340, scrollLeft: 0 });
    const scrollBySpy = vi.fn((options?: ScrollToOptions) => {
      const delta = options?.left ?? 0;
      const maxScroll = stripEl.scrollWidth - stripEl.clientWidth;
      stripEl.scrollLeft = Math.max(0, Math.min(maxScroll, stripEl.scrollLeft + delta));
    });
    stripEl.scrollBy = scrollBySpy as unknown as typeof stripEl.scrollBy;
    stripEl.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    const scrollDirSpy = vi.spyOn(stripDirective, 'scrollByDirection');

    // At left boundary: clicking left button prevents default and does not call scrollByDirection
    const disabledLeftEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    leftBtn.dispatchEvent(disabledLeftEvent);
    fixture.detectChanges();

    expect(disabledLeftEvent.defaultPrevented).toBe(true);
    expect(scrollDirSpy).not.toHaveBeenCalled();

    // Clicking right button scrolls right to the end boundary (step = max(120, round(200 * 0.7)) = 140)
    const enabledRightEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    rightBtn.dispatchEvent(enabledRightEvent);
    fixture.detectChanges();

    expect(enabledRightEvent.defaultPrevented).toBe(false);
    expect(scrollDirSpy).toHaveBeenCalledTimes(1);
    expect(scrollDirSpy).toHaveBeenCalledWith('right');
    expect(stripEl.scrollLeft).toBe(140);
    expect(rightBtn.getAttribute('aria-disabled')).toBe('true');

    // Clicking right button again at right boundary prevents default and does not call scrollByDirection
    scrollDirSpy.mockClear();
    const disabledRightEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    rightBtn.dispatchEvent(disabledRightEvent);
    fixture.detectChanges();

    expect(disabledRightEvent.defaultPrevented).toBe(true);
    expect(scrollDirSpy).not.toHaveBeenCalled();

    // Clicking left button scrolls back to start
    const enabledLeftEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    leftBtn.dispatchEvent(enabledLeftEvent);
    fixture.detectChanges();

    expect(enabledLeftEvent.defaultPrevented).toBe(false);
    expect(scrollDirSpy).toHaveBeenCalledTimes(1);
    expect(scrollDirSpy).toHaveBeenCalledWith('left');
    expect(stripEl.scrollLeft).toBe(0);
    expect(leftBtn.getAttribute('aria-disabled')).toBe('true');
  });

  it('retains keyboard focus on the button when activation reaches a strip edge', async () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const stripEl = el.querySelector('div') as HTMLElement;
      const rightBtn = el.querySelector<HTMLButtonElement>('[data-testid="scroll-right"]')!;

      mockHorizontalScrollMetrics(stripEl, { clientWidth: 200, scrollWidth: 320, scrollLeft: 0 });
      stripEl.scrollBy = vi.fn((options?: ScrollToOptions) => {
        const delta = options?.left ?? 0;
        const maxScroll = stripEl.scrollWidth - stripEl.clientWidth;
        stripEl.scrollLeft = Math.max(0, Math.min(maxScroll, stripEl.scrollLeft + delta));
      }) as unknown as typeof stripEl.scrollBy;

      stripEl.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      rightBtn.focus();
      expect(document.activeElement).toBe(rightBtn);

      rightBtn.click();
      fixture.detectChanges();

      expect(stripEl.scrollLeft).toBe(120);
      expect(rightBtn.getAttribute('aria-disabled')).toBe('true');
      expect(rightBtn.disabled).toBe(false);
      expect(document.activeElement).toBe(rightBtn);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('reacts to dynamic direction input changes', async () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const stripEl = el.querySelector('div') as HTMLElement;
    const dynamicBtn = el.querySelector<HTMLButtonElement>('[data-testid="scroll-dynamic"]')!;

    mockHorizontalScrollMetrics(stripEl, { clientWidth: 200, scrollWidth: 500, scrollLeft: 0 });
    stripEl.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    // Direction is 'right' at scrollLeft=0 -> enabled
    expect(dynamicBtn.getAttribute('aria-disabled')).toBeNull();

    // Switch direction to 'left' at scrollLeft=0 -> aria-disabled="true"
    fixture.componentInstance.dynamicDirection.set('left');
    fixture.detectChanges();
    expect(dynamicBtn.getAttribute('aria-disabled')).toBe('true');
  });
});
