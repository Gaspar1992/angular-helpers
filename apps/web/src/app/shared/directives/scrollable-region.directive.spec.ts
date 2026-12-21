import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrollableRegionDirective } from './scrollable-region.directive';

@Component({
  imports: [ScrollableRegionDirective],
  template: `<div [appScrollableRegion]="regionLabel()">Content</div>`,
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
        <div class="region-a" [appScrollableRegion]="'Typescript code example'">A</div>
        <div class="region-b" [appScrollableRegion]="'Typescript code example'">B</div>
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
});
