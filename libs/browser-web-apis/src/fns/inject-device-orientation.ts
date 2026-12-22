import { assertInInjectionContext } from '@angular/core';
import { DeviceOrientationService } from '../services/device-orientation.service';
import type { DeviceOrientationData } from '../utils/device-orientation.utils';
import { injectDeviceSensor, type DeviceSensorRef } from './inject-device-sensor';

export type DeviceOrientationRef = DeviceSensorRef<DeviceOrientationData>;

export function injectDeviceOrientation(): DeviceOrientationRef {
  assertInInjectionContext(injectDeviceOrientation);
  return injectDeviceSensor(DeviceOrientationService);
}
