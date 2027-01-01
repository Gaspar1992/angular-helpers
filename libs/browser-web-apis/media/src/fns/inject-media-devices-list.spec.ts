import { Injector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATOR } from '@angular-helpers/browser-web-apis/common';
import { injectMediaDevicesList } from './inject-media-devices-list';

function createMockDevice(kind: MediaDeviceKind, deviceId: string, label = ''): MediaDeviceInfo {
  return {
    deviceId,
    groupId: `group-${deviceId}`,
    kind,
    label,
    toJSON: () => ({ deviceId, groupId: `group-${deviceId}`, kind, label }),
  };
}

function createMockMediaDevices(initialDevices: MediaDeviceInfo[]) {
  let devices = initialDevices;
  const listeners = new Map<string, Set<EventListener>>();

  const tempTracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  const tempStream = {
    getTracks: vi.fn(() => tempTracks),
  };

  const mock = {
    enumerateDevices: vi.fn(async () => devices),
    getUserMedia: vi.fn(async () => tempStream),
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type)!.add(listener);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListener) => {
      listeners.get(type)?.delete(listener);
    }),
    setDevices(next: MediaDeviceInfo[]) {
      devices = next;
    },
    emitDeviceChange() {
      for (const listener of listeners.get('devicechange') ?? []) {
        listener(new Event('devicechange'));
      }
    },
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
    tempTracks,
  };

  return mock;
}

describe('injectMediaDevicesList', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectMediaDevicesList()).toThrow(/injectMediaDevicesList/);
  });

  it('should enumerate devices, filter by kind, update on devicechange, and remove listener on destroy', async () => {
    const cam1 = createMockDevice('videoinput', 'cam-1', 'Built-in Camera');
    const mic1 = createMockDevice('audioinput', 'mic-1', 'Built-in Mic');
    const spk1 = createMockDevice('audiooutput', 'spk-1', 'Built-in Speakers');
    const cam2 = createMockDevice('videoinput', 'cam-2', 'External USB Cam');

    const mediaDevices = createMockMediaDevices([cam1, mic1, spk1]);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectMediaDevicesList());
    await Promise.resolve();

    expect(ref.isSupported()).toBe(true);
    expect(ref.devices()).toEqual([cam1, mic1, spk1]);
    expect(ref.videoInputs()).toEqual([cam1]);
    expect(ref.audioInputs()).toEqual([mic1]);
    expect(ref.audioOutputs()).toEqual([spk1]);
    expect(ref.permissionGranted()).toBe(true);
    expect(ref.error()).toBeNull();
    expect(mediaDevices.listenerCount('devicechange')).toBe(1);

    // Emit devicechange with a newly attached camera
    mediaDevices.setDevices([cam1, cam2, mic1, spk1]);
    mediaDevices.emitDeviceChange();
    await Promise.resolve();

    expect(ref.videoInputs()).toEqual([cam1, cam2]);

    // DestroyRef removes devicechange listener
    TestBed.resetTestingModule();
    expect(mediaDevices.listenerCount('devicechange')).toBe(0);
  });

  it('should stop temporary permission tracks before re-enumerating in ensurePermissions()', async () => {
    const unlabelledCam = createMockDevice('videoinput', 'cam-1', '');
    const labelledCam = createMockDevice('videoinput', 'cam-1', 'HD Webcam');
    const mediaDevices = createMockMediaDevices([unlabelledCam]);

    const callOrder: string[] = [];
    mediaDevices.tempTracks[0].stop.mockImplementation(() => {
      callOrder.push('track-0-stop');
    });
    mediaDevices.tempTracks[1].stop.mockImplementation(() => {
      callOrder.push('track-1-stop');
    });

    let enumerateCalls = 0;
    mediaDevices.enumerateDevices.mockImplementation(async () => {
      enumerateCalls += 1;
      if (enumerateCalls === 1) {
        return [unlabelledCam];
      }
      callOrder.push('re-enumerate');
      return [labelledCam];
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectMediaDevicesList());
    await Promise.resolve();

    expect(ref.permissionGranted()).toBe(false);
    expect(ref.videoInputs()[0].label).toBe('');

    const granted = await ref.ensurePermissions();
    expect(granted).toBe(true);
    expect(ref.permissionGranted()).toBe(true);
    expect(ref.videoInputs()[0].label).toBe('HD Webcam');
    expect(callOrder).toEqual(['track-0-stop', 'track-1-stop', 're-enumerate']);

    // Subsequent ensurePermissions() calls short-circuit once granted
    const grantedAgain = await ref.ensurePermissions();
    expect(grantedAgain).toBe(true);
    expect(mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('should handle permission denial in ensurePermissions()', async () => {
    const mediaDevices = createMockMediaDevices([createMockDevice('videoinput', 'cam-1', '')]);
    mediaDevices.getUserMedia.mockRejectedValueOnce(new Error('Permission denied'));

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectMediaDevicesList());
    await Promise.resolve();

    const granted = await ref.ensurePermissions();
    expect(granted).toBe(false);
    expect(ref.permissionGranted()).toBe(false);
    expect(ref.error()?.message).toBe('Permission denied');
  });

  it('should degrade safely during SSR without touching browser globals', async () => {
    const mediaDevices = createMockMediaDevices([]);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: NAVIGATOR, useValue: { mediaDevices } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectMediaDevicesList());

    expect(ref.isSupported()).toBe(false);
    expect(ref.devices()).toEqual([]);
    expect(ref.videoInputs()).toEqual([]);
    expect(ref.audioInputs()).toEqual([]);
    expect(ref.audioOutputs()).toEqual([]);
    expect(ref.permissionGranted()).toBe(false);
    expect(ref.error()).toBeNull();
    expect(mediaDevices.enumerateDevices).not.toHaveBeenCalled();
    expect(mediaDevices.addEventListener).not.toHaveBeenCalled();

    expect(await ref.ensurePermissions()).toBe(false);
    expect(mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });

  it('should accept an explicit Injector outside an injection context', () => {
    const mediaDevices = createMockMediaDevices([]);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices } },
      ],
    });

    const injector = TestBed.inject(Injector);
    const ref = injectMediaDevicesList({ injector });
    expect(ref.isSupported()).toBe(true);
  });
});
