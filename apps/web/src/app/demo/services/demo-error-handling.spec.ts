import { TestBed } from '@angular/core/testing';
import { Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  IntersectionObserverService,
  NetworkInformationService,
  NotificationService,
  PageVisibilityService,
  ResizeObserverService,
  ScreenOrientationService,
  provideBrowserWebApis,
  provideIntersectionObserver,
  provideNetworkInformation,
  providePageVisibility,
  provideResizeObserver,
  provideScreenOrientation,
  type NetworkInformation,
  type ScreenOrientationInfo,
} from '@angular-helpers/browser-web-apis';
import { GeolocationDemoComponent } from './geolocation/geolocation-demo.component';
import { NotificationDemoComponent } from './notification/notification-demo.component';
import { CameraDemoComponent } from './camera/camera-demo.component';
import { MediaRecorderDemoComponent } from './media-recorder/media-recorder-demo.component';
import { ClipboardDemoComponent } from './clipboard/clipboard-demo.component';
import { ScreenOrientationDemoComponent } from './screen-orientation/screen-orientation-demo.component';
import { NetworkInformationDemoComponent } from './network-information/network-information-demo.component';
import { IntersectionObserverDemoComponent } from './intersection-observer/intersection-observer-demo.component';
import { ResizeObserverDemoComponent } from './resize-observer/resize-observer-demo.component';
import { WebTransportDemoComponent } from './web-transport/web-transport-demo.component';
import { PageVisibilityDemoComponent } from './page-visibility/page-visibility-demo.component';

describe('Browser Web API demo error recovery', () => {
  const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
  const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const originalPermissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');
  const originalMediaRecorder = Object.getOwnPropertyDescriptor(window, 'MediaRecorder');

  afterEach(() => {
    const restore = (
      target: object,
      key: string,
      descriptor: PropertyDescriptor | undefined,
    ): void => {
      if (descriptor) {
        Object.defineProperty(target, key, descriptor);
      } else {
        Reflect.deleteProperty(target, key);
      }
    };

    restore(navigator, 'geolocation', originalGeolocation);
    restore(navigator, 'mediaDevices', originalMediaDevices);
    restore(navigator, 'clipboard', originalClipboard);
    restore(navigator, 'permissions', originalPermissions);
    restore(window, 'MediaRecorder', originalMediaRecorder);
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('GeolocationDemoComponent catches getCurrentPosition and watchPosition permission denials with retry/reset', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    const mockPosition = {
      coords: {
        latitude: 37.7749,
        longitude: -122.4194,
        accuracy: 10,
        altitude: 15.5,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        toJSON: () => ({}),
      },
      timestamp: 1700000000000,
      toJSON: () => ({}),
    } as GeolocationPosition;

    let failOnce = true;
    const getCurrentPosition = vi.fn(
      (success: PositionCallback, error?: PositionErrorCallback | null) => {
        if (failOnce) {
          failOnce = false;
          error?.({
            code: 1,
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
            message: 'User denied Geolocation',
          } as GeolocationPositionError);
        } else {
          success(mockPosition);
        }
      },
    );
    let watchFail = true;
    const watchPosition = vi.fn(
      (success: PositionCallback, error?: PositionErrorCallback | null) => {
        if (watchFail) {
          watchFail = false;
          error?.({
            code: 3,
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
            message: 'Timeout expired',
          } as GeolocationPositionError);
        } else {
          success(mockPosition);
        }
        return 42;
      },
    );
    const clearWatch = vi.fn();

    Object.defineProperty(navigator, 'geolocation', {
      value: { getCurrentPosition, watchPosition, clearWatch },
      configurable: true,
    });

    const fixture = TestBed.createComponent(GeolocationDemoComponent);
    fixture.detectChanges();

    // retry() without prior lastAction falls back to getLocation()
    fixture.componentInstance.retry();
    await Promise.resolve();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Location permission denied');

    // retry() succeeds on second attempt and renders position + formatted timestamp
    fixture.componentInstance.retry();
    await Promise.resolve();
    fixture.detectChanges();
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.position()).toEqual(mockPosition);
    expect(fixture.componentInstance.formatDate(1700000000000)).toBeTruthy();

    fixture.componentInstance.resetError();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')).toBeNull();

    // watchLocation() error callback
    fixture.componentInstance.watchLocation();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Location request timed out');

    // watchLocation() success + stopWatch()
    fixture.componentInstance.watchLocation();
    expect(fixture.componentInstance.watchId()).toBe(42);
    fixture.componentInstance.stopWatch();
    expect(clearWatch).toHaveBeenCalledWith(42);
    expect(fixture.componentInstance.watchId()).toBeNull();

    // watchLocation() synchronous throw
    watchPosition.mockImplementationOnce(() => {
      throw new DOMException('Not supported', 'NotSupportedError');
    });
    fixture.componentInstance.watchLocation();
    expect(fixture.componentInstance.error()?.kind).toBe('not-supported');
  });

  it('NotificationDemoComponent handles denied, granted, requestPermission, show, retry, and resetError flows', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });

    let currentPermission: NotificationPermission = 'denied';
    const requestNotificationPermission = vi
      .fn<() => Promise<NotificationPermission>>()
      .mockResolvedValue('granted');
    const showNotification = vi.fn();

    TestBed.overrideComponent(NotificationDemoComponent, {
      set: {
        providers: [
          {
            provide: NotificationService,
            useValue: {
              isSupported: () => true,
              get permission() {
                return currentPermission;
              },
              requestNotificationPermission,
              showNotification,
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(NotificationDemoComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(el.querySelectorAll('.svc-controls button')) as HTMLButtonElement[];
    expect(buttons[0]?.disabled).toBe(true);
    expect(buttons[1]?.disabled).toBe(true);

    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Notifications blocked by browser');
    expect(alert?.textContent).toContain('Check Again');

    // Denied guards return early
    await fixture.componentInstance.requestPermission();
    fixture.componentInstance.show();
    expect(requestNotificationPermission).not.toHaveBeenCalled();
    expect(showNotification).not.toHaveBeenCalled();

    // User updates browser settings -> retry ("Check Again") syncs permission
    currentPermission = 'default';
    fixture.componentInstance.retry();
    expect(fixture.componentInstance.permission()).toBe('default');

    // requestPermission() rejects -> captures error -> retry() succeeds
    requestNotificationPermission.mockRejectedValueOnce(
      new DOMException('Denied', 'NotAllowedError'),
    );
    await fixture.componentInstance.requestPermission();
    expect(fixture.componentInstance.error()?.kind).toBe('permission-denied');

    fixture.componentInstance.retry();
    await Promise.resolve();
    expect(fixture.componentInstance.permission()).toBe('granted');

    // show() succeeds, then throws and resets
    fixture.componentInstance.show();
    expect(showNotification).toHaveBeenCalledTimes(1);

    showNotification.mockImplementationOnce(() => {
      throw new Error('Notification failed');
    });
    fixture.componentInstance.show();
    expect(fixture.componentInstance.error()?.message).toContain('Notification failed');

    fixture.componentInstance.resetError();
    expect(fixture.componentInstance.error()).toBeNull();
  });

  it('CameraDemoComponent handles device enumeration, start, takePhoto, stop, retry, and resetError', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    const stopTrack = vi.fn();
    const fakeStream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
    const enumerateDevices = vi
      .fn()
      .mockResolvedValue([{ kind: 'videoinput', deviceId: 'cam-1', label: 'Front Camera' }]);
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'))
      .mockResolvedValueOnce(fakeStream);

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { enumerateDevices, getUserMedia },
      configurable: true,
    });

    const fixture = TestBed.createComponent(CameraDemoComponent);
    fixture.detectChanges();
    await Promise.resolve();

    expect(fixture.componentInstance.availableCameras().length).toBe(1);
    expect(fixture.componentInstance.selectedCamera).toBe('cam-1');

    // retry() before lastAction invokes loadDevices(true) and reports errors
    enumerateDevices.mockRejectedValueOnce(new DOMException('Busy', 'NotReadableError'));
    fixture.componentInstance.retry();
    await Promise.resolve();
    expect(fixture.componentInstance.error()?.kind).toBe('unavailable');

    // start() fails with NotAllowedError
    await fixture.componentInstance.start();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Camera permission denied');

    // retry() succeeds and starts stream
    fixture.componentInstance.retry();
    await Promise.resolve();
    expect(fixture.componentInstance.videoStream()).toBe(fakeStream);

    // takePhoto() catches play() error cleanly
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValueOnce(
      new DOMException('Play interrupted', 'AbortError'),
    );
    await fixture.componentInstance.takePhoto();
    expect(fixture.componentInstance.error()?.kind).toBe('abort');

    fixture.componentInstance.resetError();
    expect(fixture.componentInstance.error()).toBeNull();

    // stop() stops tracks and clears stream
    fixture.componentInstance.stop();
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.videoStream()).toBeNull();
  });

  it('MediaRecorderDemoComponent handles missing hardware, recording lifecycle, onerror, retry, and resetError', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    const stopTrack = vi.fn();
    const fakeStream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;

    const mockRecorder = {
      state: 'inactive',
      ondataavailable: null as ((e: { data: Blob }) => void) | null,
      onerror: null as ((e: Event & { error?: unknown }) => void) | null,
      onstop: null as (() => void) | null,
      start: vi.fn(() => {
        mockRecorder.state = 'recording';
      }),
      stop: vi.fn(() => {
        mockRecorder.state = 'inactive';
        mockRecorder.onstop?.();
      }),
    };

    class MockMediaRecorder {
      constructor() {
        return mockRecorder;
      }
    }

    Object.defineProperty(window, 'MediaRecorder', {
      value: MockMediaRecorder,
      configurable: true,
    });
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Requested device not found', 'NotFoundError'))
      .mockResolvedValueOnce(fakeStream);
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true,
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-video');

    const fixture = TestBed.createComponent(MediaRecorderDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.start();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('No media device found');

    // retry() starts recording
    fixture.componentInstance.retry();
    await Promise.resolve();
    expect(fixture.componentInstance.recording()).toBe(true);

    mockRecorder.ondataavailable?.({ data: new Blob(['chunk']) });
    fixture.componentInstance.stop();
    expect(fixture.componentInstance.recording()).toBe(false);
    expect(fixture.componentInstance.videoUrl()).toBe('blob:mock-video');
    expect(stopTrack).toHaveBeenCalled();

    // onerror callback surfaces normalized error
    mockRecorder.onerror?.({
      error: new DOMException('Hardware busy', 'NotReadableError'),
    } as Event & { error?: unknown });
    expect(fixture.componentInstance.error()?.kind).toBe('unavailable');

    fixture.componentInstance.resetError();
    expect(fixture.componentInstance.error()).toBeNull();
  });

  it('ClipboardDemoComponent surfaces permission denial errors and supports copy, paste, retry, and reset', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Write denied', 'NotAllowedError'))
      .mockResolvedValueOnce(undefined);
    const readText = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Read denied', 'NotAllowedError'))
      .mockResolvedValueOnce('hello world');

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText, readText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(ClipboardDemoComponent);
    fixture.detectChanges();

    // retry() before lastAction defaults to paste()
    fixture.componentInstance.retry();
    await Promise.resolve();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Clipboard permission denied',
    );

    // retry() runs paste() again and succeeds
    fixture.componentInstance.retry();
    await Promise.resolve();
    expect(fixture.componentInstance.clipboardText()).toBe('hello world');

    // copy() rejects then succeeds
    await fixture.componentInstance.copy();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Clipboard permission denied',
    );

    fixture.componentInstance.resetError();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')).toBeNull();

    await fixture.componentInstance.copy();
    expect(fixture.componentInstance.clipboardText()).toContain('Angular Helpers');
  });

  it('ScreenOrientationDemoComponent handles watch stream, lock/unlock errors, retry, and reset', async () => {
    const watch$ = new Subject<ScreenOrientationInfo>();
    const lock = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Unsupported lock', 'NotSupportedError'))
      .mockResolvedValueOnce(undefined);
    const unlock = vi.fn().mockImplementationOnce(() => {
      throw new Error('Unlock failed');
    });

    TestBed.configureTestingModule({
      providers: [provideBrowserWebApis({ services: [provideScreenOrientation()] })],
    });
    TestBed.overrideComponent(ScreenOrientationDemoComponent, {
      set: {
        providers: [
          {
            provide: ScreenOrientationService,
            useValue: {
              isSupported: () => true,
              getSnapshot: () => ({ type: 'portrait-primary', angle: 0 }),
              watch: () => watch$.asObservable(),
              lock,
              unlock,
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(ScreenOrientationDemoComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.orientation()).toBe('portrait-primary');
    watch$.next({ type: 'landscape-primary', angle: 90 });
    expect(fixture.componentInstance.orientation()).toBe('landscape-primary');
    expect(fixture.componentInstance.angle()).toBe(90);

    await fixture.componentInstance.lock('landscape');
    expect(fixture.componentInstance.error()?.kind).toBe('not-supported');

    fixture.componentInstance.retry();
    await Promise.resolve();
    expect(lock).toHaveBeenCalledTimes(2);

    fixture.componentInstance.unlock();
    expect(fixture.componentInstance.error()?.message).toContain('Unlock failed');

    fixture.componentInstance.resetError();
    expect(fixture.componentInstance.error()).toBeNull();

    watch$.error(new Error('Stream error'));
    expect(fixture.componentInstance.error()?.message).toContain('Stream error');
    fixture.destroy();
  });

  it('NetworkInformationDemoComponent and PageVisibilityDemoComponent surface watch errors and reset', () => {
    const netWatch$ = new Subject<NetworkInformation>();
    TestBed.configureTestingModule({
      providers: [provideBrowserWebApis({ services: [provideNetworkInformation()] })],
    });
    TestBed.overrideComponent(NetworkInformationDemoComponent, {
      set: {
        providers: [
          {
            provide: NetworkInformationService,
            useValue: {
              isSupported: () => true,
              getSnapshot: () => ({ online: true, effectiveType: '4g' }),
              watch: () => netWatch$.asObservable(),
            },
          },
        ],
      },
    });

    const netFixture = TestBed.createComponent(NetworkInformationDemoComponent);
    netFixture.detectChanges();
    netFixture.componentInstance.supported.set(true);
    netFixture.componentInstance.startWatch();
    netWatch$.next({ online: false, effectiveType: '2g' });
    expect(netFixture.componentInstance.networkInfo().online).toBe(false);
    netWatch$.error(new Error('Network watch failed'));
    expect(netFixture.componentInstance.error()?.message).toContain('Network watch failed');
    netFixture.componentInstance.resetError();
    expect(netFixture.componentInstance.error()).toBeNull();
    netFixture.destroy();

    TestBed.resetTestingModule();
    const visWatch$ = new Subject<'visible' | 'hidden'>();
    TestBed.configureTestingModule({
      providers: [provideBrowserWebApis({ services: [providePageVisibility()] })],
    });
    TestBed.overrideComponent(PageVisibilityDemoComponent, {
      set: {
        providers: [
          {
            provide: PageVisibilityService,
            useValue: {
              isSupported: () => true,
              watch: () => visWatch$.asObservable(),
            },
          },
        ],
      },
    });

    const visFixture = TestBed.createComponent(PageVisibilityDemoComponent);
    visFixture.detectChanges();
    visFixture.componentInstance.supported.set(true);
    visFixture.componentInstance.startWatch();
    visWatch$.next('hidden');
    expect(visFixture.componentInstance.pageVisible()).toBe(false);
    visWatch$.error(new Error('Visibility error'));
    expect(visFixture.componentInstance.error()?.message).toContain('Visibility error');
    visFixture.componentInstance.resetError();
    expect(visFixture.componentInstance.error()).toBeNull();
    visFixture.destroy();
  });

  it('IntersectionObserverDemoComponent and ResizeObserverDemoComponent surface attach and stream errors', () => {
    const inter$ = new Subject<boolean>();
    const observeVisibility = vi
      .fn()
      .mockReturnValueOnce(inter$.asObservable())
      .mockImplementationOnce(() => {
        throw new Error('Sync intersection failure');
      });

    TestBed.configureTestingModule({
      providers: [provideBrowserWebApis({ services: [provideIntersectionObserver()] })],
    });
    TestBed.overrideComponent(IntersectionObserverDemoComponent, {
      set: {
        providers: [
          {
            provide: IntersectionObserverService,
            useValue: {
              isSupported: () => true,
              observeVisibility,
            },
          },
        ],
      },
    });

    const interFixture = TestBed.createComponent(IntersectionObserverDemoComponent);
    interFixture.detectChanges();
    interFixture.componentInstance.supported.set(true);
    interFixture.componentInstance.attach();
    expect(interFixture.componentInstance.observing()).toBe(true);
    inter$.next(true);
    expect(interFixture.componentInstance.isIntersecting()).toBe(true);
    inter$.error(new Error('Intersection stream error'));
    expect(interFixture.componentInstance.observing()).toBe(false);
    expect(interFixture.componentInstance.error()?.message).toContain('Intersection stream error');

    interFixture.componentInstance.attach();
    expect(interFixture.componentInstance.error()?.message).toContain('Sync intersection failure');
    interFixture.componentInstance.resetError();
    expect(interFixture.componentInstance.error()).toBeNull();
    interFixture.destroy();

    TestBed.resetTestingModule();
    const resize$ = new Subject<ResizeObserverEntry[]>();
    const observe = vi
      .fn()
      .mockReturnValueOnce(resize$.asObservable())
      .mockReturnValueOnce(throwError(() => new Error('Resize stream error')))
      .mockImplementationOnce(() => {
        throw new Error('Sync resize failure');
      });

    TestBed.configureTestingModule({
      providers: [provideBrowserWebApis({ services: [provideResizeObserver()] })],
    });
    TestBed.overrideComponent(ResizeObserverDemoComponent, {
      set: {
        providers: [
          {
            provide: ResizeObserverService,
            useValue: {
              isSupported: () => true,
              observe,
            },
          },
        ],
      },
    });

    const resizeFixture = TestBed.createComponent(ResizeObserverDemoComponent);
    resizeFixture.detectChanges();
    resizeFixture.componentInstance.supported.set(true);
    resizeFixture.componentInstance.attach();
    resize$.next([{ contentRect: { width: 320, height: 100 } } as ResizeObserverEntry]);
    expect(resizeFixture.componentInstance.width()).toBe(320);
    expect(resizeFixture.componentInstance.height()).toBe(100);

    resizeFixture.componentInstance.attach();
    expect(resizeFixture.componentInstance.error()?.message).toContain('Resize stream error');

    resizeFixture.componentInstance.attach();
    expect(resizeFixture.componentInstance.error()?.message).toContain('Sync resize failure');
    resizeFixture.componentInstance.resetError();
    expect(resizeFixture.componentInstance.error()).toBeNull();
    resizeFixture.destroy();
  });

  it('WebTransportDemoComponent supports retry, resetError, and manual effectiveError', () => {
    const fixture = TestBed.createComponent(WebTransportDemoComponent);
    fixture.detectChanges();

    // retry() without lastAction connects using inputUrl
    fixture.componentInstance.retry();
    expect(fixture.componentInstance.activeUrl()).toBe('https://echo.webtransport.day');

    // manual error takes precedence in effectiveError()
    fixture.componentInstance.error.set({
      kind: 'network',
      title: 'Manual error',
      message: 'Datagram failed',
      recoveryHint: 'Retry',
      isPermissionDenied: false,
    });
    expect(fixture.componentInstance.effectiveError()?.title).toBe('Manual error');

    // retry() with lastAction re-runs connect and clears error
    fixture.componentInstance.retry();
    expect(fixture.componentInstance.error()).toBeNull();

    fixture.componentInstance.resetError();
    expect(fixture.componentInstance.error()).toBeNull();
  });
});
