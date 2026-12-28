import '@angular/compiler';
import { NgZone } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, take } from 'rxjs';
import { IntersectionObserverService } from './intersection-observer.service';
import { BrowserCapabilityService } from '@angular-helpers/browser-web-apis/common';

describe('IntersectionObserverService', () => {
  let service: IntersectionObserverService;
  let mockIOInstance: any;
  let ioCallback: any;

  beforeEach(() => {
    mockIOInstance = {
      observe: vi.fn(),
      unobserve: vi.fn(),
      disconnect: vi.fn(),
    };

    const MockIO = vi.fn(function (cb: any) {
      ioCallback = cb;
      return mockIOInstance;
    });

    vi.stubGlobal('IntersectionObserver', MockIO);

    TestBed.configureTestingModule({
      providers: [IntersectionObserverService, BrowserCapabilityService],
    });
    service = TestBed.inject(IntersectionObserverService);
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
    const entries$ = service.observe(el, { threshold: 0.5 });

    const promise = firstValueFrom(entries$.pipe(take(1)));
    expect(mockIOInstance.observe).toHaveBeenCalledWith(el);

    const mockEntries = [{ isIntersecting: true, target: el }] as IntersectionObserverEntry[];
    ioCallback(mockEntries);

    const result = await promise;
    expect(result).toEqual(mockEntries);
  });

  it('should observe visibility and emit boolean values', async () => {
    const el = document.createElement('div');
    const vis$ = service.observeVisibility(el);

    const promise = firstValueFrom(vis$.pipe(take(1)));
    ioCallback([{ isIntersecting: true }] as IntersectionObserverEntry[]);

    const result = await promise;
    expect(result).toBe(true);
  });

  it('should unobserve and disconnect on unsubscribe', () => {
    const el = document.createElement('div');
    const sub = service.observe(el).subscribe();
    sub.unsubscribe();

    expect(mockIOInstance.unobserve).toHaveBeenCalledWith(el);
    expect(mockIOInstance.disconnect).toHaveBeenCalled();
  });

  it('should return error observable when unsupported', async () => {
    delete (window as any).IntersectionObserver;
    delete (globalThis as any).IntersectionObserver;
    const el = document.createElement('div');
    expect(service.isSupported()).toBe(false);

    await expect(firstValueFrom(service.observe(el))).rejects.toThrow(
      'IntersectionObserver API not supported',
    );
    await expect(firstValueFrom(service.observeVisibility(el))).rejects.toThrow(
      'IntersectionObserver API not supported',
    );
  });

  it('should apply debounceMs/throttleMs and strip timing keys from native constructor options', () => {
    vi.useFakeTimers();
    let capturedOptions: IntersectionObserverInit | undefined;

    const CapturingIO = vi.fn(function (cb: any, opts?: IntersectionObserverInit) {
      ioCallback = cb;
      capturedOptions = opts;
      return mockIOInstance;
    });
    vi.stubGlobal('IntersectionObserver', CapturingIO);

    const el = document.createElement('div');
    const values: boolean[] = [];

    const sub = service
      .observeVisibility(el, { threshold: 0.5, throttleMs: 50 })
      .subscribe((v) => values.push(v));

    expect(capturedOptions).toEqual({ threshold: 0.5 });
    expect('throttleMs' in (capturedOptions ?? {})).toBe(false);

    ioCallback([{ target: el, isIntersecting: true }]);
    ioCallback([{ target: el, isIntersecting: false }]);
    expect(values).toEqual([true]);

    vi.advanceTimersByTime(50);
    expect(values).toEqual([true, false]);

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
      callback: (entries: Partial<IntersectionObserverEntry>[]) => void;
      observe: ReturnType<typeof vi.fn>;
      unobserve: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];

    class TrackingIntersectionObserver {
      observe = vi.fn(() => {
        if (inOutsideAngular) {
          observeCallsOutsideAngular++;
        }
      });
      unobserve = vi.fn();
      disconnect = vi.fn();
      constructor(cb: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        constructedOutsideAngular = inOutsideAngular;
        instances.push({
          callback: cb,
          observe: this.observe,
          unobserve: this.unobserve,
          disconnect: this.disconnect,
        });
      }
    }

    vi.stubGlobal('IntersectionObserver', TrackingIntersectionObserver);

    TestBed.configureTestingModule({
      providers: [
        IntersectionObserverService,
        BrowserCapabilityService,
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const isolatedService = TestBed.inject(IntersectionObserverService);
    const elements = Array.from({ length: 200 }, () => document.createElement('div'));
    const emissions: boolean[] = [];

    const subs = elements.map((el) =>
      isolatedService
        .observeVisibility(el, { rootMargin: '0px', debounceMs: 50 })
        .subscribe((v) => emissions.push(v)),
    );

    expect(instances).toHaveLength(1);
    expect(constructedOutsideAngular).toBe(true);
    expect(observeCallsOutsideAngular).toBe(200);

    for (let tick = 0; tick < 5; tick++) {
      instances[0].callback(
        elements.map((el) => ({
          target: el,
          isIntersecting: tick % 2 === 0,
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
        IntersectionObserverService,
        BrowserCapabilityService,
        { provide: NgZone, useValue: null },
      ],
    });

    const zonelessService = TestBed.inject(IntersectionObserverService);
    const el = document.createElement('div');
    const values: boolean[] = [];

    const sub = zonelessService.observeVisibility(el).subscribe((v) => values.push(v));
    ioCallback([{ target: el, isIntersecting: true }]);
    expect(values).toEqual([true]);

    sub.unsubscribe();
  });
});
