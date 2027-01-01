import {
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import * as Y from 'yjs';
import { YJS_DOC, YjsDocService } from '@angular-helpers/yjs';

/** Default transaction origin token used when applying remote BroadcastChannel updates to a Y.Doc. */
export const YJS_BROADCAST_CHANNEL_ORIGIN = Symbol('yjs-broadcast-channel');

export type YjsBroadcastChannelReactiveInput<T> = T | Signal<T> | (() => T);

export type YjsBroadcastChannelMessage =
  | { readonly type: 'update'; readonly update: Uint8Array }
  | {
      readonly type: 'sync-request';
      readonly stateVector: Uint8Array;
      readonly reply?: boolean;
    }
  | { readonly type: 'sync-response'; readonly update: Uint8Array };

export interface YjsBroadcastChannelOptions {
  /**
   * Whether to automatically open the BroadcastChannel upon initialization and reactive input changes
   * (default: true).
   */
  connect?: boolean;
  /**
   * Whether to automatically send a state-vector `sync-request` handshake when connecting
   * (default: true).
   */
  syncOnConnect?: boolean;
  /**
   * Custom Yjs transaction origin token used when applying remote updates to prevent echo loops
   * (default: `YJS_BROADCAST_CHANNEL_ORIGIN`).
   */
  origin?: unknown;
}

export interface YjsBroadcastChannelRef {
  /** Signal reflecting whether the BroadcastChannel is currently open and bound to the Y.Doc */
  readonly isConnected: Signal<boolean>;
  /** Signal reflecting the timestamp (epoch ms) of the last sync message sent or applied, or null */
  readonly lastSyncTime: Signal<number | null>;
  /** Signal reflecting the latest BroadcastChannel or Yjs sync error, or null */
  readonly error: Signal<Error | null>;
  /** True if BroadcastChannel is available in the current browser environment */
  readonly isSupported: boolean;
  /** Open the BroadcastChannel and attach Y.Doc listeners */
  connect(): void;
  /** Close the BroadcastChannel and detach Y.Doc listeners */
  disconnect(): void;
  /** Broadcast a state-vector sync request to active peer tabs on the current channel */
  requestSync(): void;
}

const EMPTY_YJS_UPDATE_BYTE_LENGTH = 2;
const EMPTY_YJS_STATE_VECTOR_BYTE_LENGTH = 1;

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) {
    return false;
  }
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function resolveInput<T>(input: YjsBroadcastChannelReactiveInput<T>): T {
  return typeof input === 'function' ? (input as () => T)() : input;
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

function toUint8Array(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  return null;
}

/**
 * Reactive Angular adapter for synchronizing a `Y.Doc` across same-origin browser tabs
 * over the native `BroadcastChannel` API with zero external runtime dependencies.
 *
 * Broadcasts incremental local CRDT updates as `Uint8Array` payloads, tags remote
 * `Y.applyUpdate` calls with a dedicated origin token to prevent echo loops, and performs
 * a lightweight state-vector handshake (`sync-request` / `sync-response`) on connect so
 * newly opened tabs converge immediately.
 *
 * Supports static values or reactive Signals/getters for `channelName` and `doc`.
 * SSR-safe: returns an inert ref (`isSupported: false`, `isConnected() === false`) when
 * running outside a browser or when `BroadcastChannel` is unavailable.
 */
export function injectYjsBroadcastChannel(
  channelName: YjsBroadcastChannelReactiveInput<string | null | undefined>,
  doc?: YjsBroadcastChannelReactiveInput<Y.Doc | null | undefined>,
  options?: YjsBroadcastChannelOptions,
): YjsBroadcastChannelRef {
  const destroyRef = inject(DestroyRef);
  const platformId = inject(PLATFORM_ID, { optional: true });
  const defaultDoc =
    doc === undefined ? (inject(YJS_DOC, { optional: true }) ?? inject(YjsDocService).doc) : null;

  const isBrowser = platformId ? isPlatformBrowser(platformId) : typeof window !== 'undefined';
  const isSupported = isBrowser && typeof BroadcastChannel !== 'undefined';

  if (!isSupported) {
    const isConnectedSig = signal<boolean>(false);
    const lastSyncTimeSig = signal<number | null>(null);
    const errorSig = signal<Error | null>(null);

    return {
      isConnected: isConnectedSig.asReadonly(),
      lastSyncTime: lastSyncTimeSig.asReadonly(),
      error: errorSig.asReadonly(),
      isSupported: false,
      connect() {},
      disconnect() {},
      requestSync() {},
    };
  }

  const shouldAutoConnect = options?.connect !== false;
  const shouldSyncOnConnect = options?.syncOnConnect !== false;
  const originToken = options?.origin !== undefined ? options.origin : YJS_BROADCAST_CHANNEL_ORIGIN;

  const isConnectedSig = signal<boolean>(false);
  const lastSyncTimeSig = signal<number | null>(null);
  const errorSig = signal<Error | null>(null);

  let currentChannel: BroadcastChannel | null = null;
  let boundDoc: Y.Doc | null = null;
  let currentChannelName: string | null | undefined = undefined;
  let currentDoc: Y.Doc | null | undefined = undefined;
  let hasInitialized = false;
  let destroyed = false;

  const postMessageSafely = (message: YjsBroadcastChannelMessage): boolean => {
    if (!currentChannel) {
      return false;
    }
    try {
      currentChannel.postMessage(message);
      return true;
    } catch (err) {
      errorSig.set(normalizeError(err, 'Failed to post BroadcastChannel message'));
      return false;
    }
  };

  const sendSyncRequest = (): void => {
    if (!currentChannel || !boundDoc) {
      return;
    }
    try {
      const stateVector = Y.encodeStateVector(boundDoc);
      postMessageSafely({ type: 'sync-request', stateVector });
    } catch (err) {
      errorSig.set(normalizeError(err, 'Failed to encode Yjs state vector'));
    }
  };

  const handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === originToken || !currentChannel) {
      return;
    }
    if (postMessageSafely({ type: 'update', update })) {
      lastSyncTimeSig.set(Date.now());
    }
  };

  const handleMessage = (event: MessageEvent): void => {
    if (!boundDoc || !currentChannel) {
      return;
    }

    const data = event.data as Record<string, unknown> | null | undefined;
    if (!data || typeof data !== 'object') {
      return;
    }

    const type = data['type'];
    if (type === 'update' || type === 'sync-response') {
      const updateBytes = toUint8Array(data['update']);
      if (!updateBytes) {
        return;
      }
      try {
        Y.applyUpdate(boundDoc, updateBytes, originToken);
        lastSyncTimeSig.set(Date.now());
      } catch (err) {
        errorSig.set(normalizeError(err, 'Failed to apply remote Yjs update'));
      }
      return;
    }

    if (type === 'sync-request') {
      const stateVectorBytes = toUint8Array(data['stateVector']);
      if (!stateVectorBytes) {
        return;
      }
      try {
        const diff = Y.encodeStateAsUpdate(boundDoc, stateVectorBytes);
        if (diff.byteLength > EMPTY_YJS_UPDATE_BYTE_LENGTH) {
          if (postMessageSafely({ type: 'sync-response', update: diff })) {
            lastSyncTimeSig.set(Date.now());
          }
        }
        if (
          data['reply'] !== false &&
          stateVectorBytes.byteLength > EMPTY_YJS_STATE_VECTOR_BYTE_LENGTH
        ) {
          const localStateVector = Y.encodeStateVector(boundDoc);
          if (!uint8ArraysEqual(stateVectorBytes, localStateVector)) {
            postMessageSafely({
              type: 'sync-request',
              stateVector: localStateVector,
              reply: false,
            });
          }
        }
      } catch (err) {
        errorSig.set(normalizeError(err, 'Failed to encode Yjs sync response'));
      }
    }
  };

  const handleMessageError = (): void => {
    errorSig.set(new Error('Failed to deserialize BroadcastChannel message'));
  };

  const teardownChannel = (): void => {
    if (boundDoc) {
      boundDoc.off('update', handleDocUpdate);
      boundDoc = null;
    }
    if (currentChannel) {
      const channelToClose = currentChannel;
      currentChannel = null;
      channelToClose.removeEventListener('message', handleMessage);
      channelToClose.removeEventListener('messageerror', handleMessageError);
      channelToClose.close();
    }
    isConnectedSig.set(false);
  };

  const openChannel = (): void => {
    if (destroyed || currentChannel || !currentChannelName || !currentDoc) {
      return;
    }

    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel(currentChannelName);
    } catch (err) {
      errorSig.set(normalizeError(err, 'Failed to open BroadcastChannel'));
      isConnectedSig.set(false);
      return;
    }

    currentChannel = channel;
    boundDoc = currentDoc;
    errorSig.set(null);

    channel.addEventListener('message', handleMessage);
    channel.addEventListener('messageerror', handleMessageError);
    boundDoc.on('update', handleDocUpdate);
    isConnectedSig.set(true);

    if (shouldSyncOnConnect) {
      sendSyncRequest();
    }
  };

  const reconcile = (
    nextChannelName: string | null | undefined,
    nextDoc: Y.Doc | null | undefined,
  ): void => {
    if (hasInitialized && nextChannelName === currentChannelName && nextDoc === currentDoc) {
      return;
    }

    teardownChannel();

    currentChannelName = nextChannelName;
    currentDoc = nextDoc;
    hasInitialized = true;
    errorSig.set(null);

    if (!nextChannelName || !nextDoc) {
      return;
    }

    if (shouldAutoConnect) {
      openChannel();
    }
  };

  const resolveCurrentDoc = (): Y.Doc | null | undefined =>
    doc === undefined ? defaultDoc : resolveInput(doc);

  reconcile(resolveInput(channelName), resolveCurrentDoc());

  const hasReactiveInput = typeof channelName === 'function' || typeof doc === 'function';

  if (hasReactiveInput) {
    effect(() => {
      const nextChannelName = resolveInput(channelName);
      const nextDoc = resolveCurrentDoc();
      untracked(() => {
        reconcile(nextChannelName, nextDoc);
      });
    });
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    teardownChannel();
  });

  return {
    isConnected: isConnectedSig.asReadonly(),
    lastSyncTime: lastSyncTimeSig.asReadonly(),
    error: errorSig.asReadonly(),
    isSupported: true,
    connect() {
      openChannel();
    },
    disconnect() {
      teardownChannel();
    },
    requestSync() {
      sendSyncRequest();
    },
  };
}
