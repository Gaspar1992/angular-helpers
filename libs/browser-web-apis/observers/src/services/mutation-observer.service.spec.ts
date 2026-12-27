import '@angular/compiler';
import { NgZone } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, take } from 'rxjs';
import { MutationObserverService } from './mutation-observer.service';
import { BrowserCapabilityService } from '@angular-helpers/browser-web-apis/common';

describe('MutationObserverService', () => {
  let service: MutationObserverService;
  let mockMOInstance: any;
  let moCallback: any;

  beforeEach(() => {
    mockMOInstance = {
      observe: vi.fn(),
      disconnect: vi.fn(),
    };

    const MockMO = vi.fn(function (cb: any) {
      moCallback = cb;
      return mockMOInstance;
    });

    vi.stubGlobal('MutationObserver', MockMO);

    TestBed.configureTestingModule({
      providers: [MutationObserverService, BrowserCapabilityService],
    });
    service = TestBed.inject(MutationObserverService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('should be created and verify support', () => {
    expect(service).toBeTruthy();
    expect(service.isSupported()).toBe(true);
  });

  it('should observe target and emit mutation records', async () => {
    const el = document.createElement('div');
    const obs$ = service.observe(el, { childList: true });

    const promise = firstValueFrom(obs$.pipe(take(1)));
    expect(mockMOInstance.observe).toHaveBeenCalledWith(el, { childList: true });

    const mockRecords = [{ type: 'childList' }] as unknown as MutationRecord[];
    moCallback(mockRecords);

    const result = await promise;
    expect(result).toEqual(mockRecords);
  });

  it('should disconnect observer on unsubscribe', () => {
    const el = document.createElement('div');
    const sub = service.observe(el).subscribe();
    sub.unsubscribe();
    expect(mockMOInstance.disconnect).toHaveBeenCalled();
  });

  it('should return error observable when unsupported', async () => {
    delete (window as any).MutationObserver;
    delete (globalThis as any).MutationObserver;
    const el = document.createElement('div');
    expect(service.isSupported()).toBe(false);

    await expect(firstValueFrom(service.observe(el))).rejects.toThrow(
      'MutationObserver API not supported',
    );
  });

  it('should strip debounceMs/throttleMs from native observe and isolate callbacks outside NgZone', () => {
    vi.useFakeTimers();
    TestBed.resetTestingModule();

    let inOutsideAngular = false;
    let constructedOutsideAngular = false;
    let observedOutsideAngular = false;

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

    const observeSpy = vi.fn(() => {
      observedOutsideAngular = inOutsideAngular;
    });
    const disconnectSpy = vi.fn();

    const TrackingMO = vi.fn(function (cb: any) {
      constructedOutsideAngular = inOutsideAngular;
      moCallback = cb;
      return { observe: observeSpy, disconnect: disconnectSpy };
    });
    vi.stubGlobal('MutationObserver', TrackingMO);

    TestBed.configureTestingModule({
      providers: [
        MutationObserverService,
        BrowserCapabilityService,
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const isolatedService = TestBed.inject(MutationObserverService);
    const el = document.createElement('div');
    const batches: MutationRecord[][] = [];

    const sub = isolatedService
      .observe(el, { childList: true, debounceMs: 50 })
      .subscribe((m) => batches.push(m));

    expect(constructedOutsideAngular).toBe(true);
    expect(observedOutsideAngular).toBe(true);
    expect(observeSpy).toHaveBeenCalledWith(el, { childList: true });
    expect('debounceMs' in observeSpy.mock.calls[0][1]).toBe(false);

    const r1 = [{ type: 'childList' }] as unknown as MutationRecord[];
    const r2 = [{ type: 'attributes' }] as unknown as MutationRecord[];
    moCallback(r1);
    moCallback(r2);
    expect(run).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);
    expect(run).toHaveBeenCalledTimes(1);
    expect(batches).toEqual([r2]);

    sub.unsubscribe();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });

  it('should work cleanly when NgZone is null (zoneless)', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        MutationObserverService,
        BrowserCapabilityService,
        { provide: NgZone, useValue: null },
      ],
    });

    const zonelessService = TestBed.inject(MutationObserverService);
    const el = document.createElement('div');
    const batches: MutationRecord[][] = [];

    const sub = zonelessService.observe(el, { childList: true }).subscribe((m) => batches.push(m));
    const records = [{ type: 'childList' }] as unknown as MutationRecord[];
    moCallback(records);
    expect(batches).toEqual([records]);

    sub.unsubscribe();
  });
});
