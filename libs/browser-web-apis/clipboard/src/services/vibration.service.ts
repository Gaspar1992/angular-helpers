import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

export type VibrationPattern = number | number[];

export interface VibrationPreset {
  success: VibrationPattern;
  error: VibrationPattern;
  notification: VibrationPattern;
  doubleTap: VibrationPattern;
}

@Injectable()
export class VibrationService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'vibration';
  }

  readonly presets: VibrationPreset = {
    success: [50, 30, 50],
    error: [100, 50, 100, 50, 100],
    notification: [200],
    doubleTap: [50, 100, 50],
  };

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'vibration';
  }

  /** Triggers device vibration using a single duration in milliseconds or an alternating pulse/pause pattern. */
  vibrate(pattern: VibrationPattern = 200): boolean {
    if (!this.isSupported()) return false;
    return this.navigator.vibrate(pattern);
  }

  /** Triggers a short, crisp haptic vibration pattern indicating a successful action. */
  success(): boolean {
    return this.vibrate(this.presets.success);
  }

  /** Triggers a triple-pulse haptic vibration pattern indicating an error. */
  error(): boolean {
    return this.vibrate(this.presets.error);
  }

  /** Triggers a two-pulse haptic vibration pattern suited for notifications. */
  notification(): boolean {
    return this.vibrate(this.presets.notification);
  }

  /** Triggers a rapid double-tap haptic vibration pattern. */
  doubleTap(): boolean {
    return this.vibrate(this.presets.doubleTap);
  }

  /** Immediately cancels any ongoing device vibration. */
  stop(): boolean {
    return this.vibrate(0);
  }
}
