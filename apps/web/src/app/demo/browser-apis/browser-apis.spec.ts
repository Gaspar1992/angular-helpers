import { NO_ERRORS_SCHEMA } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { ActivatedRoute, RouterLink, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoTabStripComponent } from '../shared/demo-tab-strip.component';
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
    }).overrideComponent(BrowserApisComponent, {
      set: {
        imports: [
          RouterLink,
          DemoHeroComponent,
          DemoTabStripComponent,
          WidgetErrorFallbackComponent,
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

  it('shows external scroll buttons with disabled boundary states based on horizontal scroll position', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]');
    expect(tablist).toBeTruthy();

    // At scroll start with overflow: both external buttons render, left disabled, right enabled
    mockHorizontalScrollMetrics(tablist!, { clientWidth: 320, scrollWidth: 640, scrollLeft: 0 });
    tablist!.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    const leftBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-left"]');
    const rightBtn = host.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-right"]');
    expect(leftBtn).toBeTruthy();
    expect(rightBtn).toBeTruthy();
    expect(tablist!.contains(leftBtn!)).toBe(false);
    expect(tablist!.contains(rightBtn!)).toBe(false);
    expect(leftBtn?.disabled).toBe(false);
    expect(leftBtn?.getAttribute('aria-disabled')).toBe('true');
    expect(rightBtn?.disabled).toBe(false);
    expect(rightBtn?.getAttribute('aria-disabled')).toBeNull();

    // Mid-scroll: both left and right scroll buttons are enabled
    tablist!.scrollLeft = 120;
    tablist!.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(leftBtn?.disabled).toBe(false);
    expect(leftBtn?.getAttribute('aria-disabled')).toBeNull();
    expect(rightBtn?.disabled).toBe(false);
    expect(rightBtn?.getAttribute('aria-disabled')).toBeNull();

    // Near end within 1px fractional DPR tolerance (319.5 + 320 >= 640 - 1): left enabled, right aria-disabled
    tablist!.scrollLeft = 319.5;
    tablist!.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(leftBtn?.disabled).toBe(false);
    expect(leftBtn?.getAttribute('aria-disabled')).toBeNull();
    expect(rightBtn?.disabled).toBe(false);
    expect(rightBtn?.getAttribute('aria-disabled')).toBe('true');
  });

  it('hides both scroll buttons when all six tabs fit without horizontal overflow', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tablist = host.querySelector<HTMLElement>('nav[role="tablist"]');
    expect(tablist).toBeTruthy();

    mockHorizontalScrollMetrics(tablist!, { clientWidth: 800, scrollWidth: 640, scrollLeft: 0 });
    tablist!.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="tab-scroll-left"]')).toBeNull();
    expect(host.querySelector('[data-testid="tab-scroll-right"]')).toBeNull();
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

    expect(host.querySelector('[data-testid="tab-scroll-right"]')).toBeTruthy();

    fixture.destroy();
    expect(tablistObserver!.disconnect).toHaveBeenCalledTimes(1);
  });

  it('renders the dynamic 21 native Web APIs hero subtitle and activates tab + focus target from ?tab=media&service=camera', () => {
    queryParamMap$.next(convertToParamMap({ tab: 'media', service: 'camera' }));

    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('21 native Web APIs');
    expect(host.textContent).not.toContain('18 native Web APIs');
    expect(fixture.componentInstance.activeTab()).toBe('media');
    expect(host.querySelector('#panel-media')).toBeTruthy();
  });

  it('renders @defer @error fallback with remount retry when a deferred tab chunk fails', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Manual,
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
    }).overrideComponent(BrowserApisComponent, {
      set: {
        imports: [
          RouterLink,
          DemoHeroComponent,
          DemoTabStripComponent,
          WidgetErrorFallbackComponent,
        ],
        schemas: [NO_ERRORS_SCHEMA],
      },
    });

    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('#tab-media')!.click();
    fixture.detectChanges();

    const [mediaDefer] = await fixture.getDeferBlocks();
    await mediaDefer.render(DeferBlockState.Error);

    const panel = host.querySelector('#panel-media')!;
    const alert = panel.querySelector('[role="alert"]');
    expect(alert).toBeTruthy();
    expect(alert?.textContent).toContain('Media Demos');
    expect(alert?.textContent).toContain('Unable to load this section');
    expect(alert?.textContent).toContain('Reload Page');

    alert!.querySelector<HTMLButtonElement>('button')!.click();
    fixture.detectChanges();

    const [retriedDefer] = await fixture.getDeferBlocks();
    await retriedDefer.render(DeferBlockState.Complete);
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    expect(panel.querySelector('app-camera-demo')).toBeTruthy();

    fixture.destroy();
  });
});
