import {
  computed,
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { YJS_DOC, YjsDocService } from '@angular-helpers/yjs';

export type YjsWebsocketStatus =
  | 'initial'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

export type YjsWebsocketLostConnectionEvent = 'none' | 'lost' | 'restored' | 'failed';

export type YjsWebsocketSyncStatus = 'synchronizing' | 'synchronized';

export type YjsWebsocketReactiveInput<T> = T | Signal<T> | (() => T);

export interface YjsWebsocketOptions {
  params?: Record<string, string>;
  awareness?: unknown;
  connect?: boolean;
  resyncInterval?: number;
  maxBackoffTime?: number;
  WebSocketPolyfill?: typeof WebSocket;
  /**
   * Milliseconds to wait while disconnected or reconnecting before transitioning
   * `lostConnection` to `'lost'` (default: 5000).
   */
  lostConnectionTimeoutMs?: number;
}

export interface YjsWebsocketRef {
  /** Signal reflecting current connection status ('initial' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected') */
  readonly status: Signal<YjsWebsocketStatus>;
  /** Signal reflecting whether initial document synchronization has completed */
  readonly isSynced: Signal<boolean>;
  /** Signal reflecting document synchronization state ('synchronizing' | 'synchronized') */
  readonly syncStatus: Signal<YjsWebsocketSyncStatus>;
  /** Signal reflecting the latest WebSocket connection error, or null when healthy */
  readonly error: Signal<Event | Error | null>;
  /** Signal reflecting the latest WebSocket CloseEvent, or null */
  readonly lastCloseEvent: Signal<CloseEvent | null>;
  /** Signal reflecting the number of consecutive reconnect attempts */
  readonly reconnectAttempts: Signal<number>;
  /** Signal reflecting lost-connection lifecycle ('none' | 'lost' | 'restored' | 'failed') */
  readonly lostConnection: Signal<YjsWebsocketLostConnectionEvent>;
  /** Reactive signal holding the current active WebsocketProvider instance, or null */
  readonly providerSignal: Signal<WebsocketProvider | null>;
  /** The current active y-websocket WebsocketProvider instance, or null in SSR or when paused */
  readonly provider: WebsocketProvider | null;
  /** Manually establish connection */
  connect(): void;
  /** Manually disconnect from server */
  disconnect(): void;
}

const DEFAULT_LOST_CONNECTION_TIMEOUT_MS = 5000;

function resolveInput<T>(input: YjsWebsocketReactiveInput<T>): T {
  return typeof input === 'function' ? (input as () => T)() : input;
}

function isTerminalCloseCode(event: CloseEvent | null): boolean {
  return event !== null && event.code >= 4400 && event.code < 4500;
}

/**
 * Reactive Angular adapter for y-websocket provider.
 * Connects a Y.Doc to a WebSocket server and exposes connection status, sync state,
 * error details, and lost-connection lifecycle as Signals.
 * Supports static values or reactive Signals/getters for `serverUrl`, `roomName`, and `doc`.
 * SSR-safe: returns an inert disconnected ref when WebSocket is unavailable.
 */
export function injectYjsWebsocket(
  serverUrl: YjsWebsocketReactiveInput<string | null | undefined>,
  roomName: YjsWebsocketReactiveInput<string | null | undefined>,
  doc?: YjsWebsocketReactiveInput<Y.Doc | null | undefined>,
  options?: YjsWebsocketOptions,
): YjsWebsocketRef {
  const destroyRef = inject(DestroyRef);
  const platformId = inject(PLATFORM_ID, { optional: true });
  const defaultDoc =
    doc === undefined ? (inject(YJS_DOC, { optional: true }) ?? inject(YjsDocService).doc) : null;

  const isBrowser = platformId ? isPlatformBrowser(platformId) : typeof window !== 'undefined';
  const hasWebSocket =
    (isBrowser && typeof WebSocket !== 'undefined') || Boolean(options?.WebSocketPolyfill);

  if (!hasWebSocket) {
    const statusSig = signal<YjsWebsocketStatus>('disconnected');
    const isSyncedSig = signal<boolean>(false);
    const syncStatusSig = computed<YjsWebsocketSyncStatus>(() =>
      isSyncedSig() ? 'synchronized' : 'synchronizing',
    );
    const errorSig = signal<Event | Error | null>(null);
    const lastCloseEventSig = signal<CloseEvent | null>(null);
    const reconnectAttemptsSig = signal<number>(0);
    const lostConnectionSig = signal<YjsWebsocketLostConnectionEvent>('none');
    const providerSig = signal<WebsocketProvider | null>(null);

    return {
      status: statusSig.asReadonly(),
      isSynced: isSyncedSig.asReadonly(),
      syncStatus: syncStatusSig,
      error: errorSig.asReadonly(),
      lastCloseEvent: lastCloseEventSig.asReadonly(),
      reconnectAttempts: reconnectAttemptsSig.asReadonly(),
      lostConnection: lostConnectionSig.asReadonly(),
      providerSignal: providerSig.asReadonly(),
      provider: null,
      connect() {},
      disconnect() {},
    };
  }

  const lostConnectionTimeoutMs = Math.max(
    0,
    options?.lostConnectionTimeoutMs ?? DEFAULT_LOST_CONNECTION_TIMEOUT_MS,
  );

  const providerOptions: Omit<YjsWebsocketOptions, 'lostConnectionTimeoutMs'> | undefined = options
    ? (({ lostConnectionTimeoutMs: _ignored, ...rest }) => rest)(options)
    : undefined;

  const statusSig = signal<YjsWebsocketStatus>('initial');
  const isSyncedSig = signal<boolean>(false);
  const syncStatusSig = computed<YjsWebsocketSyncStatus>(() =>
    isSyncedSig() ? 'synchronized' : 'synchronizing',
  );
  const errorSig = signal<Event | Error | null>(null);
  const lastCloseEventSig = signal<CloseEvent | null>(null);
  const reconnectAttemptsSig = signal<number>(0);
  const lostConnectionSig = signal<YjsWebsocketLostConnectionEvent>('none');
  const providerSig = signal<WebsocketProvider | null>(null);

  let currentProvider: WebsocketProvider | null = null;
  let currentServerUrl: string | null | undefined = undefined;
  let currentRoomName: string | null | undefined = undefined;
  let currentDoc: Y.Doc | null | undefined = undefined;
  let hasInitialized = false;
  let hasConnectedOnce = false;
  let manualDisconnect = false;
  let lostTimer: ReturnType<typeof setTimeout> | null = null;

  const clearLostTimer = (): void => {
    if (lostTimer !== null) {
      clearTimeout(lostTimer);
      lostTimer = null;
    }
  };

  const startLostTimer = (): void => {
    if (lostTimer !== null || lostConnectionSig() === 'lost' || lostConnectionSig() === 'failed') {
      return;
    }
    lostTimer = setTimeout(() => {
      lostTimer = null;
      if (statusSig() !== 'connected' && !manualDisconnect) {
        lostConnectionSig.set('lost');
      }
    }, lostConnectionTimeoutMs);
  };

  const handleStatus = (event: { status: 'connecting' | 'connected' | 'disconnected' }): void => {
    if (event.status === 'connected') {
      manualDisconnect = false;
      clearLostTimer();
      const wasLost = lostConnectionSig() === 'lost';
      hasConnectedOnce = true;
      statusSig.set('connected');
      errorSig.set(null);
      reconnectAttemptsSig.set(0);
      if (wasLost) {
        lostConnectionSig.set('restored');
      }
      return;
    }

    if (event.status === 'connecting') {
      manualDisconnect = false;
      if (hasConnectedOnce || reconnectAttemptsSig() > 0) {
        statusSig.set('reconnecting');
        startLostTimer();
      } else {
        statusSig.set('connecting');
      }
      return;
    }

    isSyncedSig.set(false);
    if (manualDisconnect || lostConnectionSig() === 'failed') {
      clearLostTimer();
      statusSig.set('disconnected');
      return;
    }

    if ((currentProvider?.shouldConnect && hasConnectedOnce) || reconnectAttemptsSig() > 0) {
      statusSig.set('reconnecting');
      startLostTimer();
      return;
    }

    statusSig.set('disconnected');
  };

  const handleSync = (isSynced: boolean): void => {
    isSyncedSig.set(isSynced);
  };

  const handleConnectionError = (event: Event): void => {
    errorSig.set(event);
    const providerReconnects = currentProvider?.wsUnsuccessfulReconnects ?? 0;
    reconnectAttemptsSig.update((count) => Math.max(count + 1, providerReconnects));
    if (!manualDisconnect && lostConnectionSig() !== 'failed') {
      statusSig.set('reconnecting');
      startLostTimer();
    }
  };

  const handleConnectionClose = (event: CloseEvent | null): void => {
    lastCloseEventSig.set(event);
    isSyncedSig.set(false);

    if (manualDisconnect) {
      clearLostTimer();
      statusSig.set('disconnected');
      return;
    }

    if (isTerminalCloseCode(event)) {
      clearLostTimer();
      lostConnectionSig.set('failed');
      statusSig.set('disconnected');
      return;
    }

    const providerReconnects = currentProvider?.wsUnsuccessfulReconnects ?? 0;
    reconnectAttemptsSig.update((count) => Math.max(count + 1, providerReconnects));
    statusSig.set('reconnecting');
    startLostTimer();
  };

  const teardownProvider = (): void => {
    clearLostTimer();
    if (currentProvider) {
      currentProvider.off('status', handleStatus);
      currentProvider.off('sync', handleSync);
      currentProvider.off('connection-error', handleConnectionError);
      currentProvider.off('connection-close', handleConnectionClose);
      currentProvider.destroy();
      currentProvider = null;
      providerSig.set(null);
    }
  };

  const reconcile = (
    nextServerUrl: string | null | undefined,
    nextRoomName: string | null | undefined,
    nextDoc: Y.Doc | null | undefined,
  ): void => {
    if (
      hasInitialized &&
      nextServerUrl === currentServerUrl &&
      nextRoomName === currentRoomName &&
      nextDoc === currentDoc
    ) {
      return;
    }

    const hadProvider = currentProvider !== null;
    teardownProvider();

    currentServerUrl = nextServerUrl;
    currentRoomName = nextRoomName;
    currentDoc = nextDoc;
    hasInitialized = true;
    hasConnectedOnce = false;
    manualDisconnect = false;

    isSyncedSig.set(false);
    errorSig.set(null);
    lastCloseEventSig.set(null);
    reconnectAttemptsSig.set(0);
    lostConnectionSig.set('none');

    if (
      nextServerUrl === null ||
      nextServerUrl === undefined ||
      nextRoomName === null ||
      nextRoomName === undefined ||
      nextDoc === null ||
      nextDoc === undefined
    ) {
      statusSig.set(hadProvider ? 'disconnected' : 'initial');
      return;
    }

    const provider = new WebsocketProvider(
      nextServerUrl,
      nextRoomName,
      nextDoc,
      providerOptions as never,
    );

    currentProvider = provider;
    providerSig.set(provider);
    hasConnectedOnce = provider.wsconnected;

    statusSig.set(
      provider.wsconnected ? 'connected' : provider.wsconnecting ? 'connecting' : 'disconnected',
    );
    isSyncedSig.set(provider.synced);

    provider.on('status', handleStatus);
    provider.on('sync', handleSync);
    provider.on('connection-error', handleConnectionError);
    provider.on('connection-close', handleConnectionClose);
  };

  const resolveCurrentDoc = (): Y.Doc | null | undefined =>
    doc === undefined ? defaultDoc : resolveInput(doc);

  reconcile(resolveInput(serverUrl), resolveInput(roomName), resolveCurrentDoc());

  const hasReactiveInput =
    typeof serverUrl === 'function' || typeof roomName === 'function' || typeof doc === 'function';

  if (hasReactiveInput) {
    effect(() => {
      const nextServerUrl = resolveInput(serverUrl);
      const nextRoomName = resolveInput(roomName);
      const nextDoc = resolveCurrentDoc();
      untracked(() => {
        reconcile(nextServerUrl, nextRoomName, nextDoc);
      });
    });
  }

  destroyRef.onDestroy(() => {
    teardownProvider();
  });

  return {
    status: statusSig.asReadonly(),
    isSynced: isSyncedSig.asReadonly(),
    syncStatus: syncStatusSig,
    error: errorSig.asReadonly(),
    lastCloseEvent: lastCloseEventSig.asReadonly(),
    reconnectAttempts: reconnectAttemptsSig.asReadonly(),
    lostConnection: lostConnectionSig.asReadonly(),
    providerSignal: providerSig.asReadonly(),
    get provider(): WebsocketProvider | null {
      return currentProvider;
    },
    connect() {
      manualDisconnect = false;
      currentProvider?.connect();
    },
    disconnect() {
      manualDisconnect = true;
      clearLostTimer();
      currentProvider?.disconnect();
      if (currentProvider) {
        statusSig.set('disconnected');
      }
    },
  };
}
