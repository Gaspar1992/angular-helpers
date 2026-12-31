import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiChatMessage, AiPromptAudioValue, AiPromptImageValue } from '@angular-helpers/ai';
import {
  assertSupportedModalities,
  encodeAudioBufferToWav,
  normalizeWireChatParts,
  normalizeWireMessages,
  uint8ArrayToBase64,
  wirePartsToText,
} from './media-encoder';

describe('media-encoder', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('encodes Uint8Array to base64 using btoa and pure-JS fallback', () => {
    expect(uint8ArrayToBase64(new Uint8Array())).toBe('');
    expect(uint8ArrayToBase64(new Uint8Array([72, 105]))).toBe('SGk=');

    const originalBtoa = globalThis.btoa;
    Object.defineProperty(globalThis, 'btoa', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    try {
      expect(uint8ArrayToBase64(new Uint8Array([77]))).toBe('TQ==');
      expect(uint8ArrayToBase64(new Uint8Array([77, 97]))).toBe('TWE=');
      expect(uint8ArrayToBase64(new Uint8Array([77, 97, 110]))).toBe('TWFu');
    } finally {
      Object.defineProperty(globalThis, 'btoa', {
        value: originalBtoa,
        configurable: true,
        writable: true,
      });
    }
  });

  it('sniffs MIME types for BufferSource and Blob image and audio payloads', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const unknownImg = new Uint8Array([0x01, 0x02, 0x03]);
    const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53]);
    const flac = new Uint8Array([0x66, 0x4c, 0x61, 0x43]);
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]);
    const mp3Sync = new Uint8Array([0xff, 0xfb, 0x90, 0x00]);
    const unknownAudio = new Uint8Array([0x09, 0x08, 0x07]);

    const normalized = await normalizeWireMessages([
      {
        role: 'user',
        prefix: true,
        content: [
          { type: 'image', value: jpeg.buffer },
          { type: 'image', value: gif },
          { type: 'image', value: webp },
          { type: 'image', value: unknownImg },
          { type: 'image', value: new Blob([jpeg]) },
          { type: 'audio', value: ogg.buffer },
          { type: 'audio', value: flac },
          { type: 'audio', value: webm },
          { type: 'audio', value: mp3Sync },
          { type: 'audio', value: unknownAudio },
          { type: 'audio', value: new Blob([ogg]) },
        ],
      },
    ]);

    const parts = normalized[0]?.content;
    expect(Array.isArray(parts)).toBe(true);
    if (Array.isArray(parts)) {
      const mimes = parts.map((p) => (p.type === 'text' ? 'text' : p.mimeType));
      expect(mimes).toEqual([
        'image/jpeg',
        'image/gif',
        'image/webp',
        'image/png',
        'image/jpeg',
        'audio/ogg',
        'audio/flac',
        'audio/webm',
        'audio/mpeg',
        'audio/wav',
        'audio/ogg',
      ]);
    }
    expect(normalized[0]?.prefix).toBe(true);
  });

  it('encodes stereo AudioBuffer to valid 16-bit PCM WAV and rejects unsupported audio values', async () => {
    const wav = encodeAudioBufferToWav({
      numberOfChannels: 2,
      sampleRate: 44100,
      length: 2,
      getChannelData: (ch) => (ch === 0 ? new Float32Array([-2, 2]) : new Float32Array([0, 0.5])),
    });
    expect(wav.byteLength).toBe(44 + 2 * 2 * 2);
    expect(String.fromCharCode(wav[0], wav[1], wav[2], wav[3])).toBe('RIFF');
    expect(String.fromCharCode(wav[8], wav[9], wav[10], wav[11])).toBe('WAVE');

    await expect(
      normalizeWireMessages([
        {
          role: 'user',
          content: [{ type: 'audio', value: {} as unknown as AiPromptAudioValue }],
        },
      ]),
    ).rejects.toThrow(/Unsupported audio input value/i);
  });

  it('encodes OffscreenCanvas, HTMLCanvasElement, ImageData, and throws cleanly without canvas in SSR', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

    // Direct OffscreenCanvas duck-type
    const fakeOffscreen = {
      convertToBlob: vi.fn(async () => new Blob([pngBytes], { type: 'image/png' })),
    } as unknown as AiPromptImageValue;

    // Direct HTMLCanvasElement duck-type
    const fakeHtmlCanvas = {
      toDataURL: vi.fn(() => 'data:image/png;base64,iVBORw=='),
    } as unknown as AiPromptImageValue;

    const directResult = await normalizeWireMessages([
      {
        role: 'user',
        content: [
          { type: 'image', value: fakeOffscreen },
          { type: 'image', value: fakeHtmlCanvas },
        ],
      },
    ]);
    expect(directResult[0]?.content).toEqual([
      { type: 'image', mimeType: 'image/png', data: 'iVBORw==' },
      { type: 'image', mimeType: 'image/png', data: 'iVBORw==' },
    ]);

    // ImageData via mocked OffscreenCanvas global
    const putImageData = vi.fn();
    const drawImage = vi.fn();
    class MockOffscreenCanvas {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { putImageData, drawImage };
      }
      async convertToBlob() {
        return new Blob([pngBytes], { type: 'image/png' });
      }
    }
    const originalOffscreen = globalThis.OffscreenCanvas;
    Object.defineProperty(globalThis, 'OffscreenCanvas', {
      value: MockOffscreenCanvas,
      configurable: true,
      writable: true,
    });
    try {
      const fakeImageData = {
        width: 2,
        height: 2,
        data: new Uint8ClampedArray(16),
      } as unknown as AiPromptImageValue;
      const fakeBitmap = { width: 4, height: 4 } as unknown as AiPromptImageValue;
      const res = await normalizeWireMessages([
        {
          role: 'user',
          content: [
            { type: 'image', value: fakeImageData },
            { type: 'image', value: fakeBitmap },
          ],
        },
      ]);
      expect(putImageData).toHaveBeenCalledTimes(1);
      expect(drawImage).toHaveBeenCalledTimes(1);
      expect(Array.isArray(res[0]?.content)).toBe(true);
    } finally {
      Object.defineProperty(globalThis, 'OffscreenCanvas', {
        value: originalOffscreen,
        configurable: true,
        writable: true,
      });
    }

    // HTMLCanvasElement fallback via document.createElement('canvas')
    Object.defineProperty(globalThis, 'OffscreenCanvas', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    const docPutImageData = vi.fn();
    const docDrawImage = vi.fn();
    const createElementSpy = vi.spyOn(document, 'createElement').mockImplementation(() => {
      return {
        width: 0,
        height: 0,
        getContext: () => ({ putImageData: docPutImageData, drawImage: docDrawImage }),
        toDataURL: () => 'data:image/png;base64,iVBORw==',
      } as unknown as HTMLElement;
    });
    try {
      const fakeImageData = {
        width: 2,
        height: 2,
        data: new Uint8ClampedArray(16),
      } as unknown as AiPromptImageValue;
      const fakeBitmap = { naturalWidth: 8, naturalHeight: 6 } as unknown as AiPromptImageValue;
      const res = await normalizeWireMessages([
        {
          role: 'user',
          content: [
            { type: 'image', value: fakeImageData },
            { type: 'image', value: fakeBitmap },
          ],
        },
      ]);
      expect(docPutImageData).toHaveBeenCalledTimes(1);
      expect(docDrawImage).toHaveBeenCalledTimes(1);
      expect(res[0]?.content).toEqual([
        { type: 'image', mimeType: 'image/png', data: 'iVBORw==' },
        { type: 'image', mimeType: 'image/png', data: 'iVBORw==' },
      ]);

      // SSR / no-canvas-context guard throws a clear error
      createElementSpy.mockImplementation(
        () => ({ width: 0, height: 0, getContext: () => null }) as unknown as HTMLElement,
      );
      await expect(
        normalizeWireMessages([
          {
            role: 'user',
            content: [{ type: 'image', value: fakeBitmap }],
          },
        ]),
      ).rejects.toThrow(/Unable to encode browser ImageBitmapSource/i);
    } finally {
      createElementSpy.mockRestore();
      Object.defineProperty(globalThis, 'OffscreenCanvas', {
        value: originalOffscreen,
        configurable: true,
        writable: true,
      });
    }
  });

  it('normalizes chat parts, extracts text, and enforces supportedModalities on chatMessages', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const chatMessages: readonly AiChatMessage[] = [
      {
        id: 'm-1',
        role: 'user',
        content: 'Look',
        parts: [
          { type: 'text', value: 'Look' },
          { type: 'image', value: pngBytes },
        ],
        createdAt: new Date(0),
      },
    ];

    const normalizedMap = await normalizeWireChatParts(chatMessages);
    expect(normalizedMap['m-1']).toEqual([
      { type: 'text', text: 'Look' },
      { type: 'image', mimeType: 'image/png', data: 'iVBORw==' },
    ]);
    expect(wirePartsToText(normalizedMap['m-1']!)).toBe('Look');

    expect(() => assertSupportedModalities('text-only', ['text'], [], chatMessages)).toThrow(
      /does not support "image" input/i,
    );
  });
});
