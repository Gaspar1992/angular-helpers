import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrollableRegionDirective } from './scrollable-region.directive';

@Component({
  imports: [ScrollableRegionDirective],
  template: `<div style="overflow-x: auto" [appScrollableRegion]="regionLabel()">Content</div>`,
})
class HostComponent {
  readonly regionLabel = signal('API reference table');
}

describe('ScrollableRegionDirective', () => {
  let resizeCallback: ResizeObserverCallback | null = null;
  let disconnectSpy: ReturnType<typeof vi.fn>;
  let observeSpy: ReturnType<typeof vi.fn>;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(async () => {
    resizeCallback = null;
    disconnectSpy = vi.fn();
    observeSpy = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe = observeSpy;
      unobserve = vi.fn();
      disconnect = disconnectSpy;
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    await TestBed.configureTestingModule({
      imports: [HostComponent],
    }).compileComponents();
  });

  afterEach(() => {
    vi.stubGlobal('ResizeObserver', originalResizeObserver);
  });

  it('omits tabindex, role, and aria-label when content does not overflow horizontally', () => {
    const fixture = TestBed.createComponent(HostComponent);
    const el: HTMLElement = fixture.nativeElement.querySelector('div');
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 400 });

    fixture.detectChanges();

    expect(el.getAttribute('tabindex')).toBeNull();
    expect(el.getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-label')).toBeNull();
    expect(observeSpy).toHaveBeenCalledWith(el);
  });

  it('sets tabindex="0", role="region", and aria-label when horizontal overflow occurs', () => {
    const fixture = TestBed.createComponent(HostComponent);
    const el: HTMLElement = fixture.nativeElement.querySelector('div');
    let scrollWidth = 400;
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => scrollWidth });

    fixture.detectChanges();
    expect(el.getAttribute('tabindex')).toBeNull();

    scrollWidth = 720;
    resizeCallback?.([], {} as ResizeObserver);
    fixture.detectChanges();

    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('role')).toBe('region');
    expect(el.getAttribute('aria-label')).toBe('API reference table');

    fixture.componentInstance.regionLabel.set('   ');
    fixture.detectChanges();
    expect(el.getAttribute('aria-label')).toBe('Scrollable content');

    scrollWidth = 380;
    resizeCallback?.([], {} as ResizeObserver);
    fixture.detectChanges();

    expect(el.getAttribute('tabindex')).toBeNull();
    expect(el.getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-label')).toBeNull();
  });

  it('disconnects ResizeObserver on destroy', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    fixture.destroy();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });

  it('disambiguates aria-label when multiple active regions share the same base label', async () => {
    @Component({
      imports: [ScrollableRegionDirective],
      template: `
        <div
          class="region-a"
          style="overflow-x: auto"
          [appScrollableRegion]="'Typescript code example'"
        >
          A
        </div>
        <div
          class="region-b"
          style="overflow-x: auto"
          [appScrollableRegion]="'Typescript code example'"
        >
          B
        </div>
      `,
    })
    class MultiHostComponent {}

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [MultiHostComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(MultiHostComponent);
    const regionA: HTMLElement = fixture.nativeElement.querySelector('.region-a');
    const regionB: HTMLElement = fixture.nativeElement.querySelector('.region-b');
    for (const el of [regionA, regionB]) {
      Object.defineProperty(el, 'clientWidth', { configurable: true, value: 300 });
      Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 600 });
    }

    fixture.detectChanges();

    expect(regionA.getAttribute('aria-label')).toBe('Typescript code example 1');
    expect(regionB.getAttribute('aria-label')).toBe('Typescript code example 2');
  });

  it('sets tabindex, role, and aria-label on vertical overflow only when overflow-y allows scrolling', () => {
    const fixture = TestBed.createComponent(HostComponent);
    const el: HTMLElement = fixture.nativeElement.querySelector('div');
    let scrollHeight = 200;
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 420 });
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => scrollHeight });
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 400 });

    el.style.overflowY = 'auto';
    el.style.overflowX = 'hidden';
    fixture.detectChanges();

    expect(el.getAttribute('tabindex')).toBeNull();
    expect(el.getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-label')).toBeNull();

    scrollHeight = 680;
    resizeCallback?.([], {} as ResizeObserver);
    fixture.detectChanges();

    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('role')).toBe('region');
    expect(el.getAttribute('aria-label')).toBe('API reference table');

    // Non-scrollable overflow-y value omits tabindex/role/aria-label even when scrollHeight > clientHeight
    el.style.overflowY = 'hidden';
    resizeCallback?.([], {} as ResizeObserver);
    fixture.detectChanges();

    expect(el.getAttribute('tabindex')).toBeNull();
    expect(el.getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-label')).toBeNull();

    // Explicit overflow-y: scroll re-enables keyboard focus
    el.style.overflowY = 'scroll';
    resizeCallback?.([], {} as ResizeObserver);
    fixture.detectChanges();

    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('role')).toBe('region');
    expect(el.getAttribute('aria-label')).toBe('API reference table');
  });

  it('observes DOM mutations with rAF coalescing and disconnects MutationObserver and pending frames on destroy', () => {
    let mutationCallback: MutationCallback | null = null;
    const mutationObserveSpy = vi.fn();
    const mutationDisconnectSpy = vi.fn();
    const originalMutationObserver = globalThis.MutationObserver;
    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancelRaf = globalThis.cancelAnimationFrame;

    class MockMutationObserver {
      constructor(cb: MutationCallback) {
        mutationCallback = cb;
      }
      observe = mutationObserveSpy;
      disconnect = mutationDisconnectSpy;
      takeRecords = vi.fn(() => []);
    }

    const queuedFrames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 1;
    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextFrameId++;
      queuedFrames.set(id, cb);
      return id;
    });
    const cancelRafSpy = vi.fn((id: number) => {
      queuedFrames.delete(id);
    });

    vi.stubGlobal('MutationObserver', MockMutationObserver);
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);

    try {
      const fixture = TestBed.createComponent(HostComponent);
      const el: HTMLElement = fixture.nativeElement.querySelector('div');
      let scrollHeight = 200;
      Object.defineProperty(el, 'clientHeight', { configurable: true, value: 420 });
      Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => scrollHeight });
      el.style.overflowY = 'auto';

      fixture.detectChanges();
      rafSpy.mockClear();
      queuedFrames.clear();

      expect(mutationObserveSpy).toHaveBeenCalledWith(el, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      expect(el.getAttribute('tabindex')).toBeNull();

      // Rapid streaming mutations coalesce into a single rAF callback
      scrollHeight = 700;
      mutationCallback?.([], {} as MutationObserver);
      mutationCallback?.([], {} as MutationObserver);
      mutationCallback?.([], {} as MutationObserver);

      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(el.getAttribute('tabindex')).toBeNull();

      // Flush the coalesced frame
      for (const [id, cb] of Array.from(queuedFrames.entries())) {
        queuedFrames.delete(id);
        cb(16);
      }
      fixture.detectChanges();

      expect(el.getAttribute('tabindex')).toBe('0');
      expect(el.getAttribute('role')).toBe('region');
      expect(el.getAttribute('aria-label')).toBe('API reference table');

      // Clearing content removes attributes on next coalesced frame
      rafSpy.mockClear();
      queuedFrames.clear();
      scrollHeight = 160;
      mutationCallback?.([], {} as MutationObserver);
      expect(rafSpy).toHaveBeenCalledTimes(1);

      for (const [id, cb] of Array.from(queuedFrames.entries())) {
        queuedFrames.delete(id);
        cb(32);
      }
      fixture.detectChanges();

      expect(el.getAttribute('tabindex')).toBeNull();
      expect(el.getAttribute('role')).toBeNull();
      expect(el.getAttribute('aria-label')).toBeNull();

      // Queue another frame and destroy before it fires
      rafSpy.mockClear();
      queuedFrames.clear();
      mutationCallback?.([], {} as MutationObserver);
      expect(rafSpy).toHaveBeenCalledTimes(1);
      const pendingId = rafSpy.mock.results[0]?.value as number;

      fixture.destroy();
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
      expect(mutationDisconnectSpy).toHaveBeenCalledTimes(1);
      expect(cancelRafSpy).toHaveBeenCalledWith(pendingId);
    } finally {
      vi.stubGlobal('MutationObserver', originalMutationObserver);
      vi.stubGlobal('requestAnimationFrame', originalRaf);
      vi.stubGlobal('cancelAnimationFrame', originalCancelRaf);
    }
  });

  it('is SSR-safe and omits region attributes on the server platform', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    }).compileComponents();

    const fixture = TestBed.createComponent(HostComponent);
    const el: HTMLElement = fixture.nativeElement.querySelector('div');
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 100 });
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 600 });

    fixture.detectChanges();

    expect(el.getAttribute('tabindex')).toBeNull();
    expect(el.getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-label')).toBeNull();
    fixture.destroy();
  });

  it('supports horizontal overflow without inline overflow styles and omits focus when overflow-x is hidden', () => {
    const fixture = TestBed.createComponent(HostComponent);
    const el: HTMLElement = fixture.nativeElement.querySelector('div');
    el.style.overflowX = '';
    el.style.overflowY = '';
    el.style.overflow = '';

    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 300 });
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 600 });

    fixture.detectChanges();

    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('role')).toBe('region');
    expect(el.getAttribute('aria-label')).toBe('API reference table');

    el.style.overflowX = 'hidden';
    resizeCallback?.([], {} as ResizeObserver);
    fixture.detectChanges();

    expect(el.getAttribute('tabindex')).toBeNull();
    expect(el.getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-label')).toBeNull();
    fixture.destroy();
  });
});
