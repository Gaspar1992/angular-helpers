import type { DestroyRef } from '@angular/core';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { WebSocketClient, type WebSocketRawPayload } from './web-socket.client';
import type { BrowserApiLogger } from '@angular-helpers/browser-web-apis/common';

const noopLogger: BrowserApiLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

class FakeWebSocket {
  static OPEN = 1;
  static CLOSED = 3;

  static instances: FakeWebSocket[] = [];

  readyState = 0;
  url: string;
  onopen: (() => void) | null = null;
  onclose: ((event: { code: number; reason: string; wasClean: boolean }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  sentMessages: WebSocketRawPayload[] = [];
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: WebSocketRawPayload): void {
    this.sentMessages.push(data);
  }

  close(): void {
    this.closed = true;
    this.readyState = FakeWebSocket.CLOSED;
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  receive(data: unknown): void {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  }

  triggerClose(
    opts: { wasClean: boolean; code?: number; reason?: string } = { wasClean: true },
  ): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({ code: opts.code ?? 1000, reason: opts.reason ?? '', wasClean: opts.wasClean });
  }
}

describe('WebSocketClient', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useFakeTimers();
    (globalThis as unknown as { WebSocket: typeof FakeWebSocket }).WebSocket = FakeWebSocket;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('lifecycle', () => {
    it('starts in connecting state and transitions to open on socket open', () => {
      const client = new WebSocketClient({ url: 'ws://test' }, noopLogger);
      expect(client.status().state).toBe('connecting');
      FakeWebSocket.instances[0].open();
      expect(client.status().state).toBe('open');
      client.close();
    });

    it('close is idempotent', () => {
      const client = new WebSocketClient({ url: 'ws://test' }, noopLogger);
      FakeWebSocket.instances[0].open();
      client.close();
      client.close();
      expect(client.status().state).toBe('closed');
    });

    it('unregisters DestroyRef callback on manual close()', () => {
      const unregister = vi.fn();
      const destroyRef: DestroyRef = {
        destroyed: false,
        onDestroy: vi.fn(() => unregister),
      };

      const client = new WebSocketClient({ url: 'ws://test' }, noopLogger, destroyRef);
      expect(destroyRef.onDestroy).toHaveBeenCalledTimes(1);

      client.close();
      client.close();
      expect(unregister).toHaveBeenCalledTimes(1);
    });
  });

  describe('reconnect with backoff (regression for past dead-loop bug)', () => {
    it('schedules reconnect on unclean close and actually opens a new socket', () => {
      const client = new WebSocketClient(
        {
          url: 'ws://test',
          reconnectInterval: 1000,
          maxReconnectAttempts: 3,
        },
        noopLogger,
      );
      FakeWebSocket.instances[0].open();
      FakeWebSocket.instances[0].triggerClose({ wasClean: false });

      expect(client.status().state).toBe('reconnecting');
      expect(client.status().reconnectAttempts).toBe(1);

      // Advance enough to trigger any backoff up to the cap
      vi.advanceTimersByTime(60_000);

      // A new socket must have been created (regression: old code never reconnected)
      expect(FakeWebSocket.instances.length).toBe(2);
      client.close();
    });

    it('stops after max reconnect attempts', () => {
      const client = new WebSocketClient(
        {
          url: 'ws://test',
          reconnectInterval: 100,
          maxReconnectAttempts: 2,
          maxReconnectDelay: 100,
        },
        noopLogger,
      );

      // Initial cycle: open succeeds, then closes uncleanly → schedules attempt 1.
      FakeWebSocket.instances[0].open();
      FakeWebSocket.instances[0].triggerClose({ wasClean: false });
      expect(client.status().reconnectAttempts).toBe(1);

      // Reconnect attempts that fail at construction time (FakeWebSocket throws).
      // Simulate by tripping immediately on close without opening successfully.
      vi.advanceTimersByTime(200); // attempt 1 fires → new socket
      FakeWebSocket.instances[1].triggerClose({ wasClean: false }); // attempt 2 scheduled
      expect(client.status().reconnectAttempts).toBe(2);

      vi.advanceTimersByTime(200); // attempt 2 fires → new socket
      FakeWebSocket.instances[2].triggerClose({ wasClean: false }); // would be attempt 3, capped

      // Capped at max (2), no further socket created.
      expect(client.status().reconnectAttempts).toBe(2);
      expect(client.status().state).toBe('closed');
      expect(client.status().error).toMatch(/Max reconnect attempts/);
      expect(FakeWebSocket.instances.length).toBe(3);
      client.close();
    });
  });

  describe('computeBackoffDelay', () => {
    it('caps at maxDelay', () => {
      const v = WebSocketClient.computeBackoffDelay(20, 1000, 5000);
      expect(v).toBeLessThanOrEqual(5000);
      expect(v).toBeGreaterThanOrEqual(0);
    });

    it('grows exponentially below the cap', () => {
      // attempt=1 → max base=interval=100 → delay in [0,100)
      // attempt=4 → max base=800 → delay in [0,800)
      const samples = Array.from({ length: 100 }, () =>
        WebSocketClient.computeBackoffDelay(4, 100, 10_000),
      );
      const max = Math.max(...samples);
      expect(max).toBeLessThan(800);
    });
  });

  describe('request/response correlation', () => {
    it('resolves when matching correlationId arrives', async () => {
      const client = new WebSocketClient({ url: 'ws://test' }, noopLogger);
      FakeWebSocket.instances[0].open();

      const promise = client.request<{ ok: boolean }>('compute', { n: 1 });

      // Read what was sent and reply with same correlationId
      const sentRaw = FakeWebSocket.instances[0].sentMessages[0] as string;
      const sent = JSON.parse(sentRaw);
      FakeWebSocket.instances[0].receive({
        type: 'compute.reply',
        data: { ok: true },
        correlationId: sent.correlationId,
      });

      await expect(promise).resolves.toEqual({ ok: true });
      client.close();
    });

    it('rejects with timeout error and clears pending entry', async () => {
      const client = new WebSocketClient({ url: 'ws://test' }, noopLogger);
      FakeWebSocket.instances[0].open();

      const promise = client.request('slow', {}, { timeout: 50 });
      vi.advanceTimersByTime(60);
      await expect(promise).rejects.toThrow(/timeout/);
      client.close();
    });
  });

  describe('send buffer and binary payloads', () => {
    it('queues send and sendRaw during connecting and flushes in FIFO order on open', () => {
      const client = new WebSocketClient({ url: 'ws://test' }, noopLogger);
      expect(client.status().state).toBe('connecting');
      expect(client.bufferedCount()).toBe(0);

      client.send({ type: 'auth', data: { token: 'abc' } });
      client.sendRaw('raw-hello');
      client.send({ type: 'sub', data: { channel: 'news' } });

      expect(client.bufferedCount()).toBe(3);
      expect(FakeWebSocket.instances[0].sentMessages).toHaveLength(0);

      FakeWebSocket.instances[0].open();

      expect(client.bufferedCount()).toBe(0);
      expect(FakeWebSocket.instances[0].sentMessages).toHaveLength(3);
      expect(JSON.parse(FakeWebSocket.instances[0].sentMessages[0] as string).type).toBe('auth');
      expect(FakeWebSocket.instances[0].sentMessages[1]).toBe('raw-hello');
      expect(JSON.parse(FakeWebSocket.instances[0].sentMessages[2] as string).type).toBe('sub');
      client.close();
    });

    it('queues messages during reconnecting and flushes when the new socket opens', () => {
      const client = new WebSocketClient(
        {
          url: 'ws://test',
          reconnectInterval: 100,
          maxReconnectAttempts: 3,
          maxReconnectDelay: 100,
        },
        noopLogger,
      );

      FakeWebSocket.instances[0].open();
      FakeWebSocket.instances[0].triggerClose({ wasClean: false });
      expect(client.status().state).toBe('reconnecting');

      client.send({ type: 'chat', data: { text: 'offline-1' } });
      client.send({ type: 'chat', data: { text: 'offline-2' } });
      expect(client.bufferedCount()).toBe(2);

      vi.advanceTimersByTime(200);
      expect(FakeWebSocket.instances).toHaveLength(2);
      FakeWebSocket.instances[1].open();

      expect(client.bufferedCount()).toBe(0);
      expect(FakeWebSocket.instances[1].sentMessages).toHaveLength(2);
      expect(JSON.parse(FakeWebSocket.instances[1].sentMessages[0] as string).data).toEqual({
        text: 'offline-1',
      });
      expect(JSON.parse(FakeWebSocket.instances[1].sentMessages[1] as string).data).toEqual({
        text: 'offline-2',
      });
      client.close();
    });

    it('supports string, ArrayBuffer, Uint8Array, and Blob payloads in both buffered and immediate sendRaw', () => {
      const client = new WebSocketClient({ url: 'ws://test' }, noopLogger);
      const ab = new ArrayBuffer(8);
      const u8 = new Uint8Array([10, 20, 30]);
      const blob = new Blob(['binary-data']);

      // Buffered path while connecting
      client.sendRaw('buffered-str');
      client.sendRaw(ab);
      client.sendRaw(u8);
      client.sendRaw(blob);
      expect(client.bufferedCount()).toBe(4);

      FakeWebSocket.instances[0].open();
      expect(client.bufferedCount()).toBe(0);
      expect(FakeWebSocket.instances[0].sentMessages).toEqual(['buffered-str', ab, u8, blob]);

      // Immediate path while open
      const ab2 = new ArrayBuffer(4);
      const u82 = new Uint8Array([1, 2]);
      const blob2 = new Blob(['live']);
      client.sendRaw('live-str');
      client.sendRaw(ab2);
      client.sendRaw(u82);
      client.sendRaw(blob2);

      expect(client.bufferedCount()).toBe(0);
      expect(FakeWebSocket.instances[0].sentMessages).toEqual([
        'buffered-str',
        ab,
        u8,
        blob,
        'live-str',
        ab2,
        u82,
        blob2,
      ]);
      client.close();
    });

    it('enforces maxBufferSize and bufferOverflowPolicy (drop-oldest, drop-newest, throw)', () => {
      // drop-oldest (default)
      const dropOldest = new WebSocketClient({ url: 'ws://test', maxBufferSize: 2 }, noopLogger);
      dropOldest.sendRaw('1');
      dropOldest.sendRaw('2');
      dropOldest.sendRaw('3');
      expect(dropOldest.bufferedCount()).toBe(2);
      FakeWebSocket.instances[0].open();
      expect(FakeWebSocket.instances[0].sentMessages).toEqual(['2', '3']);
      dropOldest.close();

      // drop-newest
      const dropNewest = new WebSocketClient(
        { url: 'ws://test', maxBufferSize: 2, bufferOverflowPolicy: 'drop-newest' },
        noopLogger,
      );
      dropNewest.sendRaw('1');
      dropNewest.sendRaw('2');
      dropNewest.sendRaw('3');
      expect(dropNewest.bufferedCount()).toBe(2);
      FakeWebSocket.instances[1].open();
      expect(FakeWebSocket.instances[1].sentMessages).toEqual(['1', '2']);
      dropNewest.close();

      // throw
      const throwClient = new WebSocketClient(
        { url: 'ws://test', maxBufferSize: 1, bufferOverflowPolicy: 'throw' },
        noopLogger,
      );
      throwClient.sendRaw('1');
      expect(() => throwClient.sendRaw('2')).toThrow(/overflow/i);
      expect(throwClient.bufferedCount()).toBe(1);
      throwClient.close();
    });

    it('throws immediately when useBuffer is false and socket is not open', () => {
      const client = new WebSocketClient({ url: 'ws://test', useBuffer: false }, noopLogger);
      expect(() => client.send({ type: 'ping', data: {} })).toThrow('WebSocket is not connected');
      expect(() => client.sendRaw('hello')).toThrow('WebSocket is not connected');
      expect(client.bufferedCount()).toBe(0);
      client.close();
    });

    it('clears buffer on close(), resets bufferedCount() to 0, and rejects subsequent sends', () => {
      const client = new WebSocketClient({ url: 'ws://test' }, noopLogger);
      client.send({ type: 'queued', data: 1 });
      client.sendRaw('queued-raw');
      expect(client.bufferedCount()).toBe(2);

      client.close();
      expect(client.bufferedCount()).toBe(0);
      expect(() => client.send({ type: 'after-close', data: 2 })).toThrow('WebSocket is closed');
      expect(() => client.sendRaw('after-close')).toThrow('WebSocket is closed');
    });

    it('never buffers heartbeats when the socket is closed or reconnecting', () => {
      const client = new WebSocketClient(
        {
          url: 'ws://test',
          heartbeatInterval: 100,
          heartbeatMessage: 'ping',
          reconnectInterval: 500,
          maxReconnectAttempts: 2,
          maxReconnectDelay: 500,
        },
        noopLogger,
      );

      // While connecting, no heartbeats queued
      vi.advanceTimersByTime(300);
      expect(client.bufferedCount()).toBe(0);

      // Open -> heartbeat ticks while open
      FakeWebSocket.instances[0].open();
      vi.advanceTimersByTime(100);
      expect(FakeWebSocket.instances[0].sentMessages).toHaveLength(1);

      // Unclean close -> heartbeat stops and never enters buffer
      FakeWebSocket.instances[0].triggerClose({ wasClean: false });
      vi.advanceTimersByTime(300);
      expect(client.bufferedCount()).toBe(0);

      client.close();
    });

    it('retains failing and remaining payloads on mid-flush socket drop, skips heartbeat, and retries on reconnect', () => {
      const logger: BrowserApiLogger = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      };
      const client = new WebSocketClient(
        {
          url: 'ws://test',
          heartbeatInterval: 100,
          heartbeatMessage: 'ping',
          reconnectInterval: 100,
          maxReconnectAttempts: 2,
          maxReconnectDelay: 100,
        },
        logger,
      );

      client.sendRaw('a');
      client.sendRaw('b');
      client.sendRaw('c');
      expect(client.bufferedCount()).toBe(3);

      const firstSocket = FakeWebSocket.instances[0];
      const originalSend = firstSocket.send.bind(firstSocket);
      firstSocket.send = (data: WebSocketRawPayload) => {
        if (data === 'b') {
          firstSocket.readyState = FakeWebSocket.CLOSED;
          throw new Error('socket dropped mid-flush');
        }
        originalSend(data);
      };

      expect(() => firstSocket.open()).not.toThrow();
      expect(firstSocket.sentMessages).toEqual(['a']);
      expect(client.bufferedCount()).toBe(2);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledTimes(1);

      // Heartbeat must not have started because socket left OPEN during flush
      vi.advanceTimersByTime(300);
      expect(firstSocket.sentMessages).toEqual(['a']);

      // Unclean close triggers reconnect and retries 'b' and 'c' on the new socket
      firstSocket.triggerClose({ wasClean: false });
      vi.advanceTimersByTime(200);
      expect(FakeWebSocket.instances).toHaveLength(2);

      const secondSocket = FakeWebSocket.instances[1];
      secondSocket.open();
      expect(client.bufferedCount()).toBe(0);
      expect(secondSocket.sentMessages).toEqual(['b', 'c']);

      // Heartbeat now starts on the open reconnected socket
      vi.advanceTimersByTime(100);
      expect(secondSocket.sentMessages).toHaveLength(3);
      expect(JSON.parse(secondSocket.sentMessages[2] as string).type).toBe('heartbeat');

      client.close();
    });

    it('catches flush errors and still starts heartbeat when socket stays open', () => {
      const logger: BrowserApiLogger = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      };
      const client = new WebSocketClient(
        {
          url: 'ws://test',
          heartbeatInterval: 100,
          heartbeatMessage: 'ping',
        },
        logger,
      );

      client.sendRaw('a');
      client.sendRaw('bad');

      const socket = FakeWebSocket.instances[0];
      const originalSend = socket.send.bind(socket);
      socket.send = (data: WebSocketRawPayload) => {
        if (data === 'bad') {
          throw new Error('transient send failure');
        }
        originalSend(data);
      };

      expect(() => socket.open()).not.toThrow();
      expect(socket.sentMessages).toEqual(['a']);
      expect(client.bufferedCount()).toBe(1);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledTimes(1);

      // Heartbeat still started because socket remained OPEN
      vi.advanceTimersByTime(100);
      expect(socket.sentMessages).toHaveLength(2);
      expect(JSON.parse(socket.sentMessages[1] as string).type).toBe('heartbeat');

      client.close();
    });
  });
});
