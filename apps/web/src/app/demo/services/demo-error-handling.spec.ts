import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationService } from '@angular-helpers/browser-web-apis';
import { GeolocationDemoComponent } from './geolocation/geolocation-demo.component';
import { NotificationDemoComponent } from './notification/notification-demo.component';
import { CameraDemoComponent } from './camera/camera-demo.component';
import { MediaRecorderDemoComponent } from './media-recorder/media-recorder-demo.component';
import { ClipboardDemoComponent } from './clipboard/clipboard-demo.component';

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
});
