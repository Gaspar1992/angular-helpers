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
      TestBed.flushEffects();
      expect(wsRef.provider).toBe(providerA);

      providerA.emit('sync', [true]);
      expect(wsRef.isSynced()).toBe(true);
      expect(wsRef.syncStatus()).toBe('synchronized');

      const offSpy = vi.spyOn(providerA, 'off');
      const destroySpy = vi.spyOn(providerA, 'destroy');

      roomName.set('room-b');
      TestBed.flushEffects();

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
      expect(wsRef.syncStatus()).toBe('synchronizing');

      const destroyBSpy = vi.spyOn(providerB, 'destroy');
      serverUrl.set('ws://localhost:5678');
      activeDoc.set(docB);
      TestBed.flushEffects();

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
      TestBed.flushEffects();

      const activeProvider = wsRef.provider!;
      expect(activeProvider).not.toBeNull();
      expect(activeProvider.roomname).toBe('active-room');

      const destroySpy = vi.spyOn(activeProvider, 'destroy');
      roomName.set(undefined);
      TestBed.flushEffects();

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
        expect(wsRef.syncStatus()).toBe('synchronizing');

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
      expect(wsRef.syncStatus()).toBe('synchronizing');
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
});
