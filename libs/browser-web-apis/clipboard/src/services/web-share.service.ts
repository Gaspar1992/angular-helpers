import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

interface ShareResult {
  shared: boolean;
  error?: string;
}

@Injectable()
export class WebShareService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'web-share';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'webShare';
  }

  /** Invokes the native Web Share dialog with the provided ShareData and resolves with a ShareResult. */
  async share(data: ShareData): Promise<ShareResult> {
    this.ensureSupported();

    try {
      await this.navigator.share(data);
      return { shared: true };
    } catch (error: unknown) {
      this.logError('Error sharing:', error);

      const errorMessage = error instanceof Error ? error.message : 'Share failed';
      return { shared: false, error: errorMessage };
    }
  }

  /** Returns true when the browser supports the Web Share API (navigator.share). */
  canShare(): boolean {
    return Boolean(this.navigator && 'share' in this.navigator);
  }

  /** Returns true when the browser supports sharing files via navigator.canShare. */
  canShareFiles(): boolean {
    if (!this.navigator || !('share' in this.navigator)) return false;

    // Check if the browser supports file sharing
    const testFiles = [new File([''], 'test.txt', { type: 'text/plain' })];
    return this.navigator.canShare?.({ files: testFiles }) ?? false;
  }

  // Direct access to native share API
  /** Returns the underlying native navigator.share function. */
  getNativeShare(): Navigator['share'] {
    this.ensureSupported();
    return this.navigator.share;
  }
}
