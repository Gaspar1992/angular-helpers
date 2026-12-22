import { Observable, of } from 'rxjs';
import { throttleTime } from 'rxjs';
import { NgZone } from '@angular/core';

export interface DeviceSensorConfig {
  runOutsideAngular?: boolean;
  throttleTime?: number;
}

export interface DeviceOrientationData {
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
  absolute: boolean;
}

export interface DeviceMotionData {
  acceleration: DeviceMotionEventAcceleration | null;
  accelerationIncludingGravity: DeviceMotionEventAcceleration | null;
  rotationRate: DeviceMotionEventRotationRate | null;
  interval: number;
}

export interface DeviceSensorEventConstructor {
  requestPermission?: () => Promise<PermissionState>;
}

type DeviceSensorEventCtorName = 'DeviceOrientationEvent' | 'DeviceMotionEvent';
type DeviceSensorWindowEventName = 'deviceorientation' | 'devicemotion';

function isDeviceSensorSupported(eventCtorName: DeviceSensorEventCtorName): boolean {
  return typeof window !== 'undefined' && eventCtorName in window;
}

export function isDeviceOrientationSupported(): boolean {
  return isDeviceSensorSupported('DeviceOrientationEvent');
}

export function isDeviceMotionSupported(): boolean {
  return isDeviceSensorSupported('DeviceMotionEvent');
}

export async function requestDeviceSensorPermission(
  eventCtor: DeviceSensorEventConstructor | undefined,
): Promise<PermissionState> {
  if (typeof eventCtor?.requestPermission === 'function') {
    return eventCtor.requestPermission();
  }
  return 'granted';
}

export function requestDeviceOrientationPermission(): Promise<PermissionState> {
  return requestDeviceSensorPermission(
    typeof DeviceOrientationEvent !== 'undefined'
      ? (DeviceOrientationEvent as unknown as DeviceSensorEventConstructor)
      : undefined,
  );
}

export function requestDeviceMotionPermission(): Promise<PermissionState> {
  return requestDeviceSensorPermission(
    typeof DeviceMotionEvent !== 'undefined'
      ? (DeviceMotionEvent as unknown as DeviceSensorEventConstructor)
      : undefined,
  );
}

export function createDeviceSensorStream<TEvent extends Event, TData>(
  eventCtorName: DeviceSensorEventCtorName,
  eventName: DeviceSensorWindowEventName,
  mapEvent: (event: TEvent) => TData,
  config?: DeviceSensorConfig,
  zone?: NgZone | null,
): Observable<TData | null> {
  if (!isDeviceSensorSupported(eventCtorName)) {
    return of(null);
  }

  const stream$ = new Observable<TData | null>((subscriber) => {
    const handler: EventListener = (event) => {
      subscriber.next(mapEvent(event as TEvent));
    };

    const register = () => {
      window.addEventListener(eventName, handler);
    };

    if (config?.runOutsideAngular !== false && zone) {
      zone.runOutsideAngular(register);
    } else {
      register();
    }

    return () => {
      window.removeEventListener(eventName, handler);
    };
  });

  if (config?.throttleTime !== undefined && config.throttleTime > 0) {
    return stream$.pipe(throttleTime(config.throttleTime));
  }

  return stream$;
}

export function createDeviceOrientationStream(
  config?: DeviceSensorConfig,
  zone?: NgZone | null,
): Observable<DeviceOrientationData | null> {
  return createDeviceSensorStream<DeviceOrientationEvent, DeviceOrientationData>(
    'DeviceOrientationEvent',
    'deviceorientation',
    (event) => ({
      alpha: event.alpha,
      beta: event.beta,
      gamma: event.gamma,
      absolute: event.absolute,
    }),
    config,
    zone,
  );
}

export function createDeviceMotionStream(
  config?: DeviceSensorConfig,
  zone?: NgZone | null,
): Observable<DeviceMotionData | null> {
  return createDeviceSensorStream<DeviceMotionEvent, DeviceMotionData>(
    'DeviceMotionEvent',
    'devicemotion',
    (event) => ({
      acceleration: event.acceleration,
      accelerationIncludingGravity: event.accelerationIncludingGravity,
      rotationRate: event.rotationRate,
      interval: event.interval,
    }),
    config,
    zone,
  );
}
