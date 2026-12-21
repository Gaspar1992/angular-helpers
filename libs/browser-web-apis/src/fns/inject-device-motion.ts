import { assertInInjectionContext } from '@angular/core';
import { DeviceMotionService } from '../services/device-motion.service';
import type { DeviceMotionData } from '../utils/device-orientation.utils';
import { injectDeviceSensor, type DeviceSensorRef } from './inject-device-sensor';

export type DeviceMotionRef = DeviceSensorRef<DeviceMotionData>;

export function injectDeviceMotion(): DeviceMotionRef {
  assertInInjectionContext(injectDeviceMotion);
  return injectDeviceSensor(DeviceMotionService);
}
