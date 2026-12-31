import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSSEConnection } from './sse-connection';
import { normalizeSSEEventTypes } from './sse-reconnect';

class MockEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: MockEventSource[] = [];
  static throwOnClose = false;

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
    if (MockEventSource.throwOnClose) {
      throw new Error('already closed');
    }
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

describe('normalizeSSEEventTypes', () => {
  it('should deduplicate event types and filter out message', () => {
    expect(normalizeSSEEventTypes(undefined)).toEqual([]);
    expect(normalizeSSEEventTypes([])).toEqual([]);
    expect(normalizeSSEEventTypes(['message', 'update', 'message', 'update', 'ping'])).toEqual([
      'update',
      'ping',
    ]);
  });
});

describe('createSSEConnection', () => {
  afterEach(() => {
    MockEventSource.instances = [];
    MockEventSource.throwOnClose = false;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('should create EventSource, dispatch open/message/custom events, and remove listeners symmetrically on detach', () => {
    vi.stubGlobal('EventSource', MockEventSource);

    const onSourceCreated = vi.fn();
    const onSourceDetached = vi.fn();
    const onOpen = vi.fn();
    const onMessage = vi.fn();
    const onParseError = vi.fn();

    const controller = createSSEConnection({
      withCredentials: true,
      eventTypes: ['message', 'heartbeat', 'heartbeat'],
      onSourceCreated,
      onSourceDetached,
      onOpen,
      onMessage,
      onParseError,
    });

    controller.open('/api/events');

    expect(MockEventSource.instances).toHaveLength(1);
    const source = MockEventSource.instances[0];
    expect(source.url).toBe('/api/events');
    expect(source.withCredentials).toBe(true);
    expect(onSourceCreated).toHaveBeenCalledWith(source);
    expect(source.listenerCount('open')).toBe(1);
    expect(source.listenerCount('message')).toBe(1);
    expect(source.listenerCount('error')).toBe(1);
    expect(source.listenerCount('heartbeat')).toBe(1);

    source.emit('open', new Event('open'));
    expect(onOpen).toHaveBeenCalledTimes(1);

    source.emit('message', {
      type: 'message',
      data: JSON.stringify({ value: 1 }),
      lastEventId: '1',
      origin: 'https://example.com',
    } as MessageEvent);
    expect(onMessage).toHaveBeenLastCalledWith({
      data: { value: 1 },
      type: 'message',
      lastEventId: '1',
      origin: 'https://example.com',
    });

    source.emit('heartbeat', {
      type: 'heartbeat',
      data: 'ok',
      lastEventId: '2',
      origin: 'https://example.com',
    } as MessageEvent);
    expect(onMessage).toHaveBeenLastCalledWith({
      data: 'ok',
      type: 'heartbeat',
      lastEventId: '2',
      origin: 'https://example.com',
    });

    MockEventSource.throwOnClose = true;
    expect(() => controller.detach()).not.toThrow();
    expect(source.closed).toBe(true);
    expect(source.listenerCount('open')).toBe(0);
    expect(source.listenerCount('message')).toBe(0);
    expect(source.listenerCount('error')).toBe(0);
    expect(source.listenerCount('heartbeat')).toBe(0);
    expect(onSourceDetached).toHaveBeenCalledTimes(2);
    expect(onParseError).not.toHaveBeenCalled();
  });

  it('should invoke custom closeSource hook when provided', () => {
    vi.stubGlobal('EventSource', MockEventSource);
    const closeSource = vi.fn((_source: EventSource, closeDefault: () => void) => closeDefault());

    const controller = createSSEConnection({
      closeSource,
      onMessage: vi.fn(),
      onParseError: vi.fn(),
    });

    controller.open('/api/custom-close');
    const source = MockEventSource.instances[0];
    controller.detach();

    expect(closeSource).toHaveBeenCalledTimes(1);
    expect(closeSource.mock.calls[0][0]).toBe(source);
    expect(source.closed).toBe(true);
  });

  it('should route serializer errors to onParseError and constructor errors to onConstructError', () => {
    const onParseError = vi.fn();
    const onConstructError = vi.fn();

    vi.stubGlobal('EventSource', MockEventSource);
    const controller = createSSEConnection({
      serializer: () => {
        throw 'bad payload';
      },
      onMessage: vi.fn(),
      onParseError,
      onConstructError,
    });

    controller.open('/api/parse');
    MockEventSource.instances[0].emit('message', {
      type: 'message',
      data: 'raw',
      lastEventId: '',
      origin: '',
    } as MessageEvent);

    expect(onParseError).toHaveBeenCalledTimes(1);
    expect(onParseError.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(onParseError.mock.calls[0][0].message).toBe('bad payload');

    vi.stubGlobal(
      'EventSource',
      class ThrowingEventSource {
        constructor() {
          throw new Error('construct failed');
        }
      },
    );

    controller.open('/api/fail');
    expect(onConstructError).toHaveBeenCalledTimes(1);
    expect(onConstructError.mock.calls[0][0].message).toBe('construct failed');
  });

  it('should handle transient errors, scheduled reconnects with resolveUrl, and fatal errors', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', MockEventSource);

    let currentUrl: string | null = '/api/v1';
    const onTransientError = vi.fn();
    const onReconnectScheduled = vi.fn();
    const onFatalError = vi.fn();
    const onAttemptChange = vi.fn();

    const controller = createSSEConnection({
      autoReconnect: { retries: 1, delay: 250 },
      resolveUrl: () => currentUrl,
      onAttemptChange,
      onMessage: vi.fn(),
      onParseError: vi.fn(),
      onTransientError,
      onReconnectScheduled,
      onFatalError,
    });

    controller.open('/api/v1');
    const first = MockEventSource.instances[0];

    // Transient error (CONNECTING)
    first.readyState = MockEventSource.CONNECTING;
    first.emit('error', new Event('error'));
    expect(onTransientError).toHaveBeenCalledTimes(1);
    expect(onReconnectScheduled).not.toHaveBeenCalled();

    // Closed error -> schedules retry 1 with updated resolveUrl
    currentUrl = '/api/v2';
    first.readyState = MockEventSource.CLOSED;
    first.emit('error', new Event('error'));
    expect(onReconnectScheduled).toHaveBeenCalledTimes(1);
    expect(onAttemptChange).toHaveBeenLastCalledWith(1);

    vi.advanceTimersByTime(250);
    expect(MockEventSource.instances).toHaveLength(2);
    expect(MockEventSource.instances[1].url).toBe('/api/v2');

    // Second closed error -> retries exhausted -> fatal error
    MockEventSource.instances[1].readyState = MockEventSource.CLOSED;
    MockEventSource.instances[1].emit('error', new Event('error'));
    expect(onFatalError).toHaveBeenCalledTimes(1);
    expect(onFatalError.mock.calls[0][0].message).toBe('SSE connection closed unexpectedly');

    // Reset reconnect allows retrying again, and null resolveUrl aborts reconnect cleanly
    controller.resetReconnect();
    expect(onAttemptChange).toHaveBeenLastCalledWith(0);
    controller.open('/api/v3');
    currentUrl = null;
    MockEventSource.instances[2].readyState = MockEventSource.CLOSED;
    MockEventSource.instances[2].emit('error', new Event('error'));
    vi.advanceTimersByTime(250);
    expect(MockEventSource.instances).toHaveLength(3);
  });

  it('should respect isActive guard and cancelReconnect', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', MockEventSource);

    let active = true;
    const controller = createSSEConnection({
      autoReconnect: { retries: 2, delay: 200 },
      isActive: () => active,
      onMessage: vi.fn(),
      onParseError: vi.fn(),
    });

    controller.open('/api/active');
    expect(MockEventSource.instances).toHaveLength(1);

    MockEventSource.instances[0].readyState = MockEventSource.CLOSED;
    MockEventSource.instances[0].emit('error', new Event('error'));
    controller.cancelReconnect();
    vi.advanceTimersByTime(500);
    expect(MockEventSource.instances).toHaveLength(1);

    active = false;
    controller.open('/api/ignored');
    expect(MockEventSource.instances).toHaveLength(1);
  });
});
