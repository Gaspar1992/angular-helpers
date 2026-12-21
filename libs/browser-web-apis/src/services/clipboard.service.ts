import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from './base/browser-api-base.service';
import type { BrowserCapabilityId } from './browser-capability.service';

@Injectable()
export class ClipboardService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'clipboard';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'clipboard';
  }

  protected override ensureSupported(): void {
    super.ensureSupported();
    if (!navigator.clipboard) {
      throw this.createError(
        'Clipboard API not supported \u2014 a secure context (HTTPS) is required',
        undefined,
        typeof window !== 'undefined' && !window.isSecureContext
          ? 'INSECURE_CONTEXT'
          : 'NOT_SUPPORTED',
      );
    }
  }

  async writeText(text: string): Promise<void> {
    this.ensureSupported();
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      this.logError('Error writing to clipboard:', error);
      throw error;
    }
  }

  async readText(): Promise<string> {
    this.ensureSupported();
    try {
      return await navigator.clipboard.readText();
    } catch (error) {
      this.logError('Error reading from clipboard:', error);
      throw error;
    }
  }
}
