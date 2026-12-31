import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

@Injectable()
export class FullscreenService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'fullscreen';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'fullscreen';
  }

  /** Override to also check the *enabled* flag (browser may have disabled fullscreen). */
  override isSupported(): boolean {
    if (!super.isSupported()) return false;
    return !!(
      document.fullscreenEnabled ??
      (document as Document & { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled
    );
  }

  get isFullscreen(): boolean {
    if (!this.isBrowserEnvironment()) return false;
    return !!(
      document.fullscreenElement ??
      (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement
    );
  }

  get fullscreenElement(): Element | null {
    if (!this.isBrowserEnvironment()) return null;
    return (
      document.fullscreenElement ??
      (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement ??
      null
    );
  }

  /** Requests fullscreen mode for the specified DOM Element (defaults to document.documentElement). */
  async request(element?: Element): Promise<void> {
    if (!this.isSupported()) {
      throw this.createError(
        'Fullscreen API not supported in this browser',
        undefined,
        'NOT_SUPPORTED',
      );
    }

    const target = element ?? document.documentElement;
    try {
      const el = target as Element & { webkitRequestFullscreen?: () => Promise<void> };
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    } catch (error) {
      this.logError('Failed to enter fullscreen:', error);
      throw error;
    }
  }

  /** Exits fullscreen mode if the document is currently fullscreen. */
  async exit(): Promise<void> {
    if (!this.isFullscreen) return;
    try {
      const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> };
      if (doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch (error) {
      this.logError('Failed to exit fullscreen:', error);
      throw error;
    }
  }

  /** Enters fullscreen for the target element if inactive, or exits fullscreen if already active. */
  async toggle(element?: Element): Promise<void> {
    if (this.isFullscreen) {
      await this.exit();
    } else {
      await this.request(element);
    }
  }

  /** Emits true when entering fullscreen mode and false when exiting. */
  watch(): Observable<boolean> {
    return new Observable<boolean>((observer) => {
      if (!this.isBrowserEnvironment()) {
        observer.next(false);
        observer.complete();
        return undefined;
      }

      const handler = () => observer.next(this.isFullscreen);
      document.addEventListener('fullscreenchange', handler);
      document.addEventListener('webkitfullscreenchange', handler);
      observer.next(this.isFullscreen);

      return () => {
        document.removeEventListener('fullscreenchange', handler);
        document.removeEventListener('webkitfullscreenchange', handler);
      };
    });
  }
}
