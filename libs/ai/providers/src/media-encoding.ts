import type {
  AiChatMessage,
  AiModalityType,
  AiPromptAudioPart,
  AiPromptContentPart,
  AiPromptImagePart,
  AiPromptMessage,
} from '@angular-helpers/ai';
import {
  AiProviderUnsupportedModalityError,
  type AiWireContentPart,
  type AiWireMessage,
} from './providers.types';

/** Base64-encoded binary media payload with resolved MIME type. */
export interface AiEncodedMedia {
  readonly mimeType: string;
  readonly base64: string;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * SSR-safe, dependency-free Uint8Array to base64 encoder.
 * Prefers `Buffer.from` in Node/SSR, chunked `btoa` in browsers, and falls back
 * to a pure RFC 4648 implementation if neither global is present.
 */
function bytesToBase64(bytes: Uint8Array): string {
  const BufferCtor = (
    globalThis as {
      Buffer?: {
        from(
          arrayBuffer: ArrayBufferLike,
          byteOffset?: number,
          length?: number,
        ): { toString(encoding: string): string };
      };
    }
  ).Buffer;
  if (typeof BufferCtor?.from === 'function') {
    return BufferCtor.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }

  if (typeof globalThis.btoa === 'function') {
    const CHUNK_SIZE = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
      const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
      chunks.push(String.fromCharCode.apply(null, slice as unknown as number[]));
    }
    return globalThis.btoa(chunks.join(''));
  }

  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;

    output += BASE64_ALPHABET[(triplet >> 18) & 0x3f];
    output += BASE64_ALPHABET[(triplet >> 12) & 0x3f];
    output += hasB1 ? BASE64_ALPHABET[(triplet >> 6) & 0x3f] : '=';
    output += hasB2 ? BASE64_ALPHABET[triplet & 0x3f] : '=';
  }
  return output;
}

function sniffImageMimeType(bytes: Uint8Array): string {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return 'image/png';
}

function sniffAudioMimeType(bytes: Uint8Array): string {
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    return 'audio/wav';
  }
  if (
    (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return 'audio/mpeg';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x4f &&
    bytes[1] === 0x67 &&
    bytes[2] === 0x67 &&
    bytes[3] === 0x53
  ) {
    return 'audio/ogg';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x66 &&
    bytes[1] === 0x4c &&
    bytes[2] === 0x61 &&
    bytes[3] === 0x43
  ) {
    return 'audio/flac';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return 'audio/webm';
  }
  return 'audio/wav';
}

function isBlobValue(value: unknown): value is Blob {
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return true;
  }
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Blob).arrayBuffer === 'function' &&
    typeof (value as Blob).type === 'string' &&
    typeof (value as Blob).size === 'number'
  );
}

function extractBufferSourceBytes(value: unknown): Uint8Array | null {
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(new Uint8Array(reader.result));
        } else {
          reject(new Error('FileReader did not return an ArrayBuffer.'));
        }
      };
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob.'));
      reader.readAsArrayBuffer(blob);
    });
  }
  throw new Error('Blob.arrayBuffer() and FileReader are unavailable in this runtime.');
}

function parseDataUrl(dataUrl: string): AiEncodedMedia | null {
  const commaIndex = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || commaIndex < 0) {
    return null;
  }
  const meta = dataUrl.slice(5, commaIndex);
  const mimeType = meta.split(';')[0] || 'image/png';
  const base64 = dataUrl.slice(commaIndex + 1);
  return { mimeType, base64 };
}

interface AudioBufferLike {
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  readonly length: number;
  getChannelData(channel: number): Float32Array;
}

function isAudioBufferLike(value: unknown): value is AudioBufferLike {
  if (typeof AudioBuffer !== 'undefined' && value instanceof AudioBuffer) {
    return true;
  }
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<AudioBufferLike>;
  return (
    typeof candidate.numberOfChannels === 'number' &&
    typeof candidate.sampleRate === 'number' &&
    typeof candidate.length === 'number' &&
    typeof candidate.getChannelData === 'function'
  );
}

function writeAsciiString(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function encodeAudioBufferToWav(audioBuffer: AudioBufferLike): Uint8Array {
  const numChannels = Math.max(1, audioBuffer.numberOfChannels);
  const sampleRate = Math.max(1, Math.round(audioBuffer.sampleRate));
  const numFrames = Math.max(0, audioBuffer.length);
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataByteLength = numFrames * blockAlign;

  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAsciiString(view, 8, 'WAVE');
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch += 1) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i += 1) {
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = channels[ch][i] ?? 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

interface ImageDataLike {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

function isImageDataLike(value: unknown): value is ImageDataLike {
  if (typeof ImageData !== 'undefined' && value instanceof ImageData) {
    return true;
  }
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<ImageDataLike>;
  return (
    typeof candidate.width === 'number' &&
    typeof candidate.height === 'number' &&
    candidate.data instanceof Uint8ClampedArray
  );
}

function resolveDrawableDimensions(source: unknown): { width: number; height: number } | null {
  if (typeof source !== 'object' || source === null) {
    return null;
  }
  const obj = source as Record<string, unknown>;

  const svgWidth = (obj['width'] as { baseVal?: { value?: number } } | undefined)?.baseVal?.value;
  const svgHeight = (obj['height'] as { baseVal?: { value?: number } } | undefined)?.baseVal?.value;

  const width =
    (typeof obj['naturalWidth'] === 'number' && obj['naturalWidth'] > 0
      ? obj['naturalWidth']
      : undefined) ??
    (typeof obj['videoWidth'] === 'number' && obj['videoWidth'] > 0
      ? obj['videoWidth']
      : undefined) ??
    (typeof obj['displayWidth'] === 'number' && obj['displayWidth'] > 0
      ? obj['displayWidth']
      : undefined) ??
    (typeof obj['codedWidth'] === 'number' && obj['codedWidth'] > 0
      ? obj['codedWidth']
      : undefined) ??
    (typeof svgWidth === 'number' && svgWidth > 0 ? svgWidth : undefined) ??
    (typeof obj['width'] === 'number' && obj['width'] > 0 ? obj['width'] : undefined);

  const height =
    (typeof obj['naturalHeight'] === 'number' && obj['naturalHeight'] > 0
      ? obj['naturalHeight']
      : undefined) ??
    (typeof obj['videoHeight'] === 'number' && obj['videoHeight'] > 0
      ? obj['videoHeight']
      : undefined) ??
    (typeof obj['displayHeight'] === 'number' && obj['displayHeight'] > 0
      ? obj['displayHeight']
      : undefined) ??
    (typeof obj['codedHeight'] === 'number' && obj['codedHeight'] > 0
      ? obj['codedHeight']
      : undefined) ??
    (typeof svgHeight === 'number' && svgHeight > 0 ? svgHeight : undefined) ??
    (typeof obj['height'] === 'number' && obj['height'] > 0 ? obj['height'] : undefined);

  if (width !== undefined && height !== undefined) {
    return { width, height };
  }
  return null;
}

async function encodeCanvasElement(
  canvas: HTMLCanvasElement,
  driverId: string,
): Promise<AiEncodedMedia> {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), 'image/png');
    });
    if (blob) {
      const bytes = await readBlobBytes(blob);
      return { mimeType: blob.type || 'image/png', base64: bytesToBase64(bytes) };
    }
  }
  if (typeof canvas.toDataURL === 'function') {
    const parsed = parseDataUrl(canvas.toDataURL('image/png'));
    if (parsed) {
      return parsed;
    }
  }
  throw new AiProviderUnsupportedModalityError(
    driverId,
    'image',
    `AI provider driver "${driverId}" could not encode HTMLCanvasElement in this environment.`,
  );
}

async function encodeBrowserImageSource(
  source: unknown,
  driverId: string,
): Promise<AiEncodedMedia> {
  // OffscreenCanvas directly
  if (
    typeof OffscreenCanvas !== 'undefined' &&
    source instanceof OffscreenCanvas &&
    typeof source.convertToBlob === 'function'
  ) {
    const blob = await source.convertToBlob({ type: 'image/png' });
    const bytes = await readBlobBytes(blob);
    return { mimeType: blob.type || 'image/png', base64: bytesToBase64(bytes) };
  }

  // HTMLCanvasElement directly
  if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
    return encodeCanvasElement(source, driverId);
  }

  const dims = resolveDrawableDimensions(source);
  if (!dims) {
    throw new AiProviderUnsupportedModalityError(
      driverId,
      'image',
      `AI provider driver "${driverId}" cannot encode browser-only image source in this environment. Pass a Blob or BufferSource instead.`,
    );
  }

  const imageData = isImageDataLike(source) ? source : null;

  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(dims.width, dims.height);
    const ctx = canvas.getContext('2d');
    if (ctx && typeof canvas.convertToBlob === 'function') {
      if (imageData) {
        ctx.putImageData(imageData as ImageData, 0, 0);
      } else {
        ctx.drawImage(source as CanvasImageSource, 0, 0, dims.width, dims.height);
      }
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const bytes = await readBlobBytes(blob);
      return { mimeType: blob.type || 'image/png', base64: bytesToBase64(bytes) };
    }
  }

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (ctx) {
      if (imageData) {
        ctx.putImageData(imageData as ImageData, 0, 0);
      } else {
        ctx.drawImage(source as CanvasImageSource, 0, 0, dims.width, dims.height);
      }
      return encodeCanvasElement(canvas, driverId);
    }
  }

  throw new AiProviderUnsupportedModalityError(
    driverId,
    'image',
    `AI provider driver "${driverId}" cannot encode browser-only image source in this environment (e.g. SSR). Pass a Blob or BufferSource instead.`,
  );
}

const imageBlobEncodeCache = new WeakMap<Blob, Promise<AiEncodedMedia>>();
const audioBlobEncodeCache = new WeakMap<Blob, Promise<AiEncodedMedia>>();
const imagePartEncodeCache = new WeakMap<AiPromptImagePart, Promise<AiEncodedMedia>>();
const audioPartEncodeCache = new WeakMap<AiPromptAudioPart, Promise<AiEncodedMedia>>();

function getOrCacheEncode<TKey extends object>(
  cache: WeakMap<TKey, Promise<AiEncodedMedia>>,
  key: TKey,
  factory: () => Promise<AiEncodedMedia>,
): Promise<AiEncodedMedia> {
  const cached = cache.get(key);
  if (cached) {
    return cached;
  }

  const pending = factory().catch((error: unknown) => {
    if (cache.get(key) === pending) {
      cache.delete(key);
    }
    throw error;
  });

  cache.set(key, pending);
  return pending;
}

/**
 * Encodes an `AiPromptImagePart` (`Blob`, `BufferSource`, or browser `ImageBitmapSource`)
 * into a `{ mimeType, base64 }` payload.
 *
 * SSR-safe: encodes `Blob` and `BufferSource` in Node/SSR and throws
 * `AiProviderUnsupportedModalityError` for browser-only DOM handles when canvas APIs
 * are unavailable.
 */
export function encodeImagePart(
  part: AiPromptImagePart,
  driverId = 'media-encoder',
): Promise<AiEncodedMedia> {
  const { value } = part;

  if (isBlobValue(value)) {
    return getOrCacheEncode(imageBlobEncodeCache, value, async () => {
      const bytes = await readBlobBytes(value);
      const mimeType =
        value.type && value.type.trim().length > 0 ? value.type : sniffImageMimeType(bytes);
      return { mimeType, base64: bytesToBase64(bytes) };
    });
  }

  return getOrCacheEncode(imagePartEncodeCache, part, async () => {
    const bufferBytes = extractBufferSourceBytes(value);
    if (bufferBytes) {
      return {
        mimeType: sniffImageMimeType(bufferBytes),
        base64: bytesToBase64(bufferBytes),
      };
    }

    return encodeBrowserImageSource(value, driverId);
  });
}

/**
 * Encodes an `AiPromptAudioPart` (`Blob`, `AudioBuffer`, or `BufferSource`)
 * into a `{ mimeType, base64 }` payload.
 *
 * `AudioBuffer` values are encoded to 16-bit PCM WAV (`audio/wav`) using a pure-JS
 * encoder with zero third-party dependencies.
 */
export function encodeAudioPart(
  part: AiPromptAudioPart,
  driverId = 'media-encoder',
): Promise<AiEncodedMedia> {
  const { value } = part;

  if (isBlobValue(value)) {
    return getOrCacheEncode(audioBlobEncodeCache, value, async () => {
      const bytes = await readBlobBytes(value);
      const mimeType =
        value.type && value.type.trim().length > 0 ? value.type : sniffAudioMimeType(bytes);
      return { mimeType, base64: bytesToBase64(bytes) };
    });
  }

  return getOrCacheEncode(audioPartEncodeCache, part, async () => {
    const bufferBytes = extractBufferSourceBytes(value);
    if (bufferBytes) {
      return {
        mimeType: sniffAudioMimeType(bufferBytes),
        base64: bytesToBase64(bufferBytes),
      };
    }

    if (isAudioBufferLike(value)) {
      const wavBytes = encodeAudioBufferToWav(value);
      return {
        mimeType: 'audio/wav',
        base64: bytesToBase64(wavBytes),
      };
    }

    throw new AiProviderUnsupportedModalityError(
      driverId,
      'audio',
      `AI provider driver "${driverId}" cannot encode the provided audio source in this environment.`,
    );
  });
}

/**
 * Convenience helper that dispatches `AiPromptImagePart` to `encodeImagePart()`
 * and `AiPromptAudioPart` to `encodeAudioPart()`.
 */
export function encodeMediaPart(
  part: AiPromptImagePart | AiPromptAudioPart,
  driverId = 'media-encoder',
): Promise<AiEncodedMedia> {
  return part.type === 'image' ? encodeImagePart(part, driverId) : encodeAudioPart(part, driverId);
}

/** Internal helper: returns `true` if a content part array contains any non-text media part. */
export function hasMediaParts(parts: readonly AiPromptContentPart[] | undefined): boolean {
  if (!parts || parts.length === 0) {
    return false;
  }
  return parts.some((part) => part.type !== 'text');
}

/** Internal helper: returns `true` if any message in a list contains non-text media parts. */
export function messagesHaveMediaParts(
  messages: readonly AiPromptMessage[],
  chatMessages?: readonly AiChatMessage[],
): boolean {
  if (chatMessages) {
    return chatMessages.some((msg) => hasMediaParts(msg.parts));
  }
  return messages.some((msg) => Array.isArray(msg.content) && hasMediaParts(msg.content));
}

/** Joins all text parts in a normalized wire content array into a single newline-delimited string. */
export function wirePartsToText(parts: readonly AiWireContentPart[]): string {
  const chunks: string[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      chunks.push(part.text);
    }
  }
  return chunks.join('\n');
}

/**
 * Validates that every content modality present in `messages` and optional `chatMessages`
 * is declared in `supportedModalities`, throwing `AiProviderUnsupportedModalityError` before
 * network dispatch or history commit.
 */
export function assertSupportedModalities(
  driverId: string,
  supportedModalities: readonly AiModalityType[] | undefined,
  messages: readonly AiPromptMessage[],
  chatMessages?: readonly AiChatMessage[],
): void {
  if (!supportedModalities) {
    return;
  }
  const allowed = new Set<AiModalityType>(supportedModalities);

  for (const msg of messages) {
    if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (!allowed.has(part.type)) {
          throw new AiProviderUnsupportedModalityError(driverId, part.type);
        }
      }
    }
  }

  if (chatMessages) {
    for (const msg of chatMessages) {
      if (msg.parts) {
        for (const part of msg.parts) {
          if (!allowed.has(part.type)) {
            throw new AiProviderUnsupportedModalityError(driverId, part.type);
          }
        }
      }
    }
  }
}

async function normalizeWireParts(
  parts: readonly AiPromptContentPart[],
  driverId: string,
): Promise<AiWireContentPart[]> {
  return Promise.all(
    parts.map(async (part): Promise<AiWireContentPart> => {
      if (part.type === 'text') {
        return { type: 'text', text: part.value };
      }
      if (part.type === 'image') {
        const encoded = await encodeImagePart(part, driverId);
        return { type: 'image', mimeType: encoded.mimeType, data: encoded.base64 };
      }
      const encoded = await encodeAudioPart(part, driverId);
      return { type: 'audio', mimeType: encoded.mimeType, data: encoded.base64 };
    }),
  );
}

/**
 * Pre-normalizes conversation messages by encoding `Blob`, `BufferSource`, `ImageBitmapSource`,
 * and `AudioBuffer` parts into base64 `AiWireContentPart[]` payloads.
 */
export async function normalizeWireMessages(
  messages: readonly AiPromptMessage[],
  driverId = 'media-encoder',
): Promise<AiWireMessage[]> {
  return Promise.all(
    messages.map(async (msg): Promise<AiWireMessage> => {
      const prefix = msg.prefix !== undefined ? { prefix: msg.prefix } : {};
      if (typeof msg.content === 'string') {
        return { role: msg.role, content: msg.content, ...prefix };
      }
      return {
        role: msg.role,
        content: await normalizeWireParts(msg.content, driverId),
        ...prefix,
      };
    }),
  );
}

/**
 * Pre-normalizes multimodal `AiChatMessage.parts` into base64 `AiWireContentPart[]` arrays
 * keyed by `AiChatMessage.id` for `promptToolTurn()` drivers.
 */
export async function normalizeWireChatParts(
  chatMessages: readonly AiChatMessage[],
  driverId = 'media-encoder',
): Promise<Record<string, AiWireContentPart[]>> {
  const entries = await Promise.all(
    chatMessages
      .filter((msg) => msg.parts !== undefined && msg.parts.length > 0)
      .map(async (msg): Promise<[string, AiWireContentPart[]]> => [
        msg.id,
        await normalizeWireParts(msg.parts!, driverId),
      ]),
  );
  return Object.fromEntries(entries);
}
