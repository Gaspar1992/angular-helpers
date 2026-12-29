import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WebSocketCorrelationManager,
  WebSocketHeartbeatScheduler,
  WebSocketReconnectController,
  WebSocketSendBuffer,
  computeBackoffDelay,
  generateWebSocketId,
  parseWebSocketMessage,
  type WebSocketMessage,
  type WebSocketRawPayload,
} from './websocket-protocol';

describe('websocket-protocol', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('generateWebSocketId', () => {
    it('uses crypto.randomUUID when available', () => {
      const spy = vi
        .spyOn(globalThis.crypto, 'randomUUID')
        .mockReturnValue('11111111-2222-3333-4444-555555555555');
      const fallback = vi.fn(() => 'fallback-id');

      expect(generateWebSocketId(fallback)).toBe('11111111-2222-3333-4444-555555555555');
      expect(spy).toHaveBeenCalledTimes(1);
      expect(fallback).not.toHaveBeenCalled();
    });

    it('invokes caller fallback when crypto.randomUUID is unavailable', () => {
      const originalUUID = globalThis.crypto.randomUUID;
      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: undefined,
        writable: true,
        configurable: true,
      });

      try {
        const fallback = vi.fn(() => 'custom-fallback-id');
        expect(generateWebSocketId(fallback)).toBe('custom-fallback-id');
        expect(fallback).toHaveBeenCalledTimes(1);
      } finally {
        Object.defineProperty(globalThis.crypto, 'randomUUID', {
          value: originalUUID,
          writable: true,
          configurable: true,
        });
      }
    });
  });

  describe('parseWebSocketMessage', () => {
    it('parses valid JSON strings into WebSocketMessage', () => {
      const result = parseWebSocketMessage('{"type":"chat","data":{"text":"hi"}}');
      expect(result).toEqual({ type: 'chat', data: { text: 'hi' } });
    });

    it('drops invalid JSON when no onParseError handler is supplied', () => {
      expect(parseWebSocketMessage('not-json')).toBeNull();
    });

    it('delegates parse errors to onParseError and supports fallback message or dropping', () => {
      const fallback = parseWebSocketMessage('plain-text', {
        onParseError: (raw) => ({ type: 'raw', data: raw }),
      });
      expect(fallback).toEqual({ type: 'raw', data: 'plain-text' });

      const onError = vi.fn(() => null);
      const dropped = parseWebSocketMessage('{bad', { onParseError: onError });
      expect(dropped).toBeNull();
      expect(onError).toHaveBeenCalledTimes(1);
    });
  });

  describe('WebSocketCorrelationManager', () => {
    it('correlates responses by correlationId and clears pending state', async () => {
      let seq = 0;
      const manager = new WebSocketCorrelationManager({
        generateId: () => `req-${++seq}`,
      });
      const sent: WebSocketMessage[] = [];

      const promise = manager.request<{ ok: boolean }>('ping', { v: 1 }, (msg) => sent.push(msg));
      expect(manager.pendingCount).toBe(1);
      expect(sent[0]).toEqual({
        id: 'req-1',
        type: 'ping',
        data: { v: 1 },
        correlationId: 'req-1',
      });

      const handled = manager.handleResponse({
        type: 'pong',
        data: { ok: true },
        correlationId: 'req-1',
      });
      expect(handled).toBe(true);
      expect(manager.pendingCount).toBe(0);
      await expect(promise).resolves.toEqual({ ok: true });
    });

    it('falls back to matching by message.id when correlationId is absent', async () => {
      const manager = new WebSocketCorrelationManager({
        generateId: () => 'req-by-id',
      });

      const promise = manager.request<string>('echo', 'hello', () => {});
      const handled = manager.handleResponse({
        id: 'req-by-id',
        type: 'echo.reply',
        data: 'world',
      });

      expect(handled).toBe(true);
      await expect(promise).resolves.toBe('world');
    });

    it('returns false for unmatched responses', () => {
      const manager = new WebSocketCorrelationManager({ generateId: () => 'req-1' });
      expect(manager.handleResponse({ type: 'broadcast', data: 42 })).toBe(false);
      expect(manager.handleResponse({ type: 'other', data: 42, correlationId: 'unknown-id' })).toBe(
        false,
      );
    });

    it('rejects with timeout error and removes pending entry', async () => {
      const manager = new WebSocketCorrelationManager({ generateId: () => 'req-timeout' });
      const promise = manager.request('slow', {}, () => {}, { timeout: 100 });

      expect(manager.pendingCount).toBe(1);
      vi.advanceTimersByTime(100);
      expect(manager.pendingCount).toBe(0);

      await expect(promise).rejects.toThrow('WebSocket request timeout after 100ms');
    });

    it('cleans up timer and pending entry when sendMessage throws', async () => {
      const manager = new WebSocketCorrelationManager({ generateId: () => 'req-fail' });

      const errPromise = manager.request('fail', {}, () => {
        throw new Error('socket closed');
      });
      expect(manager.pendingCount).toBe(0);
      await expect(errPromise).rejects.toThrow('socket closed');

      const nonErrPromise = manager.request('fail-str', {}, () => {
        throw 'boom';
      });
      expect(manager.pendingCount).toBe(0);
      await expect(nonErrPromise).rejects.toThrow('WebSocket send failed');
    });

    it('rejects all pending requests on rejectAllPending', async () => {
      let seq = 0;
      const manager = new WebSocketCorrelationManager({ generateId: () => `req-${++seq}` });

      const p1 = manager.request('a', 1, () => {});
      const p2 = manager.request('b', 2, () => {});
      expect(manager.pendingCount).toBe(2);

      manager.rejectAllPending(new Error('WebSocket closed'));
      expect(manager.pendingCount).toBe(0);

      await expect(p1).rejects.toThrow('WebSocket closed');
      await expect(p2).rejects.toThrow('WebSocket closed');
    });
  });

  describe('computeBackoffDelay', () => {
    it('caps delay at maxDelay', () => {
      const value = computeBackoffDelay(20, 1000, 5000);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(5000);
    });

    it('grows exponentially with full jitter below maxDelay', () => {
      const samples = Array.from({ length: 100 }, () => computeBackoffDelay(4, 100, 10_000));
      expect(Math.max(...samples)).toBeLessThan(800);
      expect(Math.min(...samples)).toBeGreaterThanOrEqual(0);
    });
  });

  describe('WebSocketReconnectController', () => {
    it('does nothing when reconnectInterval or maxReconnectAttempts is 0 or omitted', () => {
      const onAttempt = vi.fn();
      const onReconnect = vi.fn();
      const controller = new WebSocketReconnectController({
        reconnectInterval: 0,
        maxReconnectAttempts: 3,
        onAttempt,
        onReconnect,
      });

      expect(controller.schedule()).toBe(false);
      expect(onAttempt).not.toHaveBeenCalled();
      expect(onReconnect).not.toHaveBeenCalled();
    });

    it('schedules reconnect attempts, stops at max attempts, and resets on open', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const onAttempt = vi.fn();
      const onReconnect = vi.fn();
      const onMaxAttemptsReached = vi.fn();

      const controller = new WebSocketReconnectController({
        reconnectInterval: 100,
        maxReconnectAttempts: 2,
        maxReconnectDelay: 1000,
        onAttempt,
        onReconnect,
        onMaxAttemptsReached,
      });

      // Attempt 1: base = 100, jitter = 50
      expect(controller.schedule()).toBe(true);
      expect(controller.attempts).toBe(1);
      expect(onAttempt).toHaveBeenLastCalledWith(1, 50);

      vi.advanceTimersByTime(50);
      expect(onReconnect).toHaveBeenCalledTimes(1);

      // Attempt 2: base = 200, jitter = 100
      expect(controller.schedule()).toBe(true);
      expect(controller.attempts).toBe(2);
      expect(onAttempt).toHaveBeenLastCalledWith(2, 100);

      vi.advanceTimersByTime(100);
      expect(onReconnect).toHaveBeenCalledTimes(2);

      // Attempt 3: capped at maxReconnectAttempts
      expect(controller.schedule()).toBe(false);
      expect(onMaxAttemptsReached).toHaveBeenCalledWith('Max reconnect attempts (2) reached');

      // Reset clears attempts so reconnects can happen again
      controller.reset();
      expect(controller.attempts).toBe(0);
      expect(controller.schedule()).toBe(true);
      expect(controller.attempts).toBe(1);
      controller.dispose();
    });

    it('cancels pending timer on cancel and prevents future scheduling on dispose', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const onReconnect = vi.fn();

      const controller = new WebSocketReconnectController({
        reconnectInterval: 100,
        maxReconnectAttempts: 3,
        onAttempt: () => {},
        onReconnect,
      });

      expect(controller.schedule()).toBe(true);
      controller.cancel();
      vi.advanceTimersByTime(500);
      expect(onReconnect).not.toHaveBeenCalled();

      expect(controller.schedule()).toBe(true);
      controller.dispose();
      vi.advanceTimersByTime(500);
      expect(onReconnect).not.toHaveBeenCalled();
      expect(controller.schedule()).toBe(false);
    });
  });

  describe('WebSocketHeartbeatScheduler', () => {
    it('does not start when interval or message is missing', () => {
      const onSend = vi.fn();
      const noInterval = new WebSocketHeartbeatScheduler({ message: 'ping', onSend });
      noInterval.start();
      expect(noInterval.isRunning).toBe(false);

      const noMessage = new WebSocketHeartbeatScheduler({ interval: 100, onSend });
      noMessage.start();
      expect(noMessage.isRunning).toBe(false);

      vi.advanceTimersByTime(500);
      expect(onSend).not.toHaveBeenCalled();
    });

    it('invokes onSend on each interval tick and clears timer on stop and dispose', () => {
      const onSend = vi.fn();
      const scheduler = new WebSocketHeartbeatScheduler({
        interval: 200,
        message: { ping: true },
        onSend,
      });

      scheduler.start();
      expect(scheduler.isRunning).toBe(true);

      vi.advanceTimersByTime(400);
      expect(onSend).toHaveBeenCalledTimes(2);
      expect(onSend).toHaveBeenCalledWith({ ping: true });

      scheduler.stop();
      expect(scheduler.isRunning).toBe(false);
      vi.advanceTimersByTime(600);
      expect(onSend).toHaveBeenCalledTimes(2);

      // Restarting after stop works until disposed
      scheduler.start();
      vi.advanceTimersByTime(200);
      expect(onSend).toHaveBeenCalledTimes(3);

      scheduler.dispose();
      scheduler.start();
      expect(scheduler.isRunning).toBe(false);
      vi.advanceTimersByTime(600);
      expect(onSend).toHaveBeenCalledTimes(3);
    });

    it('forwards onSend errors to onError without crashing the interval', () => {
      const onError = vi.fn();
      const scheduler = new WebSocketHeartbeatScheduler({
        interval: 100,
        message: 'ping',
        onSend: () => {
          throw new Error('send failed');
        },
        onError,
      });

      scheduler.start();
      vi.advanceTimersByTime(200);
      expect(onError).toHaveBeenCalledTimes(2);
      scheduler.dispose();
    });
  });

  describe('WebSocketSendBuffer', () => {
    it('enqueues and flushes payloads in FIFO order and tracks size', () => {
      const sizes: number[] = [];
      const buffer = new WebSocketSendBuffer<WebSocketRawPayload>({
        onSizeChange: (size) => sizes.push(size),
      });

      expect(buffer.size).toBe(0);
      expect(buffer.isEmpty).toBe(true);

      const ab = new ArrayBuffer(4);
      const u8 = new Uint8Array([1, 2, 3]);
      const blob = new Blob(['bin']);

      expect(buffer.enqueue('first')).toBe(true);
      expect(buffer.enqueue(ab)).toBe(true);
      expect(buffer.enqueue(u8)).toBe(true);
      expect(buffer.enqueue(blob)).toBe(true);
      expect(buffer.size).toBe(4);
      expect(buffer.isEmpty).toBe(false);

      const sent: WebSocketRawPayload[] = [];
      const flushed = buffer.flush((payload) => sent.push(payload));

      expect(flushed).toBe(4);
      expect(sent).toEqual(['first', ab, u8, blob]);
      expect(buffer.size).toBe(0);
      expect(buffer.isEmpty).toBe(true);
      expect(sizes).toEqual([1, 2, 3, 4, 0]);
    });

    it('enforces drop-oldest overflow policy by default', () => {
      const buffer = new WebSocketSendBuffer<string>({ maxSize: 2 });

      expect(buffer.enqueue('a')).toBe(true);
      expect(buffer.enqueue('b')).toBe(true);
      expect(buffer.enqueue('c')).toBe(true);
      expect(buffer.size).toBe(2);

      expect(buffer.drain()).toEqual(['b', 'c']);
      expect(buffer.size).toBe(0);
    });

    it('enforces drop-newest overflow policy', () => {
      const buffer = new WebSocketSendBuffer<string>({
        maxSize: 2,
        overflowPolicy: 'drop-newest',
      });

      expect(buffer.enqueue('a')).toBe(true);
      expect(buffer.enqueue('b')).toBe(true);
      expect(buffer.enqueue('c')).toBe(false);
      expect(buffer.size).toBe(2);

      expect(buffer.drain()).toEqual(['a', 'b']);
    });

    it('enforces throw overflow policy without mutating queue', () => {
      const buffer = new WebSocketSendBuffer<string>({
        maxSize: 2,
        overflowPolicy: 'throw',
      });

      buffer.enqueue('a');
      buffer.enqueue('b');
      expect(() => buffer.enqueue('c')).toThrow(/overflow/i);
      expect(buffer.size).toBe(2);
      expect(buffer.drain()).toEqual(['a', 'b']);
    });

    it('handles maxSize <= 0 safely across policies', () => {
      const dropOldest = new WebSocketSendBuffer<string>({ maxSize: 0 });
      expect(dropOldest.enqueue('a')).toBe(false);
      expect(dropOldest.size).toBe(0);

      const throwBuf = new WebSocketSendBuffer<string>({ maxSize: 0, overflowPolicy: 'throw' });
      expect(() => throwBuf.enqueue('a')).toThrow(/overflow/i);
    });

    it('clears buffered payloads and notifies onSizeChange once', () => {
      const onSizeChange = vi.fn();
      const buffer = new WebSocketSendBuffer<string>({ onSizeChange });

      buffer.clear();
      expect(onSizeChange).not.toHaveBeenCalled();

      buffer.enqueue('x');
      buffer.enqueue('y');
      onSizeChange.mockClear();

      buffer.clear();
      expect(buffer.size).toBe(0);
      expect(buffer.isEmpty).toBe(true);
      expect(onSizeChange).toHaveBeenCalledTimes(1);
      expect(onSizeChange).toHaveBeenCalledWith(0);
    });

    it('retains the failing item and remaining items in order when flush callback throws midway', () => {
      const onSizeChange = vi.fn();
      const buffer = new WebSocketSendBuffer<string>({ onSizeChange });
      buffer.enqueue('a');
      buffer.enqueue('b');
      buffer.enqueue('c');
      onSizeChange.mockClear();

      expect(() =>
        buffer.flush((item) => {
          if (item === 'b') throw new Error('socket closed');
        }),
      ).toThrow('socket closed');

      expect(buffer.size).toBe(2);
      expect(onSizeChange).toHaveBeenCalledTimes(1);
      expect(onSizeChange).toHaveBeenCalledWith(2);
      expect(buffer.drain()).toEqual(['b', 'c']);
    });

    it('keeps all items and skips onSizeChange when flush throws on the first item', () => {
      const onSizeChange = vi.fn();
      const buffer = new WebSocketSendBuffer<string>({ onSizeChange });
      buffer.enqueue('a');
      buffer.enqueue('b');
      onSizeChange.mockClear();

      expect(() =>
        buffer.flush(() => {
          throw new Error('socket closed');
        }),
      ).toThrow('socket closed');

      expect(buffer.size).toBe(2);
      expect(onSizeChange).not.toHaveBeenCalled();
      expect(buffer.drain()).toEqual(['a', 'b']);
    });

    it('handles buffer clear during flush callback safely', () => {
      const buffer = new WebSocketSendBuffer<string>();
      buffer.enqueue('a');
      buffer.enqueue('b');

      const sent: string[] = [];
      const flushed = buffer.flush((item) => {
        sent.push(item);
        buffer.clear();
      });

      expect(flushed).toBe(1);
      expect(sent).toEqual(['a']);
      expect(buffer.size).toBe(0);
    });
  });
});
