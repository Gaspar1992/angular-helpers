import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { DeviceSensorBaseService } from './base/device-sensor-base.service';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';
import {
  type DeviceOrientationData,
  type DeviceSensorConfig,
  type DeviceSensorEventConstructor,
  createDeviceOrientationStream,
} from '../utils/device-orientation.utils';

@Injectable()
export class DeviceOrientationService extends DeviceSensorBaseService<DeviceOrientationData> {
  protected override getApiName(): string {
    return 'deviceOrientation';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'deviceOrientation';
  }

  protected override getEventConstructor(): DeviceSensorEventConstructor | undefined {
    return typeof DeviceOrientationEvent !== 'undefined'
      ? (DeviceOrientationEvent as unknown as DeviceSensorEventConstructor)
      : undefined;
  }

  protected override createStream(
    config?: DeviceSensorConfig,
  ): Observable<DeviceOrientationData | null> {
    return createDeviceOrientationStream(config, this.ngZone);
  }
}
