import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from './base/browser-api-base.service';
import type { BrowserCapabilityId } from './browser-capability.service';

@Injectable()
export class GeolocationService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'geolocation';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'geolocation';
  }

  /** Resolves once with the device's current geographic position using optional PositionOptions. */
  getCurrentPosition(options?: PositionOptions): Promise<GeolocationPosition> {
    this.ensureSupported();

    return new Promise((resolve, reject) => {
      this.navigator.geolocation.getCurrentPosition(
        (position) => resolve(position),
        (error) => {
          this.logError('Error getting position:', error);
          reject(error);
        },
        options,
      );
    });
  }

  /** Returns an Observable that continuously emits GeolocationPosition updates and clears the watch on unsubscribe. */
  watchPosition(options?: PositionOptions): Observable<GeolocationPosition> {
    this.ensureSupported();

    return new Observable<GeolocationPosition>((observer) => {
      const watchId = this.navigator.geolocation.watchPosition(
        (position) => observer.next(position),
        (error) => {
          this.logError('Error watching position:', error);
          observer.error(error);
        },
        options,
      );

      return () => {
        this.clearWatch(watchId);
      };
    });
  }

  /** Stops an active native geolocation watcher by its numeric watchId. */
  clearWatch(watchId: number): void {
    if (!this.isSupported() || !this.navigator?.geolocation?.clearWatch) {
      return;
    }
    this.navigator.geolocation.clearWatch(watchId);
  }

  // Direct access to native geolocation API
  /** Returns the underlying native navigator.geolocation object. */
  getNativeGeolocation(): Geolocation {
    this.ensureSupported();
    return this.navigator.geolocation;
  }
}
