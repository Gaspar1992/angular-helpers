import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Subject, of, throwError } from 'rxjs';
import {
  FullscreenService,
  IntersectionObserverService,
  type NetworkInformation,
  NetworkInformationService,
  NotificationService,
  PageVisibilityService,
  ResizeObserverService,
  ScreenOrientationService,
  ServerSentEventsService,
} from '@angular-helpers/browser-web-apis';
import { FullscreenDemoComponent } from './fullscreen/fullscreen-demo.component';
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
import { ServerSentEventsDemoComponent } from './server-sent-events/server-sent-events-demo.component';

describe('Browser Web API demo error recovery', () => {
  const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
  const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const originalPermissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');
  const originalMediaRecorder = Object.getOwnPropertyDescriptor(window, 'MediaRecorder');
  const originalEventSource = Object.getOwnPropertyDescriptor(window, 'EventSource');
  const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');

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
    restore(window, 'EventSource', originalEventSource);
    restore(URL, 'createObjectURL', originalCreateObjectURL);
    restore(URL, 'revokeObjectURL', originalRevokeObjectURL);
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

  it('CameraDemoComponent revokes photo blob URLs on retake, dismiss, stop, destroy, and late toBlob, and cleans up detached video elements', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    let blobIndex = 0;
    const createObjectURL = vi.fn(() => `blob:camera-${++blobIndex}`);
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });

    const trackStop = vi.fn();
    const mockStream = { getTracks: () => [{ stop: trackStop }] } as unknown as MediaStream;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([]),
        getUserMedia: vi.fn().mockResolvedValue(mockStream),
      },
      configurable: true,
    });

    const detachedVideos: {
      el: HTMLVideoElement;
      play: ReturnType<typeof vi.fn>;
      pause: ReturnType<typeof vi.fn>;
    }[] = [];
    const pendingToBlobCallbacks: ((blob: Blob | null) => void)[] = [];
    let deferToBlob = false;
    let shouldFailPlay = false;
    let captureDetached = false;

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      if (tagName === 'video') {
        const video = originalCreateElement('video');
        const play = vi.fn(() =>
          shouldFailPlay ? Promise.reject(new Error('play failed')) : Promise.resolve(),
        );
        const pause = vi.fn();
        Object.defineProperty(video, 'play', { value: play, configurable: true });
        Object.defineProperty(video, 'pause', { value: pause, configurable: true });
        if (captureDetached) {
          detachedVideos.push({ el: video, play, pause });
        }
        return video;
      }
      if (tagName === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: vi.fn(() => ({ drawImage: vi.fn() })),
          toBlob: vi.fn((cb: (blob: Blob | null) => void) => {
            if (deferToBlob) {
              pendingToBlobCallbacks.push(cb);
            } else {
              cb(new Blob(['img'], { type: 'image/png' }));
            }
          }),
        } as unknown as HTMLCanvasElement;
      }
      return originalCreateElement(tagName);
    }) as typeof document.createElement);

    const fixture = TestBed.createComponent(CameraDemoComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    await comp.start();
    captureDetached = true;
    await comp.takePhoto();
    captureDetached = false;
    expect(comp.photoUrl()).toBe('blob:camera-1');
    expect(detachedVideos[0].pause).toHaveBeenCalledTimes(1);
    expect(detachedVideos[0].el.srcObject).toBeNull();

    // Retake revokes the previous photo URL
    captureDetached = true;
    await comp.takePhoto();
    captureDetached = false;
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:camera-1');
    expect(comp.photoUrl()).toBe('blob:camera-2');
    expect(detachedVideos[1].pause).toHaveBeenCalledTimes(1);
    expect(detachedVideos[1].el.srcObject).toBeNull();

    // Dismiss button revokes the current photo URL
    fixture.detectChanges();
    const dismissBtn = (fixture.nativeElement as HTMLElement).querySelector(
      'button[aria-label="Dismiss photo"]',
    ) as HTMLButtonElement | null;
    expect(dismissBtn).not.toBeNull();
    dismissBtn?.click();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:camera-2');
    expect(comp.photoUrl()).toBe('');

    // Error during play() still cleans up detached video element
    shouldFailPlay = true;
    captureDetached = true;
    await comp.takePhoto();
    captureDetached = false;
    expect(detachedVideos[2].pause).toHaveBeenCalledTimes(1);
    expect(detachedVideos[2].el.srcObject).toBeNull();
    expect(comp.error()).not.toBeNull();

    // Deferred toBlob finishing after stop() revokes its blob URL instead of storing it
    shouldFailPlay = false;
    deferToBlob = true;
    await comp.takePhoto();
    comp.stop();
    expect(pendingToBlobCallbacks.length).toBe(1);
    pendingToBlobCallbacks[0](new Blob(['late'], { type: 'image/png' }));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:camera-3');
    expect(comp.photoUrl()).toBe('');

    // ngOnDestroy revokes any active photo URL
    deferToBlob = false;
    await comp.start();
    await comp.takePhoto();
    expect(comp.photoUrl()).toBe('blob:camera-4');
    fixture.destroy();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:camera-4');
  });

  it('MediaRecorderDemoComponent revokes recorded blob URLs on restart, onstop, and destroy without allocating after teardown', async () => {
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    let blobIndex = 0;
    const createObjectURL = vi.fn(() => `blob:rec-${++blobIndex}`);
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });

    const trackStop = vi.fn();
    const mockStream = { getTracks: () => [{ stop: trackStop }] } as unknown as MediaStream;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: vi.fn().mockResolvedValue(mockStream),
      },
      configurable: true,
    });

    interface MockRecorder {
      state: 'inactive' | 'recording';
      ondataavailable: ((e: { data: Blob }) => void) | null;
      onerror: ((e: Event) => void) | null;
      onstop: (() => void) | null;
      start: () => void;
      stop: () => void;
    }

    const recorders: MockRecorder[] = [];
    class FakeMediaRecorder implements MockRecorder {
      state: 'inactive' | 'recording' = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      onstop: (() => void) | null = null;

      constructor() {
        recorders.push(this);
      }

      start(): void {
        this.state = 'recording';
      }

      stop(): void {
        this.state = 'inactive';
        this.onstop?.();
      }
    }

    Object.defineProperty(window, 'MediaRecorder', {
      value: FakeMediaRecorder,
      configurable: true,
    });

    const fixture = TestBed.createComponent(MediaRecorderDemoComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    await comp.start();
    recorders[0].ondataavailable?.({ data: new Blob(['chunk1']) });
    comp.stop();
    expect(comp.videoUrl()).toBe('blob:rec-1');

    // Starting a new recording revokes the prior blob URL
    await comp.start();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:rec-1');
    expect(comp.videoUrl()).toBeNull();

    // Stopping the second recording assigns a new blob URL
    recorders[1].ondataavailable?.({ data: new Blob(['chunk2']) });
    comp.stop();
    expect(comp.videoUrl()).toBe('blob:rec-2');

    // Start a third active recording, then destroy: should revoke prior URL and NOT allocate a new one
    await comp.start();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:rec-2');
    const callsBeforeDestroy = createObjectURL.mock.calls.length;
    const savedOnStop = recorders[2].onstop;
    fixture.destroy();
    expect(recorders[2].onstop).toBeNull();
    // Even if a retained handler fires after teardown, no new URL is allocated
    savedOnStop?.();
    expect(createObjectURL).toHaveBeenCalledTimes(callsBeforeDestroy);
    expect(comp.videoUrl()).toBeNull();
  });

  it('ServerSentEventsDemoComponent supports custom endpoint input, disconnects activeUrl after edits, and cleans up on destroy', () => {
    Object.defineProperty(window, 'EventSource', {
      value: vi.fn(),
      configurable: true,
    });

    const streams: Subject<{ data: unknown; type: string; lastEventId: string; origin: string }>[] =
      [];
    const connect = vi.fn(() => {
      const subject = new Subject<{
        data: unknown;
        type: string;
        lastEventId: string;
        origin: string;
      }>();
      streams.push(subject);
      return subject.asObservable();
    });
    const disconnect = vi.fn();

    TestBed.overrideComponent(ServerSentEventsDemoComponent, {
      set: {
        providers: [
          {
            provide: ServerSentEventsService,
            useValue: { connect, disconnect },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(ServerSentEventsDemoComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;

    const input = el.querySelector('#sse-endpoint-url') as HTMLInputElement | null;
    const connectBtn = Array.from(el.querySelectorAll('.svc-controls button')).find((btn) =>
      btn.textContent?.includes('Connect to Stream'),
    ) as HTMLButtonElement | undefined;
    expect(input).not.toBeNull();
    expect(connectBtn?.disabled).toBe(true);

    // Whitespace-only input keeps Connect disabled and connect() is a no-op
    comp.inputUrl.set('   ');
    fixture.detectChanges();
    expect(connectBtn?.disabled).toBe(true);
    comp.connect();
    expect(connect).not.toHaveBeenCalled();

    // Valid custom URL enables Connect and subscribes with trimmed URL
    if (input) {
      input.value = '  https://stream.example.com/events  ';
      input.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    expect(connectBtn?.disabled).toBe(false);

    comp.connect();
    expect(connect).toHaveBeenCalledWith('https://stream.example.com/events');
    expect(comp.connected()).toBe(true);
    expect(comp.activeUrl()).toBe('https://stream.example.com/events');

    streams[0].next({
      data: 'hello sse',
      type: 'message',
      lastEventId: '1',
      origin: 'https://stream.example.com',
    });
    expect(comp.messages()[0]?.text).toBe('hello sse');

    // Editing inputUrl while connected does not break disconnect()
    comp.inputUrl.set('https://other.example.com/events');
    comp.disconnect();
    expect(disconnect).toHaveBeenCalledWith('https://stream.example.com/events');
    expect(streams[0].observed).toBe(false);
    expect(comp.connected()).toBe(false);
    expect(comp.activeUrl()).toBe('');

    // Reconnect and verify ngOnDestroy unsubscribes and disconnects activeUrl
    comp.connect();
    expect(connect).toHaveBeenCalledWith('https://other.example.com/events');
    expect(streams[1].observed).toBe(true);
    fixture.destroy();
    expect(disconnect).toHaveBeenCalledWith('https://other.example.com/events');
    expect(streams[1].observed).toBe(false);
  });

  it('NetworkInformationDemoComponent and PageVisibilityDemoComponent unsubscribe prior watch streams on retry and teardown on destroy', () => {
    const netStreams: Subject<NetworkInformation>[] = [];
    const pvStreams: Subject<DocumentVisibilityState>[] = [];

    TestBed.overrideComponent(NetworkInformationDemoComponent, {
      set: {
        providers: [
          {
            provide: NetworkInformationService,
            useValue: {
              isSupported: () => true,
              getSnapshot: () => ({ online: true }),
              watch: () => {
                const subject = new Subject<NetworkInformation>();
                netStreams.push(subject);
                return subject.asObservable();
              },
            },
          },
        ],
      },
    });
    TestBed.overrideComponent(PageVisibilityDemoComponent, {
      set: {
        providers: [
          {
            provide: PageVisibilityService,
            useValue: {
              isSupported: () => true,
              watch: () => {
                const subject = new Subject<DocumentVisibilityState>();
                pvStreams.push(subject);
                return subject.asObservable();
              },
            },
          },
        ],
      },
    });

    const netFixture = TestBed.createComponent(NetworkInformationDemoComponent);
    netFixture.detectChanges();
    expect(netStreams).toHaveLength(1);
    expect(netStreams[0].observed).toBe(true);

    netFixture.componentInstance.startWatch();
    expect(netStreams).toHaveLength(2);
    expect(netStreams[0].observed).toBe(false);
    expect(netStreams[1].observed).toBe(true);

    netStreams[1].next({ online: false, effectiveType: '2g' });
    expect(netFixture.componentInstance.networkInfo().online).toBe(false);

    netFixture.destroy();
    expect(netStreams[1].observed).toBe(false);

    const pvFixture = TestBed.createComponent(PageVisibilityDemoComponent);
    pvFixture.detectChanges();
    expect(pvStreams).toHaveLength(1);
    expect(pvStreams[0].observed).toBe(true);

    pvFixture.componentInstance.startWatch();
    expect(pvStreams).toHaveLength(2);
    expect(pvStreams[0].observed).toBe(false);
    expect(pvStreams[1].observed).toBe(true);

    pvStreams[1].next('hidden');
    expect(pvFixture.componentInstance.visibilityState()).toBe('hidden');
    expect(pvFixture.componentInstance.pageVisible()).toBe(false);

    pvFixture.destroy();
    expect(pvStreams[1].observed).toBe(false);
  });

  it('Fullscreen, ScreenOrientation, IntersectionObserver, and ResizeObserver demos unsubscribe active streams on destroy', () => {
    const fsStream = new Subject<boolean>();
    const orientStream = new Subject<{ type: OrientationType; angle: number }>();
    const ioStream = new Subject<boolean>();
    const roStream = new Subject<ResizeObserverEntry[]>();

    TestBed.overrideComponent(FullscreenDemoComponent, {
      set: {
        providers: [
          {
            provide: FullscreenService,
            useValue: {
              isSupported: () => true,
              watch: () => fsStream.asObservable(),
              toggle: vi.fn(),
            },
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
              isSupported: () => true,
              getSnapshot: () => ({ type: 'landscape-primary', angle: 90 }),
              watch: () => orientStream.asObservable(),
              lock: vi.fn(),
              unlock: vi.fn(),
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
            useValue: {
              isSupported: () => true,
              observeVisibility: () => ioStream.asObservable(),
            },
          },
        ],
      },
    });
    TestBed.overrideComponent(ResizeObserverDemoComponent, {
      set: {
        providers: [
          {
            provide: ResizeObserverService,
            useValue: {
              isSupported: () => true,
              observe: () => roStream.asObservable(),
            },
          },
        ],
      },
    });

    const fsFixture = TestBed.createComponent(FullscreenDemoComponent);
    fsFixture.detectChanges();
    expect(fsStream.observed).toBe(true);
    fsStream.next(true);
    expect(fsFixture.componentInstance.isFullscreen()).toBe(true);
    fsFixture.destroy();
    expect(fsStream.observed).toBe(false);

    const orientFixture = TestBed.createComponent(ScreenOrientationDemoComponent);
    orientFixture.detectChanges();
    expect(orientStream.observed).toBe(true);
    orientStream.next({ type: 'portrait-primary', angle: 0 });
    expect(orientFixture.componentInstance.orientation()).toBe('portrait-primary');
    expect(orientFixture.componentInstance.angle()).toBe(0);
    orientFixture.destroy();
    expect(orientStream.observed).toBe(false);

    const ioFixture = TestBed.createComponent(IntersectionObserverDemoComponent);
    ioFixture.detectChanges();
    ioFixture.componentInstance.attach();
    expect(ioStream.observed).toBe(true);
    ioStream.next(true);
    expect(ioFixture.componentInstance.isIntersecting()).toBe(true);
    ioFixture.destroy();
    expect(ioStream.observed).toBe(false);

    const roFixture = TestBed.createComponent(ResizeObserverDemoComponent);
    roFixture.detectChanges();
    roFixture.componentInstance.attach();
    expect(roStream.observed).toBe(true);
    roStream.next([{ contentRect: { width: 420, height: 240 } } as ResizeObserverEntry]);
    expect(roFixture.componentInstance.width()).toBe(420);
    expect(roFixture.componentInstance.height()).toBe(240);
    roFixture.destroy();
    expect(roStream.observed).toBe(false);
  });
});
