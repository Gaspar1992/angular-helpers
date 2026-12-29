import { DestroyRef, Injector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WebSocketRawPayload } from '../clients/web-socket.client';
import { injectWebSocket } from './inject-web-socket';

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readonly url: string;
  readonly protocols?: string | string[];
  readyState = MockWebSocket.CONNECTING;
  readonly sent: WebSocketRawPayload[] = [];
  closed = false;

  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;

  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = protocols;
    MockWebSocket.instances.push(this);
  }

  send(data: WebSocketRawPayload): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.readyState = MockWebSocket.CLOSED;
  }

  triggerOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.(new Event('open'));
  }

  triggerMessage(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }

  triggerError(): void {
    this.onerror?.(new Event('error'));
  }

  triggerClose(wasClean = false, code = 1006, reason = 'lost'): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({ wasClean, code, reason } as CloseEvent);
  }
}

describe('injectWebSocket', () => {
  afterEach(() => {
    MockWebSocket.instances = [];
    vi.unstubAllGlobals();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectWebSocket({ url: 'wss://example.com' })).toThrow(/injectWebSocket/);
  });

  it('should connect zero-config via WebSocketClient, stream messages, correlate requests, and clean up on DestroyRef', async () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectWebSocket({
        url: 'wss://example.com/ws',
        reconnectInterval: 1000,
        maxReconnectAttempts: 3,
      }),
    );

    expect(ref.isSupported()).toBe(true);
    expect(ref.state()).toBe('connecting');
    expect(ref.lastMessage()).toBeNull();
    expect(ref.getClient()).not.toBeNull();

    const socket = MockWebSocket.instances[0];
    expect(socket.url).toBe('wss://example.com/ws');

    socket.triggerOpen();
    expect(ref.state()).toBe('open');
    expect(ref.error()).toBeNull();

    const chatMessages: unknown[] = [];
    const sub = ref.messagesByType<{ text: string }>('chat').subscribe((m) => chatMessages.push(m));

    socket.triggerMessage({ type: 'chat', data: { text: 'hello' } });
    expect(ref.lastMessage()).toEqual({ type: 'chat', data: { text: 'hello' } });
    expect(chatMessages).toHaveLength(1);

    ref.send({ type: 'chat', data: { text: 'hi back' } });
    expect(socket.sent).toHaveLength(1);
    expect(JSON.parse(socket.sent[0] as string).type).toBe('chat');

    // Request/response correlation
    const responsePromise = ref.request<{ ok: boolean }>('ping', { ts: 1 });
    const reqPayload = JSON.parse(socket.sent[1] as string);
    expect(reqPayload.type).toBe('ping');
    expect(reqPayload.correlationId).toBeDefined();

    socket.triggerMessage({
      type: 'ping:response',
      correlationId: reqPayload.correlationId,
      data: { ok: true },
    });
    await expect(responsePromise).resolves.toEqual({ ok: true });

    // Error state
    socket.triggerError();
    expect(ref.error()).toBe('WebSocket connection error');

    let completed = false;
    ref.messages$.subscribe({ complete: () => (completed = true) });

    sub.unsubscribe();
    TestBed.resetTestingModule();

    expect(socket.closed).toBe(true);
    expect(ref.state()).toBe('closed');
    expect(completed).toBe(true);
  });

  it('should buffer pre-connect messages when autoConnect: false and flush on connect() + open', () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectWebSocket({ url: 'wss://example.com/manual', autoConnect: false }),
    );

    expect(MockWebSocket.instances).toHaveLength(0);
    expect(ref.state()).toBe('idle');
    expect(ref.bufferedCount()).toBe(0);

    const bytes = new Uint8Array([1, 2, 3]);
    ref.send({ type: 'auth', data: { user: 'alice' } });
    ref.sendRaw(bytes);
    expect(ref.bufferedCount()).toBe(2);

    ref.connect();
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(ref.state()).toBe('connecting');
    expect(ref.bufferedCount()).toBe(2);

    MockWebSocket.instances[0].triggerOpen();
    expect(ref.state()).toBe('open');
    expect(ref.bufferedCount()).toBe(0);
    expect(MockWebSocket.instances[0].sent).toHaveLength(2);
    expect(JSON.parse(MockWebSocket.instances[0].sent[0] as string).type).toBe('auth');
    expect(MockWebSocket.instances[0].sent[1]).toBe(bytes);
  });

  it('should throw immediately when autoConnect: false and useBuffer: false', () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectWebSocket({ url: 'wss://example.com/manual', autoConnect: false, useBuffer: false }),
    );

    expect(MockWebSocket.instances).toHaveLength(0);
    expect(ref.state()).toBe('idle');
    expect(() => ref.send({ type: 'test', data: {} })).toThrow('WebSocket is not connected');
    expect(() => ref.sendRaw('raw')).toThrow('WebSocket is not connected');

    ref.connect();
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(ref.state()).toBe('connecting');
    expect(() => ref.send({ type: 'test', data: {} })).toThrow('WebSocket is not connected');
  });

  it('should support binary sendRaw payloads and clear/reject sends after close() or destroy', () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectWebSocket({ url: 'wss://example.com/bin' }),
    );

    const ab = new ArrayBuffer(4);
    const blob = new Blob(['hello']);
    ref.sendRaw(ab);
    ref.sendRaw(blob);
    expect(ref.bufferedCount()).toBe(2);

    const socket = MockWebSocket.instances[0];
    socket.triggerOpen();
    expect(ref.bufferedCount()).toBe(0);
    expect(socket.sent).toEqual([ab, blob]);

    // Queue while reconnecting/closing then explicit close clears and rejects
    ref.close();
    expect(ref.bufferedCount()).toBe(0);
    expect(() => ref.send({ type: 'after-close', data: {} })).toThrow('WebSocket is closed');
    expect(() => ref.sendRaw('after-close')).toThrow('WebSocket is closed');

    // Destroyed injector also rejects sends
    TestBed.resetTestingModule();
    expect(() => ref.send({ type: 'after-destroy', data: {} })).toThrow('WebSocket is closed');
  });

  it('should degrade safely during SSR without constructing WebSocket', async () => {
    const spy = vi.fn();
    vi.stubGlobal('WebSocket', spy);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectWebSocket({ url: 'wss://example.com/ssr' }),
    );

    expect(ref.isSupported()).toBe(false);
    expect(ref.state()).toBe('idle');
    expect(ref.lastMessage()).toBeNull();
    expect(ref.getClient()).toBeNull();
    expect(spy).not.toHaveBeenCalled();

    ref.connect();
    expect(ref.error()).toContain('not supported');
    await expect(ref.request('ping', {})).rejects.toThrow('WebSocket is not connected');
    expect(() => ref.close()).not.toThrow();
  });

  it('should accept an explicit Injector via config or options', () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(Injector);
    const ref1 = injectWebSocket({ url: 'wss://example.com', autoConnect: false, injector });
    const ref2 = injectWebSocket({ url: 'wss://example.com', autoConnect: false }, { injector });
    expect(ref1.isSupported()).toBe(true);
    expect(ref2.isSupported()).toBe(true);
  });

  it('should register only a single DestroyRef callback across repeated connect() calls', () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const destroyRef = TestBed.inject(DestroyRef);
    const onDestroySpy = vi.spyOn(destroyRef, 'onDestroy');

    const ref = TestBed.runInInjectionContext(() =>
      injectWebSocket({ url: 'wss://example.com/ws', autoConnect: false }),
    );
    expect(onDestroySpy).toHaveBeenCalledTimes(1);

    ref.connect();
    ref.connect();
    ref.connect();

    expect(onDestroySpy).toHaveBeenCalledTimes(1);
    expect(MockWebSocket.instances).toHaveLength(3);
    expect(MockWebSocket.instances[0].closed).toBe(true);
    expect(MockWebSocket.instances[1].closed).toBe(true);
    expect(MockWebSocket.instances[2].closed).toBe(false);

    TestBed.resetTestingModule();
    expect(MockWebSocket.instances[2].closed).toBe(true);
  });
});
