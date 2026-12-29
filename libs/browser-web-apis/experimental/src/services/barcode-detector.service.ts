import { inject, Injectable, NgZone } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';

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

const DEFAULT_DETECTOR_CACHE_KEY = '__default__';

@Injectable({
  providedIn: 'root',
})
export class BarcodeDetectorService extends BrowserApiBaseService {
  private readonly ngZone = inject(NgZone, { optional: true });
  private cachedDetectorClass: BarcodeDetectorConstructor | null = null;
  private readonly detectorCache = new Map<string, BarcodeDetectorInstance>();

  protected override getApiName(): string {
    return 'barcode-detector';
  }

  private getBarcodeDetectorClass(): BarcodeDetectorConstructor | undefined {
    return (this.window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor })
      ?.BarcodeDetector;
  }

  private runOutsideAngular<T>(fn: () => T): T {
    return this.ngZone ? this.ngZone.runOutsideAngular(fn) : fn();
  }

  private runInAngular(fn: () => void): void {
    if (this.ngZone) {
      this.ngZone.run(fn);
    } else {
      fn();
    }
  }

  private getOrCreateDetector(formats?: BarcodeFormat[]): BarcodeDetectorInstance {
    const DetectorClass = this.getBarcodeDetectorClass()!;
    if (this.cachedDetectorClass !== DetectorClass) {
      this.detectorCache.clear();
      this.cachedDetectorClass = DetectorClass;
    }

    const normalizedFormats = formats ? [...new Set(formats)].sort() : undefined;
    const cacheKey = normalizedFormats ? normalizedFormats.join(',') : DEFAULT_DETECTOR_CACHE_KEY;

    const cached = this.detectorCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const detector = new DetectorClass(
      normalizedFormats ? { formats: normalizedFormats } : undefined,
    );
    this.detectorCache.set(cacheKey, detector);
    return detector;
  }

  /** Returns true when the browser supports the Shape Detection BarcodeDetector API. */
  override isSupported(): boolean {
    return this.isBrowserEnvironment() && Boolean(this.window && 'BarcodeDetector' in this.window);
  }

  /** Resolves with the list of BarcodeFormat types supported by the current browser. */
  async getSupportedFormats(): Promise<BarcodeFormat[]> {
    if (!this.isSupported()) {
      return [];
    }
    return this.getBarcodeDetectorClass()!.getSupportedFormats();
  }

  /** Scans an ImageBitmapSource (image, video, canvas, or bitmap) and resolves with all detected barcodes. */
  async detect(source: ImageBitmapSource, formats?: BarcodeFormat[]): Promise<DetectedBarcode[]> {
    if (!this.isSupported()) {
      throw this.createError('BarcodeDetector API not supported', undefined, 'NOT_SUPPORTED');
    }

    const detector = this.getOrCreateDetector(formats);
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

      const detector = this.getOrCreateDetector(options.formats);
      const interval =
        typeof options.interval === 'number' &&
        Number.isFinite(options.interval) &&
        options.interval > 0
          ? options.interval
          : null;

      let rafId: number | null = null;
      let timerId: ReturnType<typeof setTimeout> | null = null;
      let isActive = true;

      const scheduleNext = () => {
        if (!isActive) return;

        this.runOutsideAngular(() => {
          if (!isActive) return;

          if (interval !== null) {
            timerId = setTimeout(() => {
              timerId = null;
              void detect();
            }, interval);
          } else {
            rafId = requestAnimationFrame(() => {
              rafId = null;
              void detect();
            });
          }
        });
      };

      const detect = async () => {
        if (!isActive) return;

        const hasLiveMediaSource = Boolean(video.srcObject || video.currentSrc);
        if (hasLiveMediaSource && (video.readyState < 2 || video.ended)) {
          scheduleNext();
          return;
        }

        try {
          const barcodes = await detector.detect(video);
          if (!isActive) return;

          if (barcodes.length > 0) {
            this.runInAngular(() => subscriber.next(barcodes));
          }

          if (isActive) {
            scheduleNext();
          }
        } catch (error) {
          if (!isActive) return;
          this.runInAngular(() => subscriber.error(error));
        }
      };

      scheduleNext();

      return () => {
        this.runOutsideAngular(() => {
          isActive = false;
          if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
          }
          if (timerId !== null) {
            clearTimeout(timerId);
            timerId = null;
          }
        });
      };
    });
  }
}
