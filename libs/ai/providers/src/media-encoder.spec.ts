import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bytesToBase64,
  encodeAudioValue,
  encodeImageValue,
  encodeProxyParts,
  hasMultimodalParts,
  mimeTypeToOpenAiAudioFormat,
} from './media-encoder';

const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
const JPEG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF_HEADER = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const WEBP_HEADER = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const WAV_HEADER = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
]);
const MP3_ID3_HEADER = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00]);
const OGG_HEADER = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00]);
const FLAC_HEADER = new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0x00]);

describe('media-encoder', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('detects multimodal parts vs text-only content', () => {
    expect(hasMultimodalParts(undefined)).toBe(false);
    expect(hasMultimodalParts('plain text')).toBe(false);
    expect(hasMultimodalParts([])).toBe(false);
    expect(hasMultimodalParts([{ type: 'text', value: 'hello' }])).toBe(false);
    expect(
      hasMultimodalParts([
        { type: 'text', value: 'hello' },
        { type: 'image', value: PNG_HEADER },
      ]),
    ).toBe(true);
    expect(hasMultimodalParts([{ type: 'audio', value: WAV_HEADER }])).toBe(true);
  });

  it('encodes Blob, ArrayBuffer, and ArrayBufferView image values with verified MIME types', async () => {
    const jpegBlob = new Blob([JPEG_HEADER], { type: 'image/jpeg; charset=binary' });
    expect(await encodeImageValue(jpegBlob)).toEqual({
      data: bytesToBase64(JPEG_HEADER),
      mimeType: 'image/jpeg',
    });

    const untypedPngBlob = new Blob([PNG_HEADER]);
    expect(await encodeImageValue(untypedPngBlob)).toEqual({
      data: bytesToBase64(PNG_HEADER),
      mimeType: 'image/png',
    });

    expect(await encodeImageValue(GIF_HEADER.buffer.slice(0))).toEqual({
      data: bytesToBase64(GIF_HEADER),
      mimeType: 'image/gif',
    });

    const view = new DataView(WEBP_HEADER.buffer, WEBP_HEADER.byteOffset, WEBP_HEADER.byteLength);
    expect(await encodeImageValue(view)).toEqual({
      data: bytesToBase64(WEBP_HEADER),
      mimeType: 'image/webp',
    });
  });

  it('encodes OffscreenCanvas, HTMLCanvasElement, ImageBitmap, and HTMLImageElement as PNG', async () => {
    const originalOffscreen = globalThis.OffscreenCanvas;
    const originalImageBitmap = globalThis.ImageBitmap;

    const fakeDrawImage = vi.fn();
    class FakeOffscreenCanvas {
      width: number;
      height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }
      getContext(): { drawImage: typeof fakeDrawImage } {
        return { drawImage: fakeDrawImage };
      }
      async convertToBlob(): Promise<Blob> {
        return new Blob([PNG_HEADER], { type: 'image/png' });
      }
    }

    class FakeImageBitmap {
      width = 16;
      height = 16;
      close(): void {
        // noop
      }
    }

    Object.defineProperty(globalThis, 'OffscreenCanvas', {
      value: FakeOffscreenCanvas,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'ImageBitmap', {
      value: FakeImageBitmap,
      configurable: true,
      writable: true,
    });

    try {
      const offscreen = new FakeOffscreenCanvas(8, 8) as unknown as OffscreenCanvas;
      expect(await encodeImageValue(offscreen)).toEqual({
        data: bytesToBase64(PNG_HEADER),
        mimeType: 'image/png',
      });

      const bitmap = new FakeImageBitmap() as unknown as ImageBitmap;
      expect(await encodeImageValue(bitmap)).toEqual({
        data: bytesToBase64(PNG_HEADER),
        mimeType: 'image/png',
      });
      expect(fakeDrawImage).toHaveBeenCalledWith(bitmap, 0, 0);

      const img = document.createElement('img');
      Object.defineProperty(img, 'naturalWidth', { value: 32, configurable: true });
      Object.defineProperty(img, 'naturalHeight', { value: 24, configurable: true });
      expect(await encodeImageValue(img)).toEqual({
        data: bytesToBase64(PNG_HEADER),
        mimeType: 'image/png',
      });
      expect(fakeDrawImage).toHaveBeenCalledWith(img, 0, 0);

      const canvas = document.createElement('canvas');
      canvas.toBlob = ((cb: BlobCallback) => {
        cb(new Blob([PNG_HEADER], { type: 'image/png' }));
      }) as typeof canvas.toBlob;
      expect(await encodeImageValue(canvas)).toEqual({
        data: bytesToBase64(PNG_HEADER),
        mimeType: 'image/png',
      });
    } finally {
      Object.defineProperty(globalThis, 'OffscreenCanvas', {
        value: originalOffscreen,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'ImageBitmap', {
        value: originalImageBitmap,
        configurable: true,
        writable: true,
      });
    }
  });

  it('encodes Blob, ArrayBuffer, ArrayBufferView, and AudioBuffer audio values', async () => {
    const mp3Blob = new Blob([MP3_ID3_HEADER], { type: 'audio/mpeg' });
    expect(await encodeAudioValue(mp3Blob)).toEqual({
      data: bytesToBase64(MP3_ID3_HEADER),
      mimeType: 'audio/mpeg',
    });

    expect(await encodeAudioValue(OGG_HEADER.buffer.slice(0))).toEqual({
      data: bytesToBase64(OGG_HEADER),
      mimeType: 'audio/ogg',
    });

    expect(await encodeAudioValue(FLAC_HEADER)).toEqual({
      data: bytesToBase64(FLAC_HEADER),
      mimeType: 'audio/flac',
    });

    // AudioBuffer -> 16-bit PCM WAV
    const fakeAudioBuffer = {
      numberOfChannels: 2,
      length: 2,
      sampleRate: 16000,
      duration: 2 / 16000,
      getChannelData: (ch: number) =>
        ch === 0 ? new Float32Array([0, 1]) : new Float32Array([-1, 0.5]),
    } as unknown as AudioBuffer;

    const encodedWav = await encodeAudioValue(fakeAudioBuffer);
    expect(encodedWav.mimeType).toBe('audio/wav');

    const decoded = Uint8Array.from(atob(encodedWav.data), (c) => c.charCodeAt(0));
    const view = new DataView(decoded.buffer);
    const riff = String.fromCharCode(decoded[0], decoded[1], decoded[2], decoded[3]);
    const wave = String.fromCharCode(decoded[8], decoded[9], decoded[10], decoded[11]);
    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // stereo
    expect(view.getUint32(24, true)).toBe(16000); // sampleRate
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    expect(view.getUint32(40, true)).toBe(8); // 2 frames * 2 channels * 2 bytes
    expect(view.getInt16(44, true)).toBe(0); // frame 0 ch 0
    expect(view.getInt16(46, true)).toBe(-32768); // frame 0 ch 1
    expect(view.getInt16(48, true)).toBe(32767); // frame 1 ch 0
  });

  it('maps audio MIME types to OpenAI input_audio format identifiers and encodes proxy parts', async () => {
    expect(mimeTypeToOpenAiAudioFormat('audio/wav')).toBe('wav');
    expect(mimeTypeToOpenAiAudioFormat('audio/x-wav')).toBe('wav');
    expect(mimeTypeToOpenAiAudioFormat('audio/mpeg')).toBe('mp3');
    expect(mimeTypeToOpenAiAudioFormat('audio/mp3')).toBe('mp3');
    expect(mimeTypeToOpenAiAudioFormat('audio/ogg; codecs=opus')).toBe('ogg');

    const encoded = await encodeProxyParts([
      { type: 'text', value: 'Analyze' },
      { type: 'image', value: PNG_HEADER },
      { type: 'audio', value: WAV_HEADER },
    ]);
    expect(encoded).toEqual([
      { type: 'text', value: 'Analyze' },
      { type: 'image', mimeType: 'image/png', data: bytesToBase64(PNG_HEADER) },
      { type: 'audio', mimeType: 'audio/wav', data: bytesToBase64(WAV_HEADER) },
    ]);
    expect(mimeTypeToOpenAiAudioFormat('application/octet-stream')).toBe('wav');
  });

  it('covers additional audio magic bytes, fallbacks, canvas paths, and error guards', async () => {
    const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01]);
    const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);
    const unknownBytes = new Uint8Array([0x01, 0x02, 0x03, 0x04]);

    expect((await encodeAudioValue(webmBytes)).mimeType).toBe('audio/webm');
    expect((await encodeAudioValue(mp4Bytes)).mimeType).toBe('audio/mp4');
    expect((await encodeAudioValue(unknownBytes)).mimeType).toBe('audio/wav');
    expect((await encodeImageValue(unknownBytes)).mimeType).toBe('image/png');

    // HTMLCanvasElement toDataURL fallback when toBlob is absent
    const canvasFallback = document.createElement('canvas');
    Object.defineProperty(canvasFallback, 'toBlob', { value: undefined, configurable: true });
    canvasFallback.toDataURL = vi.fn(() => `data:image/png;base64,${bytesToBase64(PNG_HEADER)}`);
    expect(await encodeImageValue(canvasFallback)).toEqual({
      data: bytesToBase64(PNG_HEADER),
      mimeType: 'image/png',
    });

    // HTMLCanvasElement toBlob returning null rejects cleanly
    const canvasNullBlob = document.createElement('canvas');
    canvasNullBlob.toBlob = ((cb: BlobCallback) => cb(null)) as typeof canvasNullBlob.toBlob;
    await expect(encodeImageValue(canvasNullBlob)).rejects.toThrow(/Failed to export/);

    // Rasterize via document.createElement('canvas') when OffscreenCanvas is absent
    const originalOffscreen = globalThis.OffscreenCanvas;
    const originalImageData = globalThis.ImageData;
    const drawImage = vi.fn();
    const putImageData = vi.fn();
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName === 'canvas') {
        const c = el as HTMLCanvasElement;
        c.getContext = vi.fn(() => ({ drawImage, putImageData })) as unknown as typeof c.getContext;
        c.toBlob = ((cb: BlobCallback) =>
          cb(new Blob([PNG_HEADER], { type: 'image/png' }))) as typeof c.toBlob;
      }
      return el;
    }) as typeof document.createElement);

    class FakeImageData {
      width = 4;
      height = 4;
      data = new Uint8ClampedArray(64);
    }

    Object.defineProperty(globalThis, 'OffscreenCanvas', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'ImageData', {
      value: FakeImageData,
      configurable: true,
      writable: true,
    });

    try {
      const imgData = new FakeImageData() as unknown as ImageData;
      expect(await encodeImageValue(imgData)).toEqual({
        data: bytesToBase64(PNG_HEADER),
        mimeType: 'image/png',
      });
      expect(putImageData).toHaveBeenCalledWith(imgData, 0, 0);

      const video = origCreateElement('video');
      Object.defineProperty(video, 'videoWidth', { value: 64, configurable: true });
      Object.defineProperty(video, 'videoHeight', { value: 48, configurable: true });
      expect(await encodeImageValue(video)).toEqual({
        data: bytesToBase64(PNG_HEADER),
        mimeType: 'image/png',
      });
      expect(drawImage).toHaveBeenCalledWith(video, 0, 0);
    } finally {
      Object.defineProperty(globalThis, 'OffscreenCanvas', {
        value: originalOffscreen,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'ImageData', {
        value: originalImageData,
        configurable: true,
        writable: true,
      });
    }

    // AudioBuffer with 0 channels and unsupported inputs reject cleanly
    const zeroChannelAudio = {
      numberOfChannels: 0,
      length: 0,
      sampleRate: 16000,
      getChannelData: () => new Float32Array(0),
    } as unknown as AudioBuffer;
    await expect(encodeAudioValue(zeroChannelAudio)).rejects.toThrow(/at least one audio channel/);
    await expect(encodeImageValue({} as unknown as Blob)).rejects.toThrow(
      /Unsupported image input/,
    );
    await expect(encodeAudioValue({} as unknown as Blob)).rejects.toThrow(
      /Unsupported audio input/,
    );
  });
});
