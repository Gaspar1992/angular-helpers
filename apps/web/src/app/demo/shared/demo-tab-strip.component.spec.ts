import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DemoTabStripComponent, type DemoTabItem } from './demo-tab-strip.component';

type TestTabId = 'alpha' | 'beta' | 'gamma' | 'delta';

const TEST_TABS: readonly DemoTabItem<TestTabId>[] = [
  { id: 'alpha', icon: '🛡️', label: 'Crypto in Worker' },
  { id: 'beta', icon: '👥', label: 'Multi-Tab Sync' },
  { id: 'gamma', icon: '⚡', label: 'TOON vs JSON' },
  { id: 'delta', icon: '📦', label: 'Entity Store' },
];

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
  imports: [DemoTabStripComponent],
  template: `
    <app-demo-tab-strip
      [tabs]="tabs"
      [activeTab]="activeTab()"
      ariaLabel="Demo sections"
      tabIdPrefix="demo-tab-"
      panelIdPrefix="demo-panel-"
      [compact]="compact()"
      [scrollable]="scrollable()"
      (tabChange)="onTabChange($event)"
    />
  `,
})
class DemoTabStripHostComponent {
  readonly tabs = TEST_TABS;
  readonly activeTab = signal<TestTabId>('alpha');
  readonly compact = signal(false);
  readonly scrollable = signal(false);
  readonly changes: TestTabId[] = [];

  onTabChange(tab: TestTabId): void {
    this.changes.push(tab);
    this.activeTab.set(tab);
  }
}

describe('DemoTabStripComponent', () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  afterEach(() => {
    if (originalResizeObserver === undefined) {
      delete (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    } else {
      globalThis.ResizeObserver = originalResizeObserver;
    }
    vi.restoreAllMocks();
  });

  it('hides scroll buttons when all tabs fit without horizontal overflow', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(DemoTabStripHostComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]');
    expect(tablist).toBeTruthy();

    mockHorizontalScrollMetrics(tablist!, { clientWidth: 768, scrollWidth: 620, scrollLeft: 0 });
    tablist!.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="tab-scroll-left"]')).toBeNull();
    expect(host.querySelector('[data-testid="tab-scroll-right"]')).toBeNull();
  });

  it('renders external scroll buttons with accessible labels and disabled boundary states when overflowing', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(DemoTabStripHostComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]');
    expect(tablist).toBeTruthy();

    // Start boundary: left disabled, right enabled
    mockHorizontalScrollMetrics(tablist!, { clientWidth: 280, scrollWidth: 640, scrollLeft: 0 });
    tablist!.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    const leftBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-left"]');
    const rightBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-right"]');
    expect(leftBtn).toBeTruthy();
    expect(rightBtn).toBeTruthy();
    expect(leftBtn?.getAttribute('aria-label')).toBe('Scroll tabs left');
    expect(rightBtn?.getAttribute('aria-label')).toBe('Scroll tabs right');
    expect(tablist!.contains(leftBtn!)).toBe(false);
    expect(tablist!.contains(rightBtn!)).toBe(false);
    expect(leftBtn?.disabled).toBe(false);
    expect(leftBtn?.getAttribute('aria-disabled')).toBe('true');
    expect(rightBtn?.disabled).toBe(false);
    expect(rightBtn?.getAttribute('aria-disabled')).toBeNull();

    // Mid-scroll: both enabled
    tablist!.scrollLeft = 140;
    tablist!.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(leftBtn?.disabled).toBe(false);
    expect(leftBtn?.getAttribute('aria-disabled')).toBeNull();
    expect(rightBtn?.disabled).toBe(false);
    expect(rightBtn?.getAttribute('aria-disabled')).toBeNull();

    // End boundary within 1px tolerance (359.5 + 280 >= 640 - 1): left enabled, right aria-disabled
    tablist!.scrollLeft = 359.5;
    tablist!.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(leftBtn?.disabled).toBe(false);
    expect(leftBtn?.getAttribute('aria-disabled')).toBeNull();
    expect(rightBtn?.disabled).toBe(false);
    expect(rightBtn?.getAttribute('aria-disabled')).toBe('true');
  });

  it('scrolls the tablist smoothly without changing the active tab when clicking scroll buttons', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(DemoTabStripHostComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]');
    expect(tablist).toBeTruthy();

    mockHorizontalScrollMetrics(tablist!, { clientWidth: 280, scrollWidth: 640, scrollLeft: 0 });
    const scrollBySpy = vi.fn((options?: ScrollToOptions) => {
      const delta = options?.left ?? 0;
      const maxScrollLeft = tablist!.scrollWidth - tablist!.clientWidth;
      tablist!.scrollLeft = Math.max(0, Math.min(maxScrollLeft, tablist!.scrollLeft + delta));
    });
    tablist!.scrollBy = scrollBySpy as unknown as typeof tablist.scrollBy;

    tablist!.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    const leftBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-left"]')!;
    const rightBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-right"]')!;

    // Expected step = max(120, round(280 * 0.7)) = 196
    rightBtn.click();
    fixture.detectChanges();

    expect(scrollBySpy).toHaveBeenCalledWith({ left: 196, behavior: 'smooth' });
    expect(tablist!.scrollLeft).toBe(196);
    expect(fixture.componentInstance.activeTab()).toBe('alpha');
    expect(fixture.componentInstance.changes).toEqual([]);
    expect(leftBtn.disabled).toBe(false);
    expect(leftBtn.getAttribute('aria-disabled')).toBeNull();

    // Click left button -> returns to scrollLeft === 0 and marks left button aria-disabled
    leftBtn.click();
    fixture.detectChanges();

    expect(scrollBySpy).toHaveBeenLastCalledWith({ left: -196, behavior: 'smooth' });
    expect(tablist!.scrollLeft).toBe(0);
    expect(fixture.componentInstance.activeTab()).toBe('alpha');
    expect(fixture.componentInstance.changes).toEqual([]);
    expect(leftBtn.disabled).toBe(false);
    expect(leftBtn.getAttribute('aria-disabled')).toBe('true');
  });

  it('retains focus on scroll buttons at boundaries and ignores activation while aria-disabled', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(DemoTabStripHostComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]')!;
      mockHorizontalScrollMetrics(tablist, { clientWidth: 280, scrollWidth: 420, scrollLeft: 0 });
      const scrollBySpy = vi.fn((options?: ScrollToOptions) => {
        const delta = options?.left ?? 0;
        const maxScrollLeft = tablist.scrollWidth - tablist.clientWidth;
        tablist.scrollLeft = Math.max(0, Math.min(maxScrollLeft, tablist.scrollLeft + delta));
      });
      tablist.scrollBy = scrollBySpy as unknown as typeof tablist.scrollBy;

      tablist.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      const leftBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-left"]')!;
      const rightBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-right"]')!;

      // At left boundary: leftBtn is aria-disabled and ignores clicks while keeping focus
      leftBtn.focus();
      expect(document.activeElement).toBe(leftBtn);
      const disabledLeftEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      leftBtn.dispatchEvent(disabledLeftEvent);
      fixture.detectChanges();

      expect(disabledLeftEvent.defaultPrevented).toBe(true);
      expect(scrollBySpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(leftBtn);

      // Focus rightBtn and scroll to right boundary: focus stays on rightBtn
      rightBtn.focus();
      expect(document.activeElement).toBe(rightBtn);

      rightBtn.click();
      fixture.detectChanges();

      expect(tablist.scrollLeft).toBe(140);
      expect(rightBtn.getAttribute('aria-disabled')).toBe('true');
      expect(rightBtn.hasAttribute('disabled')).toBe(false);
      expect(document.activeElement).toBe(rightBtn);

      // Activating aria-disabled rightBtn is a no-op
      scrollBySpy.mockClear();
      const disabledRightEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      rightBtn.dispatchEvent(disabledRightEvent);
      fixture.detectChanges();

      expect(disabledRightEvent.defaultPrevented).toBe(true);
      expect(scrollBySpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(rightBtn);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('falls back to updating scrollLeft directly when scrollBy is unavailable', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(DemoTabStripHostComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]')!;

    mockHorizontalScrollMetrics(tablist, { clientWidth: 150, scrollWidth: 500, scrollLeft: 0 });
    Object.defineProperty(tablist, 'scrollBy', { configurable: true, value: undefined });

    tablist.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    const rightBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-right"]')!;
    rightBtn.click();
    fixture.detectChanges();

    // step = max(120, round(150 * 0.7)) = 120
    expect(tablist.scrollLeft).toBe(120);
    expect(fixture.componentInstance.activeTab()).toBe('alpha');
  });

  it('updates overflow state via ResizeObserver and disconnects on destroy', () => {
    const instances: Array<{
      callback: ResizeObserverCallback;
      observed: Element[];
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];

    class MockResizeObserver {
      private readonly record: {
        callback: ResizeObserverCallback;
        observed: Element[];
        disconnect: ReturnType<typeof vi.fn>;
      };

      constructor(cb: ResizeObserverCallback) {
        this.record = { callback: cb, observed: [], disconnect: vi.fn() };
        instances.push(this.record);
      }

      observe(target: Element): void {
        this.record.observed.push(target);
      }

      unobserve(): void {
        // no-op
      }

      disconnect(): void {
        this.record.disconnect();
      }
    }

    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    const fixture = TestBed.createComponent(DemoTabStripHostComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]')!;
    const observer = instances.find((entry) => entry.observed.includes(tablist));
    expect(observer).toBeTruthy();

    mockHorizontalScrollMetrics(tablist, { clientWidth: 280, scrollWidth: 640, scrollLeft: 0 });
    observer!.callback([], {} as ResizeObserver);
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="tab-scroll-right"]')).toBeTruthy();

    mockHorizontalScrollMetrics(tablist, { clientWidth: 768, scrollWidth: 640, scrollLeft: 0 });
    observer!.callback([], {} as ResizeObserver);
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="tab-scroll-left"]')).toBeNull();
    expect(host.querySelector('[data-testid="tab-scroll-right"]')).toBeNull();

    fixture.destroy();
    expect(observer!.disconnect).toHaveBeenCalledTimes(1);
  });

  it('supports horizontal keyboard roving focus, updates ARIA attributes, and scrolls active tab into view', () => {
    const fixture = TestBed.createComponent(DemoTabStripHostComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]')!;
    const alphaTab = host.querySelector<HTMLButtonElement>('#demo-tab-alpha')!;
    const betaTab = host.querySelector<HTMLButtonElement>('#demo-tab-beta')!;
    const deltaTab = host.querySelector<HTMLButtonElement>('#demo-tab-delta')!;

    expect(alphaTab.getAttribute('aria-selected')).toBe('true');
    expect(alphaTab.getAttribute('tabindex')).toBe('0');
    expect(alphaTab.getAttribute('aria-controls')).toBe('demo-panel-alpha');
    expect(betaTab.getAttribute('aria-selected')).toBe('false');
    expect(betaTab.getAttribute('tabindex')).toBe('-1');
    expect(betaTab.getAttribute('aria-controls')).toBeNull();

    const betaScrollSpy = vi.fn();
    betaTab.scrollIntoView = betaScrollSpy;
    alphaTab.focus();

    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    expect(fixture.componentInstance.activeTab()).toBe('beta');
    expect(betaTab.getAttribute('aria-selected')).toBe('true');
    expect(betaTab.getAttribute('tabindex')).toBe('0');
    expect(betaTab.getAttribute('aria-controls')).toBe('demo-panel-beta');
    expect(betaScrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });

    const deltaScrollSpy = vi.fn();
    deltaTab.scrollIntoView = deltaScrollSpy;
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    fixture.detectChanges();

    expect(fixture.componentInstance.activeTab()).toBe('delta');
    expect(deltaTab.getAttribute('aria-selected')).toBe('true');
    expect(deltaScrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });

    const alphaScrollSpy = vi.fn();
    alphaTab.scrollIntoView = alphaScrollSpy;
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    fixture.detectChanges();

    expect(fixture.componentInstance.activeTab()).toBe('alpha');
    expect(alphaScrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });

  it('omits wrapping class when scrollable is enabled and toggles edge fade classes across scroll positions', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(DemoTabStripHostComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]')!;

    // Default (scrollable=false): wrap helper class is applied
    expect(tablist.classList.contains('tab-strip-list--wrap')).toBe(true);

    // Enable scrollable=true and compact=true: stays single-row nowrap
    fixture.componentInstance.scrollable.set(true);
    fixture.componentInstance.compact.set(true);
    fixture.detectChanges();
    expect(tablist.classList.contains('tab-strip-list--wrap')).toBe(false);
    expect(tablist.classList.contains('flex-nowrap')).toBe(true);

    // Start boundary: fade-right only
    mockHorizontalScrollMetrics(tablist, { clientWidth: 280, scrollWidth: 640, scrollLeft: 0 });
    tablist.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(tablist.classList.contains('tab-strip-scroll--fade-right')).toBe(true);
    expect(tablist.classList.contains('tab-strip-scroll--fade-left')).toBe(false);
    expect(tablist.classList.contains('tab-strip-scroll--fade-both')).toBe(false);

    // Mid-scroll: fade-both
    tablist.scrollLeft = 140;
    tablist.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(tablist.classList.contains('tab-strip-scroll--fade-right')).toBe(false);
    expect(tablist.classList.contains('tab-strip-scroll--fade-left')).toBe(false);
    expect(tablist.classList.contains('tab-strip-scroll--fade-both')).toBe(true);

    // End boundary: fade-left only
    tablist.scrollLeft = 360;
    tablist.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(tablist.classList.contains('tab-strip-scroll--fade-right')).toBe(false);
    expect(tablist.classList.contains('tab-strip-scroll--fade-left')).toBe(true);
    expect(tablist.classList.contains('tab-strip-scroll--fade-both')).toBe(false);
  });

  it('uses inset focus-visible outlines instead of outline-none box-shadow rings on scroll buttons', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(DemoTabStripHostComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]')!;

    mockHorizontalScrollMetrics(tablist, { clientWidth: 280, scrollWidth: 640, scrollLeft: 0 });
    tablist.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    const leftBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-left"]');
    const rightBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-right"]');
    expect(leftBtn).toBeTruthy();
    expect(rightBtn).toBeTruthy();

    for (const btn of [leftBtn!, rightBtn!]) {
      const classes = btn.className.split(/\s+/);
      expect(classes).not.toContain('focus-visible:outline-none');
      expect(classes).not.toContain('focus-visible:ring-2');
      expect(classes).not.toContain('focus-visible:ring-inset');
      expect(classes).not.toContain('focus-visible:ring-primary');
      expect(classes).toContain('focus-visible:outline-2');
      expect(classes).toContain('focus-visible:outline-offset-[-2px]');
      expect(classes).toContain('focus-visible:outline-primary');
    }
  });
});
