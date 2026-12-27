import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  runInInjectionContext,
} from '@angular/core';
import { OlTimeService } from './time.service';
import { OlZoneHelper } from './zone-helper.service';

describe('OlTimeService', () => {
  let service: OlTimeService;
  let zoneHelper: OlZoneHelper;

  beforeEach(() => {
    vi.useFakeTimers();
    zoneHelper = {
      runOutsideAngular: (fn: () => void) => fn(),
      runInsideAngular: (fn: () => void) => fn(),
    } as unknown as OlZoneHelper;

    const injector = Injector.create({
      providers: [OlTimeService, { provide: OlZoneHelper, useValue: zoneHelper }],
    });

    service = runInInjectionContext(injector, () => injector.get(OlTimeService));
  });

  afterEach(() => {
    service.pause();
    vi.useRealTimers();
  });

  it('should initialize with default values', () => {
    expect(service.isPlaying()).toBe(false);
    expect(service.speed()).toBe(1);
    expect(typeof service.currentTime()).toBe('number');
  });

  it('should update time when setTime is called', () => {
    const timestamp = 1700000000000;
    service.setTime(timestamp);
    expect(service.currentTime()).toBe(timestamp);
  });

  it('should update speed when setSpeed is called', () => {
    service.setSpeed(10);
    expect(service.speed()).toBe(10);
  });

  it('should advance time on play() and requestAnimationFrame loop', () => {
    const startTime = 100000;
    service.setTime(startTime);
    service.setSpeed(2);

    let rafCallback: ((time: number) => void) | null = null;
    let frameId = 1;
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      rafCallback = cb;
      return frameId++;
    });
    const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');

    service.play();
    expect(service.isPlaying()).toBe(true);

    // If play is called again while playing, should be a no-op
    service.play();
    expect(service.isPlaying()).toBe(true);

    // Simulate RAF tick with 50ms delta
    if (rafCallback) {
      (rafCallback as any)(50);
    }

    expect(service.currentTime()).toBe(startTime + 50 * 2);

    // Pause animation
    service.pause();
    expect(service.isPlaying()).toBe(false);
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('should stop animation and reset time', () => {
    service.setTime(5000);
    service.stop(1000);

    expect(service.isPlaying()).toBe(false);
    expect(service.currentTime()).toBe(1000);
  });

  it('should stop and reset to default Date.now() when stop has no args', () => {
    const now = 1720000000000;
    vi.setSystemTime(now);
    service.stop();
    expect(service.currentTime()).toBe(now);
  });

  it('should cancel animationFrameId, set isPlaying to false, clear frame listeners, and stop ticks when EnvironmentInjector is destroyed', () => {
    const parentInjector = Injector.create({
      providers: [{ provide: OlZoneHelper, useValue: zoneHelper }],
    }) as unknown as EnvironmentInjector;

    const envInjector = createEnvironmentInjector(
      [OlTimeService, { provide: OlZoneHelper, useValue: zoneHelper }],
      parentInjector,
    );

    const scopedService = envInjector.get(OlTimeService);
    const startTime = 500_000;
    scopedService.setTime(startTime);

    let rafCallback: FrameRequestCallback | null = null;
    let nextId = 10;
    const rafSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        rafCallback = cb;
        return nextId++;
      });
    const cancelSpy = vi
      .spyOn(globalThis, 'cancelAnimationFrame')
      .mockImplementation(() => undefined);

    const frameListener = vi.fn();
    scopedService.onFrame(frameListener);

    scopedService.play();
    expect(scopedService.isPlaying()).toBe(true);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Destroy the EnvironmentInjector while playback is active
    envInjector.destroy();

    expect(cancelSpy).toHaveBeenCalledWith(10);
    expect(scopedService.isPlaying()).toBe(false);

    // Even if a previously queued RAF callback executes post-destroy, it must be a no-op
    const timeAfterDestroy = scopedService.getCurrentTime();
    if (rafCallback) {
      (rafCallback as FrameRequestCallback)(16.67);
    }

    expect(scopedService.getCurrentTime()).toBe(timeAfterDestroy);
    expect(frameListener).not.toHaveBeenCalled();
    expect(rafSpy).toHaveBeenCalledTimes(1);
  });

  it('should invoke imperative frame callbacks on every RAF tick while throttling currentTime signal and updating immediately on setTime()', () => {
    const startTime = 200_000;
    service.setTime(startTime);
    service.setSpeed(1);
    service.setUiUpdateInterval(100);

    let rafCallback: FrameRequestCallback | null = null;
    let frameId = 1;
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      rafCallback = cb;
      return frameId++;
    });

    const receivedFrames: number[] = [];
    const unsubscribe = service.onFrame((t) => receivedFrames.push(t));

    service.play();

    // Simulate 6 frames at 20ms intervals (20, 40, 60, 80, 100, 120 ms)
    // Only the 100ms frame crosses the 100ms UI throttle cadence
    for (const now of [20, 40, 60, 80, 100, 120]) {
      (rafCallback as unknown as FrameRequestCallback)(now);
    }

    expect(receivedFrames).toEqual([
      startTime + 20,
      startTime + 40,
      startTime + 60,
      startTime + 80,
      startTime + 100,
      startTime + 120,
    ]);
    // Exact getter has the latest 120ms timestamp, while throttled signal is still at 100ms
    expect(service.getCurrentTime()).toBe(startTime + 120);
    expect(service.currentTime()).toBe(startTime + 100);

    // Direct setTime() updates both currentTime() and imperative listeners immediately
    service.setTime(startTime + 5000);
    expect(service.currentTime()).toBe(startTime + 5000);
    expect(service.getCurrentTime()).toBe(startTime + 5000);
    expect(receivedFrames[receivedFrames.length - 1]).toBe(startTime + 5000);

    // Advance one sub-throttle frame and pause: pause() must flush exact time to currentTime()
    (rafCallback as unknown as FrameRequestCallback)(140);
    expect(service.getCurrentTime()).toBe(startTime + 5020);
    expect(service.currentTime()).toBe(startTime + 5000);

    service.pause();
    expect(service.currentTime()).toBe(startTime + 5020);

    // Unsubscribe stops future notifications
    const countBeforeUnsub = receivedFrames.length;
    unsubscribe();
    service.setTime(startTime + 9000);
    expect(receivedFrames.length).toBe(countBeforeUnsub);
  });
});
