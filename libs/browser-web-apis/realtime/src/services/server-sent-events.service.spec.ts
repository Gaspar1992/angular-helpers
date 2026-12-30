import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { ServerSentEventsService } from './server-sent-events.service';
import { BrowserCapabilityService } from '@angular-helpers/browser-web-apis/common';

describe('ServerSentEventsService', () => {
  let service: ServerSentEventsService;
  let mockEventSources: Map<string, any>;

  beforeEach(() => {
    mockEventSources = new Map();

    class MockEventSource {
      url: string;
      readyState = 0; // CONNECTING
      listeners: Record<string, Set<EventListener>> = {};
      closed = false;

      constructor(
        url: string,
        public config?: any,
      ) {
        this.url = url;
        this.listeners = { message: new Set(), error: new Set() };
        mockEventSources.set(url, this);
        setTimeout(() => {
          this.readyState = 1; // OPEN
        }, 0);
      }

      addEventListener(event: string, cb: EventListener) {
        if (!this.listeners[event]) this.listeners[event] = new Set();
        this.listeners[event].add(cb);
      }

      removeEventListener(event: string, cb: EventListener) {
        this.listeners[event]?.delete(cb);
      }

      close() {
        this.closed = true;
        this.readyState = 2; // CLOSED
      }

      simulateMessage(data: any, type = 'message', lastEventId = '1', origin = 'http://localhost') {
        const ev = {
          data: typeof data === 'string' ? data : JSON.stringify(data),
          type,
          lastEventId,
          origin,
        } as MessageEvent;
        this.listeners[type]?.forEach((cb) => cb(ev));
      }

      simulateError() {
        const ev = new Event('error');
        this.listeners['error']?.forEach((cb) => cb(ev));
      }
    }

    (MockEventSource as any).CONNECTING = 0;
    (MockEventSource as any).OPEN = 1;
    (MockEventSource as any).CLOSED = 2;

    vi.stubGlobal('EventSource', MockEventSource);

    TestBed.configureTestingModule({
      providers: [ServerSentEventsService, BrowserCapabilityService],
    });
    service = TestBed.inject(ServerSentEventsService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should be created and verify support', () => {
    expect(service).toBeTruthy();
    expect(service.isSupported()).toBe(true);
  });

  it('should connect to SSE url and parse JSON messages', async () => {
    const sse$ = service.connect<{ text: string }>('https://api.example.com/events');
    const messages: any[] = [];
    const sub = sse$.subscribe((msg) => messages.push(msg));

    expect(service.getActiveConnections()).toContain('https://api.example.com/events');

    const es = mockEventSources.get('https://api.example.com/events');
    es.simulateMessage({ text: 'Hello SSE' });

    expect(messages.length).toBe(1);
    expect(messages[0].data).toEqual({ text: 'Hello SSE' });
    expect(messages[0].type).toBe('message');
    expect(messages[0].lastEventId).toBe('1');
    sub.unsubscribe();
  });

  it('should handle plain string messages that are not valid JSON', () => {
    const sse$ = service.connect<string>('https://api.example.com/raw');
    const messages: any[] = [];
    const sub = sse$.subscribe((msg) => messages.push(msg));

    const es = mockEventSources.get('https://api.example.com/raw');
    es.simulateMessage('raw-unparsed-data');

    expect(messages[0].data).toBe('raw-unparsed-data');
    sub.unsubscribe();
  });

  it('should listen to custom eventTypes if configured', () => {
    const sse$ = service.connect('https://api.example.com/custom', {
      eventTypes: ['update', 'delete'],
    });
    const messages: any[] = [];
    const sub = sse$.subscribe((msg) => messages.push(msg));

    const es = mockEventSources.get('https://api.example.com/custom');
    es.simulateMessage({ id: 10 }, 'update');

    expect(messages[0].type).toBe('update');
    sub.unsubscribe();
  });

  it('should disconnect specific and all connections', () => {
    const sub1 = service.connect('https://api.example.com/1').subscribe();
    const sub2 = service.connect('https://api.example.com/2').subscribe();
    expect(service.getActiveConnections().length).toBe(2);

    service.disconnect('https://api.example.com/1');
    expect(service.getActiveConnections()).toEqual(['https://api.example.com/2']);

    service.disconnectAll();
    expect(service.getActiveConnections().length).toBe(0);
    sub1.unsubscribe();
    sub2.unsubscribe();
  });

  it('should return connection state', () => {
    expect(service.getState('https://api.example.com/nonexistent')).toBe('closed');

    const sub = service.connect('https://api.example.com/stream').subscribe();
    expect(service.getState('https://api.example.com/stream')).toBe('connecting');
    sub.unsubscribe();
  });

  it('should emit error when connection is closed unexpectedly on error event', () => {
    const sse$ = service.connect('https://api.example.com/error-stream');
    let emittedErr: any;
    const sub = sse$.subscribe({ error: (err) => (emittedErr = err) });

    const es = mockEventSources.get('https://api.example.com/error-stream');
    es.readyState = 2; // CLOSED
    es.simulateError();

    expect(emittedErr?.message).toBe('SSE connection closed unexpectedly');
    sub.unsubscribe();
  });

  it('should throw when on server platform', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ServerSentEventsService,
        BrowserCapabilityService,
        { provide: PLATFORM_ID, useValue: 'server' },
      ],
    });
    const serverService = TestBed.inject(ServerSentEventsService);
    expect(serverService.isSupported()).toBe(false);
    expect(() => serverService.connect('https://test')).toThrow(/server environment/);
  });

  describe('URL instances, autoReconnect, and custom serializer', () => {
    let createdInstances: any[];

    beforeEach(() => {
      vi.useFakeTimers();
      createdInstances = [];

      class ReconnectMockEventSource {
        static readonly CONNECTING = 0;
        static readonly OPEN = 1;
        static readonly CLOSED = 2;

        readonly url: string;
        readonly withCredentials: boolean;
        readyState = 0;
        closed = false;
        private listeners = new Map<string, Set<EventListener>>();

        constructor(url: string, init?: EventSourceInit) {
          this.url = url;
          this.withCredentials = init?.withCredentials ?? false;
          createdInstances.push(this);
        }

        addEventListener(type: string, listener: EventListener): void {
          if (!this.listeners.has(type)) {
            this.listeners.set(type, new Set());
          }
          this.listeners.get(type)!.add(listener);
        }

        removeEventListener(type: string, listener: EventListener): void {
          this.listeners.get(type)?.delete(listener);
        }

        close(): void {
          this.closed = true;
          this.readyState = 2;
        }

        emit(type: string, event: Event): void {
          for (const listener of this.listeners.get(type) ?? []) {
            listener(event);
          }
        }

        listenerCount(type: string): number {
          return this.listeners.get(type)?.size ?? 0;
        }
      }

      vi.stubGlobal('EventSource', ReconnectMockEventSource);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('should accept URL instances for connect, getState, and disconnect', () => {
      const targetUrl = new URL('https://api.example.com/events?room=42');
      const sub = service.connect(targetUrl).subscribe();

      expect(createdInstances).toHaveLength(1);
      expect(createdInstances[0].url).toBe('https://api.example.com/events?room=42');
      expect(service.getState(targetUrl)).toBe('connecting');
      expect(service.getActiveConnections()).toContain('https://api.example.com/events?room=42');

      service.disconnect(targetUrl);
      expect(service.getState(targetUrl)).toBe('closed');
      expect(createdInstances[0].closed).toBe(true);
      sub.unsubscribe();
    });

    it('should schedule reconnects on EventSource.CLOSED, reset on open, and error only after retries exhaust', () => {
      const onFailed = vi.fn();
      const errors: Error[] = [];
      const messages: unknown[] = [];

      const sub = service
        .connect('https://api.example.com/retry', {
          autoReconnect: { retries: 2, delay: 500, onFailed },
        })
        .subscribe({
          next: (msg) => messages.push(msg.data),
          error: (err) => errors.push(err),
        });

      expect(createdInstances).toHaveLength(1);

      // 1st fatal close -> schedules retry 1
      createdInstances[0].readyState = 2;
      createdInstances[0].emit('error', new Event('error'));
      expect(errors).toHaveLength(0);
      expect(onFailed).not.toHaveBeenCalled();
      expect(createdInstances[0].listenerCount('error')).toBe(0);

      vi.advanceTimersByTime(499);
      expect(createdInstances).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(createdInstances).toHaveLength(2);

      // 2nd connection opens -> resets retry counter
      createdInstances[1].readyState = 1;
      createdInstances[1].emit('open', new Event('open'));
      createdInstances[1].emit('message', {
        type: 'message',
        data: JSON.stringify({ ok: true }),
        lastEventId: '10',
        origin: 'https://api.example.com',
      } as MessageEvent);
      expect(messages).toEqual([{ ok: true }]);

      // Now fail 3 times in a row (2 retries allowed + 1 exhaustion)
      createdInstances[1].readyState = 2;
      createdInstances[1].emit('error', new Event('error'));
      vi.advanceTimersByTime(500);
      expect(createdInstances).toHaveLength(3);

      createdInstances[2].readyState = 2;
      createdInstances[2].emit('error', new Event('error'));
      vi.advanceTimersByTime(500);
      expect(createdInstances).toHaveLength(4);
      expect(errors).toHaveLength(0);
      expect(onFailed).not.toHaveBeenCalled();

      // Exhaustion
      createdInstances[3].readyState = 2;
      createdInstances[3].emit('error', new Event('error'));
      expect(onFailed).toHaveBeenCalledTimes(1);
      expect(errors).toHaveLength(1);
      expect(errors[0].message).toBe('SSE connection closed unexpectedly');

      vi.advanceTimersByTime(2000);
      expect(createdInstances).toHaveLength(4);
      sub.unsubscribe();
    });

    it('should support predicate retries function in autoReconnect', () => {
      let allowRetry = true;
      const onFailed = vi.fn();
      const errors: Error[] = [];

      const sub = service
        .connect('https://api.example.com/predicate', {
          autoReconnect: { retries: () => allowRetry, delay: 200, onFailed },
        })
        .subscribe({ error: (err) => errors.push(err) });

      createdInstances[0].readyState = 2;
      createdInstances[0].emit('error', new Event('error'));
      vi.advanceTimersByTime(200);
      expect(createdInstances).toHaveLength(2);
      expect(errors).toHaveLength(0);

      allowRetry = false;
      createdInstances[1].readyState = 2;
      createdInstances[1].emit('error', new Event('error'));
      expect(onFailed).toHaveBeenCalledTimes(1);
      expect(errors).toHaveLength(1);
      sub.unsubscribe();
    });

    it('should cancel pending reconnect timers on unsubscribe and disconnect', () => {
      const sub1 = service
        .connect('https://api.example.com/unsub', {
          autoReconnect: { retries: 3, delay: 500 },
        })
        .subscribe();

      createdInstances[0].readyState = 2;
      createdInstances[0].emit('error', new Event('error'));
      sub1.unsubscribe();

      vi.advanceTimersByTime(2000);
      expect(createdInstances).toHaveLength(1);

      const sub2 = service
        .connect('https://api.example.com/disc', {
          autoReconnect: { retries: 3, delay: 500 },
        })
        .subscribe();

      createdInstances[1].readyState = 2;
      createdInstances[1].emit('error', new Event('error'));
      service.disconnect('https://api.example.com/disc');

      vi.advanceTimersByTime(2000);
      expect(createdInstances).toHaveLength(2);
      sub2.unsubscribe();
    });

    it('should use custom serializer when provided', () => {
      const received: number[] = [];
      const sub = service
        .connect<number>('https://api.example.com/custom-serializer', {
          serializer: (raw) => Number.parseInt(raw, 10) * 2,
        })
        .subscribe((msg) => received.push(msg.data));

      createdInstances[0].emit('message', {
        type: 'message',
        data: '21',
        lastEventId: '99',
        origin: 'https://api.example.com',
      } as MessageEvent);

      expect(received).toEqual([42]);
      sub.unsubscribe();
    });
  });
});
