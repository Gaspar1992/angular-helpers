import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NgZone } from '@angular/core';
import {
  createDeviceOrientationStream,
  createDeviceMotionStream,
  requestDeviceSensorPermission,
} from './device-orientation.utils';

describe('device-orientation.utils', () => {
  let mockZone: NgZone;

  beforeEach(() => {
    mockZone = {
      runOutsideAngular: vi.fn((fn) => fn()),
      run: vi.fn((fn) => fn()),
    } as unknown as NgZone;

    vi.stubGlobal('isSecureContext', true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('createDeviceOrientationStream', () => {
    it('should run outside angular by default', () => {
      vi.stubGlobal('DeviceOrientationEvent', class {});
      const stream$ = createDeviceOrientationStream({}, mockZone);
      const sub = stream$.subscribe();
      expect(mockZone.runOutsideAngular).toHaveBeenCalled();
      sub.unsubscribe();
    });

    it('should run inside angular if runOutsideAngular is false', () => {
      vi.stubGlobal('DeviceOrientationEvent', class {});
      const stream$ = createDeviceOrientationStream({ runOutsideAngular: false }, mockZone);
      const sub = stream$.subscribe();
      expect(mockZone.runOutsideAngular).not.toHaveBeenCalled();
      sub.unsubscribe();
    });

    it('should throttle emissions when throttleTime is configured', () => {
      vi.useFakeTimers();
      vi.stubGlobal('DeviceOrientationEvent', class {});
      const listeners: Record<string, EventListener> = {};
      const addEventListenerSpy = vi
        .spyOn(window, 'addEventListener')
        .mockImplementation((event, cb) => {
          listeners[event] = cb as EventListener;
        });

      const emitted: any[] = [];
      const stream$ = createDeviceOrientationStream({ throttleTime: 100 }, mockZone);
      const sub = stream$.subscribe((val) => emitted.push(val));

      const handler = listeners['deviceorientation'];
      expect(handler).toBeDefined();

      handler({ alpha: 1, beta: 2, gamma: 3, absolute: true } as unknown as Event);
      expect(emitted).toEqual([{ alpha: 1, beta: 2, gamma: 3, absolute: true }]);

      vi.advanceTimersByTime(50);
      handler({ alpha: 10, beta: 20, gamma: 30, absolute: true } as unknown as Event);
      expect(emitted).toHaveLength(1);

      vi.advanceTimersByTime(50);
      handler({ alpha: 100, beta: 200, gamma: 300, absolute: true } as unknown as Event);
      expect(emitted).toHaveLength(2);
      expect(emitted[1]).toEqual({ alpha: 100, beta: 200, gamma: 300, absolute: true });

      sub.unsubscribe();
      addEventListenerSpy.mockRestore();
      vi.useRealTimers();
    });
  });

  describe('createDeviceMotionStream', () => {
    it('should run outside angular by default', () => {
      vi.stubGlobal('DeviceMotionEvent', class {});
      const stream$ = createDeviceMotionStream({}, mockZone);
      const sub = stream$.subscribe();
      expect(mockZone.runOutsideAngular).toHaveBeenCalled();
      sub.unsubscribe();
    });

    it('should run inside angular if runOutsideAngular is false', () => {
      vi.stubGlobal('DeviceMotionEvent', class {});
      const stream$ = createDeviceMotionStream({ runOutsideAngular: false }, mockZone);
      const sub = stream$.subscribe();
      expect(mockZone.runOutsideAngular).not.toHaveBeenCalled();
      sub.unsubscribe();
    });

    it('should throttle emissions when throttleTime is configured', () => {
      vi.useFakeTimers();
      vi.stubGlobal('DeviceMotionEvent', class {});
      const listeners: Record<string, EventListener> = {};
      const addEventListenerSpy = vi
        .spyOn(window, 'addEventListener')
        .mockImplementation((event, cb) => {
          listeners[event] = cb as EventListener;
        });

      const emitted: any[] = [];
      const stream$ = createDeviceMotionStream({ throttleTime: 100 }, mockZone);
      const sub = stream$.subscribe((val) => emitted.push(val));

      const handler = listeners['devicemotion'];
      expect(handler).toBeDefined();

      handler({
        acceleration: { x: 1, y: 2, z: 3 },
        accelerationIncludingGravity: null,
        rotationRate: null,
        interval: 16,
      } as unknown as Event);
      expect(emitted).toEqual([
        {
          acceleration: { x: 1, y: 2, z: 3 },
          accelerationIncludingGravity: null,
          rotationRate: null,
          interval: 16,
        },
      ]);

      vi.advanceTimersByTime(50);
      handler({
        acceleration: { x: 10, y: 20, z: 30 },
        accelerationIncludingGravity: null,
        rotationRate: null,
        interval: 16,
      } as unknown as Event);
      expect(emitted).toHaveLength(1);

      vi.advanceTimersByTime(50);
      handler({
        acceleration: { x: 100, y: 200, z: 300 },
        accelerationIncludingGravity: null,
        rotationRate: null,
        interval: 16,
      } as unknown as Event);
      expect(emitted).toHaveLength(2);
      expect(emitted[1]).toEqual({
        acceleration: { x: 100, y: 200, z: 300 },
        accelerationIncludingGravity: null,
        rotationRate: null,
        interval: 16,
      });

      sub.unsubscribe();
      addEventListenerSpy.mockRestore();
      vi.useRealTimers();
    });
  });

  describe('requestDeviceSensorPermission', () => {
    it('should resolve to granted when event constructor is undefined', async () => {
      const res = await requestDeviceSensorPermission(undefined);
      expect(res).toBe('granted');
    });

    it('should resolve to granted when requestPermission is not a function', async () => {
      const res = await requestDeviceSensorPermission({});
      expect(res).toBe('granted');
    });

    it('should call requestPermission on event constructor when present', async () => {
      const requestPermissionMock = vi.fn().mockResolvedValue('granted');
      const res = await requestDeviceSensorPermission({
        requestPermission: requestPermissionMock,
      });

      expect(requestPermissionMock).toHaveBeenCalledTimes(1);
      expect(res).toBe('granted');
    });

    it('should propagate denied permission state from requestPermission', async () => {
      const requestPermissionMock = vi.fn().mockResolvedValue('denied');
      const res = await requestDeviceSensorPermission({
        requestPermission: requestPermissionMock,
      });

      expect(requestPermissionMock).toHaveBeenCalledTimes(1);
      expect(res).toBe('denied');
    });
  });
});
