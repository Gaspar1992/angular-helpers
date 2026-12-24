import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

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
    if (!this.navigator?.clipboard) {
      throw this.createError(
        'Clipboard API not supported \u2014 a secure context (HTTPS) is required',
        undefined,
        this.window && !this.window.isSecureContext ? 'INSECURE_CONTEXT' : 'NOT_SUPPORTED',
      );
    }
  }

  /** Writes the provided text string to the system clipboard. */
  async writeText(text: string): Promise<void> {
    this.ensureSupported();
    try {
      await this.navigator.clipboard.writeText(text);
    } catch (error) {
      this.logError('Error writing to clipboard:', error);
      throw error;
    }
  }

  /** Reads and resolves with the current plain-text content from the system clipboard. */
  async readText(): Promise<string> {
    this.ensureSupported();
    try {
      return await this.navigator.clipboard.readText();
    } catch (error) {
      this.logError('Error reading from clipboard:', error);
      throw error;
    }
  }
}
