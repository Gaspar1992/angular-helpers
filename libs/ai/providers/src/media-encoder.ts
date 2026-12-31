import type {
  AiChatMessage,
  AiModalityType,
  AiPromptAudioValue,
  AiPromptContentPart,
  AiPromptImageValue,
  AiPromptMessage,
} from '@angular-helpers/ai';
import {
  AiProviderUnsupportedModalityError,
  type AiWireContentPart,
  type AiWireMediaPart,
  type AiWireMessage,
} from './providers.types';

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * SSR-safe, dependency-free base64 encoder for arbitrary `Uint8Array` payloads.
 * Uses chunked `btoa` when available (browsers and Node 16+) and falls back to
 * pure-JS RFC 4648 encoding if `btoa` is unavailable.
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) {
    return '';
  }

  if (typeof globalThis.btoa === 'function') {
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.byteLength; i += chunkSize) {
      const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
      let binary = '';
      for (let j = 0; j < slice.length; j += 1) {
        binary += String.fromCharCode(slice[j]);
      }
      chunks.push(binary);
    }
    return globalThis.btoa(chunks.join(''));
  }

  let output = '';
  for (let i = 0; i < bytes.byteLength; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.byteLength;
    const hasB2 = i + 2 < bytes.byteLength;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;

    output += BASE64_ALPHABET[b0 >> 2];
    output += BASE64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    output += hasB1 ? BASE64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    output += hasB2 ? BASE64_ALPHABET[b2 & 0x3f] : '=';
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

interface AudioBufferLike {
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  readonly length: number;
  getChannelData(channel: number): Float32Array;
}

function isAudioBufferLike(value: unknown): value is AudioBufferLike {
  if (typeof AudioBuffer === 'function' && value instanceof AudioBuffer) {
    return true;
  }
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['numberOfChannels'] === 'number' &&
    typeof candidate['sampleRate'] === 'number' &&
    typeof candidate['length'] === 'number' &&
    typeof candidate['getChannelData'] === 'function'
  );
}

function isBlobLike(value: unknown): value is Blob {
  if (typeof Blob === 'function' && value instanceof Blob) {
    return true;
  }
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { arrayBuffer?: unknown }).arrayBuffer === 'function' &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}

function isBufferSource(value: unknown): value is BufferSource {
  return value instanceof ArrayBuffer || ArrayBuffer.isView(value);
}

function toUint8ArrayFromBufferSource(value: BufferSource): Uint8Array {
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i += 1) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

/**
 * Serializes a Web Audio `AudioBuffer` into an uncompressed 16-bit PCM WAV byte buffer.
 */
export function encodeAudioBufferToWav(audioBuffer: AudioBufferLike): Uint8Array {
  const numChannels = Math.max(1, audioBuffer.numberOfChannels);
  const sampleRate = Math.max(1, Math.round(audioBuffer.sampleRate));
  const frameCount = Math.max(0, audioBuffer.length);
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = frameCount * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bytesPerSample * 8, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch += 1) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < frameCount; i += 1) {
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

function parseDataUrl(dataUrl: string): { readonly mimeType: string; readonly data: string } {
  const commaIndex = dataUrl.indexOf(',');
  if (commaIndex === -1) {
    throw new Error('Failed to encode image canvas to base64 data URL.');
  }
  const header = dataUrl.slice(0, commaIndex);
  const data = dataUrl.slice(commaIndex + 1);
  const mimeMatch = /^data:([^;,]+)/i.exec(header);
  return {
    mimeType: mimeMatch?.[1] || 'image/png',
    data,
  };
}

function resolveCanvasSourceDimensions(source: unknown): {
  readonly width: number;
  readonly height: number;
} {
  const s = source as Record<string, unknown>;
  const width =
    (typeof s['naturalWidth'] === 'number' && s['naturalWidth'] > 0 ? s['naturalWidth'] : 0) ||
    (typeof s['videoWidth'] === 'number' && s['videoWidth'] > 0 ? s['videoWidth'] : 0) ||
    (typeof s['displayWidth'] === 'number' && s['displayWidth'] > 0 ? s['displayWidth'] : 0) ||
    (typeof s['width'] === 'number' && s['width'] > 0 ? s['width'] : 0);
  const height =
    (typeof s['naturalHeight'] === 'number' && s['naturalHeight'] > 0 ? s['naturalHeight'] : 0) ||
    (typeof s['videoHeight'] === 'number' && s['videoHeight'] > 0 ? s['videoHeight'] : 0) ||
    (typeof s['displayHeight'] === 'number' && s['displayHeight'] > 0 ? s['displayHeight'] : 0) ||
    (typeof s['height'] === 'number' && s['height'] > 0 ? s['height'] : 0);
  return { width: width || 1, height: height || 1 };
}

function isImageDataLike(value: unknown): value is ImageData {
  if (typeof ImageData === 'function' && value instanceof ImageData) {
    return true;
  }
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['width'] === 'number' &&
    typeof candidate['height'] === 'number' &&
    candidate['data'] instanceof Uint8ClampedArray
  );
}

async function encodeImageBitmapSourceViaCanvas(
  source: ImageBitmapSource,
): Promise<{ readonly mimeType: string; readonly data: string }> {
  // OffscreenCanvas directly
  if (
    typeof source === 'object' &&
    source !== null &&
    typeof (source as OffscreenCanvas).convertToBlob === 'function'
  ) {
    const blob = await (source as OffscreenCanvas).convertToBlob({ type: 'image/png' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      mimeType: blob.type || 'image/png',
      data: uint8ArrayToBase64(bytes),
    };
  }

  // HTMLCanvasElement directly
  if (
    typeof source === 'object' &&
    source !== null &&
    typeof (source as HTMLCanvasElement).toDataURL === 'function'
  ) {
    return parseDataUrl((source as HTMLCanvasElement).toDataURL('image/png'));
  }

  const { width, height } = resolveCanvasSourceDimensions(source);

  if (typeof OffscreenCanvas === 'function') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (isImageDataLike(source)) {
        ctx.putImageData(source, 0, 0);
      } else {
        ctx.drawImage(source as CanvasImageSource, 0, 0);
      }
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return {
        mimeType: blob.type || 'image/png',
        data: uint8ArrayToBase64(bytes),
      };
    }
  }

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (isImageDataLike(source)) {
        ctx.putImageData(source, 0, 0);
      } else {
        ctx.drawImage(source as CanvasImageSource, 0, 0);
      }
      return parseDataUrl(canvas.toDataURL('image/png'));
    }
  }

  throw new Error(
    'Unable to encode browser ImageBitmapSource without OffscreenCanvas or HTMLCanvasElement (e.g. during SSR). Pass a Blob or BufferSource (Uint8Array/ArrayBuffer) instead.',
  );
}

async function encodeImagePart(value: AiPromptImageValue): Promise<AiWireMediaPart> {
  if (isBlobLike(value)) {
    const bytes = new Uint8Array(await value.arrayBuffer());
    return {
      type: 'image',
      mimeType: value.type || sniffImageMimeType(bytes),
      data: uint8ArrayToBase64(bytes),
    };
  }

  if (isBufferSource(value)) {
    const bufferBytes = toUint8ArrayFromBufferSource(value);
    return {
      type: 'image',
      mimeType: sniffImageMimeType(bufferBytes),
      data: uint8ArrayToBase64(bufferBytes),
    };
  }

  const encoded = await encodeImageBitmapSourceViaCanvas(value);
  return {
    type: 'image',
    mimeType: encoded.mimeType,
    data: encoded.data,
  };
}

async function encodeAudioPart(value: AiPromptAudioValue): Promise<AiWireMediaPart> {
  if (isBlobLike(value)) {
    const bytes = new Uint8Array(await value.arrayBuffer());
    return {
      type: 'audio',
      mimeType: value.type || sniffAudioMimeType(bytes),
      data: uint8ArrayToBase64(bytes),
    };
  }

  if (isBufferSource(value)) {
    const bufferBytes = toUint8ArrayFromBufferSource(value);
    return {
      type: 'audio',
      mimeType: sniffAudioMimeType(bufferBytes),
      data: uint8ArrayToBase64(bufferBytes),
    };
  }

  if (isAudioBufferLike(value)) {
    const wavBytes = encodeAudioBufferToWav(value);
    return {
      type: 'audio',
      mimeType: 'audio/wav',
      data: uint8ArrayToBase64(wavBytes),
    };
  }

  throw new Error('Unsupported audio input value. Expected Blob, AudioBuffer, or BufferSource.');
}

async function normalizeContentParts(
  parts: readonly AiPromptContentPart[],
): Promise<readonly AiWireContentPart[]> {
  const normalized: AiWireContentPart[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      normalized.push({ type: 'text', text: part.value });
    } else if (part.type === 'image') {
      normalized.push(await encodeImagePart(part.value));
    } else {
      normalized.push(await encodeAudioPart(part.value));
    }
  }
  return normalized;
}

/**
 * Encodes all multimodal parts across `AiPromptMessage[]` into SSR-safe base64 `AiWireMessage[]`.
 */
export async function normalizeWireMessages(
  messages: readonly AiPromptMessage[],
): Promise<readonly AiWireMessage[]> {
  const result: AiWireMessage[] = [];
  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      result.push({
        role: msg.role,
        content: msg.content,
        ...(msg.prefix !== undefined ? { prefix: msg.prefix } : {}),
      });
    } else {
      result.push({
        role: msg.role,
        content: await normalizeContentParts(msg.content),
        ...(msg.prefix !== undefined ? { prefix: msg.prefix } : {}),
      });
    }
  }
  return result;
}

/**
 * Encodes multimodal `AiChatMessage.parts` into a lookup map keyed by `AiChatMessage.id`.
 */
export async function normalizeWireChatParts(
  chatMessages: readonly AiChatMessage[],
): Promise<Readonly<Record<string, readonly AiWireContentPart[]>>> {
  const map: Record<string, readonly AiWireContentPart[]> = {};
  for (const msg of chatMessages) {
    if (msg.parts && msg.parts.length > 0) {
      map[msg.id] = await normalizeContentParts(msg.parts);
    }
  }
  return map;
}

/**
 * Extracts plain text from an `AiWireMessage` or `AiWireContentPart[]`.
 */
export function wirePartsToText(parts: readonly AiWireContentPart[]): string {
  return parts
    .filter(
      (part): part is { readonly type: 'text'; readonly text: string } => part.type === 'text',
    )
    .map((part) => part.text)
    .join('\n');
}

/**
 * Validates that every modality present in `messages` (and optional `chatMessages`) is declared
 * in `supportedModalities`. Throws a descriptive error on the first unsupported modality.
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

  const supported = new Set<AiModalityType>(supportedModalities);

  const checkParts = (parts: readonly AiPromptContentPart[]): void => {
    for (const part of parts) {
      if (!supported.has(part.type)) {
        throw new AiProviderUnsupportedModalityError(
          driverId,
          part.type,
          `AI provider (${driverId}) does not support "${part.type}" input. Supported modalities: ${supportedModalities.join(', ')}.`,
        );
      }
    }
  };

  for (const msg of messages) {
    if (Array.isArray(msg.content)) {
      checkParts(msg.content);
    }
  }

  if (chatMessages) {
    for (const msg of chatMessages) {
      if (msg.parts && msg.parts.length > 0) {
        checkParts(msg.parts);
      }
    }
  }
}
