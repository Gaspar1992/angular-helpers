import {
  assertInInjectionContext,
  inject,
  makeEnvironmentProviders,
  makeStateKey,
  PLATFORM_ID,
  provideEnvironmentInitializer,
  runInInjectionContext,
  signal,
  TransferState,
  type EnvironmentProviders,
  type Injector,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser, isPlatformServer } from '@angular/common';
import * as Y from 'yjs';
import { YJS_DOC, YjsDocService } from '@angular-helpers/yjs';

/**
 * Dedicated Yjs transaction origin token used when applying hydrated snapshots from Angular
 * `TransferState`. Allows `injectYjsUndoManager` and update listeners to distinguish SSR
 * hydration from local user edits.
 */
export const YJS_TRANSFER_STATE_ORIGIN = Symbol('yjs-transfer-state');

/**
 * Options for the pure Yjs snapshot base64 codec helpers.
 */
export interface YjsSnapshotCodecOptions {
  /**
   * Optional maximum binary snapshot size in bytes.
   * When exceeded, `encodeYjsDocSnapshot` and `decodeYjsDocSnapshot` throw an `Error`.
   */
  readonly maxBytes?: number;
}

/**
 * Configuration options for `injectYjsTransferState` and `provideYjsTransferState`.
 */
export interface YjsTransferStateOptions<TSerialized = string> {
  /** Unique Angular `TransferState` key under which the CRDT snapshot is transferred. */
  readonly key: string;
  /**
   * Whether to remove the key from `TransferState` after reading it in the browser.
   * Default: `true`.
   */
  readonly removeOnRead?: boolean;
  /**
   * Optional maximum binary snapshot size in bytes.
   * When exceeded during SSR serialization or browser hydration, the operation is skipped
   * and `error` is updated without throwing.
   */
  readonly maxBytes?: number;
  /**
   * Custom Yjs transaction origin token passed to `Y.applyUpdate` during browser hydration.
   * Default: `YJS_TRANSFER_STATE_ORIGIN`.
   */
  readonly origin?: unknown;
  /**
   * Optional custom serializer invoked on the server instead of `encodeYjsDocSnapshot`.
   */
  readonly serialize?: (doc: Y.Doc) => TSerialized;
  /**
   * Optional custom deserializer invoked in the browser instead of `decodeYjsDocSnapshot`.
   */
  readonly deserialize?: (raw: TSerialized) => Uint8Array;
  /**
   * Optional Angular `Injector` when calling `injectYjsTransferState` outside an injection context.
   */
  readonly injector?: Injector;
}

/**
 * Handle returned by `injectYjsTransferState`.
 */
export interface YjsTransferStateRef {
  /** Readonly signal indicating whether the `Y.Doc` was hydrated from `TransferState` in the browser. */
  readonly isHydrated: Signal<boolean>;
  /** Readonly signal reflecting the latest serialization, decoding, or hydration error, or `null`. */
  readonly error: Signal<Error | null>;
  /** Manually encodes and writes the current `Y.Doc` snapshot into `TransferState` on the server. */
  serialize(): boolean;
  /** Manually reads, decodes, and applies the snapshot from `TransferState` in the browser. */
  hydrate(): boolean;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/**
 * Chunk size in binary bytes (must be a multiple of 3 so every non-final chunk encodes
 * cleanly without padding and avoids large argument spreads or quadratic string concatenation).
 */
const ENCODE_CHUNK_BYTES = 24_576;
/** Chunk size in base64 characters (must be a multiple of 4). */
const DECODE_CHUNK_CHARS = 32_768;

const BASE64_DECODE_TABLE: Uint8Array = /*#__PURE__*/ (() => {
  const table = new Uint8Array(128);
  table.fill(255);
  for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
    table[BASE64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

function normalizeError(err: unknown, fallbackMessage: string): Error {
  if (err instanceof Error) {
    return err;
  }
  if (typeof err === 'string' && err.length > 0) {
    return new Error(err);
  }
  return new Error(fallbackMessage);
}

function assertWithinMaxBytes(byteLength: number, maxBytes: number | undefined): void {
  if (maxBytes === undefined) {
    return;
  }
  if (Number.isNaN(maxBytes) || maxBytes < 0 || byteLength > maxBytes) {
    throw new Error(
      `Yjs TransferState snapshot size (${byteLength} bytes) exceeds maxBytes limit (${maxBytes} bytes).`,
    );
  }
}

function encodeUint8ArrayToBase64(bytes: Uint8Array): string {
  const len = bytes.byteLength;
  if (len === 0) {
    return '';
  }

  const chunks: string[] = [];

  for (let offset = 0; offset < len; offset += ENCODE_CHUNK_BYTES) {
    const end = Math.min(offset + ENCODE_CHUNK_BYTES, len);
    const outChars: string[] = [];

    let i = offset;
    for (; i + 2 < end; i += 3) {
      const triple = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      outChars.push(
        BASE64_ALPHABET[(triple >> 18) & 0x3f] +
          BASE64_ALPHABET[(triple >> 12) & 0x3f] +
          BASE64_ALPHABET[(triple >> 6) & 0x3f] +
          BASE64_ALPHABET[triple & 0x3f],
      );
    }

    const remaining = end - i;
    if (remaining === 1) {
      const b0 = bytes[i];
      outChars.push(BASE64_ALPHABET[(b0 >> 2) & 0x3f] + BASE64_ALPHABET[(b0 & 0x03) << 4] + '==');
    } else if (remaining === 2) {
      const b0 = bytes[i];
      const b1 = bytes[i + 1];
      outChars.push(
        BASE64_ALPHABET[(b0 >> 2) & 0x3f] +
          BASE64_ALPHABET[((b0 & 0x03) << 4) | ((b1 >> 4) & 0x0f)] +
          BASE64_ALPHABET[(b1 & 0x0f) << 2] +
          '=',
      );
    }

    chunks.push(outChars.join(''));
  }

  return chunks.join('');
}

function decodeBase64Char(code: number): number {
  if (code >= 128) {
    return 255;
  }
  return BASE64_DECODE_TABLE[code];
}

function decodeBase64ToUint8Array(encoded: string, maxBytes?: number): Uint8Array {
  if (typeof encoded !== 'string') {
    throw new TypeError('Yjs TransferState snapshot payload must be a base64 string.');
  }

  const len = encoded.length;
  if (len === 0) {
    assertWithinMaxBytes(0, maxBytes);
    return new Uint8Array(0);
  }

  if (len % 4 !== 0) {
    throw new Error('Invalid base64 Yjs snapshot: length must be a multiple of 4.');
  }

  let padding = 0;
  if (encoded.charCodeAt(len - 1) === 61 /* '=' */) {
    padding += 1;
    if (encoded.charCodeAt(len - 2) === 61 /* '=' */) {
      padding += 1;
    }
  }

  const outputLength = (len / 4) * 3 - padding;
  assertWithinMaxBytes(outputLength, maxBytes);

  const output = new Uint8Array(outputLength);
  let outOffset = 0;

  for (let chunkStart = 0; chunkStart < len; chunkStart += DECODE_CHUNK_CHARS) {
    const chunkEnd = Math.min(chunkStart + DECODE_CHUNK_CHARS, len);

    for (let i = chunkStart; i < chunkEnd; i += 4) {
      const isFinalQuartet = i + 4 === len;
      const c0 = decodeBase64Char(encoded.charCodeAt(i));
      const c1 = decodeBase64Char(encoded.charCodeAt(i + 1));

      if (c0 === 255 || c1 === 255) {
        throw new Error('Invalid base64 Yjs snapshot: unexpected character.');
      }

      const raw2 = encoded.charCodeAt(i + 2);
      const raw3 = encoded.charCodeAt(i + 3);

      if (isFinalQuartet && padding === 2) {
        output[outOffset++] = (c0 << 2) | (c1 >> 4);
      } else if (isFinalQuartet && padding === 1) {
        const c2 = decodeBase64Char(raw2);
        if (c2 === 255) {
          throw new Error('Invalid base64 Yjs snapshot: unexpected character.');
        }
        output[outOffset++] = (c0 << 2) | (c1 >> 4);
        output[outOffset++] = ((c1 & 0x0f) << 4) | (c2 >> 2);
      } else {
        const c2 = decodeBase64Char(raw2);
        const c3 = decodeBase64Char(raw3);
        if (c2 === 255 || c3 === 255) {
          throw new Error('Invalid base64 Yjs snapshot: unexpected character.');
        }
        output[outOffset++] = (c0 << 2) | (c1 >> 4);
        output[outOffset++] = ((c1 & 0x0f) << 4) | (c2 >> 2);
        output[outOffset++] = ((c2 & 0x03) << 6) | c3;
      }
    }
  }

  return output;
}

/**
 * Encodes a `Y.Doc` state snapshot (`Y.encodeStateAsUpdate(doc)`) into a base64 string
 * using chunked encoding so large payloads never exceed JavaScript call-stack limits.
 *
 * Works uniformly in Node, Edge runtimes, and browsers without relying on Node `Buffer`
 * or browser-only globals.
 */
export function encodeYjsDocSnapshot(doc: Y.Doc, options?: YjsSnapshotCodecOptions): string {
  const update = Y.encodeStateAsUpdate(doc);
  assertWithinMaxBytes(update.byteLength, options?.maxBytes);
  return encodeUint8ArrayToBase64(update);
}

/**
 * Decodes a base64-encoded `Y.Doc` snapshot string into a `Uint8Array` update suitable for
 * `Y.applyUpdate`, using chunked decoding and strict RFC 4648 base64 validation.
 *
 * Works uniformly in Node, Edge runtimes, and browsers without relying on Node `Buffer`
 * or browser-only globals.
 */
export function decodeYjsDocSnapshot(
  encoded: string,
  options?: YjsSnapshotCodecOptions,
): Uint8Array {
  return decodeBase64ToUint8Array(encoded, options?.maxBytes);
}

/**
 * Bridges a `Y.Doc` across Angular SSR and browser hydration via Angular `TransferState`.
 *
 * - **Server**: Registers a `TransferState.onSerialize` callback that encodes
 *   `Y.encodeStateAsUpdate(doc)` to base64 right before Angular serializes the SSR response.
 * - **Browser**: Synchronously reads the transferred payload, decodes it, applies it with
 *   `Y.applyUpdate(doc, update, origin)` (defaulting to `YJS_TRANSFER_STATE_ORIGIN`), and
 *   removes the consumed key when `removeOnRead` is `true` (default).
 * - **Resilient**: Never throws when `TransferState` is absent, the key is missing, decoding
 *   fails, or `maxBytes` is exceeded; sets the readonly `error` signal on failures.
 */
export function injectYjsTransferState<TSerialized = string>(
  keyOrOptions: string | YjsTransferStateOptions<TSerialized>,
  doc?: Y.Doc | null,
): YjsTransferStateRef {
  const options: YjsTransferStateOptions<TSerialized> =
    typeof keyOrOptions === 'string' ? { key: keyOrOptions } : keyOrOptions;

  const {
    key,
    removeOnRead = true,
    maxBytes,
    origin = YJS_TRANSFER_STATE_ORIGIN,
    serialize: customSerialize,
    deserialize: customDeserialize,
    injector,
  } = options;

  if (!injector) {
    assertInInjectionContext(injectYjsTransferState);
  }

  const executeInContext = <R>(fn: () => R): R =>
    injector ? runInInjectionContext(injector, fn) : fn();

  const platformId = executeInContext(() => inject(PLATFORM_ID, { optional: true }));
  const transferState = executeInContext(() => inject(TransferState, { optional: true }));
  const targetDoc =
    doc === undefined
      ? executeInContext(() => inject(YJS_DOC, { optional: true }) ?? inject(YjsDocService).doc)
      : doc;

  const isServer = platformId !== null ? isPlatformServer(platformId) : false;
  const isBrowser =
    platformId !== null
      ? isPlatformBrowser(platformId)
      : typeof window !== 'undefined' && typeof document !== 'undefined';

  const stateKey = makeStateKey<TSerialized>(key);
  const hydratedSignal = signal<boolean>(false);
  const errorSignal = signal<Error | null>(null);

  const encodeCurrentDoc = (): { ok: true; value: TSerialized } | { ok: false } => {
    if (!targetDoc) {
      return { ok: false };
    }
    try {
      const encoded = customSerialize
        ? customSerialize(targetDoc)
        : (encodeYjsDocSnapshot(targetDoc, { maxBytes }) as unknown as TSerialized);
      errorSignal.set(null);
      return { ok: true, value: encoded };
    } catch (err) {
      errorSignal.set(normalizeError(err, 'Failed to serialize Yjs document for TransferState'));
      return { ok: false };
    }
  };

  const serialize = (): boolean => {
    if (!isServer || !transferState || !targetDoc) {
      return false;
    }
    const result = encodeCurrentDoc();
    if (!result.ok) {
      return false;
    }
    try {
      transferState.set(stateKey, result.value);
      return true;
    } catch (err) {
      errorSignal.set(normalizeError(err, 'Failed to write Yjs snapshot to TransferState'));
      return false;
    }
  };

  const hydrate = (): boolean => {
    if (!isBrowser || !transferState || !targetDoc) {
      return false;
    }

    if (!transferState.hasKey(stateKey)) {
      return false;
    }

    const raw = transferState.get(stateKey, undefined as unknown as TSerialized);
    if (removeOnRead) {
      transferState.remove(stateKey);
    }

    if (raw === undefined || raw === null) {
      return false;
    }

    try {
      let update: Uint8Array;
      if (customDeserialize) {
        update = customDeserialize(raw);
        if (!(update instanceof Uint8Array)) {
          throw new TypeError(
            'Custom Yjs TransferState deserializer must return a Uint8Array update.',
          );
        }
        assertWithinMaxBytes(update.byteLength, maxBytes);
      } else {
        if (typeof raw !== 'string') {
          throw new TypeError('Yjs TransferState snapshot payload must be a base64 string.');
        }
        update = decodeYjsDocSnapshot(raw, { maxBytes });
      }

      Y.applyUpdate(targetDoc, update, origin);
      errorSignal.set(null);
      hydratedSignal.set(true);
      return true;
    } catch (err) {
      errorSignal.set(normalizeError(err, 'Failed to hydrate Yjs document from TransferState'));
      return false;
    }
  };

  if (isServer && transferState && targetDoc) {
    transferState.onSerialize(stateKey, () => {
      const result = encodeCurrentDoc();
      return result.ok ? result.value : (undefined as unknown as TSerialized);
    });
  } else if (isBrowser && transferState && targetDoc) {
    hydrate();
  }

  return {
    isHydrated: hydratedSignal.asReadonly(),
    error: errorSignal.asReadonly(),
    serialize,
    hydrate,
  };
}

/**
 * Provides automatic `Y.Doc` SSR serialization and browser hydration via Angular `TransferState`
 * through an environment initializer, designed to be paired with `provideYjsDoc` in
 * `ApplicationConfig.providers` or route `providers`.
 *
 * When `docName` is provided, hydrates the named document managed by `YjsDocService.getDoc(docName)`.
 * When omitted, hydrates the injected `YJS_DOC` token or falls back to `YjsDocService.doc`.
 */
export function provideYjsTransferState<TSerialized = string>(
  keyOrOptions: string | YjsTransferStateOptions<TSerialized>,
  docName?: string,
): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideEnvironmentInitializer(() => {
      const doc = docName
        ? inject(YjsDocService).getDoc(docName)
        : (inject(YJS_DOC, { optional: true }) ?? inject(YjsDocService).doc);
      injectYjsTransferState(keyOrOptions, doc);
    }),
  ]);
}
