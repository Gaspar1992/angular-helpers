import { Injector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { injectBroadcastChannel } from './inject-broadcast-channel';

class MockBroadcastChannel {
  static instances: MockBroadcastChannel[] = [];
  readonly name: string;
  closed = false;
  readonly posted: unknown[] = [];
  private listeners = new Map<string, Set<EventListener>>();

  constructor(name: string) {
    this.name = name;
    MockBroadcastChannel.instances.push(this);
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

  postMessage(data: unknown): void {
    this.posted.push(data);
  }

  close(): void {
    this.closed = true;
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

describe('injectBroadcastChannel', () => {
  afterEach(() => {
    MockBroadcastChannel.instances = [];
    vi.unstubAllGlobals();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectBroadcastChannel('sync')).toThrow(/injectBroadcastChannel/);
  });

  it('should receive and post messages in browser and clean up on DestroyRef', () => {
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectBroadcastChannel<{ type: string }>('app-sync'),
    );

    expect(ref.isSupported()).toBe(true);
    expect(ref.isOpen()).toBe(true);
    expect(ref.message()).toBeNull();
    expect(ref.error()).toBeNull();

    const channel = MockBroadcastChannel.instances[0];
    expect(channel.name).toBe('app-sync');

    ref.post({ type: 'ping' });
    expect(channel.posted).toEqual([{ type: 'ping' }]);

    channel.emit('message', { data: { type: 'pong' } } as MessageEvent);
    expect(ref.message()).toEqual({ type: 'pong' });
    expect(ref.error()).toBeNull();

    channel.emit('messageerror', new Event('messageerror'));
    expect(ref.error()?.message).toContain('app-sync');

    TestBed.resetTestingModule();
    expect(channel.closed).toBe(true);
    expect(channel.listenerCount('message')).toBe(0);
    expect(channel.listenerCount('messageerror')).toBe(0);
    expect(ref.isOpen()).toBe(false);
  });

  it('should set error when posting to a closed channel', () => {
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() => injectBroadcastChannel<string>('closed-test'));
    ref.close();
    expect(ref.isOpen()).toBe(false);

    ref.post('hello');
    expect(ref.error()?.message).toContain('closed');
  });

  it('should degrade safely during SSR', () => {
    const spy = vi.fn();
    vi.stubGlobal('BroadcastChannel', spy);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const ref = TestBed.runInInjectionContext(() => injectBroadcastChannel('ssr-channel'));

    expect(ref.isSupported()).toBe(false);
    expect(ref.isOpen()).toBe(false);
    expect(ref.message()).toBeNull();
    expect(ref.error()).toBeNull();
    expect(spy).not.toHaveBeenCalled();

    ref.post('noop');
    expect(ref.error()?.message).toContain('not supported');

    expect(() => ref.close()).not.toThrow();
  });

  it('should accept an explicit Injector outside an injection context', () => {
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(Injector);
    const ref = injectBroadcastChannel('explicit', { injector });
    expect(ref.isOpen()).toBe(true);
  });
});
