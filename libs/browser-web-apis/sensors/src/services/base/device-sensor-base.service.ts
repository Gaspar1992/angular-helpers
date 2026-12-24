import { Injectable, inject, NgZone, signal } from '@angular/core';
import { Observable, of } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import {
  type DeviceSensorConfig,
  type DeviceSensorEventConstructor,
  requestDeviceSensorPermission,
} from '../../utils/device-orientation.utils';

@Injectable()
export abstract class DeviceSensorBaseService<TData> extends BrowserApiBaseService {
  protected readonly ngZone = inject(NgZone, { optional: true });
  private readonly permission = signal<'prompt' | 'granted' | 'denied'>(
    this.getInitialPermissionState(),
  );
  readonly permissionState = this.permission.asReadonly();

  protected abstract getEventConstructor(): DeviceSensorEventConstructor | undefined;

  protected abstract createStream(config?: DeviceSensorConfig): Observable<TData | null>;

  private getInitialPermissionState(): 'prompt' | 'granted' | 'denied' {
    if (!this.isSupported()) {
      return 'denied';
    }
    const eventCtor = this.getEventConstructor();
    return typeof eventCtor?.requestPermission === 'function' ? 'prompt' : 'granted';
  }

  async requestPermission(): Promise<'granted' | 'denied' | 'prompt'> {
    if (!this.isSupported()) {
      this.permission.set('denied');
      return 'denied';
    }
    const state = await requestDeviceSensorPermission(this.getEventConstructor());
    this.permission.set(state);
    return state;
  }

  watch(config?: DeviceSensorConfig): Observable<TData | null> {
    if (!this.isSupported()) {
      return of(null);
    }
    return this.createStream(config);
  }
}
