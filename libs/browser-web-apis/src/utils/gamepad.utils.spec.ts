import { type NgZone } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { firstValueFrom, take } from 'rxjs';
import {
  isGamepadSupported,
  gamepadSnapshot,
  gamepadConnectionStream,
  gamepadPollStream,
  type GamepadState,
} from './gamepad.utils';

describe('gamepad.utils', () => {
  let mockGamepad: any;

  beforeEach(() => {
    mockGamepad = {
      id: 'Pad1',
      index: 0,
      connected: true,
      buttons: [{ pressed: true, value: 1 }],
      axes: [0.5, -0.5],
      timestamp: 1000,
    };

    vi.stubGlobal('navigator', {
      getGamepads: vi.fn().mockReturnValue([mockGamepad]),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should check isGamepadSupported', () => {
    expect(isGamepadSupported()).toBe(true);
    vi.stubGlobal('navigator', {});
    expect(isGamepadSupported()).toBe(false);
  });

  it('should take gamepadSnapshot', () => {
    const snap = gamepadSnapshot(0);
    expect(snap).toEqual({
      id: 'Pad1',
      index: 0,
      connected: true,
      buttons: [{ pressed: true, value: 1 }],
      axes: [0.5, -0.5],
      timestamp: 1000,
    });

    expect(gamepadSnapshot(1)).toBeNull();
  });

  it('should handle gamepadConnectionStream events', async () => {
    const stream$ = gamepadConnectionStream();
    const emitted: any[] = [];
    const sub = stream$.subscribe((val) => emitted.push(val));

    const connectEvent = new Event('gamepadconnected') as any;
    connectEvent.gamepad = mockGamepad;
    window.dispatchEvent(connectEvent);

    const disconnectEvent = new Event('gamepaddisconnected') as any;
    disconnectEvent.gamepad = { id: 'Pad1', index: 0, timestamp: 2000 };
    window.dispatchEvent(disconnectEvent);

    expect(emitted.length).toBe(2);
    expect(emitted[0].type).toBe('connected');
    expect(emitted[1].type).toBe('disconnected');

    sub.unsubscribe();
  });

  it('should poll using interval when intervalMs > 16', async () => {
    const poll$ = gamepadPollStream(0, 50);
    const snap = await firstValueFrom(poll$.pipe(take(1)));
    expect(snap.id).toBe('Pad1');
  });

  it('should poll using requestAnimationFrame when intervalMs <= 16', async () => {
    let rafCb: any = null;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb) => {
        rafCb = cb;
        return 123;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const poll$ = gamepadPollStream(0, 16);
    const emitted: any[] = [];
    const sub = poll$.subscribe((s) => emitted.push(s));

    if (rafCb) rafCb();
    expect(emitted.length).toBeGreaterThanOrEqual(1);

    sub.unsubscribe();
    expect(cancelAnimationFrame).toHaveBeenCalledWith(123);
  });

  it('should not schedule rAF or setInterval when disconnected until gamepadconnected arrives for matching index', () => {
    const getGamepads = vi.fn().mockReturnValue([]);
    vi.stubGlobal('navigator', { getGamepads });

    let rafCb: FrameRequestCallback | null = null;
    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      rafCb = cb;
      return 42;
    });
    const cancelRafSpy = vi.fn();
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);

    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

    const emittedRaf: GamepadState[] = [];
    const subRaf = gamepadPollStream(0, 16).subscribe((s) => emittedRaf.push(s));

    const emittedInterval: GamepadState[] = [];
    const subInterval = gamepadPollStream(0, 50).subscribe((s) => emittedInterval.push(s));

    expect(rafSpy).not.toHaveBeenCalled();
    expect(setIntervalSpy).not.toHaveBeenCalled();

    // Unrelated index should not start polling for index 0
    const otherConnect = new Event('gamepadconnected') as Event & { gamepad: unknown };
    otherConnect.gamepad = { ...mockGamepad, index: 1 };
    window.dispatchEvent(otherConnect);

    expect(rafSpy).not.toHaveBeenCalled();
    expect(setIntervalSpy).not.toHaveBeenCalled();

    // Connect matching index 0
    getGamepads.mockReturnValue([mockGamepad]);
    const connectEvent = new Event('gamepadconnected') as Event & { gamepad: unknown };
    connectEvent.gamepad = mockGamepad;
    window.dispatchEvent(connectEvent);

    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);

    if (rafCb) (rafCb as FrameRequestCallback)(16);
    expect(emittedRaf).toHaveLength(1);
    expect(emittedRaf[0].id).toBe('Pad1');

    subRaf.unsubscribe();
    subInterval.unsubscribe();
    expect(cancelRafSpy).toHaveBeenCalledWith(42);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);

    setIntervalSpy.mockRestore();
    clearIntervalSpy.mockRestore();
  });

  it('should immediately cancel active rAF and setInterval handles on gamepaddisconnected', () => {
    const rafSpy = vi.fn(() => 77);
    const cancelRafSpy = vi.fn();
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);

    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

    const subRaf = gamepadPollStream(0, 16).subscribe();
    const subInterval = gamepadPollStream(0, 50).subscribe();

    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Unrelated index should not cancel index 0
    const otherDisconnect = new Event('gamepaddisconnected') as Event & { gamepad: unknown };
    otherDisconnect.gamepad = { id: 'Other', index: 1, timestamp: 1500 };
    window.dispatchEvent(otherDisconnect);

    expect(cancelRafSpy).not.toHaveBeenCalled();
    expect(clearIntervalSpy).not.toHaveBeenCalled();

    // Matching index 0 should cancel immediately
    const disconnectEvent = new Event('gamepaddisconnected') as Event & { gamepad: unknown };
    disconnectEvent.gamepad = { id: 'Pad1', index: 0, timestamp: 2000 };
    window.dispatchEvent(disconnectEvent);

    expect(cancelRafSpy).toHaveBeenCalledWith(77);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);

    subRaf.unsubscribe();
    subInterval.unsubscribe();
    clearIntervalSpy.mockRestore();
  });

  it('should deduplicate frames with the same timestamp and avoid redundant gamepadSnapshot allocations', () => {
    let rafCb: FrameRequestCallback | null = null;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        rafCb = cb;
        return 101;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const buttonsMapSpy = vi.spyOn(mockGamepad.buttons, 'map');

    const emitted: GamepadState[] = [];
    const sub = gamepadPollStream(0, 16).subscribe((s) => emitted.push(s));

    // Three frames with identical timestamp (1000)
    (rafCb as unknown as () => void)();
    (rafCb as unknown as () => void)();
    (rafCb as unknown as () => void)();

    expect(emitted).toHaveLength(1);
    expect(buttonsMapSpy).toHaveBeenCalledTimes(1);

    // Timestamp changes -> should allocate and emit a new snapshot
    mockGamepad.timestamp = 1016;
    mockGamepad.axes = [1, -1];
    (rafCb as unknown as () => void)();

    expect(emitted).toHaveLength(2);
    expect(emitted[1].timestamp).toBe(1016);
    expect(emitted[1].axes).toEqual([1, -1]);
    expect(buttonsMapSpy).toHaveBeenCalledTimes(2);

    sub.unsubscribe();
  });

  it('should share one polling stream across subscribers and evict cache & remove listeners when all unsubscribe', () => {
    let rafCb: FrameRequestCallback | null = null;
    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      rafCb = cb;
      return 303;
    });
    const cancelRafSpy = vi.fn();
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);

    const addListenerSpy = vi.spyOn(window, 'addEventListener');
    const removeListenerSpy = vi.spyOn(window, 'removeEventListener');

    const streamA$ = gamepadPollStream(0, 16);
    const streamB$ = gamepadPollStream(0, 16);
    expect(streamA$).toBe(streamB$);

    const emittedA: GamepadState[] = [];
    const emittedB: GamepadState[] = [];

    const subA = streamA$.subscribe((s) => emittedA.push(s));
    const subB = streamB$.subscribe((s) => emittedB.push(s));

    // Only one rAF timer should be scheduled for both subscribers
    expect(rafSpy).toHaveBeenCalledTimes(1);

    (rafCb as unknown as () => void)();
    expect(emittedA).toHaveLength(1);
    expect(emittedB).toHaveLength(1);

    // Late subscriber receives latest state via shareReplay without starting another timer
    const emittedC: GamepadState[] = [];
    const subC = gamepadPollStream(0, 16).subscribe((s) => emittedC.push(s));
    expect(emittedC).toHaveLength(1);
    expect(emittedC[0]).toEqual(emittedA[0]);

    // Unsubscribing two of three keeps polling active and cache intact
    subA.unsubscribe();
    subB.unsubscribe();
    expect(cancelRafSpy).not.toHaveBeenCalled();
    expect(gamepadPollStream(0, 16)).toBe(streamA$);

    // Unsubscribing the last subscriber cancels timer, removes listeners, and evicts cache
    subC.unsubscribe();
    expect(cancelRafSpy).toHaveBeenCalledWith(303);
    expect(removeListenerSpy).toHaveBeenCalledWith('gamepadconnected', expect.any(Function));
    expect(removeListenerSpy).toHaveBeenCalledWith('gamepaddisconnected', expect.any(Function));

    const freshStream$ = gamepadPollStream(0, 16);
    expect(freshStream$).not.toBe(streamA$);

    addListenerSpy.mockRestore();
    removeListenerSpy.mockRestore();
  });

  it('should reset cached replay state on gamepaddisconnected so late subscribers do not receive stale connected state', () => {
    let rafCb: FrameRequestCallback | null = null;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        rafCb = cb;
        return 505;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const emittedA: GamepadState[] = [];
    const subA = gamepadPollStream(0, 16).subscribe((s) => emittedA.push(s));

    (rafCb as unknown as () => void)();
    expect(emittedA).toHaveLength(1);
    expect(emittedA[0].connected).toBe(true);

    // Disconnect gamepad
    const disconnectEvent = new Event('gamepaddisconnected') as Event & { gamepad: unknown };
    disconnectEvent.gamepad = { id: 'Pad1', index: 0, timestamp: 2000 };
    window.dispatchEvent(disconnectEvent);

    expect(emittedA).toHaveLength(2);
    expect(emittedA[1].connected).toBe(false);

    // Late subscriber after disconnect should NOT receive a stale connected snapshot
    const emittedLate: GamepadState[] = [];
    const subLate = gamepadPollStream(0, 16).subscribe((s) => emittedLate.push(s));

    expect(emittedLate.some((s) => s.connected)).toBe(false);

    subA.unsubscribe();
    subLate.unsubscribe();
  });

  it('should register listeners and schedule polling inside NgZone.runOutsideAngular when zone is provided', () => {
    const runOutsideAngular = vi.fn((fn: () => unknown) => fn());
    const run = vi.fn((fn: () => unknown) => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 808),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const sub = gamepadPollStream(0, 16, mockZone).subscribe();

    expect(runOutsideAngular).toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();

    sub.unsubscribe();
  });
});
