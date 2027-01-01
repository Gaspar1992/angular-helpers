import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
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
  let resizeObserverConstructCount = 0;
  let disconnectSpy: ReturnType<typeof vi.fn>;
  let observeSpy: ReturnType<typeof vi.fn>;
  let unobserveSpy: ReturnType<typeof vi.fn>;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(async () => {
    resizeCallback = null;
    resizeObserverConstructCount = 0;
    disconnectSpy = vi.fn();
    observeSpy = vi.fn();
    unobserveSpy = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeObserverConstructCount++;
        resizeCallback = cb;
      }
      observe = observeSpy;
      unobserve = unobserveSpy;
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

  it('shares a single ResizeObserver across mounted instances and disconnects only after the last destroys', async () => {
    @Component({
      imports: [ScrollableRegionDirective],
      template: `
        @for (item of items(); track item) {
          <div class="region" style="overflow-x: auto" [appScrollableRegion]="'Shared region'">
            {{ item }}
          </div>
        }
      `,
    })
    class SharedObserverHostComponent {
      readonly items = signal<readonly number[]>([1, 2, 3]);
    }

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [SharedObserverHostComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(SharedObserverHostComponent);
    fixture.detectChanges();

    const elements = Array.from(fixture.nativeElement.querySelectorAll('.region')) as HTMLElement[];
    expect(elements).toHaveLength(3);
    expect(resizeObserverConstructCount).toBe(1);
    expect(observeSpy).toHaveBeenCalledTimes(3);
    for (const el of elements) {
      expect(observeSpy).toHaveBeenCalledWith(el);
    }

    // Removing one instance unobserves it without disconnecting the shared observer
    fixture.componentInstance.items.set([2, 3]);
    fixture.detectChanges();
    expect(unobserveSpy).toHaveBeenCalledWith(elements[0]);
    expect(disconnectSpy).not.toHaveBeenCalled();

    // Removing another keeps the observer alive for the final element
    fixture.componentInstance.items.set([3]);
    fixture.detectChanges();
    expect(unobserveSpy).toHaveBeenCalledWith(elements[1]);
    expect(disconnectSpy).not.toHaveBeenCalled();

    // Removing the final instance unobserves and disconnects the shared observer
    fixture.componentInstance.items.set([]);
    fixture.detectChanges();
    expect(unobserveSpy).toHaveBeenCalledWith(elements[2]);
    expect(disconnectSpy).toHaveBeenCalledTimes(1);

    fixture.destroy();
  });

  it('updates only directives present in ResizeObserver entries and falls back to all when entries are empty', async () => {
    @Component({
      imports: [ScrollableRegionDirective],
      template: `
        <div class="region-a" style="overflow-x: auto" [appScrollableRegion]="'Region A'">A</div>
        <div class="region-b" style="overflow-x: auto" [appScrollableRegion]="'Region B'">B</div>
      `,
    })
    class TargetedResizeHostComponent {}

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [TargetedResizeHostComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(TargetedResizeHostComponent);
    const regionA = fixture.nativeElement.querySelector('.region-a') as HTMLElement;
    const regionB = fixture.nativeElement.querySelector('.region-b') as HTMLElement;

    let scrollWidthA = 300;
    let scrollWidthB = 300;
    let readsA = 0;
    let readsB = 0;

    Object.defineProperty(regionA, 'clientWidth', { configurable: true, value: 300 });
    Object.defineProperty(regionA, 'scrollWidth', {
      configurable: true,
      get: () => {
        readsA++;
        return scrollWidthA;
      },
    });
    Object.defineProperty(regionB, 'clientWidth', { configurable: true, value: 300 });
    Object.defineProperty(regionB, 'scrollWidth', {
      configurable: true,
      get: () => {
        readsB++;
        return scrollWidthB;
      },
    });

    fixture.detectChanges();
    expect(regionA.getAttribute('tabindex')).toBeNull();
    expect(regionB.getAttribute('tabindex')).toBeNull();

    // Only regionA appears in entries -> regionB must not be measured or updated
    readsA = 0;
    readsB = 0;
    scrollWidthA = 600;
    scrollWidthB = 600;
    resizeCallback?.([{ target: regionA } as ResizeObserverEntry], {} as ResizeObserver);
    fixture.detectChanges();

    expect(readsA).toBe(1);
    expect(readsB).toBe(0);
    expect(regionA.getAttribute('tabindex')).toBe('0');
    expect(regionB.getAttribute('tabindex')).toBeNull();

    // Empty entries array falls back to updating all observed directives
    readsA = 0;
    readsB = 0;
    resizeCallback?.([], {} as ResizeObserver);
    fixture.detectChanges();

    expect(readsA).toBe(1);
    expect(readsB).toBe(1);
    expect(regionA.getAttribute('tabindex')).toBe('0');
    expect(regionB.getAttribute('tabindex')).toBe('0');

    fixture.destroy();
  });

  it('completes all layout reads before isOverflowing writes during render, resize, and coalesced mutation batches', async () => {
    const mutationCallbacks: MutationCallback[] = [];
    const originalMutationObserver = globalThis.MutationObserver;
    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancelRaf = globalThis.cancelAnimationFrame;

    class MockMutationObserver {
      constructor(cb: MutationCallback) {
        mutationCallbacks.push(cb);
      }
      observe = vi.fn();
      disconnect = vi.fn();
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
      @Component({
        imports: [ScrollableRegionDirective],
        template: `
          @for (item of items(); track item) {
            <div class="phased-region" style="overflow-x: auto" [appScrollableRegion]="'Phased'">
              {{ item }}
            </div>
          }
        `,
      })
      class PhasedBatchHostComponent {
        readonly items = signal<readonly number[]>([1, 2, 3]);
      }

      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [PhasedBatchHostComponent],
      }).compileComponents();

      const fixture = TestBed.createComponent(PhasedBatchHostComponent);
      const events: string[] = [];

      const applyOverflowSpy = vi
        .spyOn(ScrollableRegionDirective.prototype, 'applyOverflow')
        .mockImplementation(function (this: ScrollableRegionDirective, overflowing: boolean) {
          events.push('write');
          (this as unknown as { isOverflowing: { set(v: boolean): void } }).isOverflowing.set(
            overflowing,
          );
        });

      const elements = Array.from(
        fixture.nativeElement.querySelectorAll('.phased-region'),
      ) as HTMLElement[];
      const scrollWidths = [500, 500, 500];

      // Note: elements are populated after first detectChanges when @for renders,
      // so attach spies to rendered elements and also verify render/resize/mutation phases.
      fixture.detectChanges();
      const renderedElements = Array.from(
        fixture.nativeElement.querySelectorAll('.phased-region'),
      ) as HTMLElement[];
      expect(renderedElements).toHaveLength(3);
      expect(elements).toHaveLength(0);

      for (let i = 0; i < renderedElements.length; i++) {
        const el = renderedElements[i];
        Object.defineProperty(el, 'clientWidth', { configurable: true, value: 300 });
        Object.defineProperty(el, 'scrollWidth', {
          configurable: true,
          get: () => {
            events.push('read');
            return scrollWidths[i];
          },
        });
      }

      // 1. Shared ResizeObserver batch: all reads must precede all writes
      events.length = 0;
      resizeCallback?.(
        renderedElements.map((target) => ({ target }) as ResizeObserverEntry),
        {} as ResizeObserver,
      );
      fixture.detectChanges();

      expect(events).toEqual(['read', 'read', 'read', 'write', 'write', 'write']);

      // 2. Shared MutationObserver rAF batch: multiple directives share one rAF and read before write
      events.length = 0;
      rafSpy.mockClear();
      queuedFrames.clear();
      scrollWidths[0] = 200;
      scrollWidths[1] = 200;
      mutationCallbacks[0]?.([], {} as MutationObserver);
      mutationCallbacks[1]?.([], {} as MutationObserver);
      expect(rafSpy).toHaveBeenCalledTimes(1);

      for (const [id, cb] of Array.from(queuedFrames.entries())) {
        queuedFrames.delete(id);
        cb(16);
      }
      fixture.detectChanges();

      expect(events).toEqual(['read', 'read', 'write', 'write']);

      // 3. Partial destroy keeps shared rAF alive until the last dirty directive is removed
      rafSpy.mockClear();
      cancelRafSpy.mockClear();
      queuedFrames.clear();
      mutationCallbacks[0]?.([], {} as MutationObserver);
      mutationCallbacks[1]?.([], {} as MutationObserver);
      expect(rafSpy).toHaveBeenCalledTimes(1);
      const pendingId = rafSpy.mock.results[0]?.value as number;

      fixture.componentInstance.items.set([2, 3]);
      fixture.detectChanges();
      expect(cancelRafSpy).not.toHaveBeenCalledWith(pendingId);

      fixture.componentInstance.items.set([3]);
      fixture.detectChanges();
      expect(cancelRafSpy).toHaveBeenCalledWith(pendingId);

      // 4. Initial phased afterRenderEffect: all earlyRead calls precede all write calls
      const initialEvents: string[] = [];
      applyOverflowSpy.mockImplementation(function (
        this: ScrollableRegionDirective,
        overflowing: boolean,
      ) {
        initialEvents.push('write');
        (this as unknown as { isOverflowing: { set(v: boolean): void } }).isOverflowing.set(
          overflowing,
        );
      });
      const measureSpy = vi
        .spyOn(ScrollableRegionDirective.prototype, 'measureOverflow')
        .mockImplementation(() => {
          initialEvents.push('read');
          return true;
        });

      const freshFixture = TestBed.createComponent(PhasedBatchHostComponent);
      freshFixture.detectChanges();

      expect(initialEvents).toEqual(['read', 'read', 'read', 'write', 'write', 'write']);

      measureSpy.mockRestore();
      applyOverflowSpy.mockRestore();
      freshFixture.destroy();
      fixture.destroy();
    } finally {
      vi.stubGlobal('MutationObserver', originalMutationObserver);
      vi.stubGlobal('requestAnimationFrame', originalRaf);
      vi.stubGlobal('cancelAnimationFrame', originalCancelRaf);
    }
  });

  it('resolves labels in O(N) time at 500 regions and across 200 sequential @for appends', async () => {
    @Component({
      imports: [ScrollableRegionDirective],
      template: `
        @for (item of items(); track item.id) {
          <div
            class="scaled-region"
            style="overflow-x: auto"
            [appScrollableRegion]="item.label"
            [alwaysRegion]="true"
          >
            {{ item.id }}
          </div>
        }
      `,
    })
    class ScalingHostComponent {
      readonly items = signal<readonly { id: number; label: string }[]>([]);
    }

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [ScalingHostComponent],
    }).compileComponents();

    // Part 1: 500 mounted active regions
    const fixture500 = TestBed.createComponent(ScalingHostComponent);
    const initial500 = Array.from({ length: 500 }, (_, i) => ({
      id: i,
      label: 'Code example',
    }));
    fixture500.componentInstance.items.set(initial500);
    fixture500.detectChanges();

    expect(resizeObserverConstructCount).toBe(1);

    const debugEls500 = fixture500.debugElement.queryAll(By.directive(ScrollableRegionDirective));
    expect(debugEls500).toHaveLength(500);
    expect((debugEls500[0].nativeElement as HTMLElement).getAttribute('aria-label')).toBe(
      'Code example 1',
    );
    expect((debugEls500[499].nativeElement as HTMLElement).getAttribute('aria-label')).toBe(
      'Code example 500',
    );

    // Count baseLabel evaluations during a single change pass across 500 regions
    let baseLabelReads500 = 0;
    for (const de of debugEls500) {
      const directive = de.injector.get(ScrollableRegionDirective);
      const originalBaseLabel = directive.baseLabel;
      Object.defineProperty(directive, 'baseLabel', {
        configurable: true,
        value: () => {
          baseLabelReads500++;
          return originalBaseLabel();
        },
      });
    }

    // Mutate one item's label to trigger a full registry label pass
    fixture500.componentInstance.items.update((list) =>
      list.map((item, idx) => (idx === 0 ? { ...item, label: 'Updated example' } : item)),
    );
    fixture500.detectChanges();

    expect((debugEls500[0].nativeElement as HTMLElement).getAttribute('aria-label')).toBe(
      'Updated example',
    );
    expect((debugEls500[1].nativeElement as HTMLElement).getAttribute('aria-label')).toBe(
      'Code example 1',
    );
    expect((debugEls500[499].nativeElement as HTMLElement).getAttribute('aria-label')).toBe(
      'Code example 499',
    );
    // O(N) executes ~500 checks vs 250,000 for O(N^2)
    expect(baseLabelReads500).toBeLessThanOrEqual(1000);
    fixture500.destroy();

    // Part 2: 200 sequential @for appends
    const fixture200 = TestBed.createComponent(ScalingHostComponent);
    const wrappedDirectives = new WeakSet<ScrollableRegionDirective>();
    let cumulativeBaseLabelReads = 0;

    for (let i = 0; i < 200; i++) {
      fixture200.componentInstance.items.update((list) => [
        ...list,
        { id: i, label: 'Log payload' },
      ]);
      fixture200.detectChanges();

      const debugEls = fixture200.debugElement.queryAll(By.directive(ScrollableRegionDirective));
      const latest = debugEls[debugEls.length - 1]?.injector.get(ScrollableRegionDirective);
      if (latest && !wrappedDirectives.has(latest)) {
        wrappedDirectives.add(latest);
        const originalBaseLabel = latest.baseLabel;
        Object.defineProperty(latest, 'baseLabel', {
          configurable: true,
          value: () => {
            cumulativeBaseLabelReads++;
            return originalBaseLabel();
          },
        });
      }
    }

    const finalEls = fixture200.debugElement.queryAll(By.directive(ScrollableRegionDirective));
    expect(finalEls).toHaveLength(200);
    expect((finalEls[0].nativeElement as HTMLElement).getAttribute('aria-label')).toBe(
      'Log payload 1',
    );
    expect((finalEls[199].nativeElement as HTMLElement).getAttribute('aria-label')).toBe(
      'Log payload 200',
    );
    // O(N) per append runs at most 2 linear passes (register + input bind) = ~39,800 checks
    // across 200 appends vs ~2,686,700 for O(N^2) per append
    expect(cumulativeBaseLabelReads).toBeLessThanOrEqual(45_000);
    fixture200.destroy();
  });
});
