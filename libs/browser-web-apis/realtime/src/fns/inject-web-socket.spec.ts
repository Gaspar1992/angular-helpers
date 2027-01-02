import { DestroyRef, Injector, PLATFORM_ID, signal } from '@angular/core';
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

  it('should accept a static URL instance and trim static string URLs', () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref1 = TestBed.runInInjectionContext(() =>
      injectWebSocket({ url: new URL('wss://example.com/room?id=1') }),
    );
    const ref2 = TestBed.runInInjectionContext(() =>
      injectWebSocket({ url: '  wss://example.com/trimmed  ' }),
    );

    expect(ref1.state()).toBe('connecting');
    expect(ref2.state()).toBe('connecting');
    expect(MockWebSocket.instances).toHaveLength(2);
    expect(MockWebSocket.instances[0].url).toBe('wss://example.com/room?id=1');
    expect(MockWebSocket.instances[1].url).toBe('wss://example.com/trimmed');
  });

  it('should reactively switch WebSocketClient on Signal URL changes, reject pending requests, clear stale buffers, and preserve subscribers', async () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const urlSig = signal<string | URL | null | undefined>('wss://example.com/room/1');
    const ref = TestBed.runInInjectionContext(() => injectWebSocket({ url: urlSig }));

    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].url).toBe('wss://example.com/room/1');

    const receivedAll: unknown[] = [];
    const receivedChat: unknown[] = [];
    const subAll = ref.messages$.subscribe((m) => receivedAll.push(m));
    const subChat = ref.messagesByType<{ text: string }>('chat').subscribe((m) => {
      receivedChat.push(m);
    });

    MockWebSocket.instances[0].triggerOpen();
    MockWebSocket.instances[0].triggerMessage({ type: 'chat', data: { text: 'from-room-1' } });
    expect(receivedAll).toHaveLength(1);
    expect(receivedChat).toHaveLength(1);

    // Start a pending request on room 1
    const pendingReq = ref.request<{ ok: boolean }>('sync', { v: 1 });

    // Setting an identical normalized URL should not reconnect
    urlSig.set('  wss://example.com/room/1  ');
    TestBed.tick();
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].closed).toBe(false);

    // Switch to room 2 via URL instance
    urlSig.set(new URL('wss://example.com/room/2'));
    TestBed.tick();

    await expect(pendingReq).rejects.toThrow('WebSocket closed');
    expect(MockWebSocket.instances[0].closed).toBe(true);
    expect(MockWebSocket.instances).toHaveLength(2);
    expect(MockWebSocket.instances[1].url).toBe('wss://example.com/room/2');
    expect(ref.state()).toBe('connecting');

    // Subscribers remain alive on the new socket
    MockWebSocket.instances[1].triggerOpen();
    expect(ref.state()).toBe('open');
    MockWebSocket.instances[1].triggerMessage({ type: 'chat', data: { text: 'from-room-2' } });
    expect(receivedAll).toHaveLength(2);
    expect(receivedChat).toHaveLength(2);
    expect(ref.lastMessage()).toEqual({ type: 'chat', data: { text: 'from-room-2' } });

    subAll.unsubscribe();
    subChat.unsubscribe();
  });

  it('should stay closed on null/undefined/whitespace URLs and clear stale preConnectBuffer entries on URL change', () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const token = signal<string | null>(null);
    const ref = TestBed.runInInjectionContext(() =>
      injectWebSocket({
        url: () => (token() ? `wss://example.com/ws?token=${token()}` : null),
      }),
    );

    expect(MockWebSocket.instances).toHaveLength(0);
    expect(ref.state()).toBe('closed');
    expect(ref.error()).toBeNull();
    expect(ref.getClient()).toBeNull();

    // Queue a payload while disconnected (null URL)
    ref.send({ type: 'stale', data: { for: 'old' } });
    expect(ref.bufferedCount()).toBe(1);

    // Transitioning to a valid URL clears stale preConnectBuffer and opens new socket
    token.set('abc');
    TestBed.tick();
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].url).toBe('wss://example.com/ws?token=abc');
    expect(ref.bufferedCount()).toBe(0);

    MockWebSocket.instances[0].triggerOpen();
    expect(MockWebSocket.instances[0].sent).toHaveLength(0);
    expect(ref.state()).toBe('open');

    // Switching token closes old socket and opens new one
    token.set('def');
    TestBed.tick();
    expect(MockWebSocket.instances[0].closed).toBe(true);
    expect(MockWebSocket.instances).toHaveLength(2);
    expect(MockWebSocket.instances[1].url).toBe('wss://example.com/ws?token=def');

    // Transitioning to null closes cleanly with no error
    token.set(null);
    TestBed.tick();
    expect(MockWebSocket.instances[1].closed).toBe(true);
    expect(ref.state()).toBe('closed');
    expect(ref.error()).toBeNull();
    expect(ref.getClient()).toBeNull();
  });

  it('should handle whitespace-only and undefined signal URLs without opening sockets or setting errors', () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const urlSig = signal<string | URL | null | undefined>('wss://example.com/live');
    const ref = TestBed.runInInjectionContext(() => injectWebSocket({ url: urlSig }));

    expect(MockWebSocket.instances).toHaveLength(1);
    MockWebSocket.instances[0].triggerOpen();
    expect(ref.state()).toBe('open');

    urlSig.set('   ');
    TestBed.tick();
    expect(MockWebSocket.instances[0].closed).toBe(true);
    expect(ref.state()).toBe('closed');
    expect(ref.error()).toBeNull();
    expect(ref.getClient()).toBeNull();

    urlSig.set(undefined);
    TestBed.tick();
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(ref.state()).toBe('closed');
    expect(ref.error()).toBeNull();

    // Calling connect() while resolved URL is null keeps state closed with no error
    ref.connect();
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(ref.state()).toBe('closed');
    expect(ref.error()).toBeNull();
  });

  it('should not auto-open on reactive URL updates when autoConnect: false or after close() until connect() is called', () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    // Case 1: autoConnect: false
    const manualUrl = signal('wss://example.com/v1');
    const manualRef = TestBed.runInInjectionContext(() =>
      injectWebSocket({ url: manualUrl, autoConnect: false }),
    );

    expect(MockWebSocket.instances).toHaveLength(0);
    expect(manualRef.state()).toBe('idle');

    // Queue payload for v1, then change URL before connect() -> stale buffer cleared
    manualRef.send({ type: 'stale', data: {} });
    expect(manualRef.bufferedCount()).toBe(1);

    manualUrl.set('wss://example.com/v2');
    TestBed.tick();
    expect(MockWebSocket.instances).toHaveLength(0);
    expect(manualRef.bufferedCount()).toBe(0);
    expect(manualRef.state()).toBe('closed');

    manualRef.connect();
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].url).toBe('wss://example.com/v2');

    // Changing URL while autoConnect: false closes previous socket and does not auto-reopen
    manualUrl.set('wss://example.com/v3');
    TestBed.tick();
    expect(MockWebSocket.instances[0].closed).toBe(true);
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(manualRef.state()).toBe('closed');

    // Case 2: autoConnect: true with explicit close()
    const autoUrl = signal('wss://example.com/auto-1');
    const autoRef = TestBed.runInInjectionContext(() => injectWebSocket({ url: autoUrl }));
    expect(MockWebSocket.instances).toHaveLength(2);
    expect(MockWebSocket.instances[1].url).toBe('wss://example.com/auto-1');

    autoRef.close();
    expect(MockWebSocket.instances[1].closed).toBe(true);
    expect(autoRef.state()).toBe('closed');

    autoUrl.set('wss://example.com/auto-2');
    TestBed.tick();
    expect(MockWebSocket.instances).toHaveLength(2);
    expect(autoRef.state()).toBe('closed');

    autoRef.connect();
    expect(MockWebSocket.instances).toHaveLength(3);
    expect(MockWebSocket.instances[2].url).toBe('wss://example.com/auto-2');

    // After manual connect(), subsequent URL updates resume auto-switching
    autoUrl.set('wss://example.com/auto-3');
    TestBed.tick();
    expect(MockWebSocket.instances[2].closed).toBe(true);
    expect(MockWebSocket.instances).toHaveLength(4);
    expect(MockWebSocket.instances[3].url).toBe('wss://example.com/auto-3');
  });

  it('should register only one DestroyRef callback with reactive URL, destroy the effect, close socket, and complete messages$', () => {
    vi.stubGlobal('WebSocket', MockWebSocket);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const destroyRef = TestBed.inject(DestroyRef);
    const onDestroySpy = vi.spyOn(destroyRef, 'onDestroy');

    const urlSig = signal('wss://example.com/destroy-1');
    const ref = TestBed.runInInjectionContext(() => injectWebSocket({ url: urlSig }));

    expect(onDestroySpy).toHaveBeenCalledTimes(1);
    expect(MockWebSocket.instances).toHaveLength(1);

    let completed = false;
    ref.messages$.subscribe({ complete: () => (completed = true) });

    TestBed.resetTestingModule();

    expect(MockWebSocket.instances[0].closed).toBe(true);
    expect(ref.state()).toBe('closed');
    expect(completed).toBe(true);

    // Further signal updates must not construct new WebSockets
    urlSig.set('wss://example.com/destroy-2');
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it('should remain SSR-safe with reactive URLs without constructing WebSocket or registering effects', () => {
    const spy = vi.fn();
    vi.stubGlobal('WebSocket', spy);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const destroyRef = TestBed.inject(DestroyRef);
    const onDestroySpy = vi.spyOn(destroyRef, 'onDestroy');

    const urlSig = signal('wss://example.com/ssr-1');
    const getterSpy = vi.fn(() => urlSig());
    const ref = TestBed.runInInjectionContext(() => injectWebSocket({ url: getterSpy }));

    expect(ref.isSupported()).toBe(false);
    expect(ref.state()).toBe('idle');
    expect(ref.getClient()).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    expect(getterSpy).not.toHaveBeenCalled();
    expect(onDestroySpy).toHaveBeenCalledTimes(1);

    urlSig.set('wss://example.com/ssr-2');
    TestBed.tick();

    expect(spy).not.toHaveBeenCalled();
    expect(getterSpy).not.toHaveBeenCalled();
    expect(ref.state()).toBe('idle');
  });
});
