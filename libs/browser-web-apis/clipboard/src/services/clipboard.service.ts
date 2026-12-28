import { DOCUMENT, inject, Injectable } from '@angular/core';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';
import { legacyCopyText } from '../utils/legacy-clipboard';

export interface ClipboardWriteOptions {
  /** Fall back to `document.execCommand('copy')` when `navigator.clipboard` is unavailable in a browser. Defaults to `false`. */
  legacy?: boolean;
}

@Injectable()
export class ClipboardService extends BrowserApiBaseService {
  private readonly document = inject(DOCUMENT);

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
  async writeText(text: string, options?: ClipboardWriteOptions): Promise<void> {
    if (options?.legacy && !this.navigator?.clipboard) {
      if (!this.isBrowserEnvironment()) {
        this.ensureSupported();
      }
      try {
        const ok = legacyCopyText(this.document, text);
        if (!ok) {
          throw this.createError('Legacy clipboard copy failed', undefined, 'OPERATION_FAILED');
        }
        return;
      } catch (error) {
        this.logError('Error writing to clipboard:', error);
        throw error;
      }
    }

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
