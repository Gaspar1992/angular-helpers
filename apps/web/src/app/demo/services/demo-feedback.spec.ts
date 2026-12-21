import { TestBed } from '@angular/core/testing';
import { throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EyeDropperService,
  FileSystemAccessService,
  FullscreenService,
  IdleDetectorService,
  ScreenOrientationService,
  ScreenWakeLockService,
  ServerSentEventsService,
  SpeechSynthesisService,
} from '@angular-helpers/browser-web-apis';
import { CameraDemoComponent } from './camera/camera-demo.component';
import { ClipboardDemoComponent } from './clipboard/clipboard-demo.component';
import { EyeDropperDemoComponent } from './eye-dropper/eye-dropper-demo.component';
import { FileSystemAccessDemoComponent } from './file-system-access/file-system-access-demo.component';
import { FullscreenDemoComponent } from './fullscreen/fullscreen-demo.component';
import { GeolocationDemoComponent } from './geolocation/geolocation-demo.component';
import { IdleDetectorDemoComponent } from './idle-detector/idle-detector-demo.component';
import { MediaDevicesDemoComponent } from './media-devices/media-devices-demo.component';
import { MediaRecorderDemoComponent } from './media-recorder/media-recorder-demo.component';
import { ScreenOrientationDemoComponent } from './screen-orientation/screen-orientation-demo.component';
import { ScreenWakeLockDemoComponent } from './screen-wake-lock/screen-wake-lock-demo.component';
import { ServerSentEventsDemoComponent } from './server-sent-events/server-sent-events-demo.component';
import { SpeechSynthesisDemoComponent } from './speech-synthesis/speech-synthesis-demo.component';

function defineProp(target: object, key: string, value: unknown): () => void {
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, {
    configurable: true,
    writable: true,
    value,
  });
  return () => {
    if (original) {
      Object.defineProperty(target, key, original);
    } else {
      delete (target as Record<string, unknown>)[key];
    }
  };
}

function removeProp(target: object, key: string): () => void {
  const original = Object.getOwnPropertyDescriptor(target, key);
  delete (target as Record<string, unknown>)[key];
  return () => {
    if (original) {
      Object.defineProperty(target, key, original);
    }
  };
}

describe('Browser API demos inline feedback and support guards', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    vi.restoreAllMocks();
  });

  it('CameraDemoComponent: disables controls when unsupported and returns early from start()', async () => {
    cleanups.push(removeProp(navigator, 'mediaDevices'));

    const fixture = TestBed.createComponent(CameraDemoComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const select = el.querySelector('#camera-device-select') as HTMLSelectElement;
    const startBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start Feed'),
    ) as HTMLButtonElement;

    expect(fixture.componentInstance.supported).toBe(false);
    expect(select.disabled).toBe(true);
    expect(startBtn.disabled).toBe(true);
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Camera access');
    await expect(fixture.componentInstance.start()).resolves.toBeUndefined();
  });

  it('CameraDemoComponent: catches getUserMedia rejection, renders alert, and clears on retry', async () => {
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      .mockResolvedValueOnce({ getTracks: () => [{ stop: vi.fn() }] });
    cleanups.push(
      defineProp(navigator, 'mediaDevices', {
        enumerateDevices: vi.fn().mockResolvedValue([]),
        getUserMedia,
      }),
    );

    const fixture = TestBed.createComponent(CameraDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.start();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Permission for camera was denied.',
    );

    await fixture.componentInstance.start();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('GeolocationDemoComponent: disables controls when unsupported', () => {
    cleanups.push(removeProp(navigator, 'geolocation'));

    const fixture = TestBed.createComponent(GeolocationDemoComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(el.querySelectorAll('button'));
    const getBtn = buttons.find((b) => b.textContent?.includes('Get location'))!;
    const watchBtn = buttons.find((b) => b.textContent?.trim() === 'Watch')!;

    expect(fixture.componentInstance.supported).toBe(false);
    expect(getBtn.disabled).toBe(true);
    expect(watchBtn.disabled).toBe(true);
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Geolocation');
  });

  it('GeolocationDemoComponent: handles getLocation() rejection and clears watchId on watchPosition error', async () => {
    const clearWatch = vi.fn();
    let watchErrorCb: ((err: unknown) => void) | null = null;
    cleanups.push(
      defineProp(navigator, 'geolocation', {
        getCurrentPosition: vi.fn((_ok, err) => err({ code: 1, PERMISSION_DENIED: 1 })),
        watchPosition: vi.fn((_ok, err) => {
          watchErrorCb = err;
          return 42;
        }),
        clearWatch,
      }),
    );

    const fixture = TestBed.createComponent(GeolocationDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.getLocation();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Location access was denied.',
    );

    fixture.componentInstance.watchLocation();
    expect(fixture.componentInstance.feedback()).toBeNull();
    expect(fixture.componentInstance.watchId()).toBe(42);

    watchErrorCb?.({ code: 2 });
    fixture.detectChanges();

    expect(clearWatch).toHaveBeenCalledWith(42);
    expect(fixture.componentInstance.watchId()).toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Your current location is unavailable.',
    );
  });

  it('MediaRecorderDemoComponent: catches getUserMedia rejection without unhandled promise rejection', async () => {
    cleanups.push(defineProp(window, 'MediaRecorder', vi.fn()));
    cleanups.push(
      defineProp(navigator, 'mediaDevices', {
        getUserMedia: vi.fn().mockRejectedValue(new DOMException('No device', 'NotFoundError')),
      }),
    );

    const fixture = TestBed.createComponent(MediaRecorderDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.start();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.recording()).toBe(false);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'No compatible device was found for media recording.',
    );
  });

  it('ServerSentEventsDemoComponent: displays inline error on stream failure', () => {
    cleanups.push(defineProp(window, 'EventSource', vi.fn()));
    TestBed.overrideComponent(ServerSentEventsDemoComponent, {
      set: {
        providers: [
          {
            provide: ServerSentEventsService,
            useValue: {
              connect: () => throwError(() => new Event('error')),
              disconnect: vi.fn(),
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(ServerSentEventsDemoComponent);
    fixture.detectChanges();

    fixture.componentInstance.connect();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.connected()).toBe(false);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Server-Sent Events stream connection failed',
    );
  });

  it('IdleDetectorDemoComponent: displays inline error on permission rejection', async () => {
    TestBed.overrideComponent(IdleDetectorDemoComponent, {
      set: {
        providers: [
          {
            provide: IdleDetectorService,
            useValue: {
              isSupported: () => true,
              requestPermission: vi
                .fn()
                .mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
              watch: vi.fn(),
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(IdleDetectorDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.start();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.watching()).toBe(false);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Permission for idle detection was denied.',
    );
  });

  it('MediaDevicesDemoComponent: displays inline error on enumerateDevices rejection', async () => {
    cleanups.push(
      defineProp(navigator, 'mediaDevices', {
        enumerateDevices: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
      }),
    );

    const fixture = TestBed.createComponent(MediaDevicesDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.enumerate();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Permission for media devices was denied.',
    );
  });

  it('ScreenWakeLockDemoComponent: displays inline error on request rejection', async () => {
    TestBed.overrideComponent(ScreenWakeLockDemoComponent, {
      set: {
        providers: [
          {
            provide: ScreenWakeLockService,
            useValue: {
              isSupported: () => true,
              request: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
              release: vi.fn().mockResolvedValue(undefined),
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(ScreenWakeLockDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.request();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.locked()).toBe(false);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Permission for screen wake lock was denied.',
    );
  });

  it('FullscreenDemoComponent: displays inline error on toggle rejection', async () => {
    TestBed.overrideComponent(FullscreenDemoComponent, {
      set: {
        providers: [
          {
            provide: FullscreenService,
            useValue: {
              isSupported: () => true,
              watch: () => ({ subscribe: () => ({ unsubscribe: vi.fn() }) }),
              toggle: vi.fn().mockRejectedValue(new DOMException('Blocked', 'SecurityError')),
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(FullscreenDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.toggle();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Fullscreen mode was blocked by browser security restrictions.',
    );
  });

  it('ClipboardDemoComponent: displays inline error on copy and paste rejections', async () => {
    cleanups.push(
      defineProp(navigator, 'clipboard', {
        writeText: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
        readText: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
      }),
    );

    const fixture = TestBed.createComponent(ClipboardDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.copy();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Permission for clipboard write was denied.',
    );

    await fixture.componentInstance.paste();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Permission for clipboard read was denied.',
    );
  });

  it('EyeDropperDemoComponent: shows status notice on AbortError and alert on other errors', async () => {
    const open = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'))
      .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    TestBed.overrideProvider(EyeDropperService, {
      useValue: {
        isSupported: () => true,
        open,
      },
    });

    const fixture = TestBed.createComponent(EyeDropperDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.pickColor();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('[role="status"]')?.textContent).toContain(
      'Color picker was cancelled.',
    );

    await fixture.componentInstance.pickColor();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Permission for color picker was denied.',
    );
  });

  it('FileSystemAccessDemoComponent: shows status notice on AbortError and alert on SecurityError', async () => {
    const openFile = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'))
      .mockRejectedValueOnce(new DOMException('Blocked', 'SecurityError'));
    TestBed.overrideComponent(FileSystemAccessDemoComponent, {
      set: {
        providers: [
          {
            provide: FileSystemAccessService,
            useValue: {
              isSupported: () => true,
              openFile,
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(FileSystemAccessDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.openFiles();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('[role="status"]')?.textContent).toContain(
      'File picker was cancelled.',
    );

    await fixture.componentInstance.openFiles();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'File picker was blocked by browser security restrictions.',
    );
  });

  it('SpeechSynthesisDemoComponent: displays inline error on speak failure', () => {
    TestBed.overrideComponent(SpeechSynthesisDemoComponent, {
      set: {
        providers: [
          {
            provide: SpeechSynthesisService,
            useValue: {
              isSupported: () => true,
              getVoices: vi.fn().mockResolvedValue([]),
              speak: () => throwError(() => ({ error: 'not-allowed' })),
              cancel: vi.fn(),
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(SpeechSynthesisDemoComponent);
    fixture.detectChanges();

    fixture.componentInstance.speak();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.speaking()).toBe(false);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Speech playback was blocked by the browser.',
    );
  });

  it('ScreenOrientationDemoComponent: displays inline error instead of console.error on lock failure', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.overrideComponent(ScreenOrientationDemoComponent, {
      set: {
        providers: [
          {
            provide: ScreenOrientationService,
            useValue: {
              isSupported: () => true,
              getSnapshot: () => ({ type: 'landscape-primary', angle: 0 }),
              watch: () => ({ subscribe: () => ({ unsubscribe: vi.fn() }) }),
              lock: vi.fn().mockRejectedValue(new DOMException('Unsupported', 'NotSupportedError')),
              unlock: vi.fn(),
            },
          },
        ],
      },
    });

    const fixture = TestBed.createComponent(ScreenOrientationDemoComponent);
    fixture.detectChanges();

    await fixture.componentInstance.lock('landscape');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(consoleSpy).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Screen orientation lock is not supported in this browser or context.',
    );

    fixture.componentInstance.unlock();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });
});
