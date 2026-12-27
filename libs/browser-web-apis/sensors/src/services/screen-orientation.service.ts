import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

import { getOrientationSnapshot, screenOrientationStream } from '../utils/screen-orientation.utils';

export type OrientationType =
  | 'portrait-primary'
  | 'portrait-secondary'
  | 'landscape-primary'
  | 'landscape-secondary';

export type OrientationLockType =
  | 'any'
  | 'natural'
  | 'landscape'
  | 'portrait'
  | 'portrait-primary'
  | 'portrait-secondary'
  | 'landscape-primary'
  | 'landscape-secondary';

interface ScreenOrientationWithLock extends ScreenOrientation {
  lock(orientation: OrientationLockType): Promise<void>;
}

export interface OrientationInfo {
  type: OrientationType;
  angle: number;
}

@Injectable()
export class ScreenOrientationService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'screen-orientation';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'screenOrientation';
  }

  /** Returns the current OrientationInfo (type and angle) of the screen. */
  getSnapshot(): OrientationInfo {
    return this.isBrowserEnvironment()
      ? getOrientationSnapshot()
      : { type: 'portrait-primary', angle: 0 };
  }

  get isPortrait(): boolean {
    return this.getSnapshot().type.startsWith('portrait');
  }

  get isLandscape(): boolean {
    return this.getSnapshot().type.startsWith('landscape');
  }

  /** Emits updated OrientationInfo whenever the screen orientation changes. */
  watch(): Observable<OrientationInfo> {
    return screenOrientationStream();
  }

  /** Locks the screen to the specified OrientationLockType. */
  async lock(orientation: OrientationLockType): Promise<void> {
    if (!this.isSupported()) {
      throw this.createError('Screen Orientation API not supported', undefined, 'NOT_SUPPORTED');
    }
    try {
      await (screen.orientation as ScreenOrientationWithLock).lock(orientation);
    } catch (error) {
      this.logError('Failed to lock orientation:', error);
      throw error;
    }
  }

  /** Unlocks the screen orientation so it can rotate freely again. */
  unlock(): void {
    if (this.isSupported()) {
      screen.orientation.unlock();
    }
  }
}
