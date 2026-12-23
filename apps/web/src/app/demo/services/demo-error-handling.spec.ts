import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { of, throwError } from 'rxjs';
import {
  IntersectionObserverService,
  NetworkInformationService,
  NotificationService,
  PageVisibilityService,
  ResizeObserverService,
  ScreenOrientationService,
} from '@angular-helpers/browser-web-apis';
import { GeolocationDemoComponent } from './geolocation/geolocation-demo.component';
import { NotificationDemoComponent } from './notification/notification-demo.component';
import { CameraDemoComponent } from './camera/camera-demo.component';
import { MediaRecorderDemoComponent } from './media-recorder/media-recorder-demo.component';
import { ClipboardDemoComponent } from './clipboard/clipboard-demo.component';
import { PageVisibilityDemoComponent } from './page-visibility/page-visibility-demo.component';
import { ScreenOrientationDemoComponent } from './screen-orientation/screen-orientation-demo.component';
import { NetworkInformationDemoComponent } from './network-information/network-information-demo.component';
import { IntersectionObserverDemoComponent } from './intersection-observer/intersection-observer-demo.component';
import { ResizeObserverDemoComponent } from './resize-observer/resize-observer-demo.component';

describe('Browser Web API demo error recovery', () => {
  const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
  const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const originalPermissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');
  const originalMediaRecorder = Object.getOwnPropertyDescriptor(window, 'MediaRecorder');

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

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
  });

  it('GeolocationDemoComponent catches getCurrentPosition and watchPosition permission denials with retry/reset', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    const getCurrentPosition = vi.fn(
      (_success: PositionCallback, error?: PositionErrorCallback | null) => {
        error?.({
          code: 1,
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
          message: 'User denied Geolocation',
        } as GeolocationPositionError);
      },
    );
    const watchPosition = vi.fn(
      (_success: PositionCallback, error?: PositionErrorCallback | null) => {
        error?.({
          code: 3,
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
          message: 'Timeout expired',
        } as GeolocationPositionError);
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

    await fixture.componentInstance.getLocation();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Location permission denied');

    fixture.componentInstance.retry();
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);

    fixture.componentInstance.resetError();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')).toBeNull();

    fixture.componentInstance.watchLocation();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Location request timed out');
  });

  it('NotificationDemoComponent disables Request Permission when denied and renders recovery alert', () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });

    TestBed.overrideComponent(NotificationDemoComponent, {
      set: {
        providers: [
          {
            provide: NotificationService,
            useValue: {
              isSupported: () => true,
              permission: 'denied' as NotificationPermission,
              requestNotificationPermission: vi.fn().mockResolvedValue('denied'),
              showNotification: vi.fn(),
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
  });

  it('CameraDemoComponent catches getUserMedia NotAllowedError without unhandled rejection', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    const getUserMedia = vi
      .fn()
      .mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'));
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([]),
        getUserMedia,
      },
      configurable: true,
    });

    const fixture = TestBed.createComponent(CameraDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.start();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Camera permission denied');
  });

  it('MediaRecorderDemoComponent catches missing hardware NotFoundError without unhandled rejection', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    Object.defineProperty(window, 'MediaRecorder', {
      value: vi.fn(),
      configurable: true,
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: vi
          .fn()
          .mockRejectedValue(new DOMException('Requested device not found', 'NotFoundError')),
      },
      configurable: true,
    });

    const fixture = TestBed.createComponent(MediaRecorderDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.start();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('No media device found');
  });

  it('ClipboardDemoComponent surfaces permission denial errors for copy and paste', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: vi.fn().mockRejectedValue(new DOMException('Write denied', 'NotAllowedError')),
        readText: vi.fn().mockRejectedValue(new DOMException('Read denied', 'NotAllowedError')),
      },
      configurable: true,
    });

    const fixture = TestBed.createComponent(ClipboardDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.copy();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Clipboard permission denied',
    );

    fixture.componentInstance.resetError();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')).toBeNull();

    await fixture.componentInstance.paste();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Clipboard permission denied',
    );
  });

  it('NotificationDemoComponent handles permission grant, show success/error, retry, and resetError', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    const mockSvc = {
      isSupported: () => true,
      permission: 'default' as NotificationPermission,
      requestNotificationPermission: vi.fn(),
      showNotification: vi
        .fn()
        .mockImplementationOnce(() => {
          throw new Error('Show failed');
        })
        .mockImplementationOnce(() => undefined),
    };
    mockSvc.requestNotificationPermission
      .mockRejectedValueOnce(new Error('Prompt failed'))
      .mockImplementationOnce(async () => {
        mockSvc.permission = 'granted';
        return 'granted';
      });
    const showNotification = mockSvc.showNotification;

    TestBed.overrideComponent(NotificationDemoComponent, {
      set: {
        providers: [
          {
            provide: NotificationService,
            useValue: mockSvc,
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(NotificationDemoComponent);
    fixture.detectChanges();

    // show() while not granted is a no-op
    fixture.componentInstance.show();
    expect(showNotification).not.toHaveBeenCalled();

    // retry() without prior error clears error cleanly
    fixture.componentInstance.retry();
    expect(fixture.componentInstance.error()).toBeNull();

    // requestPermission() error -> retry() succeeds and grants
    await fixture.componentInstance.requestPermission();
    expect(fixture.componentInstance.error()).not.toBeNull();
    fixture.componentInstance.retry();
    await Promise.resolve();
    expect(fixture.componentInstance.permission()).toBe('granted');

    // show() error -> retry() succeeds -> resetError()
    fixture.componentInstance.show();
    expect(fixture.componentInstance.error()).not.toBeNull();
    fixture.componentInstance.retry();
    expect(showNotification).toHaveBeenCalledTimes(2);
    fixture.componentInstance.resetError();
    expect(fixture.componentInstance.error()).toBeNull();
  });

  it('ClipboardDemoComponent retries last action and succeeds when clipboard is granted', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    const writeText = vi.fn().mockResolvedValue(undefined);
    const readText = vi.fn().mockResolvedValue('hello');
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText, readText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(ClipboardDemoComponent);
    fixture.detectChanges();

    // retry() with no lastAction falls back to paste()
    fixture.componentInstance.retry();
    await Promise.resolve();
    expect(readText).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.clipboardText()).toBe('hello');

    // copy() sets lastAction and retry() invokes writeText again
    await fixture.componentInstance.copy();
    expect(writeText).toHaveBeenCalledTimes(1);
    fixture.componentInstance.retry();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it('ScreenOrientationDemoComponent handles watch updates, lock/unlock errors, retry, and resetError', async () => {
    const lock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Lock denied'))
      .mockResolvedValueOnce(undefined);
    const unlock = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('Unlock failed');
      })
      .mockImplementationOnce(() => undefined);

    TestBed.overrideComponent(ScreenOrientationDemoComponent, {
      set: {
        providers: [
          {
            provide: ScreenOrientationService,
            useValue: {
              isSupported: () => true,
              getSnapshot: () => ({ type: 'landscape-primary', angle: 90 }),
              watch: () => of({ type: 'portrait-primary', angle: 0 }),
              lock,
              unlock,
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(ScreenOrientationDemoComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    expect(comp.orientation()).toBe('portrait-primary');
    comp.setMode('Signal Fn');
    expect(comp.apiMode()).toBe('Signal Fn');

    await comp.lock('landscape');
    expect(comp.error()).not.toBeNull();
    comp.retry();
    await Promise.resolve();
    expect(lock).toHaveBeenCalledTimes(2);

    comp.unlock();
    expect(comp.error()).not.toBeNull();
    comp.retry();
    expect(unlock).toHaveBeenCalledTimes(2);

    comp.resetError();
    expect(comp.error()).toBeNull();
    fixture.destroy();
  });

  it('NetworkInformationDemoComponent handles supported snapshot, watch error, and resetError', () => {
    TestBed.overrideComponent(NetworkInformationDemoComponent, {
      set: {
        providers: [
          {
            provide: NetworkInformationService,
            useValue: {
              isSupported: () => true,
              getSnapshot: () => ({ online: true, effectiveType: '4g' }),
              watch: () => throwError(() => new Error('Network unavailable')),
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(NetworkInformationDemoComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    comp.setMode('Signal Fn');
    expect(comp.apiMode()).toBe('Signal Fn');
    comp.startWatch();
    expect(comp.error()).not.toBeNull();
    comp.resetError();
    expect(comp.error()).toBeNull();
    fixture.destroy();
  });

  it('IntersectionObserverDemoComponent handles attach success, error, throw, and resetError', () => {
    const observeVisibility = vi
      .fn()
      .mockReturnValueOnce(of(true))
      .mockReturnValueOnce(throwError(() => new Error('IO stream failed')))
      .mockImplementationOnce(() => {
        throw new Error('IO sync throw');
      });

    TestBed.overrideComponent(IntersectionObserverDemoComponent, {
      set: {
        providers: [
          {
            provide: IntersectionObserverService,
            useValue: { isSupported: () => true, observeVisibility },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(IntersectionObserverDemoComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    comp.setMode('Signal Fn');
    expect(comp.apiMode()).toBe('Signal Fn');
    comp.setMode('Service');
    fixture.detectChanges();

    comp.attach();
    expect(comp.observing()).toBe(true);
    expect(comp.isIntersecting()).toBe(true);

    comp.attach();
    expect(comp.error()).not.toBeNull();

    comp.resetError();
    expect(comp.error()).toBeNull();

    comp.attach();
    expect(comp.observing()).toBe(false);
    expect(comp.error()).not.toBeNull();
    fixture.destroy();
  });

  it('ResizeObserverDemoComponent handles attach success, error, throw, and resetError', () => {
    const observe = vi
      .fn()
      .mockReturnValueOnce(of([{ contentRect: { width: 320, height: 180 } }]))
      .mockReturnValueOnce(throwError(() => new Error('RO stream failed')))
      .mockImplementationOnce(() => {
        throw new Error('RO sync throw');
      });

    TestBed.overrideComponent(ResizeObserverDemoComponent, {
      set: {
        providers: [
          {
            provide: ResizeObserverService,
            useValue: { isSupported: () => true, observe },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(ResizeObserverDemoComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    comp.setMode('Signal Fn');
    expect(comp.apiMode()).toBe('Signal Fn');
    comp.setMode('Service');
    fixture.detectChanges();

    comp.attach();
    expect(comp.observing()).toBe(true);
    expect(comp.width()).toBe(320);
    expect(comp.height()).toBe(180);

    comp.attach();
    expect(comp.error()).not.toBeNull();

    comp.resetError();
    expect(comp.error()).toBeNull();

    comp.attach();
    expect(comp.observing()).toBe(false);
    expect(comp.error()).not.toBeNull();
    fixture.destroy();
  });

  it('observer and screen orientation demos return early when browser APIs are unsupported', async () => {
    const pvWatch = vi.fn();
    const netWatch = vi.fn();
    const orientLock = vi.fn();
    const orientUnlock = vi.fn();
    const ioObserve = vi.fn();
    const roObserve = vi.fn();

    TestBed.overrideComponent(PageVisibilityDemoComponent, {
      set: {
        providers: [
          {
            provide: PageVisibilityService,
            useValue: { isSupported: () => false, watch: pvWatch },
          },
        ],
      },
    });
    TestBed.overrideComponent(NetworkInformationDemoComponent, {
      set: {
        providers: [
          {
            provide: NetworkInformationService,
            useValue: { isSupported: () => false, watch: netWatch },
          },
        ],
      },
    });
    TestBed.overrideComponent(ScreenOrientationDemoComponent, {
      set: {
        providers: [
          {
            provide: ScreenOrientationService,
            useValue: {
              isSupported: () => false,
              lock: orientLock,
              unlock: orientUnlock,
              watch: vi.fn(),
            },
          },
        ],
      },
    });
    TestBed.overrideComponent(IntersectionObserverDemoComponent, {
      set: {
        providers: [
          {
            provide: IntersectionObserverService,
            useValue: { isSupported: () => false, observeVisibility: ioObserve },
          },
        ],
      },
    });
    TestBed.overrideComponent(ResizeObserverDemoComponent, {
      set: {
        providers: [
          {
            provide: ResizeObserverService,
            useValue: { isSupported: () => false, observe: roObserve },
          },
        ],
      },
    });

    const pvFixture = TestBed.createComponent(PageVisibilityDemoComponent);
    pvFixture.detectChanges();
    pvFixture.componentInstance.startWatch();
    expect(pvWatch).not.toHaveBeenCalled();
    pvFixture.destroy();

    const netFixture = TestBed.createComponent(NetworkInformationDemoComponent);
    netFixture.detectChanges();
    netFixture.componentInstance.startWatch();
    expect(netWatch).not.toHaveBeenCalled();
    netFixture.destroy();

    const orientFixture = TestBed.createComponent(ScreenOrientationDemoComponent);
    orientFixture.detectChanges();
    await orientFixture.componentInstance.lock('portrait');
    orientFixture.componentInstance.unlock();
    expect(orientLock).not.toHaveBeenCalled();
    expect(orientUnlock).not.toHaveBeenCalled();
    orientFixture.destroy();

    const ioFixture = TestBed.createComponent(IntersectionObserverDemoComponent);
    ioFixture.detectChanges();
    ioFixture.componentInstance.attach();
    expect(ioObserve).not.toHaveBeenCalled();
    ioFixture.destroy();

    const roFixture = TestBed.createComponent(ResizeObserverDemoComponent);
    roFixture.detectChanges();
    roFixture.componentInstance.attach();
    expect(roObserve).not.toHaveBeenCalled();
    roFixture.destroy();
  });
});
