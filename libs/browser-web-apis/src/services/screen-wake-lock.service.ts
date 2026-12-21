import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from './base/browser-api-base.service';
import type { BrowserCapabilityId } from './browser-capability.service';

export type WakeLockType = 'screen';

export interface WakeLockStatus {
  active: boolean;
  type?: WakeLockType;
  released?: boolean;
}

@Injectable()
export class ScreenWakeLockService extends BrowserApiBaseService {
  private sentinel: WakeLockSentinel | null = null;
  private releaseRegistered = false;
  private explicitlyReleased = false;

  protected override getApiName(): string {
    return 'screen-wake-lock';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'screenWakeLock';
  }

  get isActive(): boolean {
    return this.sentinel !== null && !this.sentinel.released;
  }

  async request(type: WakeLockType = 'screen'): Promise<WakeLockStatus> {
    if (!this.isSupported()) {
      throw this.createError(
        'Screen Wake Lock API not supported in this browser',
        undefined,
        'NOT_SUPPORTED',
      );
    }

    if (!window.isSecureContext) {
      throw this.createError(
        'Screen Wake Lock API requires a secure context (HTTPS)',
        undefined,
        'INSECURE_CONTEXT',
      );
    }

    try {
      this.explicitlyReleased = false;
      this.sentinel = await navigator.wakeLock.request(type);

      this.sentinel.addEventListener('release', () => {
        this.sentinel = null;
      });

      // Register the destroy cleanup only once across multiple request() calls.
      if (!this.releaseRegistered) {
        this.releaseRegistered = true;
        this.destroyRef.onDestroy(() => this.release());
      }

      return { active: true, type, released: false };
    } catch (error) {
      this.logError('Failed to acquire wake lock:', error);
      throw this.createError('Failed to acquire wake lock', error);
    }
  }

  async release(): Promise<void> {
    this.explicitlyReleased = true;
    if (this.sentinel && !this.sentinel.released) {
      try {
        await this.sentinel.release();
      } catch {
        // Sentinel may already be released
      } finally {
        this.sentinel = null;
      }
    }
  }

  watchStatus(): Observable<WakeLockStatus> {
    return new Observable<WakeLockStatus>((observer) => {
      if (!this.isBrowserEnvironment()) {
        observer.next({ active: false, released: true });
        observer.complete();
        return undefined;
      }

      const emit = () => observer.next({ active: this.isActive, released: !this.isActive });

      const handleVisibilityChange = async () => {
        if (document.visibilityState === 'visible' && !this.isActive && !this.explicitlyReleased) {
          try {
            await this.request();
          } catch {
            // Could not re-acquire
          }
        }
        emit();
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
      emit();

      return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
    });
  }
}
