import type {
  AiPromptAudioValue,
  AiPromptContentPart,
  AiPromptImageValue,
  AiPromptMessage,
} from '@angular-helpers/ai';

/** Base64-encoded binary attachment and its verified MIME type. */
export interface EncodedMedia {
  readonly data: string;
  readonly mimeType: string;
}

/** JSON-safe representation of a multimodal content part for default HTTP proxy serialization. */
export type EncodedProxyContentPart =
  | { readonly type: 'text'; readonly value: string }
  | { readonly type: 'image'; readonly mimeType: string; readonly data: string }
  | { readonly type: 'audio'; readonly mimeType: string; readonly data: string };

/**
 * Returns `true` when `content` is a structured `AiPromptContentPart[]` containing
 * at least one non-text (`'image'` or `'audio'`) attachment.
 */
export function hasMultimodalParts(
  content: AiPromptMessage['content'] | readonly AiPromptContentPart[] | undefined,
): content is readonly AiPromptContentPart[] {
  if (!Array.isArray(content) || content.length === 0) {
    return false;
  }
  return content.some((part) => part.type !== 'text');
}

/**
 * Encodes a `Uint8Array` into a Base64 string in chunks to avoid call-stack overflow
 * on large image/audio payloads. Works identically in browsers and Node.js SSR.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function normalizeMimeType(
  raw: string | undefined,
  expectedPrefix: 'image/' | 'audio/',
): string | undefined {
  if (!raw) {
    return undefined;
  }
  const normalized = raw.split(';')[0]?.trim().toLowerCase();
  if (normalized && normalized.startsWith(expectedPrefix)) {
    return normalized;
  }
  return undefined;
}

function sniffImageMimeType(bytes: Uint8Array): string {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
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
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'audio/mp4';
  }
  return 'audio/wav';
}

function isBlob(value: unknown): value is Blob {
  return typeof Blob === 'function' && value instanceof Blob;
}

function isOffscreenCanvas(value: unknown): value is OffscreenCanvas {
  return typeof OffscreenCanvas === 'function' && value instanceof OffscreenCanvas;
}

function isHtmlCanvasElement(value: unknown): value is HTMLCanvasElement {
  return typeof HTMLCanvasElement === 'function' && value instanceof HTMLCanvasElement;
}

function isImageBitmap(value: unknown): value is ImageBitmap {
  return typeof ImageBitmap === 'function' && value instanceof ImageBitmap;
}

function isHtmlImageElement(value: unknown): value is HTMLImageElement {
  return typeof HTMLImageElement === 'function' && value instanceof HTMLImageElement;
}

function isHtmlVideoElement(value: unknown): value is HTMLVideoElement {
  return typeof HTMLVideoElement === 'function' && value instanceof HTMLVideoElement;
}

function isImageData(value: unknown): value is ImageData {
  return typeof ImageData === 'function' && value instanceof ImageData;
}

function isAudioBuffer(value: unknown): value is AudioBuffer {
  if (typeof AudioBuffer === 'function' && value instanceof AudioBuffer) {
    return true;
  }
  if (typeof value === 'object' && value !== null) {
    const candidate = value as Partial<AudioBuffer>;
    return (
      typeof candidate.numberOfChannels === 'number' &&
      typeof candidate.length === 'number' &&
      typeof candidate.sampleRate === 'number' &&
      typeof candidate.getChannelData === 'function'
    );
  }
  return false;
}

async function blobToBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (typeof FileReader === 'function') {
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob bytes.'));
      reader.readAsArrayBuffer(blob);
    });
    return new Uint8Array(buffer);
  }
  throw new Error('Unable to read Blob bytes in the current runtime environment.');
}

async function htmlCanvasToPngEncoded(canvas: HTMLCanvasElement): Promise<EncodedMedia> {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error('Failed to export HTMLCanvasElement to PNG Blob.'));
        }
      }, 'image/png');
    });
    const bytes = await blobToBytes(blob);
    return { data: bytesToBase64(bytes), mimeType: 'image/png' };
  }
  if (typeof canvas.toDataURL === 'function') {
    const dataUrl = canvas.toDataURL('image/png');
    const commaIndex = dataUrl.indexOf(',');
    if (commaIndex === -1) {
      throw new Error('Failed to export HTMLCanvasElement to PNG data URL.');
    }
    return { data: dataUrl.slice(commaIndex + 1), mimeType: 'image/png' };
  }
  throw new Error('HTMLCanvasElement does not support toBlob() or toDataURL().');
}

async function rasterizeToPng(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) => void,
): Promise<EncodedMedia> {
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));

  if (typeof OffscreenCanvas === 'function') {
    const canvas = new OffscreenCanvas(safeWidth, safeHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D rendering context from OffscreenCanvas.');
    }
    draw(ctx);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const bytes = await blobToBytes(blob);
    return { data: bytesToBase64(bytes), mimeType: 'image/png' };
  }

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = safeWidth;
    canvas.height = safeHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D rendering context from HTMLCanvasElement.');
    }
    draw(ctx);
    return htmlCanvasToPngEncoded(canvas);
  }

  throw new Error(
    'Canvas APIs are unavailable in this runtime; pass a Blob or BufferSource for SSR image encoding.',
  );
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Encodes an `AudioBuffer` into a 16-bit PCM RIFF/WAVE binary buffer.
 */
function encodeAudioBufferToWav(audioBuffer: AudioBuffer): Uint8Array {
  const numChannels = audioBuffer.numberOfChannels;
  if (numChannels <= 0) {
    throw new Error('AudioBuffer must have at least one audio channel.');
  }
  const sampleRate = audioBuffer.sampleRate;
  const numFrames = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;

  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = Array.from({ length: numChannels }, (_, ch) => audioBuffer.getChannelData(ch));
  let offset = 44;
  for (let frame = 0; frame < numFrames; frame += 1) {
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = Math.max(-1, Math.min(1, channels[ch][frame] ?? 0));
      const int16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

/**
 * Encodes an `AiPromptImageValue` (`Blob`, `ArrayBuffer`, `ArrayBufferView`, `OffscreenCanvas`,
 * `HTMLCanvasElement`, `ImageBitmap`, `HTMLImageElement`, `ImageData`, or `HTMLVideoElement`)
 * into base64 data and a verified image MIME type.
 */
export async function encodeImageValue(value: AiPromptImageValue): Promise<EncodedMedia> {
  if (isBlob(value)) {
    const bytes = await blobToBytes(value);
    const mimeType = normalizeMimeType(value.type, 'image/') ?? sniffImageMimeType(bytes);
    return { data: bytesToBase64(bytes), mimeType };
  }

  if (value instanceof ArrayBuffer) {
    const bytes = new Uint8Array(value);
    return { data: bytesToBase64(bytes), mimeType: sniffImageMimeType(bytes) };
  }

  if (ArrayBuffer.isView(value)) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return { data: bytesToBase64(bytes), mimeType: sniffImageMimeType(bytes) };
  }

  if (isOffscreenCanvas(value)) {
    const blob = await value.convertToBlob({ type: 'image/png' });
    const bytes = await blobToBytes(blob);
    return { data: bytesToBase64(bytes), mimeType: 'image/png' };
  }

  if (isHtmlCanvasElement(value)) {
    return htmlCanvasToPngEncoded(value);
  }

  if (isImageBitmap(value)) {
    return rasterizeToPng(value.width, value.height, (ctx) => {
      ctx.drawImage(value, 0, 0);
    });
  }

  if (isHtmlImageElement(value)) {
    const width = value.naturalWidth || value.width;
    const height = value.naturalHeight || value.height;
    return rasterizeToPng(width, height, (ctx) => {
      ctx.drawImage(value, 0, 0);
    });
  }

  if (isImageData(value)) {
    return rasterizeToPng(value.width, value.height, (ctx) => {
      ctx.putImageData(value, 0, 0);
    });
  }

  if (isHtmlVideoElement(value)) {
    const width = value.videoWidth || value.width;
    const height = value.videoHeight || value.height;
    return rasterizeToPng(width, height, (ctx) => {
      ctx.drawImage(value, 0, 0);
    });
  }

  throw new Error('Unsupported image input value for multimodal wire encoding.');
}

/**
 * Encodes an `AiPromptAudioValue` (`Blob`, `ArrayBuffer`, `ArrayBufferView`, or `AudioBuffer`)
 * into base64 data and a verified audio MIME type.
 */
export async function encodeAudioValue(value: AiPromptAudioValue): Promise<EncodedMedia> {
  if (isBlob(value)) {
    const bytes = await blobToBytes(value);
    const mimeType = normalizeMimeType(value.type, 'audio/') ?? sniffAudioMimeType(bytes);
    return { data: bytesToBase64(bytes), mimeType };
  }

  if (value instanceof ArrayBuffer) {
    const bytes = new Uint8Array(value);
    return { data: bytesToBase64(bytes), mimeType: sniffAudioMimeType(bytes) };
  }

  if (ArrayBuffer.isView(value)) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return { data: bytesToBase64(bytes), mimeType: sniffAudioMimeType(bytes) };
  }

  if (isAudioBuffer(value)) {
    const wavBytes = encodeAudioBufferToWav(value);
    return { data: bytesToBase64(wavBytes), mimeType: 'audio/wav' };
  }

  throw new Error('Unsupported audio input value for multimodal wire encoding.');
}

/**
 * Maps a normalized audio MIME type to the OpenAI `input_audio.format` identifier.
 */
export function mimeTypeToOpenAiAudioFormat(mimeType: string): string {
  const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (normalized === 'audio/wav' || normalized === 'audio/x-wav' || normalized === 'audio/wave') {
    return 'wav';
  }
  if (normalized === 'audio/mpeg' || normalized === 'audio/mp3') {
    return 'mp3';
  }
  if (normalized.startsWith('audio/')) {
    return normalized.slice('audio/'.length);
  }
  return 'wav';
}

/**
 * Serializes `AiPromptContentPart[]` into JSON-safe objects for default HTTP proxy payloads.
 */
export async function encodeProxyParts(
  parts: readonly AiPromptContentPart[],
): Promise<EncodedProxyContentPart[]> {
  const encoded: EncodedProxyContentPart[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      encoded.push({ type: 'text', value: part.value });
    } else if (part.type === 'image') {
      const media = await encodeImageValue(part.value);
      encoded.push({ type: 'image', mimeType: media.mimeType, data: media.data });
    } else {
      const media = await encodeAudioValue(part.value);
      encoded.push({ type: 'audio', mimeType: media.mimeType, data: media.data });
    }
  }
  return encoded;
}
