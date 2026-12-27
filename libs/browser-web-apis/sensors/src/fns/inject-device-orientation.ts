import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { DeviceOrientationService } from '../services/device-orientation.service';
import type { DeviceOrientationData } from '../utils/device-orientation.utils';
import { injectDeviceSensor, type DeviceSensorRef } from './inject-device-sensor';

export type DeviceOrientationRef = DeviceSensorRef<DeviceOrientationData>;

export function injectDeviceOrientation(options?: InjectorOptions): DeviceOrientationRef {
  return assertInjector(injectDeviceOrientation, options?.injector, () =>
    injectDeviceSensor(DeviceOrientationService),
  );
}
