// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { anthropicWireDriver } from './drivers/anthropic.driver';
import { geminiWireDriver } from './drivers/gemini.driver';
import { httpProxyWireDriver } from './drivers/http-proxy.driver';
import { ollamaWireDriver } from './drivers/ollama.driver';
import { openAiWireDriver } from './drivers/openai.driver';
import { bytesToBase64, encodeAudioValue, encodeImageValue } from './media-encoder';
import { AiUnsupportedModalityError } from './providers.types';

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
const WAV_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
]);

describe('multimodal wire serialization (Node SSR without DOM globals)', () => {
  it('verifies DOM canvas/image globals are absent in Node SSR environment', () => {
    expect(typeof (globalThis as Record<string, unknown>)['document']).toBe('undefined');
    expect(typeof (globalThis as Record<string, unknown>)['HTMLCanvasElement']).toBe('undefined');
    expect(typeof (globalThis as Record<string, unknown>)['OffscreenCanvas']).toBe('undefined');
    expect(typeof (globalThis as Record<string, unknown>)['AudioBuffer']).toBe('undefined');
  });

  it('encodes Blob and Uint8Array image/audio values cleanly in Node SSR', async () => {
    const imageBlob = new Blob([PNG_BYTES], { type: 'image/png' });
    const audioBlob = new Blob([WAV_BYTES], { type: 'audio/wav' });

    expect(await encodeImageValue(imageBlob)).toEqual({
      data: bytesToBase64(PNG_BYTES),
      mimeType: 'image/png',
    });
    expect(await encodeImageValue(PNG_BYTES)).toEqual({
      data: bytesToBase64(PNG_BYTES),
      mimeType: 'image/png',
    });
    expect(await encodeAudioValue(audioBlob)).toEqual({
      data: bytesToBase64(WAV_BYTES),
      mimeType: 'audio/wav',
    });
    expect(await encodeAudioValue(WAV_BYTES)).toEqual({
      data: bytesToBase64(WAV_BYTES),
      mimeType: 'audio/wav',
    });
  });

  it('serializes multimodal requests across all built-in drivers in Node SSR', async () => {
    const pngBase64 = bytesToBase64(PNG_BYTES);
    const wavBase64 = bytesToBase64(WAV_BYTES);
    const imageBlob = new Blob([PNG_BYTES], { type: 'image/png' });

    const openAiReq = await openAiWireDriver.buildRequest({
      config: { model: 'gpt-4o' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Describe image and audio' },
            { type: 'image', value: imageBlob },
            { type: 'audio', value: WAV_BYTES },
          ],
        },
      ],
      options: {},
      stream: false,
    });
    expect((openAiReq.body as { messages: unknown[] }).messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Describe image and audio' },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${pngBase64}` } },
          { type: 'input_audio', input_audio: { data: wavBase64, format: 'wav' } },
        ],
      },
    ]);

    const geminiReq = await geminiWireDriver.buildRequest({
      config: { model: 'gemini-2.5-flash' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Inspect' },
            { type: 'image', value: PNG_BYTES },
            { type: 'audio', value: new Blob([WAV_BYTES], { type: 'audio/wav' }) },
          ],
        },
      ],
      options: {},
      stream: false,
    });
    expect((geminiReq.body as { contents: unknown[] }).contents).toEqual([
      {
        role: 'user',
        parts: [
          { text: 'Inspect' },
          { inlineData: { mimeType: 'image/png', data: pngBase64 } },
          { inlineData: { mimeType: 'audio/wav', data: wavBase64 } },
        ],
      },
    ]);

    const anthropicReq = await anthropicWireDriver.buildRequest({
      config: { model: 'claude-sonnet-4-20250514' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Look' },
            { type: 'image', value: PNG_BYTES },
          ],
        },
      ],
      options: {},
      stream: false,
    });
    expect((anthropicReq.body as { messages: unknown[] }).messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Look' },
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/png', data: pngBase64 },
          },
        ],
      },
    ]);

    const ollamaReq = await ollamaWireDriver.buildRequest({
      config: { model: 'llava' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'What is here?' },
            { type: 'image', value: imageBlob },
          ],
        },
      ],
      options: {},
      stream: false,
    });
    expect((ollamaReq.body as { messages: unknown[] }).messages).toEqual([
      {
        role: 'user',
        content: 'What is here?',
        images: [pngBase64],
      },
    ]);

    const proxyReq = await httpProxyWireDriver.buildRequest({
      config: { url: 'https://bff.example.test/ai' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Forward' },
            { type: 'image', value: PNG_BYTES },
          ],
        },
      ],
      options: {},
      stream: false,
    });
    expect((proxyReq.body as { messages: unknown[] }).messages).toEqual([
      {
        role: 'user',
        content: 'Forward',
        parts: [
          { type: 'text', value: 'Forward' },
          { type: 'image', mimeType: 'image/png', data: pngBase64 },
        ],
      },
    ]);

    await expect(
      anthropicWireDriver.buildRequest({
        config: { model: 'claude-sonnet-4-20250514' },
        messages: [{ role: 'user', content: [{ type: 'audio', value: WAV_BYTES }] }],
        options: {},
        stream: false,
      }),
    ).rejects.toBeInstanceOf(AiUnsupportedModalityError);
  });
});
