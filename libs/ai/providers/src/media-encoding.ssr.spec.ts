// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { encodeAudioPart, encodeImagePart } from './media-encoding';
import { AiProviderUnsupportedModalityError } from './providers.types';

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WAV_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
]);

describe('media-encoding SSR (Node environment)', () => {
  it('encodes Blob and BufferSource image and audio parts cleanly on the server', async () => {
    expect(typeof document).toBe('undefined');
    expect(typeof OffscreenCanvas).toBe('undefined');

    const imgBlob = new Blob([PNG_BYTES], { type: 'image/png' });
    expect(await encodeImagePart({ type: 'image', value: imgBlob }, 'openai-compatible')).toEqual({
      mimeType: 'image/png',
      base64: Buffer.from(PNG_BYTES).toString('base64'),
    });

    expect(await encodeImagePart({ type: 'image', value: PNG_BYTES }, 'anthropic')).toEqual({
      mimeType: 'image/png',
      base64: Buffer.from(PNG_BYTES).toString('base64'),
    });

    const audioBlob = new Blob([WAV_BYTES], { type: 'audio/wav' });
    expect(await encodeAudioPart({ type: 'audio', value: audioBlob }, 'gemini')).toEqual({
      mimeType: 'audio/wav',
      base64: Buffer.from(WAV_BYTES).toString('base64'),
    });

    expect(await encodeAudioPart({ type: 'audio', value: WAV_BYTES.buffer }, 'gemini')).toEqual({
      mimeType: 'audio/wav',
      base64: Buffer.from(WAV_BYTES).toString('base64'),
    });
  });

  it('throws AiProviderUnsupportedModalityError for browser-only DOM media handles on SSR', async () => {
    const fakeDomImage = {
      tagName: 'IMG',
      naturalWidth: 120,
      naturalHeight: 80,
    } as unknown as HTMLImageElement;

    await expect(
      encodeImagePart({ type: 'image', value: fakeDomImage }, 'openai-compatible'),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(AiProviderUnsupportedModalityError);
      const typed = err as AiProviderUnsupportedModalityError;
      expect(typed.driverId).toBe('openai-compatible');
      expect(typed.modality).toBe('image');
      return true;
    });

    const fakeImageBitmap = { width: 64, height: 64 } as unknown as ImageBitmap;
    await expect(
      encodeImagePart({ type: 'image', value: fakeImageBitmap }, 'gemini'),
    ).rejects.toBeInstanceOf(AiProviderUnsupportedModalityError);
  });
});
