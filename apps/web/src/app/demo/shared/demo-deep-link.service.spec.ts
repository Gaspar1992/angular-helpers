import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoDeepLinkService } from './demo-deep-link.service';

@Component({
  selector: 'app-test-deep-link-host',
  template: `
    @if (showCard()) {
      <article id="camera">Camera Card</article>
    }
    <article id="storage-sync">Storage Sync Card</article>
  `,
})
class TestDeepLinkHostComponent {
  readonly activeTab = signal('observers');
  readonly showCard = signal(false);

  constructor(deepLink: DemoDeepLinkService) {
    deepLink.connect({
      section: 'browser-web-apis',
      validTabs: ['observers', 'media', 'system', 'storage', 'realtime', 'location'],
      onTabSelect: (tab) => this.activeTab.set(tab),
    });
  }
}

describe('DemoDeepLinkService', () => {
  let queryParamMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let fragment$: BehaviorSubject<string | null>;
  let originalMatchMedia: typeof window.matchMedia | undefined;

  beforeEach(() => {
    queryParamMap$ = new BehaviorSubject(convertToParamMap({}));
    fragment$ = new BehaviorSubject<string | null>(null);
    originalMatchMedia = window.matchMedia;

    TestBed.configureTestingModule({
      imports: [TestDeepLinkHostComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: queryParamMap$.asObservable(),
            fragment: fragment$.asObservable(),
          },
        },
      ],
    });
  });

  afterEach(() => {
    if (originalMatchMedia === undefined) {
      delete (window as { matchMedia?: typeof window.matchMedia }).matchMedia;
    } else {
      window.matchMedia = originalMatchMedia;
    }
    vi.restoreAllMocks();
  });

  it('switches tab from ?service= registry metadata, waits for deferred DOM mount, and scrolls smoothly', async () => {
    window.matchMedia = vi
      .fn()
      .mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
    queryParamMap$.next(convertToParamMap({ service: 'camera' }));
    fragment$.next('camera');

    const service = TestBed.inject(DemoDeepLinkService);
    const fixture = TestBed.createComponent(TestDeepLinkHostComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.activeTab()).toBe('media');
    expect(service.focusedTarget()).toEqual({
      anchorId: 'camera',
      serviceId: 'camera',
      docsRoute: '/docs/browser-web-apis/camera',
    });

    // Simulate @defer mounting the target card after initial render
    const scrollIntoView = vi.fn();
    fixture.componentInstance.showCard.set(true);
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('#camera') as HTMLElement;
    card.scrollIntoView = scrollIntoView;

    // Trigger MutationObserver callback by inserting a child node into the DOM
    const marker = document.createElement('span');
    card.appendChild(marker);
    await Promise.resolve();

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    service.dismiss();
    expect(service.focusedTarget()).toBeNull();
    fixture.destroy();
  });

  it('uses instant scroll behavior when prefers-reduced-motion is enabled', () => {
    window.matchMedia = vi
      .fn()
      .mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    fragment$.next('storage-sync');

    const scrollIntoView = vi.fn();
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'scrollIntoView',
    );
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    });

    try {
      const fixture = TestBed.createComponent(TestDeepLinkHostComponent);
      fixture.detectChanges();

      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'instant', block: 'start' });
      fixture.destroy();
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalDescriptor);
      } else {
        delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      }
    }
  });

  it('clears focusedTarget when host component is destroyed', () => {
    queryParamMap$.next(convertToParamMap({ tab: 'media', service: 'camera' }));
    const service = TestBed.inject(DemoDeepLinkService);
    const fixture = TestBed.createComponent(TestDeepLinkHostComponent);
    fixture.detectChanges();

    expect(service.focusedTarget()?.anchorId).toBe('camera');
    fixture.destroy();
    expect(service.focusedTarget()).toBeNull();
  });
});
