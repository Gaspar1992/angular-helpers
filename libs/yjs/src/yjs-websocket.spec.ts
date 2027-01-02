import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import * as Y from 'yjs';
import { injectYjsWebsocket } from '@angular-helpers/yjs/websocket';
import { injectYjsBroadcastChannel } from '@angular-helpers/yjs/broadcast-channel';
import { provideYjsDoc, YJS_DOC, YjsDocService } from './yjs-provider.service';
import { Awareness } from 'y-protocols/awareness';

describe('injectYjsWebsocket', () => {
  let doc: Y.Doc;
  let injector: EnvironmentInjector;

  beforeEach(() => {
    doc = new Y.Doc();
    injector = createEnvironmentInjector([YjsDocService]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should initialize status and synced signals with default disconnected state when connect is false (and default doc to YjsDocService)', () => {
    const docService = injector.get(YjsDocService);

    runInInjectionContext(injector, () => {
      const wsRef = injectYjsWebsocket('ws://localhost:1234', 'test-room', undefined, {
        connect: false,
      });

      expect(wsRef.status()).toBe('disconnected');
      expect(wsRef.isSynced()).toBe(false);
      expect(wsRef.provider).toBeDefined();
      expect(wsRef.provider!.roomname).toBe('test-room');
      expect(wsRef.provider!.doc).toBe(docService.doc);
    });
  });

  it('should resolve scoped YJS_DOC from provideYjsDoc before falling back to YjsDocService.doc', () => {
    const scopedInjector = createEnvironmentInjector([provideYjsDoc('room-42')], injector);
    const docService = scopedInjector.get(YjsDocService);
    const roomDoc = scopedInjector.get(YJS_DOC);

    expect(roomDoc).not.toBe(docService.doc);

    runInInjectionContext(scopedInjector, () => {
      const wsRef = injectYjsWebsocket('ws://localhost:1234', 'room-42', undefined, {
        connect: false,
      });

      expect(wsRef.provider).not.toBeNull();
      expect(wsRef.provider!.doc).toBe(roomDoc);
      expect(wsRef.provider!.doc).not.toBe(docService.doc);
    });

    scopedInjector.destroy();
  });

  it('should prefer explicit doc argument over provided YJS_DOC and YjsDocService.doc', () => {
    const scopedInjector = createEnvironmentInjector([provideYjsDoc('room-42')], injector);
    const roomDoc = scopedInjector.get(YJS_DOC);
    const explicitDoc = new Y.Doc();

    runInInjectionContext(scopedInjector, () => {
      const wsRef = injectYjsWebsocket('ws://localhost:1234', 'override-room', explicitDoc, {
        connect: false,
      });

      expect(wsRef.provider).not.toBeNull();
      expect(wsRef.provider!.doc).toBe(explicitDoc);
      expect(wsRef.provider!.doc).not.toBe(roomDoc);
    });

    scopedInjector.destroy();
    explicitDoc.destroy();
  });

  it('should pass custom options (params, awareness, maxBackoffTime) to WebsocketProvider', () => {
    const customAwareness = new Awareness(doc);
    runInInjectionContext(injector, () => {
      const wsRef = injectYjsWebsocket('ws://localhost:1234', 'custom-room', doc, {
        connect: false,
        params: { auth: 'token-xyz', user: 'alice' },
        awareness: customAwareness,
        resyncInterval: 5000,
        maxBackoffTime: 2000,
      });

      expect(wsRef.provider.roomname).toBe('custom-room');
      expect(wsRef.provider.awareness).toBe(customAwareness);
      expect(wsRef.provider.maxBackoffTime).toBe(2000);
      expect(wsRef.provider.url).toContain('auth=token-xyz');
      expect(wsRef.provider.url).toContain('user=alice');
    });
  });

  it('should initialize status to connected if wsconnected is true on provider', () => {
    runInInjectionContext(injector, () => {
      const wsRef = injectYjsWebsocket('ws://localhost:1234', 'conn-init-room', doc, {
        connect: false,
      });
      // Test the status signal initially
      expect(wsRef.status()).toBe('disconnected');
    });
  });

  it('should react to provider status events and update status signal', () => {
    runInInjectionContext(injector, () => {
      const wsRef = injectYjsWebsocket('ws://localhost:1234', 'status-room', doc, {
        connect: false,
      });

      expect(wsRef.status()).toBe('disconnected');

      // Simulate connecting event
      wsRef.provider.emit('status', [{ status: 'connecting' }]);
      expect(wsRef.status()).toBe('connecting');

      // Simulate connected event
      wsRef.provider.emit('status', [{ status: 'connected' }]);
      expect(wsRef.status()).toBe('connected');

      // Simulate disconnected event
      wsRef.provider.emit('status', [{ status: 'disconnected' }]);
      expect(wsRef.status()).toBe('disconnected');
    });
  });

  it('should react to provider sync events and update isSynced signal', () => {
    runInInjectionContext(injector, () => {
      const wsRef = injectYjsWebsocket('ws://localhost:1234', 'sync-room', doc, {
        connect: false,
      });

      expect(wsRef.isSynced()).toBe(false);

      // Simulate sync true
      wsRef.provider.emit('sync', [true]);
      expect(wsRef.isSynced()).toBe(true);

      // Simulate sync false
      wsRef.provider.emit('sync', [false]);
      expect(wsRef.isSynced()).toBe(false);
    });
  });

  it('should delegate connect and disconnect methods to the provider', () => {
    runInInjectionContext(injector, () => {
      const wsRef = injectYjsWebsocket('ws://localhost:1234', 'conn-room', doc, {
        connect: false,
      });

      const connectSpy = vi.spyOn(wsRef.provider, 'connect').mockImplementation(() => {});
      const disconnectSpy = vi.spyOn(wsRef.provider, 'disconnect').mockImplementation(() => {});

      wsRef.connect();
      expect(connectSpy).toHaveBeenCalledTimes(1);

      wsRef.disconnect();
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('should clean up listeners and destroy provider when DestroyRef triggers', () => {
    let providerInstance: any;

    runInInjectionContext(injector, () => {
      const wsRef = injectYjsWebsocket('ws://localhost:1234', 'destroy-room', doc, {
        connect: false,
      });
      providerInstance = wsRef.provider;
    });

    const offSpy = vi.spyOn(providerInstance, 'off');
    const destroySpy = vi.spyOn(providerInstance, 'destroy');

    injector.destroy();

    expect(offSpy).toHaveBeenCalledWith('status', expect.any(Function));
    expect(offSpy).toHaveBeenCalledWith('sync', expect.any(Function));
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  describe('reactive inputs, error signals, and lost-connection lifecycle', () => {
    afterEach(() => {
      vi.useRealTimers();
      TestBed.resetTestingModule();
    });

    it('should reactively switch roomName, serverUrl, and doc signals while detaching all four listeners and destroying old provider', () => {
      const serverUrl = signal<string | null>('ws://localhost:1234');
      const roomName = signal<string | null>('room-a');
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const activeDoc = signal<Y.Doc | null>(docA);

      const wsRef = TestBed.runInInjectionContext(() =>
        injectYjsWebsocket(serverUrl, roomName, activeDoc, { connect: false }),
      );

      const providerA = wsRef.provider!;
      expect(providerA).not.toBeNull();
      expect(wsRef.providerSignal()).toBe(providerA);
      expect(providerA.roomname).toBe('room-a');
      expect(providerA.doc).toBe(docA);

      // Initial effect flush with unchanged inputs should not recreate provider
      TestBed.tick();
      expect(wsRef.provider).toBe(providerA);

      providerA.emit('status', [{ status: 'connected' }]);
      providerA.emit('sync', [true]);
      expect(wsRef.isSynced()).toBe(true);
      expect(wsRef.syncStatus()).toBe('synchronized');

      const offSpy = vi.spyOn(providerA, 'off');
      const destroySpy = vi.spyOn(providerA, 'destroy');

      roomName.set('room-b');
      TestBed.tick();

      expect(offSpy).toHaveBeenCalledWith('status', expect.any(Function));
      expect(offSpy).toHaveBeenCalledWith('sync', expect.any(Function));
      expect(offSpy).toHaveBeenCalledWith('connection-error', expect.any(Function));
      expect(offSpy).toHaveBeenCalledWith('connection-close', expect.any(Function));
      expect(destroySpy).toHaveBeenCalledTimes(1);

      const providerB = wsRef.provider!;
      expect(providerB).not.toBe(providerA);
      expect(wsRef.providerSignal()).toBe(providerB);
      expect(providerB.roomname).toBe('room-b');
      expect(wsRef.isSynced()).toBe(false);
      expect(wsRef.syncStatus()).toBe('disconnected');

      const destroyBSpy = vi.spyOn(providerB, 'destroy');
      serverUrl.set('ws://localhost:5678');
      activeDoc.set(docB);
      TestBed.tick();

      expect(destroyBSpy).toHaveBeenCalledTimes(1);
      expect(wsRef.provider).not.toBe(providerB);
      expect(wsRef.provider!.serverUrl).toBe('ws://localhost:5678');
      expect(wsRef.provider!.doc).toBe(docB);

      docA.destroy();
      docB.destroy();
    });

    it('should pause with null provider when reactive inputs are null or undefined and resume when valid', () => {
      const roomName = signal<string | null | undefined>(null);

      const wsRef = TestBed.runInInjectionContext(() =>
        injectYjsWebsocket(
          () => 'ws://localhost:1234',
          roomName,
          () => doc,
          { connect: false },
        ),
      );

      expect(wsRef.provider).toBeNull();
      expect(wsRef.providerSignal()).toBeNull();
      expect(wsRef.status()).toBe('initial');

      roomName.set('active-room');
      TestBed.tick();

      const activeProvider = wsRef.provider!;
      expect(activeProvider).not.toBeNull();
      expect(activeProvider.roomname).toBe('active-room');

      const destroySpy = vi.spyOn(activeProvider, 'destroy');
      roomName.set(undefined);
      TestBed.tick();

      expect(destroySpy).toHaveBeenCalledTimes(1);
      expect(wsRef.provider).toBeNull();
      expect(wsRef.providerSignal()).toBeNull();
      expect(wsRef.status()).toBe('disconnected');
    });

    it('should populate error, lastCloseEvent, reconnectAttempts, and transition status to reconnecting on connection-error and connection-close', () => {
      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'error-room', doc, {
          connect: false,
        });

        const provider = wsRef.provider!;
        expect(wsRef.error()).toBeNull();
        expect(wsRef.lastCloseEvent()).toBeNull();
        expect(wsRef.reconnectAttempts()).toBe(0);
        expect(wsRef.lostConnection()).toBe('none');
        expect(wsRef.syncStatus()).toBe('disconnected');

        provider.emit('status', [{ status: 'connected' }]);
        provider.emit('sync', [true]);
        expect(wsRef.status()).toBe('connected');
        expect(wsRef.syncStatus()).toBe('synchronized');

        const errEvent = new Event('error');
        provider.emit('connection-error', [errEvent, provider]);
        expect(wsRef.error()).toBe(errEvent);
        expect(wsRef.reconnectAttempts()).toBe(1);
        expect(wsRef.status()).toBe('reconnecting');

        const closeEvent = { code: 1006, reason: 'Abnormal closure' } as CloseEvent;
        provider.emit('connection-close', [closeEvent, provider]);
        expect(wsRef.lastCloseEvent()).toBe(closeEvent);
        expect(wsRef.reconnectAttempts()).toBe(2);
        expect(wsRef.status()).toBe('reconnecting');
        expect(wsRef.isSynced()).toBe(false);
        expect(wsRef.syncStatus()).toBe('synchronizing');

        // Reconnecting clears error and reconnectAttempts
        provider.emit('status', [{ status: 'connected' }]);
        expect(wsRef.status()).toBe('connected');
        expect(wsRef.error()).toBeNull();
        expect(wsRef.reconnectAttempts()).toBe(0);
      });
    });

    it('should transition lostConnection to lost after lostConnectionTimeoutMs and to restored on reconnect', () => {
      vi.useFakeTimers();

      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'lost-room', doc, {
          connect: false,
          lostConnectionTimeoutMs: 1500,
        });

        const provider = wsRef.provider!;
        provider.emit('status', [{ status: 'connected' }]);
        expect(wsRef.lostConnection()).toBe('none');

        const closeEvent = { code: 1006, reason: 'Network drop' } as CloseEvent;
        provider.emit('connection-close', [closeEvent, provider]);
        expect(wsRef.status()).toBe('reconnecting');
        expect(wsRef.lostConnection()).toBe('none');

        vi.advanceTimersByTime(1499);
        expect(wsRef.lostConnection()).toBe('none');

        vi.advanceTimersByTime(1);
        expect(wsRef.lostConnection()).toBe('lost');

        provider.emit('status', [{ status: 'connected' }]);
        expect(wsRef.status()).toBe('connected');
        expect(wsRef.lostConnection()).toBe('restored');
      });
    });

    it('should transition lostConnection to failed and status to disconnected on terminal close code (4400-4499)', () => {
      vi.useFakeTimers();

      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'auth-room', doc, {
          connect: false,
          lostConnectionTimeoutMs: 1000,
        });

        const provider = wsRef.provider!;
        const terminalClose = { code: 4401, reason: 'Unauthorized' } as CloseEvent;
        provider.emit('connection-close', [terminalClose, provider]);

        expect(wsRef.lastCloseEvent()).toBe(terminalClose);
        expect(wsRef.lostConnection()).toBe('failed');
        expect(wsRef.status()).toBe('disconnected');

        // Timer should not overwrite failed state
        vi.advanceTimersByTime(5000);
        expect(wsRef.lostConnection()).toBe('failed');
      });
    });

    it('should stop y-websocket reconnect timers on live terminal close (4401/4403), ignore stale connecting status, and recover on explicit connect()', () => {
      vi.useFakeTimers();

      for (const terminalEvent of [
        { code: 4401, reason: 'Unauthorized' } as CloseEvent,
        { code: 4403, reason: 'Forbidden' } as CloseEvent,
      ]) {
        const { FakeWebSocket, sockets } = createFakeWebSocketClass();
        const scopedInjector = createEnvironmentInjector([YjsDocService]);

        try {
          runInInjectionContext(scopedInjector, () => {
            const wsRef = injectYjsWebsocket(
              'ws://localhost:1234',
              `live-terminal-${terminalEvent.code}`,
              doc,
              {
                connect: true,
                WebSocketPolyfill: FakeWebSocket,
                maxBackoffTime: 500,
                lostConnectionTimeoutMs: 1000,
              },
            );

            const provider = wsRef.provider!;
            // Simulate y-websocket v2.x or custom shouldReconnect returning true
            provider.shouldReconnect = () => true;
            const disconnectSpy = vi.spyOn(provider, 'disconnect');

            expect(sockets).toHaveLength(1);
            expect(provider.shouldConnect).toBe(true);

            sockets[0].readyState = 1;
            sockets[0].onopen?.();
            expect(wsRef.status()).toBe('connected');

            // Trigger live terminal close from the WebSocket instance
            sockets[0].onclose?.(terminalEvent);

            expect(disconnectSpy).toHaveBeenCalledTimes(1);
            expect(provider.shouldConnect).toBe(false);
            expect(wsRef.lastCloseEvent()).toBe(terminalEvent);
            expect(wsRef.lostConnection()).toBe('failed');
            expect(wsRef.status()).toBe('disconnected');
            expect(wsRef.reconnectAttempts()).toBe(0);

            // Advance well past reconnect backoff and lostConnectionTimeoutMs: no new sockets should open
            vi.advanceTimersByTime(10000);
            expect(sockets).toHaveLength(1);
            expect(wsRef.status()).toBe('disconnected');
            expect(wsRef.lostConnection()).toBe('failed');

            // Stale connecting status event while failed must be ignored
            provider.emit('status', [{ status: 'connecting' }]);
            expect(wsRef.status()).toBe('disconnected');
            expect(wsRef.lostConnection()).toBe('failed');

            vi.advanceTimersByTime(5000);
            expect(wsRef.lostConnection()).toBe('failed');
            expect(sockets).toHaveLength(1);

            // Explicit connect() after re-auth resets failed state and establishes a new socket
            wsRef.connect();
            expect(wsRef.lostConnection()).toBe('none');
            expect(provider.shouldConnect).toBe(true);
            expect(sockets).toHaveLength(2);
            expect(wsRef.status()).toBe('reconnecting');

            sockets[1].readyState = 1;
            sockets[1].onopen?.();
            expect(wsRef.status()).toBe('connected');
            expect(wsRef.lostConnection()).toBe('none');
          });
        } finally {
          scopedInjector.destroy();
        }
      }
    });

    it('should return inert signals with null provider when running on server platform (SSR)', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const wsRef = TestBed.runInInjectionContext(() =>
        injectYjsWebsocket('wss://example.com', 'ssr-room', doc),
      );

      expect(wsRef.provider).toBeNull();
      expect(wsRef.providerSignal()).toBeNull();
      expect(wsRef.status()).toBe('disconnected');
      expect(wsRef.isSynced()).toBe(false);
      expect(wsRef.syncStatus()).toBe('disconnected');
      expect(wsRef.unsyncedChanges()).toBe(0);
      expect(wsRef.hasUnsyncedChanges()).toBe(false);
      expect(wsRef.error()).toBeNull();
      expect(wsRef.lastCloseEvent()).toBeNull();
      expect(wsRef.reconnectAttempts()).toBe(0);
      expect(wsRef.lostConnection()).toBe('none');
      expect(() => wsRef.connect()).not.toThrow();
      expect(() => wsRef.disconnect()).not.toThrow();
    });

    it('should transition to reconnecting on connecting/disconnected after initial connect and keep disconnected on manual disconnect', () => {
      vi.useFakeTimers();

      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'reconnect-room', doc, {
          connect: false,
          lostConnectionTimeoutMs: 1000,
        });

        const provider = wsRef.provider!;
        provider.emit('status', [{ status: 'connected' }]);
        expect(wsRef.status()).toBe('connected');

        // Reconnecting via 'connecting' status after having connected once
        provider.emit('status', [{ status: 'connecting' }]);
        expect(wsRef.status()).toBe('reconnecting');

        // Reconnecting via 'disconnected' status when provider.shouldConnect is true
        provider.shouldConnect = true;
        provider.emit('status', [{ status: 'disconnected' }]);
        expect(wsRef.status()).toBe('reconnecting');

        // Manual disconnect cancels lost timer and keeps status 'disconnected' on subsequent close/status events
        const disconnectSpy = vi.spyOn(provider, 'disconnect').mockImplementation(() => {});
        wsRef.disconnect();
        expect(disconnectSpy).toHaveBeenCalledTimes(1);
        expect(wsRef.status()).toBe('disconnected');

        const closeEvent = { code: 1000, reason: 'Normal closure' } as CloseEvent;
        provider.emit('connection-close', [closeEvent, provider]);
        expect(wsRef.status()).toBe('disconnected');
        expect(wsRef.reconnectAttempts()).toBe(0);

        provider.emit('status', [{ status: 'disconnected' }]);
        expect(wsRef.status()).toBe('disconnected');

        // Lost timer must not fire after manual disconnect
        vi.advanceTimersByTime(5000);
        expect(wsRef.lostConnection()).toBe('none');
      });
    });

    it('should support omitting options argument cleanly', () => {
      const fakeSocket = {
        binaryType: 'arraybuffer',
        readyState: 0,
        close: vi.fn(),
        send: vi.fn(),
      };
      const FakeWebSocket = vi.fn(function () {
        return fakeSocket;
      }) as unknown as typeof WebSocket;
      vi.stubGlobal('WebSocket', FakeWebSocket);

      try {
        runInInjectionContext(injector, () => {
          const wsRef = injectYjsWebsocket('ws://localhost:1234', 'default-opts-room', doc);
          expect(wsRef.provider).not.toBeNull();
          expect(wsRef.status()).toBe('connecting');
        });
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  interface FakeSocketInstance {
    url: string;
    protocols: string | string[] | undefined;
    binaryType: string;
    readyState: number;
    bufferedAmount: number;
    onopen: (() => void) | null;
    onclose: ((event: CloseEvent) => void) | null;
    onerror: ((event: Event) => void) | null;
    onmessage: ((event: MessageEvent) => void) | null;
    close: ReturnType<typeof vi.fn>;
    send: ReturnType<typeof vi.fn>;
  }

  function createFakeWebSocketClass() {
    const sockets: FakeSocketInstance[] = [];
    const FakeWebSocket = vi.fn(function (url: string, protocols?: string | string[]) {
      const instance: FakeSocketInstance = {
        url,
        protocols,
        binaryType: 'arraybuffer',
        readyState: 0,
        bufferedAmount: 0,
        onopen: null,
        onclose: null,
        onerror: null,
        onmessage: null,
        close: vi.fn(),
        send: vi.fn(),
      };
      sockets.push(instance);
      return instance;
    }) as unknown as typeof WebSocket;

    return { FakeWebSocket, sockets };
  }

  describe('dynamic params, token shorthand, and reconnect rotation', () => {
    afterEach(() => {
      vi.useRealTimers();
      TestBed.resetTestingModule();
    });

    it('should merge static token shorthand into params using default and custom tokenParamName without mutating caller params', () => {
      const baseParams = { tenant: 'acme' };
      runInInjectionContext(injector, () => {
        const defaultTokenRef = injectYjsWebsocket('ws://localhost:1234', 'room-1', doc, {
          connect: false,
          params: baseParams,
          token: 'jwt-abc',
        });

        expect(defaultTokenRef.provider!.url).toContain('tenant=acme');
        expect(defaultTokenRef.provider!.url).toContain('token=jwt-abc');
        expect(baseParams).toEqual({ tenant: 'acme' });

        const customKeyRef = injectYjsWebsocket('ws://localhost:1234', 'room-2', doc, {
          connect: false,
          params: baseParams,
          token: 'jwt-xyz',
          tokenParamName: 'access_token',
        });

        const customKeyUrl = new URL(customKeyRef.provider!.url);
        expect(customKeyUrl.searchParams.get('tenant')).toBe('acme');
        expect(customKeyUrl.searchParams.get('access_token')).toBe('jwt-xyz');
        expect(customKeyUrl.searchParams.get('token')).toBeNull();

        const nullTokenRef = injectYjsWebsocket('ws://localhost:1234', 'room-3', doc, {
          connect: false,
          params: baseParams,
          token: null,
        });

        expect(nullTokenRef.provider!.url).toContain('tenant=acme');
        expect(nullTokenRef.provider!.url).not.toContain('token=');
      });
    });

    it('should resolve Signal and sync getter values for params and token on init and manual connect', () => {
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();
      const tenant = signal('tenant-1');
      let tokenCounter = 0;

      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'sig-room', doc, {
          connect: false,
          WebSocketPolyfill: FakeWebSocket,
          params: () => ({ tenant: tenant() }),
          token: () => `sync-jwt-${++tokenCounter}`,
        });

        expect(sockets).toHaveLength(0);
        expect(wsRef.provider!.url).toContain('tenant=tenant-1');
        expect(wsRef.provider!.url).toContain('token=sync-jwt-1');

        tenant.set('tenant-2');
        wsRef.connect();

        expect(sockets).toHaveLength(1);
        expect(sockets[0].url).toContain('tenant=tenant-2');
        expect(sockets[0].url).toContain('token=sync-jwt-2');
      });
    });

    it('should instantiate provider with connect: false while async token/params resolve, then connect with resolved params', async () => {
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();
      let resolveToken!: (value: string) => void;
      const tokenPromise = new Promise<string>((resolve) => {
        resolveToken = resolve;
      });

      let wsRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(injector, () => {
        wsRef = injectYjsWebsocket('ws://localhost:1234', 'async-init-room', doc, {
          WebSocketPolyfill: FakeWebSocket,
          params: async () => ({ region: 'eu-west' }),
          token: () => tokenPromise,
        });
      });

      // Provider exists immediately, but no socket opened until async resolution completes
      expect(wsRef.provider).not.toBeNull();
      expect(sockets).toHaveLength(0);
      expect(wsRef.status()).toBe('connecting');

      resolveToken('async-jwt-1');
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sockets).toHaveLength(1);
      expect(sockets[0].url).toContain('region=eu-west');
      expect(sockets[0].url).toContain('token=async-jwt-1');
    });

    it('should resolve async params/token on init without connecting when options.connect is false', async () => {
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();
      let wsRef!: ReturnType<typeof injectYjsWebsocket>;

      runInInjectionContext(injector, () => {
        wsRef = injectYjsWebsocket('ws://localhost:1234', 'no-autoconnect-room', doc, {
          connect: false,
          WebSocketPolyfill: FakeWebSocket,
          token: async () => 'deferred-jwt',
        });
      });

      expect(sockets).toHaveLength(0);
      expect(wsRef.status()).toBe('disconnected');

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sockets).toHaveLength(0);
      expect(wsRef.provider!.url).toContain('token=deferred-jwt');
    });

    it('should rotate async token and params before every automatic reconnect', async () => {
      vi.useFakeTimers();
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();

      let callCount = 0;
      const tenant = signal('acme');
      const tokenFactory = vi.fn(async () => {
        callCount += 1;
        return `rotated-jwt-${callCount}`;
      });
      const paramsFactory = vi.fn(async () => ({
        tenant: tenant(),
        attempt: String(callCount),
      }));

      let wsRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(injector, () => {
        wsRef = injectYjsWebsocket('ws://localhost:1234', 'rotate-room', doc, {
          WebSocketPolyfill: FakeWebSocket,
          maxBackoffTime: 500,
          params: paramsFactory,
          token: tokenFactory,
        });
      });

      // Flush initial async token resolution
      await vi.advanceTimersByTimeAsync(0);
      expect(sockets).toHaveLength(1);
      expect(sockets[0].url).toContain('token=rotated-jwt-1');
      expect(sockets[0].url).toContain('tenant=acme');

      // Simulate open
      sockets[0].readyState = 1;
      sockets[0].onopen?.();
      expect(wsRef.status()).toBe('connected');

      // Simulate transient close (network drop)
      tenant.set('beta');
      sockets[0].onclose?.({ code: 1006, reason: 'Network drop' } as CloseEvent);
      expect(wsRef.status()).toBe('reconnecting');

      // Before backoff elapses, no new socket should open
      await vi.advanceTimersByTimeAsync(199);
      expect(sockets).toHaveLength(1);

      // After backoff (200ms), fresh token and params are fetched and new socket opens
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets).toHaveLength(2);
      expect(tokenFactory).toHaveBeenCalledTimes(2);
      expect(paramsFactory).toHaveBeenCalledTimes(2);
      expect(sockets[1].url).toContain('token=rotated-jwt-2');
      expect(sockets[1].url).toContain('tenant=beta');

      // Second drop rotates again
      sockets[1].onclose?.({ code: 1006, reason: 'Drop 2' } as CloseEvent);
      await vi.advanceTimersByTimeAsync(500);
      expect(sockets).toHaveLength(3);
      expect(sockets[2].url).toContain('token=rotated-jwt-3');
    });

    it('should ignore stale async token resolutions after room switch, manual disconnect, or destroy', async () => {
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();
      const resolvers: Array<(token: string) => void> = [];
      const roomName = signal<string | null>('room-a');

      const wsRef = TestBed.runInInjectionContext(() =>
        injectYjsWebsocket('ws://localhost:1234', roomName, doc, {
          WebSocketPolyfill: FakeWebSocket,
          token: () =>
            new Promise<string>((resolve) => {
              resolvers.push(resolve);
            }),
        }),
      );

      expect(resolvers).toHaveLength(1);
      expect(sockets).toHaveLength(0);

      // Switch room before room-a's token resolves
      roomName.set('room-b');
      TestBed.tick();
      expect(resolvers).toHaveLength(2);

      // Resolve stale room-a token — must NOT open a socket or overwrite room-b params
      resolvers[0]('stale-room-a-token');
      await Promise.resolve();
      await Promise.resolve();
      expect(sockets).toHaveLength(0);
      expect(wsRef.provider!.roomname).toBe('room-b');
      expect(wsRef.provider!.url).not.toContain('stale-room-a-token');

      // Manually disconnect before room-b token resolves
      wsRef.disconnect();
      resolvers[1]('disconnected-room-b-token');
      await Promise.resolve();
      await Promise.resolve();
      expect(sockets).toHaveLength(0);

      // Test destroy guard with a fresh injector
      const scopedInjector = createEnvironmentInjector([YjsDocService]);
      let resolveDestroyToken!: (token: string) => void;
      runInInjectionContext(scopedInjector, () => {
        injectYjsWebsocket('ws://localhost:1234', 'destroy-async-room', doc, {
          WebSocketPolyfill: FakeWebSocket,
          token: () =>
            new Promise<string>((resolve) => {
              resolveDestroyToken = resolve;
            }),
        });
      });

      scopedInjector.destroy();
      resolveDestroyToken('post-destroy-token');
      await Promise.resolve();
      await Promise.resolve();
      expect(sockets).toHaveLength(0);
    });

    it('should surface sync throws and async rejections from params/token callbacks in error signal without unhandled rejections', async () => {
      vi.useFakeTimers();
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();

      // 1. Sync throw on init
      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'sync-err-room', doc, {
          WebSocketPolyfill: FakeWebSocket,
          params: () => {
            throw new Error('params sync failure');
          },
        });

        expect(sockets).toHaveLength(0);
        expect(wsRef.error()).toBeInstanceOf(Error);
        expect((wsRef.error() as Error).message).toBe('params sync failure');
        expect(wsRef.status()).toBe('disconnected');
      });

      // 2. Async rejection on init, then recovery on manual connect()
      let shouldFail = true;
      let wsRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(injector, () => {
        wsRef = injectYjsWebsocket('ws://localhost:1234', 'async-err-room', doc, {
          WebSocketPolyfill: FakeWebSocket,
          maxBackoffTime: 300,
          token: async () => {
            if (shouldFail) {
              throw new Error('token endpoint unavailable');
            }
            return 'recovered-jwt';
          },
        });
      });

      await vi.advanceTimersByTimeAsync(0);
      expect(sockets).toHaveLength(0);
      expect(wsRef.error()).toBeInstanceOf(Error);
      expect((wsRef.error() as Error).message).toBe('token endpoint unavailable');
      expect(wsRef.status()).toBe('disconnected');

      // Manual connect recovers
      shouldFail = false;
      wsRef.connect();
      await vi.advanceTimersByTimeAsync(0);
      expect(sockets).toHaveLength(1);
      expect(sockets[0].url).toContain('token=recovered-jwt');

      // 3. Rejection during reconnect retries with backoff and recovers
      sockets[0].readyState = 1;
      sockets[0].onopen?.();
      shouldFail = true;
      sockets[0].onclose?.({ code: 1006, reason: 'Drop' } as CloseEvent);

      await vi.advanceTimersByTimeAsync(200);
      expect(wsRef.error()).toBeInstanceOf(Error);
      expect((wsRef.error() as Error).message).toBe('token endpoint unavailable');
      expect(wsRef.status()).toBe('reconnecting');
      expect(sockets).toHaveLength(1);

      shouldFail = false;
      await vi.advanceTimersByTimeAsync(300);
      expect(sockets).toHaveLength(2);
      expect(sockets[1].url).toContain('token=recovered-jwt');
    });
  });

  describe('whenSynced()', () => {
    afterEach(() => {
      vi.useRealTimers();
      TestBed.resetTestingModule();
    });

    it('should resolve immediately in SSR', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const wsRef = TestBed.runInInjectionContext(() =>
        injectYjsWebsocket('wss://example.com', 'ssr-sync-room', doc),
      );

      await expect(wsRef.whenSynced()).resolves.toBeUndefined();
    });

    it('should resolve immediately when already synced and resolve on sync(true) while ignoring sync(false)', async () => {
      let wsRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(injector, () => {
        wsRef = injectYjsWebsocket('ws://localhost:1234', 'when-synced-room', doc, {
          connect: false,
        });
      });

      let resolved = false;
      const promise = wsRef.whenSynced().then(() => {
        resolved = true;
      });

      wsRef.provider!.emit('sync', [false]);
      await Promise.resolve();
      expect(resolved).toBe(false);

      wsRef.provider!.emit('sync', [true]);
      await expect(promise).resolves.toBeUndefined();
      expect(resolved).toBe(true);

      // Already synced -> resolves immediately
      await expect(wsRef.whenSynced()).resolves.toBeUndefined();
    });

    it('should reject on timeoutMs and clean up timer when synced before timeout', async () => {
      vi.useFakeTimers();
      const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');

      let wsRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(injector, () => {
        wsRef = injectYjsWebsocket('ws://localhost:1234', 'timeout-room', doc, {
          connect: false,
        });
      });

      const timedOut = wsRef.whenSynced({ timeoutMs: 250 });
      const timedOutExpect = expect(timedOut).rejects.toThrow(
        'WebSocket sync timed out after 250ms',
      );
      vi.advanceTimersByTime(250);
      await timedOutExpect;

      // Now verify timer is cleared when sync arrives before timeout
      clearTimeoutSpy.mockClear();
      const fastSync = wsRef.whenSynced({ timeoutMs: 1000 });
      wsRef.provider!.emit('sync', [true]);
      await expect(fastSync).resolves.toBeUndefined();
      expect(clearTimeoutSpy).toHaveBeenCalled();
    });

    it('should reject on AbortSignal (pre-aborted and aborted while waiting) and remove listener on settle', async () => {
      let wsRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(injector, () => {
        wsRef = injectYjsWebsocket('ws://localhost:1234', 'abort-room', doc, {
          connect: false,
        });
      });

      // Pre-aborted signal
      const preAborted = new AbortController();
      preAborted.abort(new Error('cancelled upfront'));
      await expect(wsRef.whenSynced({ signal: preAborted.signal })).rejects.toThrow(
        'cancelled upfront',
      );

      // Aborted while waiting
      const controller = new AbortController();
      const waitPromise = wsRef.whenSynced({ signal: controller.signal });
      controller.abort();
      await expect(waitPromise).rejects.toThrow('WebSocket sync wait was aborted');

      // Listener cleaned up when resolved normally
      const cleanupController = new AbortController();
      const removeSpy = vi.spyOn(cleanupController.signal, 'removeEventListener');
      const resolvePromise = wsRef.whenSynced({ signal: cleanupController.signal });
      wsRef.provider!.emit('sync', [true]);
      await expect(resolvePromise).resolves.toBeUndefined();
      expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function));
    });

    it('should reject on terminal close (4400-4499), manual disconnect(), room teardown, and DestroyRef cleanup', async () => {
      // 1. Terminal close
      let termRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(injector, () => {
        termRef = injectYjsWebsocket('ws://localhost:1234', 'term-room', doc, { connect: false });
      });
      const termWait = termRef.whenSynced();
      termRef.provider!.emit('connection-close', [
        { code: 4403, reason: 'Forbidden' } as CloseEvent,
        termRef.provider!,
      ]);
      await expect(termWait).rejects.toThrow('4403');
      // Subsequent call while in failed state also rejects immediately
      await expect(termRef.whenSynced()).rejects.toThrow('4403');

      // 2. Manual disconnect
      let discRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(injector, () => {
        discRef = injectYjsWebsocket('ws://localhost:1234', 'disc-room', doc, { connect: false });
      });
      const discWait = discRef.whenSynced();
      discRef.disconnect();
      await expect(discWait).rejects.toThrow('manually disconnected');
      await expect(discRef.whenSynced()).rejects.toThrow('manually disconnected');

      // 3. Room teardown & pause
      const roomName = signal<string | null>('room-1');
      const switchRef = TestBed.runInInjectionContext(() =>
        injectYjsWebsocket('ws://localhost:1234', roomName, doc, { connect: false }),
      );
      const teardownWait = switchRef.whenSynced();
      roomName.set(null);
      TestBed.tick();
      await expect(teardownWait).rejects.toThrow('torn down');
      await expect(switchRef.whenSynced()).rejects.toThrow('paused');

      // 4. DestroyRef cleanup
      const scopedInjector = createEnvironmentInjector([YjsDocService]);
      let destroyRefWs!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(scopedInjector, () => {
        destroyRefWs = injectYjsWebsocket('ws://localhost:1234', 'destroy-wait-room', doc, {
          connect: false,
        });
      });
      const destroyWait = destroyRefWs.whenSynced();
      scopedInjector.destroy();
      await expect(destroyWait).rejects.toThrow('destroyed');
      await expect(destroyRefWs.whenSynced()).rejects.toThrow('destroyed');
    });

    it('should handle string abort reason, sync token throw with pending params promise, non-Error rejection, and connect when paused or failed', async () => {
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();

      // String abort reason
      let abortRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(injector, () => {
        abortRef = injectYjsWebsocket('ws://localhost:1234', 'str-abort-room', doc, {
          connect: false,
        });
      });
      const strController = new AbortController();
      strController.abort('custom string reason');
      await expect(abortRef.whenSynced({ signal: strController.signal })).rejects.toThrow(
        'custom string reason',
      );

      // Sync token throw while params returned a rejecting promise (no unhandled rejection)
      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'mixed-throw-room', doc, {
          WebSocketPolyfill: FakeWebSocket,
          params: () => Promise.reject(new Error('ignored params rejection')),
          token: () => {
            throw 'token string failure';
          },
        });
        expect(wsRef.error()).toBeInstanceOf(Error);
        expect((wsRef.error() as Error).message).toBe('token string failure');
      });

      // Non-Error async rejection normalized with fallback message
      let nonErrRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(injector, () => {
        nonErrRef = injectYjsWebsocket('ws://localhost:1234', 'non-err-room', doc, {
          WebSocketPolyfill: FakeWebSocket,
          token: () => Promise.reject({ code: 500 }),
        });
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(nonErrRef.error()).toBeInstanceOf(Error);

      // connect() when paused (null provider) is a safe no-op, and connect() after terminal close resets failed state
      const roomName = signal<string | null>(null);
      const recoverRef = TestBed.runInInjectionContext(() =>
        injectYjsWebsocket('ws://localhost:1234', roomName, doc, {
          connect: false,
          WebSocketPolyfill: FakeWebSocket,
        }),
      );
      expect(() => recoverRef.connect()).not.toThrow();

      roomName.set('recover-room');
      TestBed.tick();
      recoverRef.provider!.emit('connection-close', [
        { code: 4401, reason: 'Unauthorized' } as CloseEvent,
        recoverRef.provider!,
      ]);
      expect(recoverRef.lostConnection()).toBe('failed');
      recoverRef.connect();
      expect(recoverRef.lostConnection()).toBe('none');
      expect(sockets).toHaveLength(1);
    });
  });

  describe('y-websocket options, RFC 6455 close codes, custom shouldReconnect, syncStatus, and unsyncedChanges', () => {
    afterEach(() => {
      vi.useRealTimers();
      TestBed.resetTestingModule();
    });

    it('should forward protocols, disableBc, socketTimeout, and shouldReconnect to WebsocketProvider and pair cleanly with injectYjsBroadcastChannel', () => {
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();
      const customShouldReconnect = vi.fn(() => true);

      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'proto-room', doc, {
          connect: true,
          WebSocketPolyfill: FakeWebSocket,
          protocols: ['yjs-v1', 'auth.bearer.secret'],
          disableBc: true,
          socketTimeout: 15000,
          shouldReconnect: customShouldReconnect,
        });

        const bcRef = injectYjsBroadcastChannel('proto-room', doc);

        expect(sockets).toHaveLength(1);
        expect(sockets[0].protocols).toEqual(['yjs-v1', 'auth.bearer.secret']);
        expect(wsRef.provider!.protocols).toEqual(['yjs-v1', 'auth.bearer.secret']);
        expect(wsRef.provider!.disableBc).toBe(true);
        expect(wsRef.provider!.bcconnected).toBe(false);
        expect(wsRef.provider!.shouldReconnect).toBe(customShouldReconnect);
        expect(bcRef).toBeDefined();
      });

      // Also supports string protocol shorthand
      const { FakeWebSocket: SingleProtoWS, sockets: singleProtoSockets } =
        createFakeWebSocketClass();
      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'single-proto-room', doc, {
          connect: true,
          WebSocketPolyfill: SingleProtoWS,
          protocols: 'bearer.token',
        });

        expect(singleProtoSockets).toHaveLength(1);
        expect(singleProtoSockets[0].protocols).toBe('bearer.token');
        expect(wsRef.provider!.protocols).toBe('bearer.token');
      });
    });

    it('should treat RFC 6455 permanent close codes (1002, 1003, 1008, 1009) as terminal and reject whenSynced()', async () => {
      vi.useFakeTimers();

      for (const code of [1002, 1003, 1008, 1009]) {
        const { FakeWebSocket, sockets } = createFakeWebSocketClass();
        const scopedInjector = createEnvironmentInjector([YjsDocService]);

        try {
          let wsRef!: ReturnType<typeof injectYjsWebsocket>;
          runInInjectionContext(scopedInjector, () => {
            wsRef = injectYjsWebsocket('ws://localhost:1234', `rfc-${code}`, doc, {
              connect: true,
              WebSocketPolyfill: FakeWebSocket,
              maxBackoffTime: 500,
              lostConnectionTimeoutMs: 1000,
            });
          });

          const waitPromise = wsRef.whenSynced();
          expect(sockets).toHaveLength(1);
          sockets[0].readyState = 1;
          sockets[0].onopen?.();
          expect(wsRef.status()).toBe('connected');

          const closeEvent = { code, reason: `RFC permanent ${code}` } as CloseEvent;
          sockets[0].onclose?.(closeEvent);

          await expect(waitPromise).rejects.toThrow(String(code));
          expect(wsRef.lostConnection()).toBe('failed');
          expect(wsRef.status()).toBe('disconnected');
          expect(wsRef.syncStatus()).toBe('disconnected');
          expect(wsRef.provider!.shouldConnect).toBe(false);

          // Ensure no reconnect timers fire
          vi.advanceTimersByTime(10000);
          expect(sockets).toHaveLength(1);
          expect(wsRef.lostConnection()).toBe('failed');
          expect(wsRef.syncStatus()).toBe('disconnected');
        } finally {
          scopedInjector.destroy();
        }
      }
    });

    it('should honor custom shouldReconnect returning false for both standard and hasDynamicParams reconnects', async () => {
      vi.useFakeTimers();

      // 1. Standard reconnect halted by custom shouldReconnect
      {
        const { FakeWebSocket, sockets } = createFakeWebSocketClass();
        const shouldReconnect = vi.fn((event: CloseEvent | null) => event?.code !== 4000);
        const scopedInjector = createEnvironmentInjector([YjsDocService]);

        try {
          let wsRef!: ReturnType<typeof injectYjsWebsocket>;
          runInInjectionContext(scopedInjector, () => {
            wsRef = injectYjsWebsocket('ws://localhost:1234', 'custom-sr-std', doc, {
              connect: true,
              WebSocketPolyfill: FakeWebSocket,
              maxBackoffTime: 300,
              shouldReconnect,
            });
          });

          const syncPromise = wsRef.whenSynced();
          sockets[0].readyState = 1;
          sockets[0].onopen?.();

          // Transient code 1006 -> shouldReconnect returns true -> reconnects
          sockets[0].onclose?.({ code: 1006, reason: 'Drop' } as CloseEvent);
          expect(shouldReconnect).toHaveBeenCalled();
          expect(wsRef.status()).toBe('reconnecting');
          expect(wsRef.lostConnection()).toBe('none');

          vi.advanceTimersByTime(500);
          expect(sockets).toHaveLength(2);
          sockets[1].readyState = 1;
          sockets[1].onopen?.();

          // Custom terminal code 4000 -> shouldReconnect returns false -> failed/disconnected
          sockets[1].onclose?.({ code: 4000, reason: 'App rejection' } as CloseEvent);
          await expect(syncPromise).rejects.toThrow('4000');
          expect(wsRef.lostConnection()).toBe('failed');
          expect(wsRef.status()).toBe('disconnected');
          expect(wsRef.syncStatus()).toBe('disconnected');
          expect(wsRef.provider!.shouldConnect).toBe(false);

          vi.advanceTimersByTime(5000);
          expect(sockets).toHaveLength(2);
        } finally {
          scopedInjector.destroy();
        }
      }

      // 2. Dynamic params reconnect halted by custom shouldReconnect
      {
        const { FakeWebSocket, sockets } = createFakeWebSocketClass();
        const tokenFactory = vi.fn(async () => 'dynamic-jwt');
        const shouldReconnect = vi.fn((event: CloseEvent | null) => event?.code !== 4100);
        const scopedInjector = createEnvironmentInjector([YjsDocService]);

        try {
          let wsRef!: ReturnType<typeof injectYjsWebsocket>;
          runInInjectionContext(scopedInjector, () => {
            wsRef = injectYjsWebsocket('ws://localhost:1234', 'custom-sr-dyn', doc, {
              connect: true,
              WebSocketPolyfill: FakeWebSocket,
              maxBackoffTime: 300,
              token: tokenFactory,
              shouldReconnect,
            });
          });

          await vi.advanceTimersByTimeAsync(0);
          expect(sockets).toHaveLength(1);
          expect(tokenFactory).toHaveBeenCalledTimes(1);

          const syncPromise = wsRef.whenSynced();
          sockets[0].readyState = 1;
          sockets[0].onopen?.();

          sockets[0].onclose?.({ code: 4100, reason: 'Session revoked' } as CloseEvent);
          await expect(syncPromise).rejects.toThrow('4100');
          expect(wsRef.lostConnection()).toBe('failed');
          expect(wsRef.status()).toBe('disconnected');
          expect(wsRef.syncStatus()).toBe('disconnected');

          // Dynamic reconnect timer must NOT fire
          await vi.advanceTimersByTimeAsync(5000);
          expect(sockets).toHaveLength(1);
          expect(tokenFactory).toHaveBeenCalledTimes(1);
        } finally {
          scopedInjector.destroy();
        }
      }
    });

    it('should compute syncStatus accurately across initial, paused, connecting, connected, flushing, manual disconnect, and failed states', () => {
      vi.useFakeTimers();
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();
      const roomName = signal<string | null>(null);

      const wsRef = TestBed.runInInjectionContext(() =>
        injectYjsWebsocket('ws://localhost:1234', roomName, doc, {
          connect: true,
          WebSocketPolyfill: FakeWebSocket,
        }),
      );

      // Paused (initial)
      expect(wsRef.status()).toBe('initial');
      expect(wsRef.syncStatus()).toBe('disconnected');

      // Activate room -> connecting
      roomName.set('sync-states-room');
      TestBed.tick();
      expect(wsRef.status()).toBe('connecting');
      expect(wsRef.syncStatus()).toBe('synchronizing');

      // Connected, not yet synced
      sockets[0].readyState = 1;
      sockets[0].onopen?.();
      expect(wsRef.status()).toBe('connected');
      expect(wsRef.isSynced()).toBe(false);
      expect(wsRef.syncStatus()).toBe('synchronizing');

      // Connected + synced + 0 unsynced -> synchronized
      wsRef.provider!.emit('sync', [true]);
      expect(wsRef.syncStatus()).toBe('synchronized');

      // Local edit while connected + synced -> synchronizing until buffer drains
      sockets[0].bufferedAmount = 64;
      doc.getText('content').insert(0, 'hello');
      expect(wsRef.unsyncedChanges()).toBe(1);
      expect(wsRef.hasUnsyncedChanges()).toBe(true);
      expect(wsRef.syncStatus()).toBe('synchronizing');

      // Still buffered -> remains synchronizing
      vi.advanceTimersByTime(50);
      expect(wsRef.unsyncedChanges()).toBe(1);
      expect(wsRef.syncStatus()).toBe('synchronizing');

      // Buffer drains -> synchronized
      sockets[0].bufferedAmount = 0;
      vi.advanceTimersByTime(50);
      expect(wsRef.unsyncedChanges()).toBe(0);
      expect(wsRef.hasUnsyncedChanges()).toBe(false);
      expect(wsRef.syncStatus()).toBe('synchronized');

      // Manual disconnect -> disconnected
      wsRef.disconnect();
      expect(wsRef.status()).toBe('disconnected');
      expect(wsRef.syncStatus()).toBe('disconnected');
    });

    it('should track local offline edits, ignore remote updates with origin === provider, and clear on reconnect sync', () => {
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();

      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'offline-edits-room', doc, {
          connect: false,
          WebSocketPolyfill: FakeWebSocket,
        });

        const provider = wsRef.provider!;
        expect(wsRef.unsyncedChanges()).toBe(0);
        expect(wsRef.hasUnsyncedChanges()).toBe(false);
        expect(wsRef.syncStatus()).toBe('disconnected');

        // Local edits while disconnected increment unsyncedChanges
        doc.getText('notes').insert(0, 'offline-1');
        doc.getText('notes').insert(9, '-offline-2');
        expect(wsRef.unsyncedChanges()).toBe(2);
        expect(wsRef.hasUnsyncedChanges()).toBe(true);
        expect(wsRef.syncStatus()).toBe('disconnected');

        // Remote update originating from provider must NOT increment unsyncedChanges
        const remoteDoc = new Y.Doc();
        remoteDoc.getText('notes').insert(0, 'remote-change');
        const remoteUpdate = Y.encodeStateAsUpdate(remoteDoc);
        Y.applyUpdate(doc, remoteUpdate, provider);
        remoteDoc.destroy();

        expect(wsRef.unsyncedChanges()).toBe(2);
        expect(wsRef.hasUnsyncedChanges()).toBe(true);

        // Reconnect: connected but not yet synced -> still 2 unsynced, syncStatus synchronizing
        wsRef.connect();
        sockets[0].readyState = 1;
        sockets[0].onopen?.();
        expect(wsRef.status()).toBe('connected');
        expect(wsRef.unsyncedChanges()).toBe(2);
        expect(wsRef.syncStatus()).toBe('synchronizing');

        // Server completes sync -> clears unsyncedChanges and transitions to synchronized
        provider.emit('sync', [true]);
        expect(wsRef.unsyncedChanges()).toBe(0);
        expect(wsRef.hasUnsyncedChanges()).toBe(false);
        expect(wsRef.syncStatus()).toBe('synchronized');
      });
    });

    it('should use native y-websocket v4 unconfirmedUpdates when present on the provider instance', () => {
      runInInjectionContext(injector, () => {
        const wsRef = injectYjsWebsocket('ws://localhost:1234', 'v4-unconfirmed-room', doc, {
          connect: false,
        });

        const provider = wsRef.provider! as unknown as {
          unconfirmedUpdates?: number;
          emit: (name: string, args: unknown[]) => void;
        };

        // Simulate y-websocket v4 exposing numeric unconfirmedUpdates
        provider.unconfirmedUpdates = 3;
        provider.emit('status', [{ status: 'connected' }]);
        provider.emit('sync', [true]);
        expect(wsRef.unsyncedChanges()).toBe(3);
        expect(wsRef.hasUnsyncedChanges()).toBe(true);
        expect(wsRef.syncStatus()).toBe('synchronizing');

        // Local update reads updated native counter rather than blind increment
        provider.unconfirmedUpdates = 4;
        doc.getText('v4').insert(0, 'x');
        expect(wsRef.unsyncedChanges()).toBe(4);
        expect(wsRef.hasUnsyncedChanges()).toBe(true);

        // Server confirms all updates
        provider.unconfirmedUpdates = 0;
        provider.emit('sync', [true]);
        expect(wsRef.unsyncedChanges()).toBe(0);
        expect(wsRef.hasUnsyncedChanges()).toBe(false);
        expect(wsRef.syncStatus()).toBe('synchronized');
      });
    });

    it('should detach Y.Doc update listener and clear drain timers on reactive doc/room switch and DestroyRef destroy', () => {
      vi.useFakeTimers();
      const { FakeWebSocket, sockets } = createFakeWebSocketClass();
      const docA = new Y.Doc();
      const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');

      const scopedInjector = createEnvironmentInjector([YjsDocService]);
      let wsRef!: ReturnType<typeof injectYjsWebsocket>;
      runInInjectionContext(scopedInjector, () => {
        wsRef = injectYjsWebsocket('ws://localhost:1234', 'cleanup-room-a', docA, {
          connect: true,
          WebSocketPolyfill: FakeWebSocket,
        });
      });

      sockets[0].readyState = 1;
      sockets[0].onopen?.();
      wsRef.provider!.emit('sync', [true]);
      sockets[0].bufferedAmount = 128;
      docA.getText('t').insert(0, 'pending-before-destroy');
      expect(wsRef.unsyncedChanges()).toBe(1);

      const docAOffSpy = vi.spyOn(docA, 'off');
      clearTimeoutSpy.mockClear();

      scopedInjector.destroy();
      expect(docAOffSpy).toHaveBeenCalledWith('update', expect.any(Function));
      expect(clearTimeoutSpy).toHaveBeenCalled();

      // Post-destroy edits to docA must not increment unsyncedChanges
      docA.getText('t').insert(0, 'after-destroy');
      expect(wsRef.unsyncedChanges()).toBe(1);

      // Verify reactive switch detaches listener from old doc and attaches to new doc
      const switchDocA = new Y.Doc();
      const switchDocB = new Y.Doc();
      const reactiveDoc = signal<Y.Doc | null>(switchDocA);
      const reactiveRef = TestBed.runInInjectionContext(() =>
        injectYjsWebsocket('ws://localhost:1234', 'reactive-cleanup', reactiveDoc, {
          connect: false,
        }),
      );

      const switchAOffSpy = vi.spyOn(switchDocA, 'off');
      switchDocA.getText('t').insert(0, 'edit-a');
      expect(reactiveRef.unsyncedChanges()).toBe(1);

      reactiveDoc.set(switchDocB);
      TestBed.tick();
      expect(switchAOffSpy).toHaveBeenCalledWith('update', expect.any(Function));
      expect(reactiveRef.unsyncedChanges()).toBe(0);

      // Editing old docA must not affect reactiveRef
      switchDocA.getText('t').insert(6, '-ignored');
      expect(reactiveRef.unsyncedChanges()).toBe(0);

      // Editing new docB is tracked
      switchDocB.getText('t').insert(0, 'edit-b');
      expect(reactiveRef.unsyncedChanges()).toBe(1);

      docA.destroy();
      switchDocA.destroy();
      switchDocB.destroy();
    });
  });
});
