import '@angular/compiler';

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { SessionIdleService } from './session-idle.service';
import { SecureStorageService } from '@angular-helpers/security/crypto';
import { SensitiveClipboardService } from '@angular-helpers/security/crypto';
import { DOCUMENT, NgZone } from '@angular/core';

describe('SessionIdleService', () => {
  let service: SessionIdleService;
  let secureStorageSpy: any;
  let clipboardSpy: any;
  let mockDocument: any;

  beforeEach(() => {
    vi.useFakeTimers();
    secureStorageSpy = { clear: vi.fn() };
    clipboardSpy = { clear: vi.fn() };
    mockDocument = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        SessionIdleService,
        { provide: SecureStorageService, useValue: secureStorageSpy },
        { provide: SensitiveClipboardService, useValue: clipboardSpy },
        { provide: DOCUMENT, useValue: mockDocument },
      ],
    });
    service = TestBed.inject(SessionIdleService);
  });

  afterEach(() => {
    service.stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should initialize with null state', () => {
    expect(service.isIdle()).toBe(false);
    expect(service.isWarning()).toBe(false);
    expect(service.timeRemaining()).toBeNull();
  });

  it('should set timeRemaining when started', () => {
    service.start({ timeoutMs: 10000 });
    expect(service.timeRemaining()).toBe(10000);
    expect(service.isIdle()).toBe(false);

    vi.advanceTimersByTime(2000);
    expect(service.timeRemaining()).toBe(8000);
  });

  it('should trigger warning when threshold is reached', () => {
    service.start({ timeoutMs: 10000, warningThresholdMs: 3000 });
    expect(service.isWarning()).toBe(false);

    vi.advanceTimersByTime(7000); // 3 seconds remaining
    expect(service.isWarning()).toBe(true);
  });

  it('should trigger timeout and idle state when time runs out', () => {
    let timeoutFired = false;
    service.onTimeout.subscribe(() => (timeoutFired = true));

    service.start({ timeoutMs: 5000 });

    vi.advanceTimersByTime(5000);
    expect(service.isIdle()).toBe(true);
    expect(service.timeRemaining()).toBe(0);
    expect(timeoutFired).toBe(true);
  });

  it('should reset timers on DOM event', () => {
    service.start({ timeoutMs: 5000 });

    vi.advanceTimersByTime(3000);
    expect(service.timeRemaining()).toBe(2000);

    // Simulate DOM event
    const addEventListenerCall = mockDocument.addEventListener.mock.calls.find(
      (c: any) => c[0] === 'mousemove',
    );
    const handler = addEventListenerCall?.[1];
    expect(handler).toBeTruthy();

    handler({ type: 'mousemove' } as any);

    // Check if reset
    vi.advanceTimersByTime(1000);
    expect(service.timeRemaining()).toBeGreaterThan(3800); // 5000 - 1000 = 4000
  });

  it('should manually reset when reset() is called', () => {
    service.start({ timeoutMs: 5000, warningThresholdMs: 2000 });

    vi.advanceTimersByTime(4000); // 1000ms left -> Warning state
    expect(service.isWarning()).toBe(true);

    service.reset();
    expect(service.timeRemaining()).toBe(5000);
    expect(service.isWarning()).toBe(false);
  });

  it('should clear secure storage if autoClearStorage is true', () => {
    service.start({ timeoutMs: 1000, autoClearStorage: true });

    vi.advanceTimersByTime(1000);
    expect(secureStorageSpy.clear).toHaveBeenCalled();
  });

  it('should not clear secure storage if autoClearStorage is false', () => {
    service.start({ timeoutMs: 1000, autoClearStorage: false });

    vi.advanceTimersByTime(1000);
    expect(secureStorageSpy.clear).not.toHaveBeenCalled();
  });

  it('should clear clipboard if autoClearClipboard is true', () => {
    service.start({ timeoutMs: 1000, autoClearClipboard: true });

    vi.advanceTimersByTime(1000);
    expect(clipboardSpy.clear).toHaveBeenCalled();
  });

  it('should not clear clipboard if autoClearClipboard is false', () => {
    service.start({ timeoutMs: 1000, autoClearClipboard: false });

    vi.advanceTimersByTime(1000);
    expect(clipboardSpy.clear).not.toHaveBeenCalled();
  });

  it('should register all default document listeners with { passive: true }', () => {
    service.start({ timeoutMs: 300_000, warningThresholdMs: 30_000 });

    const defaultEvents = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll'];
    expect(mockDocument.addEventListener).toHaveBeenCalledTimes(defaultEvents.length);

    for (const eventName of defaultEvents) {
      expect(mockDocument.addEventListener).toHaveBeenCalledWith(eventName, expect.any(Function), {
        passive: true,
      });
    }
  });

  it('should not re-enter NgZone during 60 seconds of active non-warning ticks', () => {
    const ngZone = TestBed.inject(NgZone);
    const runSpy = vi.spyOn(ngZone, 'run');

    service.start({ timeoutMs: 300_000, warningThresholdMs: 30_000 });

    const addEventListenerCall = mockDocument.addEventListener.mock.calls.find(
      (c: unknown[]) => c[0] === 'mousemove',
    );
    const mousemoveHandler = addEventListenerCall?.[1] as ((event: Event) => void) | undefined;
    expect(mousemoveHandler).toBeTruthy();

    for (let second = 1; second <= 60; second++) {
      if (second % 10 === 0) {
        mousemoveHandler?.({ type: 'mousemove' } as Event);
      }
      vi.advanceTimersByTime(1000);
    }

    expect(runSpy).not.toHaveBeenCalled();
    expect(service.isWarning()).toBe(false);
    expect(service.isIdle()).toBe(false);
    expect(service.timeRemaining()).toBe(299_000);
  });

  it('should enter NgZone on warning transitions, warning countdown ticks, and timeout', () => {
    const ngZone = TestBed.inject(NgZone);
    const runSpy = vi.spyOn(ngZone, 'run');

    service.start({ timeoutMs: 10_000, warningThresholdMs: 3_000 });

    // 6 ticks outside warning window (remaining: 9000..4000) -> 0 NgZone.run calls
    vi.advanceTimersByTime(6_000);
    expect(runSpy).not.toHaveBeenCalled();
    expect(service.isWarning()).toBe(false);
    expect(service.timeRemaining()).toBe(4_000);

    // 7th tick enters warning window (remaining: 3000) -> 1 NgZone.run call
    vi.advanceTimersByTime(1_000);
    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(service.isWarning()).toBe(true);
    expect(service.timeRemaining()).toBe(3_000);

    // 8th tick stays in warning window (remaining: 2000) -> live countdown inside NgZone
    vi.advanceTimersByTime(1_000);
    expect(runSpy).toHaveBeenCalledTimes(2);
    expect(service.isWarning()).toBe(true);
    expect(service.timeRemaining()).toBe(2_000);

    // User activity resumes while in warning window
    const addEventListenerCall = mockDocument.addEventListener.mock.calls.find(
      (c: unknown[]) => c[0] === 'mousemove',
    );
    const mousemoveHandler = addEventListenerCall?.[1] as ((event: Event) => void) | undefined;
    expect(mousemoveHandler).toBeTruthy();
    mousemoveHandler?.({ type: 'mousemove' } as Event);

    // Next tick transitions isWarning true -> false inside NgZone
    vi.advanceTimersByTime(1_000);
    expect(runSpy).toHaveBeenCalledTimes(3);
    expect(service.isWarning()).toBe(false);
    expect(service.timeRemaining()).toBe(9_000);

    // Subsequent non-warning ticks do not re-enter NgZone
    vi.advanceTimersByTime(5_000);
    expect(runSpy).toHaveBeenCalledTimes(3);
    expect(service.isWarning()).toBe(false);
    expect(service.timeRemaining()).toBe(4_000);

    // Advance through warning window (3 ticks) and timeout (1 tick)
    let timeoutFired = false;
    service.onTimeout.subscribe(() => (timeoutFired = true));
    vi.advanceTimersByTime(4_000);

    expect(runSpy).toHaveBeenCalledTimes(7);
    expect(service.isIdle()).toBe(true);
    expect(service.timeRemaining()).toBe(0);
    expect(timeoutFired).toBe(true);
  });
});
