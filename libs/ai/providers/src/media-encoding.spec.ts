import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiChatMessage } from '@angular-helpers/ai';
import {
  assertSupportedModalities,
  encodeAudioPart,
  encodeImagePart,
  encodeMediaPart,
  normalizeWireChatParts,
  normalizeWireMessages,
  wirePartsToText,
} from './media-encoding';
import { AiProviderUnsupportedModalityError } from './providers.types';

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const GIF_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const WAV_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
]);
const MP3_ID3_BYTES = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00]);
const MP3_FRAME_BYTES = new Uint8Array([0xff, 0xfb, 0x90, 0x00]);
const OGG_BYTES = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00]);
const FLAC_BYTES = new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0x00]);
const WEBM_BYTES = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x00]);

describe('media-encoding utilities', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('encodes Blob and BufferSource image parts with MIME type sniffing', async () => {
    const blob = new Blob([PNG_BYTES], { type: 'image/png' });
    const fromBlob = await encodeImagePart({ type: 'image', value: blob });
    expect(fromBlob).toEqual({
      mimeType: 'image/png',
      base64: Buffer.from(PNG_BYTES).toString('base64'),
    });

    const untypedBlob = new Blob([JPEG_BYTES]);
    expect((await encodeImagePart({ type: 'image', value: untypedBlob })).mimeType).toBe(
      'image/jpeg',
    );

    expect((await encodeImagePart({ type: 'image', value: PNG_BYTES.buffer })).mimeType).toBe(
      'image/png',
    );
    expect((await encodeImagePart({ type: 'image', value: GIF_BYTES })).mimeType).toBe('image/gif');
    expect((await encodeImagePart({ type: 'image', value: WEBP_BYTES })).mimeType).toBe(
      'image/webp',
    );
    expect(
      (await encodeImagePart({ type: 'image', value: new Uint8Array([1, 2, 3]) })).mimeType,
    ).toBe('image/png');

    // Sliced Uint8Array respects byteOffset & byteLength
    const full = new Uint8Array([0x00, 0x00, ...JPEG_BYTES, 0x99]);
    const slice = full.subarray(2, 2 + JPEG_BYTES.length);
    const fromSlice = await encodeMediaPart({ type: 'image', value: slice });
    expect(fromSlice).toEqual({
      mimeType: 'image/jpeg',
      base64: Buffer.from(JPEG_BYTES).toString('base64'),
    });
  });

  it('encodes Blob, BufferSource, and AudioBuffer audio parts with MIME type sniffing and PCM WAV', async () => {
    const wavBlob = new Blob([WAV_BYTES], { type: 'audio/wav' });
    expect(await encodeAudioPart({ type: 'audio', value: wavBlob })).toEqual({
      mimeType: 'audio/wav',
      base64: Buffer.from(WAV_BYTES).toString('base64'),
    });

    expect((await encodeAudioPart({ type: 'audio', value: WAV_BYTES })).mimeType).toBe('audio/wav');
    expect((await encodeAudioPart({ type: 'audio', value: MP3_ID3_BYTES })).mimeType).toBe(
      'audio/mpeg',
    );
    expect((await encodeAudioPart({ type: 'audio', value: MP3_FRAME_BYTES })).mimeType).toBe(
      'audio/mpeg',
    );
    expect((await encodeAudioPart({ type: 'audio', value: OGG_BYTES })).mimeType).toBe('audio/ogg');
    expect((await encodeAudioPart({ type: 'audio', value: FLAC_BYTES })).mimeType).toBe(
      'audio/flac',
    );
    expect((await encodeAudioPart({ type: 'audio', value: WEBM_BYTES })).mimeType).toBe(
      'audio/webm',
    );
    expect(
      (await encodeAudioPart({ type: 'audio', value: new Uint8Array([9, 8, 7]) })).mimeType,
    ).toBe('audio/wav');

    // AudioBuffer -> 16-bit PCM WAV
    const fakeAudioBuffer = {
      numberOfChannels: 2,
      sampleRate: 16000,
      length: 4,
      getChannelData: (ch: number) =>
        ch === 0 ? new Float32Array([0, 0.5, -0.5, 1.5]) : new Float32Array([0, -1.5, 0.25, 0]),
    } as unknown as AudioBuffer;

    const encodedWav = await encodeMediaPart({ type: 'audio', value: fakeAudioBuffer }, 'gemini');
    expect(encodedWav.mimeType).toBe('audio/wav');
    const decoded = Buffer.from(encodedWav.base64, 'base64');
    expect(decoded.toString('ascii', 0, 4)).toBe('RIFF');
    expect(decoded.toString('ascii', 8, 12)).toBe('WAVE');
    // 44-byte header + 4 frames * 2 channels * 2 bytes = 60 bytes
    expect(decoded.byteLength).toBe(60);
    expect(decoded.readUInt16LE(22)).toBe(2); // channels
    expect(decoded.readUInt32LE(24)).toBe(16000); // sampleRate
  });

  it('supports OffscreenCanvas and HTMLCanvasElement image sources in browser environments', async () => {
    class MockOffscreenCanvas {
      width: number;
      height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }
      getContext() {
        return {
          drawImage: vi.fn(),
          putImageData: vi.fn(),
        };
      }
      async convertToBlob() {
        return new Blob([PNG_BYTES], { type: 'image/png' });
      }
    }
    vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);

    // Direct OffscreenCanvas
    const oc = new MockOffscreenCanvas(10, 10) as unknown as OffscreenCanvas;
    const fromOc = await encodeImagePart({ type: 'image', value: oc }, 'openai-compatible');
    expect(fromOc).toEqual({
      mimeType: 'image/png',
      base64: Buffer.from(PNG_BYTES).toString('base64'),
    });

    // ImageData-like drawn via OffscreenCanvas
    const fakeImageData = {
      width: 2,
      height: 2,
      data: new Uint8ClampedArray(16),
    } as unknown as ImageData;
    const fromImageData = await encodeImagePart({ type: 'image', value: fakeImageData });
    expect(fromImageData.mimeType).toBe('image/png');

    // HTMLImageElement-like drawn via OffscreenCanvas
    const fakeImg = { naturalWidth: 32, naturalHeight: 16 } as unknown as HTMLImageElement;
    const fromImg = await encodeImagePart({ type: 'image', value: fakeImg });
    expect(fromImg.mimeType).toBe('image/png');
  });

  it('falls back cleanly to btoa and pure RFC 4648 base64 when Buffer is unavailable', async () => {
    const expected = Buffer.from(PNG_BYTES).toString('base64');

    // Without Buffer (uses btoa)
    vi.stubGlobal('Buffer', undefined);
    const viaBtoa = await encodeImagePart({ type: 'image', value: PNG_BYTES });
    expect(viaBtoa.base64).toBe(expected);

    // Without Buffer or btoa (uses pure JS RFC 4648)
    vi.stubGlobal('btoa', undefined);
    const viaPureJs = await encodeImagePart({ type: 'image', value: PNG_BYTES });
    expect(viaPureJs.base64).toBe(expected);
  });

  it('supports document canvas fallback, toDataURL fallback, and FileReader fallback', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined);

    // document.createElement('canvas') with toBlob returning null -> toDataURL fallback
    const pngBase64 = Buffer.from(PNG_BYTES).toString('base64');
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: vi.fn(), putImageData: vi.fn() }),
      toBlob: (cb: (blob: Blob | null) => void) => cb(null),
      toDataURL: () => `data:image/png;base64,${pngBase64}`,
    };
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag === 'canvas') {
        return mockCanvas as unknown as HTMLCanvasElement;
      }
      return origCreate(tag);
    }) as typeof document.createElement);

    const fakeVideo = { videoWidth: 16, videoHeight: 9 } as unknown as HTMLVideoElement;
    expect(await encodeImagePart({ type: 'image', value: fakeVideo })).toEqual({
      mimeType: 'image/png',
      base64: pngBase64,
    });

    const fakeImageData = {
      width: 2,
      height: 2,
      data: new Uint8ClampedArray(16),
    } as unknown as ImageData;
    expect((await encodeImagePart({ type: 'image', value: fakeImageData })).mimeType).toBe(
      'image/png',
    );

    // Direct HTMLCanvasElement via toBlob
    const blobCanvas = Object.assign(origCreate('canvas'), {
      toBlob: (cb: (blob: Blob | null) => void) => cb(new Blob([PNG_BYTES], { type: 'image/png' })),
    });
    expect(await encodeImagePart({ type: 'image', value: blobCanvas })).toEqual({
      mimeType: 'image/png',
      base64: pngBase64,
    });

    // Invalid non-drawable object throws AiProviderUnsupportedModalityError
    await expect(
      encodeImagePart({ type: 'image', value: {} as unknown as ImageBitmap }, 'test-driver'),
    ).rejects.toBeInstanceOf(AiProviderUnsupportedModalityError);
  });

  it('throws AiProviderUnsupportedModalityError for invalid audio sources', async () => {
    await expect(
      encodeAudioPart({ type: 'audio', value: {} as unknown as Blob }, 'custom-driver'),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(AiProviderUnsupportedModalityError);
      expect((err as AiProviderUnsupportedModalityError).driverId).toBe('custom-driver');
      expect((err as AiProviderUnsupportedModalityError).modality).toBe('audio');
      return true;
    });
  });

  it('normalizes wire messages, chat parts, extracts wire text, and asserts supported modalities', async () => {
    const normalized = await normalizeWireMessages([
      { role: 'system', content: 'Be helpful.' },
      {
        role: 'user',
        prefix: true,
        content: [
          { type: 'text', value: 'Inspect both' },
          { type: 'image', value: PNG_BYTES },
          { type: 'audio', value: WAV_BYTES },
        ],
      },
    ]);

    expect(normalized[0]).toEqual({ role: 'system', content: 'Be helpful.' });
    expect(normalized[1]?.prefix).toBe(true);
    expect(Array.isArray(normalized[1]?.content)).toBe(true);
    if (Array.isArray(normalized[1]?.content)) {
      expect(normalized[1].content).toEqual([
        { type: 'text', text: 'Inspect both' },
        { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' },
        { type: 'audio', mimeType: 'audio/wav', data: 'UklGRiQAAABXQVZF' },
      ]);
      expect(wirePartsToText(normalized[1].content)).toBe('Inspect both');
    }

    const chatMessages: readonly AiChatMessage[] = [
      {
        id: 'm-1',
        role: 'user',
        content: 'Look',
        parts: [
          { type: 'text', value: 'Look' },
          { type: 'image', value: PNG_BYTES },
        ],
        createdAt: new Date(0),
      },
      {
        id: 'm-2',
        role: 'assistant',
        content: 'Plain reply',
        createdAt: new Date(0),
      },
    ];

    const normalizedMap = await normalizeWireChatParts(chatMessages);
    expect(normalizedMap).toEqual({
      'm-1': [
        { type: 'text', text: 'Look' },
        { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' },
      ],
    });
    expect(wirePartsToText(normalizedMap['m-1']!)).toBe('Look');

    // No-op when supportedModalities is undefined
    expect(() => assertSupportedModalities('custom', undefined, [], chatMessages)).not.toThrow();

    // Throws AiProviderUnsupportedModalityError on unsupported modality in chatMessages or messages
    expect(() => assertSupportedModalities('text-only', ['text'], [], chatMessages)).toThrow(
      AiProviderUnsupportedModalityError,
    );
    expect(() =>
      assertSupportedModalities(
        'image-only',
        ['text', 'image'],
        [{ role: 'user', content: [{ type: 'audio', value: WAV_BYTES }] }],
      ),
    ).toThrow(AiProviderUnsupportedModalityError);
  });
});
