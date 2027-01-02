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

export type YjsWebsocketSyncStatus = 'disconnected' | 'synchronizing' | 'synchronized';

export type YjsWebsocketReactiveInput<T> = T | Signal<T> | (() => T);

export type YjsWebsocketAsyncInput<T> = T | Signal<T> | (() => T | Promise<T>);

export interface YjsWebsocketWhenSyncedOptions {
  /** Maximum time in milliseconds to wait for initial sync before rejecting */
  timeoutMs?: number;
  /** Optional AbortSignal to cancel waiting for synchronization */
  signal?: AbortSignal;
}

export interface YjsWebsocketOptions {
  /**
   * Static query parameters, reactive Signal, sync getter, or async factory resolved
   * before initial WebSocket open, manual `connect()`, and every automatic reconnect.
   */
  params?: YjsWebsocketAsyncInput<Record<string, string>>;
  /**
   * Authentication token or reactive/async factory resolved before initial WebSocket open,
   * manual `connect()`, and every automatic reconnect, merged into query parameters under
   * `tokenParamName` (default: `'token'`).
   */
  token?: YjsWebsocketAsyncInput<string | null | undefined>;
  /**
   * Query parameter key used when merging `token` into `provider.params` (default: `'token'`).
   */
  tokenParamName?: string;
  awareness?: unknown;
  connect?: boolean;
  resyncInterval?: number;
  maxBackoffTime?: number;
  WebSocketPolyfill?: typeof WebSocket;
  /**
   * Optional WebSocket subprotocol(s) forwarded to `WebsocketProvider` (for example,
   * authenticating via `Sec-WebSocket-Protocol` instead of URL query strings).
   */
  protocols?: string | string[];
  /**
   * Disable `y-websocket`'s built-in cross-tab `BroadcastChannel` synchronization
   * (useful when pairing with `injectYjsBroadcastChannel`).
   */
  disableBc?: boolean;
  /**
   * Optional socket timeout in milliseconds forwarded to `WebsocketProvider`
   * (supported in `y-websocket` v4+).
   */
  socketTimeout?: number;
  /**
   * Optional predicate evaluated on WebSocket close to decide whether to reconnect.
   * When omitted, RFC 6455 permanent close codes (1002, 1003, 1008, 1009) and 4400-4499
   * are treated as terminal. Returning `false` stops reconnection and transitions
   * `lostConnection` to `'failed'`.
   */
  shouldReconnect?: (event: CloseEvent | null) => boolean;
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
  /** Signal reflecting document synchronization state ('disconnected' | 'synchronizing' | 'synchronized') */
  readonly syncStatus: Signal<YjsWebsocketSyncStatus>;
  /** Signal reflecting the count of local document updates not yet confirmed synced */
  readonly unsyncedChanges: Signal<number>;
  /** Signal reflecting whether there are local document updates pending synchronization */
  readonly hasUnsyncedChanges: Signal<boolean>;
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
  /**
   * Promise helper that resolves when the active WebSocket connection finishes syncing,
   * or rejects on timeout, abort, terminal close (1002, 1003, 1008, 1009, 4400-4499, or
   * `shouldReconnect` returning `false`), manual disconnect, provider teardown, or
   * injection context destroy.
   */
  whenSynced(options?: YjsWebsocketWhenSyncedOptions): Promise<void>;
  /** Manually establish connection */
  connect(): void;
  /** Manually disconnect from server */
  disconnect(): void;
}

const DEFAULT_LOST_CONNECTION_TIMEOUT_MS = 5000;
const DEFAULT_TOKEN_PARAM_NAME = 'token';
const BUFFER_DRAIN_POLL_MS = 50;

interface WebsocketProviderWithUnconfirmed extends WebsocketProvider {
  unconfirmedUpdates?: number | ReadonlySet<unknown>;
}

interface SyncWaiter {
  resolve: () => void;
  reject: (reason: Error) => void;
}

type AuthParamsResolution =
  | { async: false; params: Record<string, string>; error?: undefined }
  | { async: false; error: Error; params?: undefined }
  | { async: true; promise: Promise<Record<string, string>> };

function resolveInput<T>(input: YjsWebsocketReactiveInput<T>): T {
  return typeof input === 'function' ? (input as () => T)() : input;
}

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

function isTerminalCloseCode(event: CloseEvent | null): boolean {
  if (event === null) {
    return false;
  }
  const { code } = event;
  return (
    (code >= 4400 && code < 4500) ||
    code === 1002 ||
    code === 1003 ||
    code === 1008 ||
    code === 1009
  );
}

function getNativeUnconfirmedUpdates(provider: WebsocketProvider | null): number | null {
  if (!provider) {
    return null;
  }
  const raw = (provider as WebsocketProviderWithUnconfirmed).unconfirmedUpdates;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, raw);
  }
  if (raw instanceof Set) {
    return raw.size;
  }
  return null;
}

function normalizeError(err: unknown, fallbackMessage: string): Error {
  if (err instanceof Error) {
    return err;
  }
  if (typeof err === 'string' && err.length > 0) {
    return new Error(err);
  }
  return new Error(fallbackMessage);
}

function createAbortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) {
    return signal.reason;
  }
  if (typeof signal.reason === 'string' && signal.reason.length > 0) {
    return new Error(signal.reason);
  }
  return new Error('WebSocket sync wait was aborted');
}

function mergeResolvedParams(
  params: Record<string, string> | null | undefined,
  token: string | null | undefined,
  tokenParamName: string,
): Record<string, string> {
  const merged: Record<string, string> = params && typeof params === 'object' ? { ...params } : {};
  if (token !== null && token !== undefined) {
    merged[tokenParamName] = token;
  }
  return merged;
}

/**
 * Reactive Angular adapter for y-websocket provider.
 * Connects a Y.Doc to a WebSocket server and exposes connection status, sync state,
 * error details, and lost-connection lifecycle as Signals.
 * Supports static values or reactive Signals/getters for `serverUrl`, `roomName`, and `doc`,
 * plus static, reactive, or async `params` and `token` resolution across reconnects.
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
    const unsyncedChangesSig = signal<number>(0);
    const hasUnsyncedChangesSig = computed<boolean>(() => unsyncedChangesSig() > 0);
    const syncStatusSig = computed<YjsWebsocketSyncStatus>(() => 'disconnected');
    const errorSig = signal<Event | Error | null>(null);
    const lastCloseEventSig = signal<CloseEvent | null>(null);
    const reconnectAttemptsSig = signal<number>(0);
    const lostConnectionSig = signal<YjsWebsocketLostConnectionEvent>('none');
    const providerSig = signal<WebsocketProvider | null>(null);

    return {
      status: statusSig.asReadonly(),
      isSynced: isSyncedSig.asReadonly(),
      syncStatus: syncStatusSig,
      unsyncedChanges: unsyncedChangesSig.asReadonly(),
      hasUnsyncedChanges: hasUnsyncedChangesSig,
      error: errorSig.asReadonly(),
      lastCloseEvent: lastCloseEventSig.asReadonly(),
      reconnectAttempts: reconnectAttemptsSig.asReadonly(),
      lostConnection: lostConnectionSig.asReadonly(),
      providerSignal: providerSig.asReadonly(),
      provider: null,
      whenSynced() {
        return Promise.resolve();
      },
      connect() {},
      disconnect() {},
    };
  }

  const lostConnectionTimeoutMs = Math.max(
    0,
    options?.lostConnectionTimeoutMs ?? DEFAULT_LOST_CONNECTION_TIMEOUT_MS,
  );
  const tokenParamName = options?.tokenParamName || DEFAULT_TOKEN_PARAM_NAME;
  const shouldAutoConnect = options?.connect !== false;
  const paramsInput = options?.params;
  const tokenInput = options?.token;
  const customShouldReconnect = options?.shouldReconnect;
  const hasAuthInput = paramsInput !== undefined || tokenInput !== undefined;
  const hasDynamicParams = typeof paramsInput === 'function' || typeof tokenInput === 'function';

  const baseProviderOptions:
    | Omit<
        YjsWebsocketOptions,
        'lostConnectionTimeoutMs' | 'params' | 'token' | 'tokenParamName' | 'connect'
      >
    | undefined = options
    ? (({
        lostConnectionTimeoutMs: _lost,
        params: _params,
        token: _token,
        tokenParamName: _tokenParamName,
        connect: _connect,
        ...rest
      }) => rest)(options)
    : undefined;

  const statusSig = signal<YjsWebsocketStatus>('initial');
  const isSyncedSig = signal<boolean>(false);
  const unsyncedChangesSig = signal<number>(0);
  const hasUnsyncedChangesSig = computed<boolean>(() => unsyncedChangesSig() > 0);
  const syncStatusSig = computed<YjsWebsocketSyncStatus>(() => {
    const status = statusSig();
    if (status === 'disconnected' || status === 'initial') {
      return 'disconnected';
    }
    if (status === 'connected' && isSyncedSig() && unsyncedChangesSig() === 0) {
      return 'synchronized';
    }
    return 'synchronizing';
  });
  const errorSig = signal<Event | Error | null>(null);
  const lastCloseEventSig = signal<CloseEvent | null>(null);
  const reconnectAttemptsSig = signal<number>(0);
  const lostConnectionSig = signal<YjsWebsocketLostConnectionEvent>('none');
  const providerSig = signal<WebsocketProvider | null>(null);

  let currentProvider: WebsocketProvider | null = null;
  let trackedDoc: Y.Doc | null = null;
  let currentServerUrl: string | null | undefined = undefined;
  let currentRoomName: string | null | undefined = undefined;
  let currentDoc: Y.Doc | null | undefined = undefined;
  let hasInitialized = false;
  let hasConnectedOnce = false;
  let manualDisconnect = false;
  let destroyed = false;
  let connectionToken = 0;
  let lostTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let bufferDrainTimer: ReturnType<typeof setTimeout> | null = null;
  const syncWaiters: SyncWaiter[] = [];

  const flushSyncWaiters = (): void => {
    for (const waiter of syncWaiters.splice(0)) {
      waiter.resolve();
    }
  };

  const rejectSyncWaiters = (reason: Error): void => {
    for (const waiter of syncWaiters.splice(0)) {
      waiter.reject(reason);
    }
  };

  const clearLostTimer = (): void => {
    if (lostTimer !== null) {
      clearTimeout(lostTimer);
      lostTimer = null;
    }
  };

  const clearReconnectTimer = (): void => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const clearBufferDrainTimer = (): void => {
    if (bufferDrainTimer !== null) {
      clearTimeout(bufferDrainTimer);
      bufferDrainTimer = null;
    }
  };

  const checkBufferDrain = (): void => {
    bufferDrainTimer = null;
    if (destroyed || !currentProvider || statusSig() !== 'connected' || !isSyncedSig()) {
      return;
    }
    const nativeUnconfirmed = getNativeUnconfirmedUpdates(currentProvider);
    if (nativeUnconfirmed !== null) {
      unsyncedChangesSig.set(nativeUnconfirmed);
      return;
    }
    const bufferedAmount = currentProvider.ws?.bufferedAmount ?? 0;
    if (bufferedAmount > 0) {
      bufferDrainTimer = setTimeout(checkBufferDrain, BUFFER_DRAIN_POLL_MS);
      return;
    }
    unsyncedChangesSig.set(0);
  };

  const scheduleBufferDrainCheck = (): void => {
    if (bufferDrainTimer !== null) {
      return;
    }
    const delay = (currentProvider?.ws?.bufferedAmount ?? 0) > 0 ? BUFFER_DRAIN_POLL_MS : 0;
    bufferDrainTimer = setTimeout(checkBufferDrain, delay);
  };

  const handleDocUpdate = (_update: Uint8Array, origin: unknown): void => {
    if (origin === currentProvider) {
      return;
    }
    const nativeUnconfirmed = getNativeUnconfirmedUpdates(currentProvider);
    if (nativeUnconfirmed !== null) {
      unsyncedChangesSig.set(nativeUnconfirmed);
      return;
    }
    unsyncedChangesSig.update((count) => count + 1);
    if (statusSig() === 'connected' && isSyncedSig()) {
      scheduleBufferDrainCheck();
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

  const resolveAuthParams = (): AuthParamsResolution => {
    let rawParams: Record<string, string> | Promise<Record<string, string>> | undefined;
    try {
      rawParams =
        typeof paramsInput === 'function'
          ? untracked(() =>
              (paramsInput as () => Record<string, string> | Promise<Record<string, string>>)(),
            )
          : paramsInput;
    } catch (err) {
      return {
        async: false,
        error: normalizeError(err, 'Failed to resolve WebSocket params'),
      };
    }

    let rawToken: string | null | undefined | Promise<string | null | undefined>;
    try {
      rawToken =
        typeof tokenInput === 'function'
          ? untracked(() =>
              (
                tokenInput as () => string | null | undefined | Promise<string | null | undefined>
              )(),
            )
          : tokenInput;
    } catch (err) {
      if (isPromiseLike(rawParams)) {
        void Promise.resolve(rawParams).catch(() => {});
      }
      return {
        async: false,
        error: normalizeError(err, 'Failed to resolve WebSocket auth token'),
      };
    }

    if (isPromiseLike(rawParams) || isPromiseLike(rawToken)) {
      const promise = Promise.all([Promise.resolve(rawParams), Promise.resolve(rawToken)]).then(
        ([resolvedParams, resolvedToken]) =>
          mergeResolvedParams(resolvedParams, resolvedToken, tokenParamName),
      );
      return { async: true, promise };
    }

    return {
      async: false,
      params: mergeResolvedParams(rawParams, rawToken, tokenParamName),
    };
  };

  const scheduleDynamicReconnect = (provider: WebsocketProvider, nextAttempt: number): void => {
    clearReconnectTimer();
    const backoffMs = Math.min(Math.pow(2, nextAttempt) * 100, provider.maxBackoffTime);
    const scheduledToken = connectionToken;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (
        destroyed ||
        manualDisconnect ||
        scheduledToken !== connectionToken ||
        currentProvider !== provider ||
        lostConnectionSig() === 'failed'
      ) {
        return;
      }
      resolveAndApplyAuth(provider, true, true);
    }, backoffMs);
  };

  const handleAuthResolutionError = (
    provider: WebsocketProvider,
    err: unknown,
    isReconnect: boolean,
  ): void => {
    errorSig.set(normalizeError(err, 'Failed to resolve WebSocket authentication parameters'));
    if (isReconnect && !manualDisconnect && lostConnectionSig() !== 'failed') {
      provider.wsUnsuccessfulReconnects += 1;
      const attempts = provider.wsUnsuccessfulReconnects;
      reconnectAttemptsSig.update((count) => Math.max(count + 1, attempts));
      statusSig.set('reconnecting');
      startLostTimer();
      scheduleDynamicReconnect(provider, attempts + 1);
      return;
    }
    if (!provider.wsconnected && !provider.wsconnecting) {
      statusSig.set('disconnected');
    }
  };

  const attachAuthPromise = (
    provider: WebsocketProvider,
    promise: Promise<Record<string, string>>,
    connectOnResolve: boolean,
    isReconnect: boolean,
    token: number,
  ): void => {
    promise.then(
      (resolvedParams) => {
        if (
          destroyed ||
          token !== connectionToken ||
          currentProvider !== provider ||
          (connectOnResolve && manualDisconnect)
        ) {
          return;
        }
        provider.params = resolvedParams;
        if (connectOnResolve) {
          provider.connect();
        }
      },
      (err: unknown) => {
        if (destroyed || token !== connectionToken || currentProvider !== provider) {
          return;
        }
        handleAuthResolutionError(provider, err, isReconnect);
      },
    );
  };

  const resolveAndApplyAuth = (
    provider: WebsocketProvider,
    connectOnResolve: boolean,
    isReconnect: boolean,
  ): void => {
    const token = ++connectionToken;

    if (!hasAuthInput) {
      if (connectOnResolve) {
        provider.connect();
      }
      return;
    }

    const resolution = resolveAuthParams();
    if (!resolution.async) {
      if (resolution.error) {
        handleAuthResolutionError(provider, resolution.error, isReconnect);
        return;
      }
      provider.params = resolution.params;
      if (connectOnResolve) {
        provider.connect();
      }
      return;
    }

    if (connectOnResolve && !isReconnect && !provider.wsconnected) {
      statusSig.set('connecting');
    }

    attachAuthPromise(provider, resolution.promise, connectOnResolve, isReconnect, token);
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
      const nativeUnconfirmed = getNativeUnconfirmedUpdates(currentProvider);
      if (nativeUnconfirmed !== null) {
        unsyncedChangesSig.set(nativeUnconfirmed);
      } else if (isSyncedSig() && unsyncedChangesSig() > 0) {
        scheduleBufferDrainCheck();
      }
      return;
    }

    if (event.status === 'connecting') {
      if (lostConnectionSig() === 'failed') {
        clearLostTimer();
        statusSig.set('disconnected');
        return;
      }
      manualDisconnect = false;
      if (hasConnectedOnce || reconnectAttemptsSig() > 0) {
        statusSig.set('reconnecting');
        startLostTimer();
      } else {
        statusSig.set('connecting');
      }
      return;
    }

    clearBufferDrainTimer();
    isSyncedSig.set(false);
    const nativeUnconfirmed = getNativeUnconfirmedUpdates(currentProvider);
    if (nativeUnconfirmed !== null) {
      unsyncedChangesSig.set(nativeUnconfirmed);
    }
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
    const nativeUnconfirmed = getNativeUnconfirmedUpdates(currentProvider);
    if (nativeUnconfirmed !== null) {
      unsyncedChangesSig.set(nativeUnconfirmed);
    } else if (isSynced) {
      const bufferedAmount = currentProvider?.ws?.bufferedAmount ?? 0;
      if (bufferedAmount > 0) {
        scheduleBufferDrainCheck();
      } else {
        clearBufferDrainTimer();
        unsyncedChangesSig.set(0);
      }
    }
    if (isSynced) {
      flushSyncWaiters();
    }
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
    clearBufferDrainTimer();
    if (lostConnectionSig() === 'failed') {
      if (event !== null) {
        lastCloseEventSig.set(event);
      }
      isSyncedSig.set(false);
      clearLostTimer();
      clearReconnectTimer();
      statusSig.set('disconnected');
      return;
    }

    lastCloseEventSig.set(event);
    isSyncedSig.set(false);

    if (manualDisconnect) {
      clearLostTimer();
      clearReconnectTimer();
      statusSig.set('disconnected');
      return;
    }

    const shouldStopReconnect = customShouldReconnect
      ? !customShouldReconnect(event)
      : isTerminalCloseCode(event);

    if (shouldStopReconnect) {
      clearLostTimer();
      clearReconnectTimer();
      connectionToken += 1;
      lostConnectionSig.set('failed');
      statusSig.set('disconnected');
      if (currentProvider) {
        currentProvider.shouldConnect = false;
        currentProvider.disconnect();
      }
      rejectSyncWaiters(
        new Error(`WebSocket connection closed with terminal code ${event?.code ?? 'unknown'}`),
      );
      return;
    }

    const provider = currentProvider;
    const providerReconnects = provider?.wsUnsuccessfulReconnects ?? 0;
    reconnectAttemptsSig.update((count) => Math.max(count + 1, providerReconnects));
    statusSig.set('reconnecting');
    startLostTimer();

    if (hasDynamicParams && provider && provider.shouldConnect) {
      // Prevent y-websocket's internal timer from opening a socket with stale params
      provider.shouldConnect = false;
      scheduleDynamicReconnect(provider, providerReconnects + 1);
    }
  };

  const teardownProvider = (reason?: Error): void => {
    connectionToken += 1;
    clearLostTimer();
    clearReconnectTimer();
    clearBufferDrainTimer();
    if (trackedDoc !== null) {
      trackedDoc.off('update', handleDocUpdate);
      trackedDoc = null;
    }
    if (currentProvider) {
      currentProvider.off('status', handleStatus);
      currentProvider.off('sync', handleSync);
      currentProvider.off('connection-error', handleConnectionError);
      currentProvider.off('connection-close', handleConnectionClose);
      currentProvider.destroy();
      currentProvider = null;
      providerSig.set(null);
    }
    if (syncWaiters.length > 0) {
      rejectSyncWaiters(
        reason ?? new Error('WebSocket provider was torn down before sync completed'),
      );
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
    unsyncedChangesSig.set(0);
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

    const initialResolution = hasAuthInput ? resolveAuthParams() : null;
    const isAsyncInit = initialResolution?.async === true;
    const initialError =
      initialResolution && !initialResolution.async ? initialResolution.error : undefined;
    const initialParams =
      initialResolution && !initialResolution.async && !initialResolution.error
        ? initialResolution.params
        : undefined;

    const providerInitOptions = {
      ...baseProviderOptions,
      ...(initialParams !== undefined ? { params: initialParams } : {}),
      connect: isAsyncInit || initialError ? false : shouldAutoConnect,
    };

    const provider = new WebsocketProvider(
      nextServerUrl,
      nextRoomName,
      nextDoc,
      providerInitOptions as never,
    );

    currentProvider = provider;
    providerSig.set(provider);
    hasConnectedOnce = provider.wsconnected;

    statusSig.set(
      provider.wsconnected
        ? 'connected'
        : provider.wsconnecting || (isAsyncInit && shouldAutoConnect)
          ? 'connecting'
          : 'disconnected',
    );
    isSyncedSig.set(provider.synced);
    unsyncedChangesSig.set(getNativeUnconfirmedUpdates(provider) ?? 0);

    trackedDoc = nextDoc;
    trackedDoc.on('update', handleDocUpdate);

    provider.on('status', handleStatus);
    provider.on('sync', handleSync);
    provider.on('connection-error', handleConnectionError);
    provider.on('connection-close', handleConnectionClose);

    if (initialError) {
      errorSig.set(initialError);
      return;
    }

    if (isAsyncInit && initialResolution.async) {
      attachAuthPromise(
        provider,
        initialResolution.promise,
        shouldAutoConnect,
        false,
        ++connectionToken,
      );
    }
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
    destroyed = true;
    teardownProvider(new Error('WebSocket provider was destroyed before sync completed'));
  });

  return {
    status: statusSig.asReadonly(),
    isSynced: isSyncedSig.asReadonly(),
    syncStatus: syncStatusSig,
    unsyncedChanges: unsyncedChangesSig.asReadonly(),
    hasUnsyncedChanges: hasUnsyncedChangesSig,
    error: errorSig.asReadonly(),
    lastCloseEvent: lastCloseEventSig.asReadonly(),
    reconnectAttempts: reconnectAttemptsSig.asReadonly(),
    lostConnection: lostConnectionSig.asReadonly(),
    providerSignal: providerSig.asReadonly(),
    get provider(): WebsocketProvider | null {
      return currentProvider;
    },
    whenSynced(whenSyncedOptions?: YjsWebsocketWhenSyncedOptions): Promise<void> {
      if (isSyncedSig()) {
        return Promise.resolve();
      }
      const abortSignal = whenSyncedOptions?.signal;
      if (abortSignal?.aborted) {
        return Promise.reject(createAbortError(abortSignal));
      }
      if (destroyed) {
        return Promise.reject(new Error('WebSocket provider has been destroyed'));
      }
      if (lostConnectionSig() === 'failed') {
        const code = lastCloseEventSig()?.code;
        return Promise.reject(
          new Error(
            code !== undefined
              ? `WebSocket connection failed with terminal close code ${code}`
              : 'WebSocket connection failed with a terminal close code',
          ),
        );
      }
      if (manualDisconnect) {
        return Promise.reject(new Error('WebSocket connection is manually disconnected'));
      }
      if (!currentProvider) {
        return Promise.reject(new Error('WebSocket provider is paused with no active provider'));
      }

      return new Promise<void>((resolve, reject) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;

        const cleanup = (): void => {
          if (timer !== null) {
            clearTimeout(timer);
            timer = null;
          }
          if (abortSignal) {
            abortSignal.removeEventListener('abort', onAbort);
          }
          const idx = syncWaiters.indexOf(waiter);
          if (idx !== -1) {
            syncWaiters.splice(idx, 1);
          }
        };

        const settleResolve = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve();
        };

        const settleReject = (reason: Error): void => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          reject(reason);
        };

        const onAbort = (): void => {
          settleReject(createAbortError(abortSignal!));
        };

        const waiter: SyncWaiter = {
          resolve: settleResolve,
          reject: settleReject,
        };

        syncWaiters.push(waiter);

        if (abortSignal) {
          abortSignal.addEventListener('abort', onAbort, { once: true });
        }

        const timeoutMs = whenSyncedOptions?.timeoutMs;
        if (timeoutMs !== undefined && Number.isFinite(timeoutMs)) {
          const safeTimeout = Math.max(0, timeoutMs);
          timer = setTimeout(() => {
            settleReject(new Error(`WebSocket sync timed out after ${safeTimeout}ms`));
          }, safeTimeout);
        }
      });
    },
    connect() {
      manualDisconnect = false;
      clearReconnectTimer();
      if (lostConnectionSig() === 'failed') {
        lostConnectionSig.set('none');
      }
      if (!currentProvider) {
        return;
      }
      resolveAndApplyAuth(currentProvider, true, false);
    },
    disconnect() {
      manualDisconnect = true;
      connectionToken += 1;
      clearLostTimer();
      clearReconnectTimer();
      clearBufferDrainTimer();
      currentProvider?.disconnect();
      if (currentProvider) {
        statusSig.set('disconnected');
      }
      rejectSyncWaiters(
        new Error('WebSocket connection was manually disconnected before sync completed'),
      );
    },
  };
}
