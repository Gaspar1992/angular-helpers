import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from './base/browser-api-base.service';
import type { BrowserCapabilityId } from './browser-capability.service';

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

  canShare(): boolean {
    return Boolean(this.navigator && 'share' in this.navigator);
  }

  canShareFiles(): boolean {
    if (!this.navigator || !('share' in this.navigator)) return false;

    // Check if the browser supports file sharing
    const testFiles = [new File([''], 'test.txt', { type: 'text/plain' })];
    return this.navigator.canShare?.({ files: testFiles }) ?? false;
  }

  // Direct access to native share API
  getNativeShare(): Navigator['share'] {
    this.ensureSupported();
    return this.navigator.share;
  }
}
