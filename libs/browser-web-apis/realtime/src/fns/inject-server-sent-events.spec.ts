import { Injector, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { injectServerSentEvents } from './inject-server-sent-events';

class MockEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: MockEventSource[] = [];

  readonly url: string;
  readonly withCredentials: boolean;
  readyState = MockEventSource.CONNECTING;
  closed = false;
  private listeners = new Map<string, Set<EventListener>>();

  constructor(url: string, init?: EventSourceInit) {
    this.url = url;
    this.withCredentials = init?.withCredentials ?? false;
    MockEventSource.instances.push(this);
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
    this.readyState = MockEventSource.CLOSED;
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

describe('injectServerSentEvents', () => {
  afterEach(() => {
    MockEventSource.instances = [];
    vi.unstubAllGlobals();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectServerSentEvents('/events')).toThrow(/injectServerSentEvents/);
  });

  it('should connect, parse JSON and raw messages, support custom eventTypes, and clean up on DestroyRef', () => {
    vi.stubGlobal('EventSource', MockEventSource);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectServerSentEvents<{ count: number } | string>('/api/stream', {
        withCredentials: true,
        eventTypes: ['heartbeat'],
      }),
    );

    expect(ref.isSupported()).toBe(true);
    expect(ref.state()).toBe('connecting');
    expect(ref.message()).toBeNull();
    expect(ref.data()).toBeNull();

    const source = MockEventSource.instances[0];
    expect(source.url).toBe('/api/stream');
    expect(source.withCredentials).toBe(true);

    source.readyState = MockEventSource.OPEN;
    source.emit('open', new Event('open'));
    expect(ref.state()).toBe('open');
    expect(ref.error()).toBeNull();

    source.emit('message', {
      type: 'message',
      data: JSON.stringify({ count: 42 }),
      lastEventId: '1',
      origin: 'https://example.com',
    } as MessageEvent);

    expect(ref.data()).toEqual({ count: 42 });
    expect(ref.message()).toEqual({
      data: { count: 42 },
      type: 'message',
      lastEventId: '1',
      origin: 'https://example.com',
    });

    source.emit('heartbeat', {
      type: 'heartbeat',
      data: 'alive',
      lastEventId: '2',
      origin: 'https://example.com',
    } as MessageEvent);

    expect(ref.data()).toBe('alive');
    expect(ref.message()?.type).toBe('heartbeat');

    // Transient error (reconnecting)
    source.readyState = MockEventSource.CONNECTING;
    source.emit('error', new Event('error'));
    expect(ref.state()).toBe('connecting');
    expect(ref.error()?.message).toContain('reconnecting');

    // Fatal close error
    source.readyState = MockEventSource.CLOSED;
    source.emit('error', new Event('error'));
    expect(ref.state()).toBe('closed');
    expect(ref.error()?.message).toContain('closed unexpectedly');

    TestBed.resetTestingModule();
    expect(source.closed).toBe(true);
    expect(source.listenerCount('open')).toBe(0);
    expect(source.listenerCount('message')).toBe(0);
    expect(source.listenerCount('error')).toBe(0);
    expect(source.listenerCount('heartbeat')).toBe(0);
  });

  it('should respect autoConnect: false and allow manual connect()', () => {
    vi.stubGlobal('EventSource', MockEventSource);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectServerSentEvents('/api/manual', { autoConnect: false }),
    );

    expect(MockEventSource.instances).toHaveLength(0);
    expect(ref.state()).toBe('closed');

    ref.connect();
    expect(MockEventSource.instances).toHaveLength(1);
    expect(ref.state()).toBe('connecting');
  });

  it('should degrade safely during SSR', () => {
    const spy = vi.fn();
    vi.stubGlobal('EventSource', spy);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const ref = TestBed.runInInjectionContext(() => injectServerSentEvents('/api/ssr'));

    expect(ref.isSupported()).toBe(false);
    expect(ref.state()).toBe('closed');
    expect(ref.message()).toBeNull();
    expect(ref.data()).toBeNull();
    expect(ref.error()).toBeNull();
    expect(spy).not.toHaveBeenCalled();

    ref.connect();
    expect(ref.error()?.message).toContain('not supported');
    expect(() => ref.close()).not.toThrow();
  });

  it('should accept an explicit Injector outside an injection context', () => {
    vi.stubGlobal('EventSource', MockEventSource);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(Injector);
    const ref = injectServerSentEvents('/api/explicit', { autoConnect: false, injector });
    expect(ref.isSupported()).toBe(true);
  });

  it('should accept a static URL instance and expose event, lastEventId, reconnectAttempts, and eventSource signals', () => {
    vi.stubGlobal('EventSource', MockEventSource);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectServerSentEvents<{ ok: boolean }>(new URL('https://example.com/events?channel=news')),
    );

    const source = MockEventSource.instances[0];
    expect(source.url).toBe('https://example.com/events?channel=news');
    expect(ref.eventSource()).toBe(source as unknown as EventSource);
    expect(ref.event()).toBeNull();
    expect(ref.lastEventId()).toBeNull();
    expect(ref.reconnectAttempts()).toBe(0);

    source.emit('message', {
      type: 'message',
      data: JSON.stringify({ ok: true }),
      lastEventId: 'evt-42',
      origin: 'https://example.com',
    } as MessageEvent);

    expect(ref.event()).toBe('message');
    expect(ref.lastEventId()).toBe('evt-42');
    expect(ref.data()).toEqual({ ok: true });

    ref.close();
    expect(ref.eventSource()).toBeNull();
    expect(ref.state()).toBe('closed');
  });

  it('should reactively switch EventSource when a writable signal URL updates and stay closed on null/undefined/empty', () => {
    vi.stubGlobal('EventSource', MockEventSource);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const urlSig = signal<string | URL | null | undefined>(null);
    const ref = TestBed.runInInjectionContext(() => injectServerSentEvents(urlSig));

    expect(MockEventSource.instances).toHaveLength(0);
    expect(ref.state()).toBe('closed');
    expect(ref.error()).toBeNull();
    expect(ref.eventSource()).toBeNull();

    // Setting a valid URL opens the stream
    urlSig.set('/api/feed?token=1');
    TestBed.tick();
    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0].url).toBe('/api/feed?token=1');
    expect(ref.state()).toBe('connecting');
    expect(ref.eventSource()).toBe(MockEventSource.instances[0] as unknown as EventSource);

    // Updating the URL closes the old EventSource and opens the new one
    urlSig.set(new URL('https://example.com/feed?token=2'));
    TestBed.tick();
    expect(MockEventSource.instances[0].closed).toBe(true);
    expect(MockEventSource.instances[0].listenerCount('message')).toBe(0);
    expect(MockEventSource.instances).toHaveLength(2);
    expect(MockEventSource.instances[1].url).toBe('https://example.com/feed?token=2');
    expect(ref.eventSource()).toBe(MockEventSource.instances[1] as unknown as EventSource);

    // Setting empty string or undefined closes without setting an error
    urlSig.set('   ');
    TestBed.tick();
    expect(MockEventSource.instances[1].closed).toBe(true);
    expect(ref.state()).toBe('closed');
    expect(ref.error()).toBeNull();
    expect(ref.eventSource()).toBeNull();

    urlSig.set(undefined);
    TestBed.tick();
    expect(MockEventSource.instances).toHaveLength(2);
    expect(ref.state()).toBe('closed');
    expect(ref.error()).toBeNull();
  });

  it('should reactively switch EventSource when a getter function URL changes', () => {
    vi.stubGlobal('EventSource', MockEventSource);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const room = signal('lobby');
    const ref = TestBed.runInInjectionContext(() =>
      injectServerSentEvents(() => `/api/rooms/${room()}/events`),
    );

    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0].url).toBe('/api/rooms/lobby/events');

    room.set('general');
    TestBed.tick();
    expect(MockEventSource.instances[0].closed).toBe(true);
    expect(MockEventSource.instances).toHaveLength(2);
    expect(MockEventSource.instances[1].url).toBe('/api/rooms/general/events');
    expect(ref.eventSource()).toBe(MockEventSource.instances[1] as unknown as EventSource);
  });

  it('should not auto-reconnect on reactive URL change after manual close() until connect() is called', () => {
    vi.stubGlobal('EventSource', MockEventSource);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const urlSig = signal('/api/v1');
    const ref = TestBed.runInInjectionContext(() => injectServerSentEvents(urlSig));
    expect(MockEventSource.instances).toHaveLength(1);

    ref.close();
    expect(ref.state()).toBe('closed');

    urlSig.set('/api/v2');
    TestBed.tick();
    expect(MockEventSource.instances).toHaveLength(1);
    expect(ref.state()).toBe('closed');

    ref.connect();
    expect(MockEventSource.instances).toHaveLength(2);
    expect(MockEventSource.instances[1].url).toBe('/api/v2');

    urlSig.set('/api/v3');
    TestBed.tick();
    expect(MockEventSource.instances).toHaveLength(3);
    expect(MockEventSource.instances[2].url).toBe('/api/v3');
  });

  it('should schedule autoReconnect retries, reset reconnectAttempts on open, and invoke onFailed when exhausted', () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('EventSource', MockEventSource);

      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const onFailed = vi.fn();
      const ref = TestBed.runInInjectionContext(() =>
        injectServerSentEvents('/api/retry', {
          autoReconnect: { retries: 2, delay: 300, onFailed },
        }),
      );

      expect(MockEventSource.instances).toHaveLength(1);
      expect(ref.reconnectAttempts()).toBe(0);

      // 1st closed error -> attempt 1 scheduled
      MockEventSource.instances[0].readyState = MockEventSource.CLOSED;
      MockEventSource.instances[0].emit('error', new Event('error'));
      expect(ref.reconnectAttempts()).toBe(1);
      expect(ref.state()).toBe('connecting');
      expect(onFailed).not.toHaveBeenCalled();

      vi.advanceTimersByTime(300);
      expect(MockEventSource.instances).toHaveLength(2);

      // Open resets reconnectAttempts to 0
      MockEventSource.instances[1].readyState = MockEventSource.OPEN;
      MockEventSource.instances[1].emit('open', new Event('open'));
      expect(ref.reconnectAttempts()).toBe(0);
      expect(ref.state()).toBe('open');

      // Exhaust 2 retries
      MockEventSource.instances[1].readyState = MockEventSource.CLOSED;
      MockEventSource.instances[1].emit('error', new Event('error'));
      expect(ref.reconnectAttempts()).toBe(1);
      vi.advanceTimersByTime(300);
      expect(MockEventSource.instances).toHaveLength(3);

      MockEventSource.instances[2].readyState = MockEventSource.CLOSED;
      MockEventSource.instances[2].emit('error', new Event('error'));
      expect(ref.reconnectAttempts()).toBe(2);
      vi.advanceTimersByTime(300);
      expect(MockEventSource.instances).toHaveLength(4);

      // 3rd closed error -> retries exhausted
      MockEventSource.instances[3].readyState = MockEventSource.CLOSED;
      MockEventSource.instances[3].emit('error', new Event('error'));
      expect(onFailed).toHaveBeenCalledTimes(1);
      expect(ref.state()).toBe('closed');
      expect(ref.eventSource()).toBeNull();
      expect(ref.error()?.message).toContain('closed unexpectedly');

      vi.advanceTimersByTime(2000);
      expect(MockEventSource.instances).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should support predicate retries and cancel pending timers on close(), URL change, and DestroyRef', () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('EventSource', MockEventSource);

      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const urlSig = signal('/api/a');
      let shouldRetry = true;
      const onFailed = vi.fn();

      const ref = TestBed.runInInjectionContext(() =>
        injectServerSentEvents(urlSig, {
          autoReconnect: { retries: () => shouldRetry, delay: 400, onFailed },
        }),
      );

      // Schedule retry, then change URL before timer fires -> timer cancelled, attempts reset
      MockEventSource.instances[0].readyState = MockEventSource.CLOSED;
      MockEventSource.instances[0].emit('error', new Event('error'));
      expect(ref.reconnectAttempts()).toBe(1);

      urlSig.set('/api/b');
      TestBed.tick();
      expect(ref.reconnectAttempts()).toBe(0);
      expect(MockEventSource.instances).toHaveLength(2);
      expect(MockEventSource.instances[1].url).toBe('/api/b');

      vi.advanceTimersByTime(1000);
      expect(MockEventSource.instances).toHaveLength(2);

      // Schedule retry, then call close() -> timer cancelled, no further reconnects
      MockEventSource.instances[1].readyState = MockEventSource.CLOSED;
      MockEventSource.instances[1].emit('error', new Event('error'));
      expect(ref.reconnectAttempts()).toBe(1);
      ref.close();

      vi.advanceTimersByTime(1000);
      expect(MockEventSource.instances).toHaveLength(2);

      // Reconnect manually, then destroy injection context while retry is pending
      ref.connect();
      expect(MockEventSource.instances).toHaveLength(3);
      MockEventSource.instances[2].readyState = MockEventSource.CLOSED;
      MockEventSource.instances[2].emit('error', new Event('error'));
      TestBed.resetTestingModule();

      vi.advanceTimersByTime(1000);
      expect(MockEventSource.instances).toHaveLength(3);

      // Verify predicate returning false triggers onFailed
      shouldRetry = false;
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });
      TestBed.runInInjectionContext(() =>
        injectServerSentEvents('/api/c', {
          autoReconnect: { retries: () => shouldRetry, delay: 100, onFailed },
        }),
      );
      MockEventSource.instances[3].readyState = MockEventSource.CLOSED;
      MockEventSource.instances[3].emit('error', new Event('error'));
      expect(onFailed).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should use custom serializer to parse raw MessageEvent payloads', () => {
    vi.stubGlobal('EventSource', MockEventSource);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectServerSentEvents<{ raw: string; type: string }>('/api/custom', {
        serializer: (raw, evt) => ({ raw: raw.toUpperCase(), type: evt.type }),
      }),
    );

    MockEventSource.instances[0].emit('message', {
      type: 'message',
      data: 'hello',
      lastEventId: '7',
      origin: 'https://example.com',
    } as MessageEvent);

    expect(ref.data()).toEqual({ raw: 'HELLO', type: 'message' });
    expect(ref.event()).toBe('message');
    expect(ref.lastEventId()).toBe('7');
  });

  it('should remain SSR-safe with reactive URLs and autoReconnect enabled', () => {
    const spy = vi.fn();
    vi.stubGlobal('EventSource', spy);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const urlSig = signal('/api/ssr-1');
    const ref = TestBed.runInInjectionContext(() =>
      injectServerSentEvents(urlSig, { autoReconnect: true }),
    );

    urlSig.set('/api/ssr-2');
    TestBed.tick();

    expect(ref.isSupported()).toBe(false);
    expect(ref.state()).toBe('closed');
    expect(ref.eventSource()).toBeNull();
    expect(ref.reconnectAttempts()).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });
});
