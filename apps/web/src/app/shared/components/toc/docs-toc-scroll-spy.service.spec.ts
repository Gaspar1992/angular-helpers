import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { WINDOW } from '@angular-helpers/browser-web-apis';
import { DocsTocScrollSpyService } from './docs-toc-scroll-spy.service';
import type { DocsTocItem } from './docs-toc.utils';

@Component({
  selector: 'app-test-scroll-spy-host',
  providers: [DocsTocScrollSpyService],
  template: '',
})
class TestScrollSpyHostComponent {
  readonly items = signal<DocsTocItem[]>([]);
  readonly spy: DocsTocScrollSpyService;

  constructor(spy: DocsTocScrollSpyService) {
    this.spy = spy;
    this.spy.connect(this.items);
  }
}

describe('DocsTocScrollSpyService', () => {
  let observeMock: ReturnType<typeof vi.fn>;
  let disconnectMock: ReturnType<typeof vi.fn>;
  let observerCallback: IntersectionObserverCallback | null = null;
  let observerOptions: IntersectionObserverInit | undefined;
  let originalIntersectionObserver: typeof IntersectionObserver;

  beforeEach(() => {
    observeMock = vi.fn();
    disconnectMock = vi.fn();
    observerCallback = null;
    observerOptions = undefined;
    originalIntersectionObserver = globalThis.IntersectionObserver;

    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback, opts?: IntersectionObserverInit) {
        observerCallback = cb;
        observerOptions = opts;
      }
      observe = observeMock;
      unobserve = vi.fn();
      disconnect = disconnectMock;
      takeRecords = vi.fn().mockReturnValue([]);
      root = null;
      rootMargin = '';
      thresholds = [];
    }

    globalThis.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver;
  });

  afterEach(() => {
    globalThis.IntersectionObserver = originalIntersectionObserver;
    document.body.innerHTML = '';
  });

  it('observes headings inside #main-content and updates activeId on intersection', () => {
    const main = document.createElement('main');
    main.id = 'main-content';
    const hInputs = document.createElement('h2');
    hInputs.id = 'inputs';
    const hMethods = document.createElement('h2');
    hMethods.id = 'methods';
    main.append(hInputs, hMethods);
    document.body.appendChild(main);

    TestBed.configureTestingModule({
      imports: [TestScrollSpyHostComponent],
      providers: [
        {
          provide: WINDOW,
          useValue: {
            document,
            location: { hash: '' },
            getComputedStyle: () => ({ overflowY: 'auto' }),
            requestAnimationFrame: (cb: FrameRequestCallback) => {
              cb(0);
              return 1;
            },
            cancelAnimationFrame: vi.fn(),
            matchMedia: () => ({ matches: false }),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(TestScrollSpyHostComponent);
    fixture.componentInstance.items.set([
      { id: 'inputs', label: 'Inputs', level: 2 },
      { id: 'methods', label: 'Methods', level: 2 },
    ]);
    fixture.detectChanges();

    expect(observerOptions?.root).toBe(main);
    expect(observeMock).toHaveBeenCalledWith(hInputs);
    expect(observeMock).toHaveBeenCalledWith(hMethods);
    expect(fixture.componentInstance.spy.activeId()).toBe('inputs');

    observerCallback?.(
      [
        { target: hInputs, isIntersecting: false } as unknown as IntersectionObserverEntry,
        { target: hMethods, isIntersecting: true } as unknown as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    );

    expect(fixture.componentInstance.spy.activeId()).toBe('methods');

    fixture.destroy();
    expect(disconnectMock).toHaveBeenCalled();
  });

  it('scrolls to selected heading respecting prefers-reduced-motion', () => {
    const hMethods = document.createElement('h2');
    hMethods.id = 'methods';
    const scrollIntoViewMock = vi.fn();
    hMethods.scrollIntoView = scrollIntoViewMock;
    document.body.appendChild(hMethods);

    TestBed.configureTestingModule({
      imports: [TestScrollSpyHostComponent],
      providers: [
        {
          provide: WINDOW,
          useValue: {
            document,
            location: { hash: '' },
            getComputedStyle: () => ({ overflowY: 'visible' }),
            matchMedia: () => ({ matches: true }),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(TestScrollSpyHostComponent);
    fixture.componentInstance.items.set([{ id: 'methods', label: 'Methods', level: 2 }]);
    fixture.detectChanges();

    fixture.componentInstance.spy.selectHeading('methods');

    expect(fixture.componentInstance.spy.activeId()).toBe('methods');
    expect(scrollIntoViewMock).toHaveBeenCalledWith({
      behavior: 'auto',
      block: 'start',
    });
  });

  it('falls back to closest scrollable ancestor of #main-content for observer root and selectHeading', () => {
    const scrollWrapper = document.createElement('div');
    const main = document.createElement('main');
    main.id = 'main-content';
    const hMethods = document.createElement('h2');
    hMethods.id = 'methods';
    hMethods.scrollIntoView = vi.fn();
    main.appendChild(hMethods);
    scrollWrapper.appendChild(main);
    document.body.appendChild(scrollWrapper);

    Object.defineProperty(scrollWrapper, 'scrollHeight', { value: 1200, configurable: true });
    Object.defineProperty(scrollWrapper, 'clientHeight', { value: 600, configurable: true });
    scrollWrapper.scrollTop = 100;
    scrollWrapper.getBoundingClientRect = () =>
      ({ top: 57, bottom: 657, left: 0, right: 800, width: 800, height: 600 }) as DOMRect;
    hMethods.getBoundingClientRect = () =>
      ({ top: 357, bottom: 389, left: 0, right: 800, width: 800, height: 32 }) as DOMRect;
    const scrollToMock = vi.fn();
    scrollWrapper.scrollTo = scrollToMock;

    TestBed.configureTestingModule({
      imports: [TestScrollSpyHostComponent],
      providers: [
        {
          provide: WINDOW,
          useValue: {
            document,
            location: { hash: '' },
            getComputedStyle: (el: Element) => ({
              overflowY: el === scrollWrapper ? 'auto' : 'visible',
            }),
            requestAnimationFrame: (cb: FrameRequestCallback) => {
              cb(0);
              return 1;
            },
            cancelAnimationFrame: vi.fn(),
            matchMedia: () => ({ matches: false }),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(TestScrollSpyHostComponent);
    fixture.componentInstance.items.set([{ id: 'methods', label: 'Methods', level: 2 }]);
    fixture.detectChanges();

    expect(observerOptions?.root).toBe(scrollWrapper);

    fixture.componentInstance.spy.selectHeading('methods');

    expect(scrollToMock).toHaveBeenCalledWith({
      top: 376,
      behavior: 'smooth',
    });
    expect(hMethods.scrollIntoView).not.toHaveBeenCalled();
  });
});
