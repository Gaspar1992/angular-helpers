import '@angular/compiler';
import { NgZone } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, take } from 'rxjs';
import { ResizeObserverService } from './resize-observer.service';
import { BrowserCapabilityService } from '@angular-helpers/browser-web-apis/common';

describe('ResizeObserverService', () => {
  let service: ResizeObserverService;
  let mockROInstance: any;
  let roCallback: any;

  beforeEach(() => {
    mockROInstance = {
      observe: vi.fn(),
      unobserve: vi.fn(),
      disconnect: vi.fn(),
    };

    const MockRO = vi.fn(function (cb: any) {
      roCallback = cb;
      return mockROInstance;
    });

    vi.stubGlobal('ResizeObserver', MockRO);

    TestBed.configureTestingModule({
      providers: [ResizeObserverService, BrowserCapabilityService],
    });
    service = TestBed.inject(ResizeObserverService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('should be created and verify support', () => {
    expect(service).toBeTruthy();
    expect(service.isSupported()).toBe(true);
  });

  it('should observe element and emit entries', async () => {
    const el = document.createElement('div');
    const entries$ = service.observe(el);

    const promise = firstValueFrom(entries$.pipe(take(1)));
    expect(mockROInstance.observe).toHaveBeenCalledWith(el, {});

    const mockEntries = [{ target: el }] as unknown as ResizeObserverEntry[];
    roCallback(mockEntries);

    const result = await promise;
    expect(result).toEqual(mockEntries);
  });

  it('should observe element size and emit ElementSize', async () => {
    const el = document.createElement('div');
    const size$ = service.observeSize(el);

    const promise = firstValueFrom(size$.pipe(take(1)));

    const mockEntry = {
      contentRect: { width: 300, height: 150 },
      borderBoxSize: [{ inlineSize: 320, blockSize: 170 }],
    } as unknown as ResizeObserverEntry;

    roCallback([mockEntry]);

    const result = await promise;
    expect(result).toEqual({
      width: 300,
      height: 150,
      inlineSize: 320,
      blockSize: 170,
    });
  });

  it('should fallback inlineSize/blockSize to contentRect dimensions if borderBoxSize is absent', async () => {
    const el = document.createElement('div');
    const size$ = service.observeSize(el);

    const promise = firstValueFrom(size$.pipe(take(1)));

    const mockEntry = {
      contentRect: { width: 200, height: 100 },
    } as unknown as ResizeObserverEntry;

    roCallback([mockEntry]);

    const result = await promise;
    expect(result).toEqual({
      width: 200,
      height: 100,
      inlineSize: 200,
      blockSize: 100,
    });
  });

  it('should unobserve and disconnect on unsubscribe', () => {
    const el = document.createElement('div');
    const sub = service.observe(el).subscribe();
    sub.unsubscribe();

    expect(mockROInstance.unobserve).toHaveBeenCalledWith(el);
    expect(mockROInstance.disconnect).toHaveBeenCalled();
  });

  it('should return error observable when unsupported', async () => {
    delete (window as any).ResizeObserver;
    delete (globalThis as any).ResizeObserver;
    const el = document.createElement('div');
    expect(service.isSupported()).toBe(false);

    await expect(firstValueFrom(service.observe(el))).rejects.toThrow(
      'ResizeObserver API not supported',
    );
    await expect(firstValueFrom(service.observeSize(el))).rejects.toThrow(
      'ResizeObserver API not supported',
    );
  });

  it('should apply debounceMs/throttleMs and strip timing keys from native observe calls', () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    const sizes: number[] = [];

    const sub = service
      .observeSize(el, { box: 'border-box', debounceMs: 50 })
      .subscribe((s) => sizes.push(s.width));

    expect(mockROInstance.observe).toHaveBeenCalledWith(el, { box: 'border-box' });
    expect('debounceMs' in mockROInstance.observe.mock.calls[0][1]).toBe(false);

    roCallback([{ target: el, contentRect: { width: 100, height: 50 } }]);
    roCallback([{ target: el, contentRect: { width: 200, height: 50 } }]);
    expect(sizes).toEqual([]);

    vi.advanceTimersByTime(50);
    expect(sizes).toEqual([200]);

    sub.unsubscribe();
  });

  it('should pool 200 elements over 5 burst ticks into 1 observer and 200 NgZone entries when debounced', () => {
    vi.useFakeTimers();
    TestBed.resetTestingModule();

    let inOutsideAngular = false;
    let constructedOutsideAngular = false;
    let observeCallsOutsideAngular = 0;

    const runOutsideAngular = vi.fn((fn: () => unknown) => {
      const prev = inOutsideAngular;
      inOutsideAngular = true;
      try {
        return fn();
      } finally {
        inOutsideAngular = prev;
      }
    });
    const run = vi.fn((fn: () => unknown) => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    const instances: {
      callback: (entries: Partial<ResizeObserverEntry>[]) => void;
      observe: ReturnType<typeof vi.fn>;
      unobserve: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];

    class TrackingResizeObserver {
      observe = vi.fn(() => {
        if (inOutsideAngular) {
          observeCallsOutsideAngular++;
        }
      });
      unobserve = vi.fn();
      disconnect = vi.fn();
      constructor(cb: (entries: Partial<ResizeObserverEntry>[]) => void) {
        constructedOutsideAngular = inOutsideAngular;
        instances.push({
          callback: cb,
          observe: this.observe,
          unobserve: this.unobserve,
          disconnect: this.disconnect,
        });
      }
    }

    vi.stubGlobal('ResizeObserver', TrackingResizeObserver);

    TestBed.configureTestingModule({
      providers: [
        ResizeObserverService,
        BrowserCapabilityService,
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const isolatedService = TestBed.inject(ResizeObserverService);
    const elements = Array.from({ length: 200 }, () => document.createElement('div'));
    const emissions: number[] = [];

    const subs = elements.map((el) =>
      isolatedService.observeSize(el, { debounceMs: 50 }).subscribe((s) => emissions.push(s.width)),
    );

    expect(instances).toHaveLength(1);
    expect(constructedOutsideAngular).toBe(true);
    expect(observeCallsOutsideAngular).toBe(200);

    for (let tick = 1; tick <= 5; tick++) {
      instances[0].callback(
        elements.map((el, idx) => ({
          target: el,
          contentRect: { width: idx + tick, height: 20 } as DOMRectReadOnly,
        })),
      );
    }

    expect(run).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);

    expect(run).toHaveBeenCalledTimes(200);
    expect(emissions).toHaveLength(200);

    subs.forEach((s) => s.unsubscribe());
    expect(instances[0].unobserve).toHaveBeenCalledTimes(200);
    expect(instances[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('should work cleanly when NgZone is null (zoneless)', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ResizeObserverService,
        BrowserCapabilityService,
        { provide: NgZone, useValue: null },
      ],
    });

    const zonelessService = TestBed.inject(ResizeObserverService);
    const el = document.createElement('div');
    const sizes: number[] = [];

    const sub = zonelessService.observeSize(el).subscribe((s) => sizes.push(s.width));
    roCallback([{ target: el, contentRect: { width: 150, height: 75 } }]);
    expect(sizes).toEqual([150]);

    sub.unsubscribe();
  });
});
