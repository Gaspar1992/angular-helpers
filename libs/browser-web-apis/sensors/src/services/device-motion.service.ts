import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { DeviceSensorBaseService } from './base/device-sensor-base.service';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';
import {
  type DeviceMotionData,
  type DeviceSensorConfig,
  type DeviceSensorEventConstructor,
  createDeviceMotionStream,
} from '../utils/device-orientation.utils';

@Injectable()
export class DeviceMotionService extends DeviceSensorBaseService<DeviceMotionData> {
  protected override getApiName(): string {
    return 'deviceMotion';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'deviceMotion';
  }

  protected override getEventConstructor(): DeviceSensorEventConstructor | undefined {
    return typeof DeviceMotionEvent !== 'undefined'
      ? (DeviceMotionEvent as unknown as DeviceSensorEventConstructor)
      : undefined;
  }

  protected override createStream(
    config?: DeviceSensorConfig,
  ): Observable<DeviceMotionData | null> {
    return createDeviceMotionStream(config, this.ngZone);
  }
}
