import '@angular/compiler';
import { NgZone } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, take } from 'rxjs';
import { BarcodeDetectorService, type DetectedBarcode } from './barcode-detector.service';
import { BrowserCapabilityService } from '@angular-helpers/browser-web-apis/common';

describe('BarcodeDetectorService', () => {
  let service: BarcodeDetectorService;
  let mockDetectedBarcodes: DetectedBarcode[];
  let detectMock: ReturnType<typeof vi.fn>;
  let constructorSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockDetectedBarcodes = [
      {
        format: 'qr_code',
        rawValue: 'https://angular.dev',
        boundingBox: {} as DOMRectReadOnly,
        cornerPoints: [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
        ],
      },
    ];

    detectMock = vi.fn().mockResolvedValue(mockDetectedBarcodes);
    constructorSpy = vi.fn();

    class MockBarcodeDetector {
      constructor(public options?: { formats?: string[] }) {
        constructorSpy(options);
      }
      detect = detectMock;
      static getSupportedFormats = vi.fn().mockResolvedValue(['qr_code', 'ean_13', 'code_128']);
    }

    vi.stubGlobal('BarcodeDetector', MockBarcodeDetector);

    TestBed.configureTestingModule({
      providers: [BarcodeDetectorService, BrowserCapabilityService],
    });
    service = TestBed.inject(BarcodeDetectorService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('should be created and verify support', () => {
    expect(service).toBeTruthy();
    expect(service.isSupported()).toBe(true);
  });

  it('should get supported formats', async () => {
    const formats = await service.getSupportedFormats();
    expect(formats).toEqual(['qr_code', 'ean_13', 'code_128']);
  });

  it('should detect barcode from image bitmap source', async () => {
    const mockCanvas = document.createElement('canvas');
    const barcodes = await service.detect(mockCanvas, ['qr_code']);
    expect(barcodes.length).toBe(1);
    expect(barcodes[0].rawValue).toBe('https://angular.dev');
  });

  it('should reuse cached BarcodeDetector instances for identical format sets and separate distinct ones', async () => {
    const mockCanvas = document.createElement('canvas');

    await service.detect(mockCanvas, ['qr_code', 'ean_13']);
    await service.detect(mockCanvas, ['ean_13', 'qr_code']);
    await service.detect(mockCanvas, ['qr_code', 'qr_code', 'ean_13']);
    expect(constructorSpy).toHaveBeenCalledTimes(1);
    expect(constructorSpy).toHaveBeenCalledWith({ formats: ['ean_13', 'qr_code'] });

    await service.detect(mockCanvas, ['code_128']);
    expect(constructorSpy).toHaveBeenCalledTimes(2);
    expect(constructorSpy).toHaveBeenLastCalledWith({ formats: ['code_128'] });

    await service.detect(mockCanvas);
    await service.detect(mockCanvas);
    expect(constructorSpy).toHaveBeenCalledTimes(3);
    expect(constructorSpy).toHaveBeenLastCalledWith(undefined);
  });

  it('should reset cached detectors when window.BarcodeDetector constructor changes', async () => {
    const mockCanvas = document.createElement('canvas');
    await service.detect(mockCanvas, ['qr_code']);
    expect(constructorSpy).toHaveBeenCalledTimes(1);

    const secondConstructorSpy = vi.fn();
    class ReplacementBarcodeDetector {
      constructor(public options?: { formats?: string[] }) {
        secondConstructorSpy(options);
      }
      detect = vi.fn().mockResolvedValue(mockDetectedBarcodes);
      static getSupportedFormats = vi.fn().mockResolvedValue(['qr_code']);
    }
    vi.stubGlobal('BarcodeDetector', ReplacementBarcodeDetector);

    await service.detect(mockCanvas, ['qr_code']);
    expect(secondConstructorSpy).toHaveBeenCalledTimes(1);
  });

  it('should detect stream from video element', async () => {
    let rafCallback: (() => void) | null = null;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: () => void) => {
        rafCallback = cb;
        return 101;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const video = document.createElement('video');
    const stream$ = service.detectStream(video, { formats: ['qr_code'] });

    const promise = firstValueFrom(stream$.pipe(take(1)));
    if (rafCallback) (rafCallback as () => void)();

    const barcodes = await promise;
    expect(barcodes.length).toBe(1);
    expect(barcodes[0].format).toBe('qr_code');
  });

  it('should throttle detectStream scans using options.interval without calling requestAnimationFrame', async () => {
    vi.useFakeTimers();
    const rafSpy = vi.fn();
    vi.stubGlobal('requestAnimationFrame', rafSpy);

    detectMock.mockResolvedValue([]);
    const video = document.createElement('video');
    const emissions: DetectedBarcode[][] = [];

    const sub = service.detectStream(video, { formats: ['qr_code'], interval: 250 }).subscribe({
      next: (barcodes) => emissions.push(barcodes),
    });

    expect(rafSpy).not.toHaveBeenCalled();
    expect(detectMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);

    expect(detectMock).toHaveBeenCalledTimes(4);
    expect(rafSpy).not.toHaveBeenCalled();
    expect(emissions).toHaveLength(0);

    sub.unsubscribe();
    await vi.advanceTimersByTimeAsync(1000);
    expect(detectMock).toHaveBeenCalledTimes(4);
  });

  it('should fall back to requestAnimationFrame outside NgZone when interval is non-positive or non-finite', async () => {
    const rafCallbacks: Array<() => void> = [];
    const rafSpy = vi.fn((cb: () => void) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.fn();
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);

    const runOutsideAngular = vi.fn(<T>(fn: () => T) => fn());
    const run = vi.fn(<T>(fn: () => T) => fn());

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        BarcodeDetectorService,
        BrowserCapabilityService,
        { provide: NgZone, useValue: { runOutsideAngular, run } },
      ],
    });
    const zonedService = TestBed.inject(BarcodeDetectorService);

    detectMock.mockResolvedValue([]);
    const video = document.createElement('video');

    for (const invalidInterval of [0, -50, Number.NaN, Number.POSITIVE_INFINITY]) {
      rafSpy.mockClear();
      cancelRafSpy.mockClear();
      run.mockClear();
      rafCallbacks.length = 0;

      const sub = zonedService.detectStream(video, { interval: invalidInterval }).subscribe();
      expect(rafSpy).toHaveBeenCalledTimes(1);

      rafCallbacks[0]();
      await Promise.resolve();
      await Promise.resolve();

      expect(run).not.toHaveBeenCalled();
      expect(rafSpy).toHaveBeenCalledTimes(2);

      sub.unsubscribe();
      expect(cancelRafSpy).toHaveBeenCalledWith(2);
    }
  });

  it('should not overlap detect() calls when native detection takes longer than interval', async () => {
    vi.useFakeTimers();
    let resolveFirst!: (value: DetectedBarcode[]) => void;
    let callCount = 0;

    detectMock.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return new Promise<DetectedBarcode[]>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve([]);
    });

    const video = document.createElement('video');
    const sub = service.detectStream(video, { interval: 100 }).subscribe();

    await vi.advanceTimersByTimeAsync(100);
    expect(detectMock).toHaveBeenCalledTimes(1);

    // While the first detect() is still pending, advancing time must not trigger overlapping calls
    await vi.advanceTimersByTimeAsync(500);
    expect(detectMock).toHaveBeenCalledTimes(1);

    // Once the first call settles, the next scan is scheduled after 100ms
    resolveFirst([]);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(99);
    expect(detectMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(detectMock).toHaveBeenCalledTimes(2);

    sub.unsubscribe();
  });

  it('should schedule outside NgZone and only re-enter NgZone on non-empty detections or errors', async () => {
    vi.useFakeTimers();
    const runOutsideAngular = vi.fn(<T>(fn: () => T) => fn());
    const run = vi.fn(<T>(fn: () => T) => fn());

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        BarcodeDetectorService,
        BrowserCapabilityService,
        {
          provide: NgZone,
          useValue: { runOutsideAngular, run },
        },
      ],
    });
    const zonedService = TestBed.inject(BarcodeDetectorService);

    detectMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(mockDetectedBarcodes)
      .mockResolvedValueOnce([]);

    const video = document.createElement('video');
    const emissions: DetectedBarcode[][] = [];
    const sub = zonedService.detectStream(video, { interval: 250 }).subscribe({
      next: (barcodes) => emissions.push(barcodes),
    });

    expect(runOutsideAngular).toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(detectMock).toHaveBeenCalledTimes(4);
    expect(emissions).toHaveLength(1);
    expect(run).toHaveBeenCalledTimes(1);

    sub.unsubscribe();

    // Verify error also re-enters NgZone once
    run.mockClear();
    const scanError = new Error('Native detector failure');
    detectMock.mockRejectedValueOnce(scanError);
    let capturedError: unknown;
    const errorSub = zonedService.detectStream(video, { interval: 250 }).subscribe({
      error: (err) => {
        capturedError = err;
      },
    });

    await vi.advanceTimersByTimeAsync(250);
    expect(capturedError).toBe(scanError);
    expect(run).toHaveBeenCalledTimes(1);
    errorSub.unsubscribe();
  });

  it('should work when NgZone is not provided (zoneless mode)', async () => {
    vi.useFakeTimers();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        BarcodeDetectorService,
        BrowserCapabilityService,
        { provide: NgZone, useValue: null },
      ],
    });
    const zonelessService = TestBed.inject(BarcodeDetectorService);

    const video = document.createElement('video');
    const emissions: DetectedBarcode[][] = [];
    const sub = zonelessService.detectStream(video, { interval: 100 }).subscribe({
      next: (barcodes) => emissions.push(barcodes),
    });

    await vi.advanceTimersByTimeAsync(100);
    expect(emissions).toHaveLength(1);
    expect(emissions[0][0].rawValue).toBe('https://angular.dev');

    sub.unsubscribe();
  });

  it('should prevent emissions, errors, and rescheduling when unsubscribed during an in-flight detect()', async () => {
    vi.useFakeTimers();
    let resolveInFlight!: (value: DetectedBarcode[]) => void;
    detectMock.mockImplementationOnce(
      () =>
        new Promise<DetectedBarcode[]>((resolve) => {
          resolveInFlight = resolve;
        }),
    );

    const video = document.createElement('video');
    const nextSpy = vi.fn();
    const errorSpy = vi.fn();

    const sub = service.detectStream(video, { interval: 100 }).subscribe({
      next: nextSpy,
      error: errorSpy,
    });

    await vi.advanceTimersByTimeAsync(100);
    expect(detectMock).toHaveBeenCalledTimes(1);

    // Unsubscribe while detect() promise is still pending
    sub.unsubscribe();

    // Resolve the in-flight promise after unsubscribe
    resolveInFlight(mockDetectedBarcodes);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(500);

    expect(nextSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(detectMock).toHaveBeenCalledTimes(1);

    // Also verify late rejection after unsubscribe is ignored
    let rejectInFlight!: (reason: Error) => void;
    detectMock.mockImplementationOnce(
      () =>
        new Promise<DetectedBarcode[]>((_, reject) => {
          rejectInFlight = reject;
        }),
    );

    const sub2 = service.detectStream(video, { interval: 100 }).subscribe({
      next: nextSpy,
      error: errorSpy,
    });

    await vi.advanceTimersByTimeAsync(100);
    sub2.unsubscribe();

    rejectInFlight(new Error('Late error'));
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(500);

    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('should skip unready frames for live media sources without breaking synthetic video fixtures', async () => {
    vi.useFakeTimers();
    const video = document.createElement('video');
    Object.defineProperty(video, 'srcObject', { value: {}, configurable: true });
    Object.defineProperty(video, 'readyState', { value: 1, configurable: true });

    const sub = service.detectStream(video, { interval: 100 }).subscribe();

    await vi.advanceTimersByTimeAsync(200);
    expect(detectMock).not.toHaveBeenCalled();

    Object.defineProperty(video, 'readyState', { value: 2, configurable: true });
    await vi.advanceTimersByTimeAsync(100);
    expect(detectMock).toHaveBeenCalledTimes(1);

    Object.defineProperty(video, 'ended', { value: true, configurable: true });
    await vi.advanceTimersByTimeAsync(200);
    expect(detectMock).toHaveBeenCalledTimes(1);

    sub.unsubscribe();
  });

  it('should handle unsupported environment', async () => {
    delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
    delete (globalThis as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
    expect(service.isSupported()).toBe(false);
    expect(await service.getSupportedFormats()).toEqual([]);

    const mockCanvas = document.createElement('canvas');
    await expect(service.detect(mockCanvas)).rejects.toThrow('BarcodeDetector API not supported');

    const video = document.createElement('video');
    await expect(firstValueFrom(service.detectStream(video))).rejects.toThrow(
      'BarcodeDetector API not supported',
    );
  });
});
