import { Injector, PLATFORM_ID } from '@angular/core';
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
});
