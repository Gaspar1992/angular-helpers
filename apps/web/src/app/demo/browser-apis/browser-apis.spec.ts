import { NO_ERRORS_SCHEMA } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { ActivatedRoute, RouterLink, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { BrowserApisComponent } from './browser-apis';

vi.mock('../services/page-visibility/page-visibility-demo.component', () => ({
  PageVisibilityDemoComponent: class {},
}));
vi.mock('../services/network-information/network-information-demo.component', () => ({
  NetworkInformationDemoComponent: class {},
}));
vi.mock('../services/resize-observer/resize-observer-demo.component', () => ({
  ResizeObserverDemoComponent: class {},
}));
vi.mock('../services/intersection-observer/intersection-observer-demo.component', () => ({
  IntersectionObserverDemoComponent: class {},
}));
vi.mock('../services/camera/camera-demo.component', () => ({
  CameraDemoComponent: class {},
}));
vi.mock('../services/media-devices/media-devices-demo.component', () => ({
  MediaDevicesDemoComponent: class {},
}));
vi.mock('../services/media-recorder/media-recorder-demo.component', () => ({
  MediaRecorderDemoComponent: class {},
}));
vi.mock('../services/speech-synthesis/speech-synthesis-demo.component', () => ({
  SpeechSynthesisDemoComponent: class {},
}));
vi.mock('../services/screen-wake-lock/screen-wake-lock-demo.component', () => ({
  ScreenWakeLockDemoComponent: class {},
}));
vi.mock('../services/screen-orientation/screen-orientation-demo.component', () => ({
  ScreenOrientationDemoComponent: class {},
}));
vi.mock('../services/fullscreen/fullscreen-demo.component', () => ({
  FullscreenDemoComponent: class {},
}));
vi.mock('../services/vibration/vibration-demo.component', () => ({
  VibrationDemoComponent: class {},
}));
vi.mock('../services/clipboard/clipboard-demo.component', () => ({
  ClipboardDemoComponent: class {},
}));
vi.mock('../services/file-system-access/file-system-access-demo.component', () => ({
  FileSystemAccessDemoComponent: class {},
}));
vi.mock('../services/broadcast-channel/broadcast-channel-demo.component', () => ({
  BroadcastChannelDemoComponent: class {},
}));
vi.mock('../services/server-sent-events/server-sent-events-demo.component', () => ({
  ServerSentEventsDemoComponent: class {},
}));
vi.mock('../services/web-transport/web-transport-demo.component', () => ({
  WebTransportDemoComponent: class {},
}));
vi.mock('../services/geolocation/geolocation-demo.component', () => ({
  GeolocationDemoComponent: class {},
}));
vi.mock('../services/notification/notification-demo.component', () => ({
  NotificationDemoComponent: class {},
}));
vi.mock('../services/eye-dropper/eye-dropper-demo.component', () => ({
  EyeDropperDemoComponent: class {},
}));
vi.mock('../services/idle-detector/idle-detector-demo.component', () => ({
  IdleDetectorDemoComponent: class {},
}));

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

describe('BrowserApisComponent', () => {
  let queryParamMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let originalResizeObserver: typeof ResizeObserver | undefined;

  beforeEach(() => {
    queryParamMap$ = new BehaviorSubject(convertToParamMap({}));
    originalResizeObserver = globalThis.ResizeObserver;

    TestBed.configureTestingModule({
      imports: [BrowserApisComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: queryParamMap$.asObservable(),
          },
        },
      ],
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
    }).overrideComponent(BrowserApisComponent, {
      set: {
        imports: [
          RouterLink,
          DemoHeroComponent,
          WidgetErrorFallbackComponent,
          RovingFocusDirective,
        ],
        schemas: [NO_ERRORS_SCHEMA],
      },
    });
  });

  afterEach(() => {
    if (originalResizeObserver === undefined) {
      delete (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    } else {
      globalThis.ResizeObserver = originalResizeObserver;
    }
    vi.restoreAllMocks();
  });

  it('renders only the 4 observers demos initially and loads deferred off-tab demos on tab switch', async () => {
    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-page-visibility-demo')).toBeTruthy();
    expect(el.querySelector('app-network-information-demo')).toBeTruthy();
    expect(el.querySelector('app-resize-observer-demo')).toBeTruthy();
    expect(el.querySelector('app-intersection-observer-demo')).toBeTruthy();
    expect(el.querySelector('app-camera-demo')).toBeNull();
    expect(el.querySelector('app-code-block')).toBeNull();

    const tabChecks: Array<{ id: string; selector: string }> = [
      { id: 'media', selector: 'app-camera-demo' },
      { id: 'system', selector: 'app-screen-wake-lock-demo' },
      { id: 'storage', selector: 'app-clipboard-demo' },
      { id: 'realtime', selector: 'app-broadcast-channel-demo' },
      { id: 'location', selector: 'app-geolocation-demo' },
    ];

    for (const check of tabChecks) {
      const tabBtn = el.querySelector<HTMLButtonElement>(`#tab-${check.id}`);
      expect(tabBtn).toBeTruthy();
      tabBtn!.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(el.querySelector(`#panel-${check.id}[role="tabpanel"]`)).toBeTruthy();
      expect(el.querySelector(check.selector)).toBeTruthy();
    }
  });

  it('activates the requested tab directly from ?tab=media query parameter', async () => {
    queryParamMap$.next(convertToParamMap({ tab: 'media' }));

    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.activeTab()).toBe('media');
    expect(el.querySelector('#panel-media[role="tabpanel"]')).toBeTruthy();
    expect(el.querySelector('app-camera-demo')).toBeTruthy();
    expect(el.querySelector('app-media-devices-demo')).toBeTruthy();
    expect(el.querySelector('app-media-recorder-demo')).toBeTruthy();
    expect(el.querySelector('app-speech-synthesis-demo')).toBeTruthy();
  });

  it('shows overflow fade cues based on horizontal scroll position with 1px tolerance', () => {
    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]');
    expect(tablist).toBeTruthy();

    // At scroll start with overflow: only right cue is visible
    mockHorizontalScrollMetrics(tablist!, { clientWidth: 320, scrollWidth: 640, scrollLeft: 0 });
    tablist!.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="tab-scroll-cue-left"]')).toBeNull();
    const rightCue = host.querySelector<HTMLElement>('[data-testid="tab-scroll-cue-right"]');
    expect(rightCue).toBeTruthy();
    expect(rightCue?.getAttribute('aria-hidden')).toBe('true');
    expect(rightCue?.classList.contains('pointer-events-none')).toBe(true);

    // Mid-scroll: both left and right cues are visible
    tablist!.scrollLeft = 120;
    tablist!.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    const leftCue = host.querySelector<HTMLElement>('[data-testid="tab-scroll-cue-left"]');
    expect(leftCue).toBeTruthy();
    expect(leftCue?.getAttribute('aria-hidden')).toBe('true');
    expect(leftCue?.classList.contains('pointer-events-none')).toBe(true);
    expect(host.querySelector('[data-testid="tab-scroll-cue-right"]')).toBeTruthy();

    // Near end within 1px fractional DPR tolerance (319.5 + 320 >= 640 - 1): only left cue visible
    tablist!.scrollLeft = 319.5;
    tablist!.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="tab-scroll-cue-left"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="tab-scroll-cue-right"]')).toBeNull();
  });

  it('hides both scroll fade cues when all six tabs fit without horizontal overflow', () => {
    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]');
    expect(tablist).toBeTruthy();

    mockHorizontalScrollMetrics(tablist!, { clientWidth: 800, scrollWidth: 640, scrollLeft: 0 });
    tablist!.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="tab-scroll-cue-left"]')).toBeNull();
    expect(host.querySelector('[data-testid="tab-scroll-cue-right"]')).toBeNull();
  });

  it('selects tab from ?tab= query param and scrolls active tab into view on deep-link and click', () => {
    queryParamMap$.next(convertToParamMap({ tab: 'location' }));

    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const locationTab = host.querySelector<HTMLButtonElement>('#tab-location');
    expect(locationTab).toBeTruthy();
    expect(locationTab?.getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('#panel-location')).toBeTruthy();

    const storageTab = host.querySelector<HTMLButtonElement>('#tab-storage');
    expect(storageTab).toBeTruthy();
    const scrollSpy = vi.fn();
    storageTab!.scrollIntoView = scrollSpy;

    storageTab!.click();
    fixture.detectChanges();

    expect(storageTab?.getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('#panel-storage')).toBeTruthy();
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });

    // Query param navigation to another off-screen tab also scrolls it into view
    const realtimeTab = host.querySelector<HTMLButtonElement>('#tab-realtime');
    const realtimeScrollSpy = vi.fn();
    realtimeTab!.scrollIntoView = realtimeScrollSpy;

    queryParamMap$.next(convertToParamMap({ tab: 'realtime' }));
    fixture.detectChanges();

    expect(realtimeTab?.getAttribute('aria-selected')).toBe('true');
    expect(realtimeScrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });

  it('updates scroll cues via ResizeObserver and disconnects observer on destroy', () => {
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

    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]');
    const tablistObserver = instances.find((entry) => entry.observed.includes(tablist!));
    expect(tablistObserver).toBeTruthy();

    mockHorizontalScrollMetrics(tablist!, { clientWidth: 300, scrollWidth: 620, scrollLeft: 0 });
    tablistObserver!.callback([], {} as ResizeObserver);
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="tab-scroll-cue-right"]')).toBeTruthy();

    fixture.destroy();
    expect(tablistObserver!.disconnect).toHaveBeenCalledTimes(1);
  });

  it('safely skips scroll cue and tablist observer setup in embedded mode', () => {
    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('nav[role="tablist"]')).toBeNull();
    expect(host.querySelector('[data-testid="tab-scroll-cue-left"]')).toBeNull();
    expect(host.querySelector('[data-testid="tab-scroll-cue-right"]')).toBeNull();

    fixture.componentInstance.setTab('media');
    fixture.detectChanges();
    expect(host.querySelector('#panel-media')).toBeTruthy();
  });
});
