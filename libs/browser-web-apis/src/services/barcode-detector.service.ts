import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from './base/browser-api-base.service';

export type BarcodeFormat =
  | 'aztec'
  | 'code_128'
  | 'code_39'
  | 'code_93'
  | 'codabar'
  | 'data_matrix'
  | 'ean_13'
  | 'ean_8'
  | 'itf'
  | 'pdf417'
  | 'qr_code'
  | 'upc_a'
  | 'upc_e'
  | 'unknown';

export interface DetectedBarcode {
  boundingBox: DOMRectReadOnly;
  cornerPoints: Array<{ x: number; y: number }>;
  format: BarcodeFormat;
  rawValue: string;
}

interface BarcodeDetectorInstance {
  detect(source: ImageBitmapSource): Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: BarcodeFormat[] }): BarcodeDetectorInstance;
  getSupportedFormats(): Promise<BarcodeFormat[]>;
}

function getBarcodeDetectorClass(): BarcodeDetectorConstructor | undefined {
  return (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
}

@Injectable({
  providedIn: 'root',
})
export class BarcodeDetectorService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'barcode-detector';
  }

  /** Returns true when the browser supports the Shape Detection BarcodeDetector API. */
  override isSupported(): boolean {
    return this.isBrowserEnvironment() && 'BarcodeDetector' in window;
  }

  /** Resolves with the list of BarcodeFormat types supported by the current browser. */
  async getSupportedFormats(): Promise<BarcodeFormat[]> {
    if (!this.isSupported()) {
      return [];
    }
    return getBarcodeDetectorClass()!.getSupportedFormats();
  }

  /** Scans an ImageBitmapSource (image, video, canvas, or bitmap) and resolves with all detected barcodes. */
  async detect(source: ImageBitmapSource, formats?: BarcodeFormat[]): Promise<DetectedBarcode[]> {
    if (!this.isSupported()) {
      throw new Error('BarcodeDetector API not supported');
    }

    const detector = new (getBarcodeDetectorClass()!)(formats ? { formats } : undefined);
    return detector.detect(source);
  }

  /** Continuously scans frames from an HTMLVideoElement at the configured interval and emits detected barcodes. */
  detectStream(
    video: HTMLVideoElement,
    options: { formats?: BarcodeFormat[]; interval?: number } = {},
  ): Observable<DetectedBarcode[]> {
    return new Observable<DetectedBarcode[]>((subscriber) => {
      if (!this.isSupported()) {
        subscriber.error(new Error('BarcodeDetector API not supported'));
        return () => {};
      }

      const detector = new (getBarcodeDetectorClass()!)(
        options.formats ? { formats: options.formats } : undefined,
      );

      let rafId: number | null = null;
      let isActive = true;

      const detect = async () => {
        if (!isActive) return;

        try {
          const barcodes = await detector.detect(video);
          if (barcodes.length > 0) {
            subscriber.next(barcodes);
          }
          rafId = requestAnimationFrame(detect);
        } catch (error) {
          subscriber.error(error);
        }
      };

      rafId = requestAnimationFrame(detect);

      return () => {
        isActive = false;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
        }
      };
    });
  }
}
