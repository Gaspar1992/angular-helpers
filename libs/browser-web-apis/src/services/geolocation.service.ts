import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from './base/browser-api-base.service';
import type { BrowserCapabilityId } from './browser-capability.service';
import { BrowserApiError } from '../interfaces/common.types';

@Injectable()
export class GeolocationService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'geolocation';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'geolocation';
  }

  getCurrentPosition(options?: PositionOptions): Promise<GeolocationPosition> {
    this.ensureSupported();

    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (position) => resolve(position),
        (error) => {
          this.logError('Error getting position:', error);
          reject(error);
        },
        options,
      );
    });
  }

  watchPosition(options?: PositionOptions): Observable<GeolocationPosition> {
    return new Observable<GeolocationPosition>((observer) => {
      if (!this.isBrowserEnvironment()) {
        observer.error(
          new BrowserApiError(
            'SSR_UNAVAILABLE',
            this.getApiName(),
            `${this.getApiName()} API not available in server environment`,
          ),
        );
        return;
      }

      if (!this.isSupported()) {
        observer.error(
          new BrowserApiError(
            'NOT_SUPPORTED',
            this.getApiName(),
            `${this.getApiName()} API not supported in this browser`,
          ),
        );
        return;
      }

      const watchId = navigator.geolocation.watchPosition(
        (position) => observer.next(position),
        (error) => {
          this.logError('Error watching position:', error);
          observer.error(error);
        },
        options,
      );

      return () => {
        navigator.geolocation.clearWatch(watchId);
      };
    });
  }

  clearWatch(watchId: number): void {
    navigator.geolocation.clearWatch(watchId);
  }

  // Direct access to native geolocation API
  getNativeGeolocation(): Geolocation {
    this.ensureSupported();
    return navigator.geolocation;
  }
}
