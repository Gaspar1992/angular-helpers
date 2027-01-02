// @vitest-environment jsdom
import '@angular/compiler';

import {
  Component,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectWorkerSse, injectWorkerWebSocket } from './inject-realtime';

class FakeRealtimeWorker {
  static instances: FakeRealtimeWorker[] = [];
  readonly listeners: Array<(e: MessageEvent) => void> = [];
  readonly postedMessages: Array<Record<string, unknown>> = [];
  readonly terminateSpy = vi.fn();

  constructor(
    public readonly scriptUrl?: string | URL,
    public readonly options?: WorkerOptions,
  ) {
    FakeRealtimeWorker.instances.push(this);
  }

  addEventListener(type: string, listener: EventListener): void {
    if (type === 'message') {
      this.listeners.push(listener as (e: MessageEvent) => void);
    }
  }

  removeEventListener(type: string, listener: EventListener): void {
    if (type === 'message') {
      const idx = this.listeners.indexOf(listener as (e: MessageEvent) => void);
      if (idx !== -1) {
        this.listeners.splice(idx, 1);
      }
    }
  }

  postMessage(message: Record<string, unknown>): void {
    this.postedMessages.push(message);
  }

  terminate(): void {
    this.terminateSpy();
  }

  triggerMessage(data: unknown): void {
    for (const listener of this.listeners) {
      listener({ data } as MessageEvent);
    }
  }
}

class FakeMessagePort {
  readonly listeners: Array<(e: MessageEvent) => void> = [];
  readonly postedMessages: Array<Record<string, unknown>> = [];
  readonly startSpy = vi.fn();

  start(): void {
    this.startSpy();
  }

  addEventListener(type: string, listener: EventListener): void {
    if (type === 'message') {
      this.listeners.push(listener as (e: MessageEvent) => void);
    }
  }

  removeEventListener(type: string, listener: EventListener): void {
    if (type === 'message') {
      const idx = this.listeners.indexOf(listener as (e: MessageEvent) => void);
      if (idx !== -1) {
        this.listeners.splice(idx, 1);
      }
    }
  }

  postMessage(message: Record<string, unknown>): void {
    this.postedMessages.push(message);
  }

  triggerMessage(data: unknown): void {
    for (const listener of this.listeners) {
      listener({ data } as MessageEvent);
    }
  }
}

describe('injectWorkerSse & injectWorkerWebSocket', () => {
  let originalWorker: unknown;

  beforeEach(() => {
    FakeRealtimeWorker.instances = [];
    originalWorker = (globalThis as { Worker?: unknown }).Worker;
    (globalThis as { Worker?: unknown }).Worker = FakeRealtimeWorker;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    if (originalWorker === undefined) {
      delete (globalThis as { Worker?: unknown }).Worker;
    } else {
      (globalThis as { Worker?: unknown }).Worker = originalWorker;
    }
  });

  describe('browser platform', () => {
    it('injectWorkerSse connects from a worker URL and closes + terminates on DestroyRef teardown', () => {
      @Component({ template: '' })
      class TestComp {
        readonly sse = injectWorkerSse(new URL('https://example.test/realtime.worker.js'), {
          url: 'https://api.example.test/events',
          events: ['tick'],
        });
      }

      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const fixture = TestBed.createComponent(TestComp);
      const sse = fixture.componentInstance.sse;

      expect(FakeRealtimeWorker.instances).toHaveLength(1);
      const worker = FakeRealtimeWorker.instances[0];
      expect(worker.options).toEqual({ type: 'module' });
      expect(worker.postedMessages[0]).toMatchObject({
        type: 'connect-sse',
        url: 'https://api.example.test/events',
        events: ['tick'],
      });

      const connId = worker.postedMessages[0]['connectionId'] as string;
      const received: unknown[] = [];
      let completed = false;
      sse.events$.subscribe({
        next: (msg) => received.push(msg.data),
        complete: () => {
          completed = true;
        },
      });

      worker.triggerMessage({
        type: 'sse-status',
        connectionId: connId,
        state: 'open',
        error: null,
      });
      worker.triggerMessage({
        type: 'sse-message',
        connectionId: connId,
        data: '{"value":42}',
      });

      expect(sse.status().state).toBe('open');
      expect(received).toEqual([{ value: 42 }]);

      fixture.destroy();

      expect(sse.status().state).toBe('closed');
      expect(completed).toBe(true);
      expect(worker.postedMessages.some((m) => m['type'] === 'close-sse')).toBe(true);
      expect(worker.terminateSpy).toHaveBeenCalledTimes(1);
    });

    it('injectWorkerSse supports worker factory, existing Worker, and MessagePort without terminating caller-owned workers', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const parentInjector = TestBed.inject(EnvironmentInjector);

      // 1. Factory
      const factoryWorker = new FakeRealtimeWorker();
      const factoryInjector = createEnvironmentInjector([], parentInjector);
      const factoryRef = injectWorkerSse(
        () => factoryWorker as unknown as Worker,
        { url: '/events-factory' },
        { injector: factoryInjector },
      );
      expect(factoryWorker.postedMessages[0]).toMatchObject({
        type: 'connect-sse',
        url: '/events-factory',
      });
      factoryInjector.destroy();
      expect(factoryRef.status().state).toBe('closed');
      expect(factoryWorker.terminateSpy).toHaveBeenCalledTimes(1);

      // 2. Existing Worker (caller-owned -> must NOT be terminated)
      const sharedWorker = new FakeRealtimeWorker();
      const sharedInjector = createEnvironmentInjector([], parentInjector);
      const sharedRef = injectWorkerSse(
        sharedWorker as unknown as Worker,
        { url: '/events-shared' },
        { injector: sharedInjector },
      );
      sharedInjector.destroy();
      expect(sharedRef.status().state).toBe('closed');
      expect(sharedWorker.postedMessages.some((m) => m['type'] === 'close-sse')).toBe(true);
      expect(sharedWorker.terminateSpy).not.toHaveBeenCalled();

      // 3. Existing MessagePort with authenticated POST SSE config
      const port = new FakeMessagePort();
      const portInjector = createEnvironmentInjector([], parentInjector);
      const portRef = injectWorkerSse(
        port as unknown as MessagePort,
        {
          url: '/events-port',
          method: 'POST',
          headers: { Authorization: 'Bearer token' },
          body: { channel: 'alerts' },
          withCredentials: true,
        },
        { injector: portInjector },
      );
      expect(port.startSpy).toHaveBeenCalledTimes(1);
      expect(port.postedMessages[0]).toMatchObject({
        type: 'connect-sse',
        url: '/events-port',
        method: 'POST',
        headers: { Authorization: 'Bearer token' },
        body: { channel: 'alerts' },
        withCredentials: true,
      });
      portInjector.destroy();
      expect(portRef.status().state).toBe('closed');
    });

    it('injectWorkerWebSocket connects, sends/receives, and closes + terminates on DestroyRef teardown', () => {
      @Component({ template: '' })
      class WsComp {
        readonly ws = injectWorkerWebSocket('https://example.test/ws.worker.js', {
          url: 'wss://api.example.test/ws',
        });
      }

      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const fixture = TestBed.createComponent(WsComp);
      const ws = fixture.componentInstance.ws;

      expect(FakeRealtimeWorker.instances).toHaveLength(1);
      const worker = FakeRealtimeWorker.instances[0];
      expect(worker.postedMessages[0]).toMatchObject({
        type: 'connect-ws',
        url: 'wss://api.example.test/ws',
      });

      const connId = worker.postedMessages[0]['connectionId'] as string;
      const messages: unknown[] = [];
      let completed = false;
      ws.messagesByType('chat').subscribe({
        next: (m) => messages.push(m.data),
        complete: () => {
          completed = true;
        },
      });

      ws.send({ type: 'chat', data: 'hi' });
      expect(worker.postedMessages[1]['type']).toBe('send-ws');

      worker.triggerMessage({
        type: 'ws-status',
        connectionId: connId,
        state: 'open',
        error: null,
      });
      worker.triggerMessage({
        type: 'ws-message',
        connectionId: connId,
        data: JSON.stringify({ type: 'chat', data: 'hello' }),
      });

      expect(ws.status().state).toBe('open');
      expect(messages).toEqual(['hello']);

      fixture.destroy();

      expect(ws.status().state).toBe('closed');
      expect(completed).toBe(true);
      expect(worker.postedMessages.some((m) => m['type'] === 'close-ws')).toBe(true);
      expect(worker.terminateSpy).toHaveBeenCalledTimes(1);
    });

    it('injectWorkerWebSocket supports worker factory and existing Worker/MessagePort', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });
      const parentInjector = TestBed.inject(EnvironmentInjector);

      const sharedWorker = new FakeRealtimeWorker();
      const wsInjector = createEnvironmentInjector([], parentInjector);
      const ws = injectWorkerWebSocket(
        sharedWorker as unknown as Worker,
        { url: 'wss://api.example.test/shared' },
        { injector: wsInjector },
      );

      expect(sharedWorker.postedMessages[0]).toMatchObject({
        type: 'connect-ws',
        url: 'wss://api.example.test/shared',
      });
      ws.close();
      expect(ws.status().state).toBe('closed');
      expect(sharedWorker.terminateSpy).not.toHaveBeenCalled();
      wsInjector.destroy();

      const port = new FakeMessagePort();
      const portInjector = createEnvironmentInjector([], parentInjector);
      const portWs = injectWorkerWebSocket(
        port as unknown as MessagePort,
        { url: 'wss://api.example.test/port' },
        { injector: portInjector },
      );
      expect(port.startSpy).toHaveBeenCalledTimes(1);
      portInjector.destroy();
      expect(portWs.status().state).toBe('closed');
    });
  });

  describe('SSR / server platform', () => {
    beforeEach(() => {
      // Remove Worker global completely to prove SSR never touches it
      delete (globalThis as { Worker?: unknown }).Worker;
    });

    it('injectWorkerSse stays idle, returns EMPTY stream and no-op close(), and never invokes worker factory on server', () => {
      const factorySpy = vi.fn(() => {
        throw new Error('Factory must not be called on SSR');
      });

      @Component({ template: '' })
      class SsrSseComp {
        readonly fromUrl = injectWorkerSse(new URL('https://example.test/rt.worker.js'), {
          url: '/events',
        });
        readonly fromFactory = injectWorkerSse(factorySpy, { url: '/events' });
      }

      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const fixture = TestBed.createComponent(SsrSseComp);
      const { fromUrl, fromFactory } = fixture.componentInstance;

      expect(factorySpy).not.toHaveBeenCalled();
      expect(fromUrl.status()).toEqual({ state: 'idle', error: null });
      expect(fromFactory.status()).toEqual({ state: 'idle', error: null });

      const nextSpy = vi.fn();
      const completeSpy = vi.fn();
      fromUrl.events$.subscribe({ next: nextSpy, complete: completeSpy });
      expect(nextSpy).not.toHaveBeenCalled();
      expect(completeSpy).toHaveBeenCalledTimes(1);

      expect(() => fromUrl.close()).not.toThrow();
      expect(() => fixture.destroy()).not.toThrow();
    });

    it('injectWorkerWebSocket stays idle, returns EMPTY stream and no-op methods, and never accesses Worker on server', async () => {
      const factorySpy = vi.fn(() => {
        throw new Error('Factory must not be called on SSR');
      });

      @Component({ template: '' })
      class SsrWsComp {
        readonly ws = injectWorkerWebSocket(factorySpy, { url: 'wss://example.test/ws' });
      }

      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const fixture = TestBed.createComponent(SsrWsComp);
      const ws = fixture.componentInstance.ws;

      expect(factorySpy).not.toHaveBeenCalled();
      expect(ws.status()).toEqual({ state: 'idle', reconnectAttempts: 0, error: null });

      const nextSpy = vi.fn();
      const completeSpy = vi.fn();
      ws.messages$.subscribe({ next: nextSpy, complete: completeSpy });
      expect(nextSpy).not.toHaveBeenCalled();
      expect(completeSpy).toHaveBeenCalledTimes(1);

      const typedCompleteSpy = vi.fn();
      ws.messagesByType('ping').subscribe({ complete: typedCompleteSpy });
      expect(typedCompleteSpy).toHaveBeenCalledTimes(1);

      expect(() => ws.send({ type: 'ping', data: 1 })).not.toThrow();
      expect(() => ws.sendRaw('raw')).not.toThrow();
      expect(() => ws.close()).not.toThrow();
      await expect(ws.request('ping', {})).rejects.toThrow(/server platform/i);
      expect(() => fixture.destroy()).not.toThrow();
    });
  });
});
