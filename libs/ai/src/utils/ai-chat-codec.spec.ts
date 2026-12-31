import { describe, expect, it } from 'vitest';
import type { AiChatMessage, AiPromptAudioValue, AiPromptImageValue } from '../models/ai.types';
import {
  AI_CHAT_PERSISTENCE_CODEC_VERSION,
  deserializeChatMessages,
  serializeChatMessages,
} from './ai-chat-codec';

describe('ai-chat-codec', () => {
  it('round-trips messages with Date timestamps, toolCalls, and toolResult through JSON', () => {
    const t1 = new Date('2026-06-15T10:20:30.456Z');
    const t2 = new Date('2026-06-15T10:20:31.000Z');
    const t3 = new Date('2026-06-15T10:20:32.789Z');

    const messages: readonly AiChatMessage[] = [
      {
        id: 'm1',
        role: 'user',
        content: 'Check stock for SKU-1',
        createdAt: t1,
      },
      {
        id: 'm2',
        role: 'assistant',
        content: '',
        toolCalls: [
          { id: 'tc-1', name: 'getStock', args: { sku: 'SKU-1', includeReserved: true } },
        ],
        createdAt: t2,
      },
      {
        id: 'm3',
        role: 'tool',
        content: '{"stock":42}',
        toolResult: {
          toolCallId: 'tc-1',
          name: 'getStock',
          output: { stock: 42 },
        },
        createdAt: t3,
      },
    ];

    const encoded = serializeChatMessages(messages);
    expect(encoded.version).toBe(AI_CHAT_PERSISTENCE_CODEC_VERSION);
    expect(encoded.messages[0].createdAt).toBe('2026-06-15T10:20:30.456Z');

    const json = JSON.stringify(encoded);
    const decoded = deserializeChatMessages(json);

    expect(decoded).toHaveLength(3);
    expect(decoded[0].createdAt).toBeInstanceOf(Date);
    expect(decoded[0].createdAt.getTime()).toBe(t1.getTime());
    expect(decoded[1].toolCalls).toEqual([
      { id: 'tc-1', name: 'getStock', args: { sku: 'SKU-1', includeReserved: true } },
    ]);
    expect(decoded[2].toolResult).toEqual({
      toolCallId: 'tc-1',
      name: 'getStock',
      output: { stock: 42 },
    });
    expect(decoded[2].createdAt).toBeInstanceOf(Date);
    expect(decoded[2].createdAt.getTime()).toBe(t3.getTime());
  });

  it('strips Blob, ImageBitmap, and AudioBuffer binary parts by default without throwing', () => {
    const fakeBlob = new Blob(['binary-image'], { type: 'image/png' });
    const fakeImageBitmap = {
      width: 64,
      height: 64,
      close: () => undefined,
    } as unknown as AiPromptImageValue;
    const fakeAudioBuffer = {
      duration: 1.5,
      length: 44100,
      numberOfChannels: 1,
      sampleRate: 44100,
    } as unknown as AiPromptAudioValue;

    const messages: readonly AiChatMessage[] = [
      {
        id: 'm-mm',
        role: 'user',
        content: 'Describe these attachments',
        parts: [
          { type: 'text', value: 'Describe these attachments' },
          { type: 'image', value: fakeBlob },
          { type: 'image', value: fakeImageBitmap },
          { type: 'audio', value: fakeAudioBuffer },
        ],
        createdAt: new Date('2026-06-15T12:00:00.000Z'),
      },
      {
        id: 'm-bin-only',
        role: 'user',
        content: '[image]',
        parts: [{ type: 'image', value: new Uint8Array([1, 2, 3]) }],
        createdAt: new Date('2026-06-15T12:01:00.000Z'),
      },
    ];

    const encoded = serializeChatMessages(messages);
    const json = JSON.stringify(encoded);
    const decoded = deserializeChatMessages(json);

    expect(decoded[0].parts).toEqual([{ type: 'text', value: 'Describe these attachments' }]);
    expect(decoded[1].parts).toBeUndefined();
  });

  it('supports placeholder policy for binary parts with default and custom placeholders', () => {
    const fakeAudio = new Blob(['audio-data'], { type: 'audio/webm' });
    const fakeImage = new Uint8Array([0xff, 0xd8]);
    const messages: readonly AiChatMessage[] = [
      {
        id: 'm1',
        role: 'user',
        content: 'Check media',
        parts: [
          { type: 'text', value: 'Check media' },
          { type: 'image', value: fakeImage },
          { type: 'audio', value: fakeAudio },
        ],
        createdAt: new Date('2026-06-15T12:00:00.000Z'),
      },
    ];

    const defaultPlaceholder = deserializeChatMessages(
      JSON.stringify(serializeChatMessages(messages, { binaryParts: 'placeholder' })),
    );
    expect(defaultPlaceholder[0].parts).toEqual([
      { type: 'text', value: 'Check media' },
      { type: 'text', value: '[image attachment]' },
      { type: 'text', value: '[audio attachment]' },
    ]);

    const customPlaceholder = deserializeChatMessages(
      JSON.stringify(
        serializeChatMessages(messages, {
          binaryParts: 'placeholder',
          binaryPlaceholder: (part) => `<omitted:${part.type}>`,
        }),
      ),
    );
    expect(customPlaceholder[0].parts).toEqual([
      { type: 'text', value: 'Check media' },
      { type: 'text', value: '<omitted:image>' },
      { type: 'text', value: '<omitted:audio>' },
    ]);
  });

  it('supports preserve policy for structured-clone adapters such as IndexedDB', () => {
    const blob = new Blob(['png-bytes'], { type: 'image/png' });
    const messages: readonly AiChatMessage[] = [
      {
        id: 'm1',
        role: 'user',
        content: 'Keep blob',
        parts: [
          { type: 'text', value: 'Keep blob' },
          { type: 'image', value: blob },
        ],
        createdAt: new Date('2026-06-15T12:00:00.000Z'),
      },
    ];

    const encoded = serializeChatMessages(messages, { binaryParts: 'preserve' });
    const decoded = deserializeChatMessages(encoded);

    expect(decoded[0].parts).toHaveLength(2);
    expect(decoded[0].parts?.[1]).toEqual({ type: 'image', value: blob });
  });

  it('handles invalid Date instances safely and rejects unsupported versions or malformed payloads', () => {
    const invalidDateMessage: AiChatMessage = {
      id: 'm-bad-date',
      role: 'user',
      content: 'hi',
      createdAt: new Date('invalid'),
    };
    const decoded = deserializeChatMessages(serializeChatMessages([invalidDateMessage]));
    expect(decoded[0].createdAt).toBeInstanceOf(Date);
    expect(Number.isNaN(decoded[0].createdAt.getTime())).toBe(false);

    expect(() => deserializeChatMessages({ version: 99, messages: [] })).toThrow(
      /Unsupported serialized chat messages version/,
    );
    expect(() => deserializeChatMessages('not-json')).toThrow();
    expect(() => deserializeChatMessages({ version: 1, messages: 'nope' })).toThrow(
      /"messages" must be an array/,
    );
  });

  it('round-trips reasoning and citations through serializeChatMessages() and deserializeChatMessages()', () => {
    const messages: readonly AiChatMessage[] = [
      {
        id: 'm-reasoned',
        role: 'assistant',
        content: 'Angular signals track dependencies automatically.',
        reasoning: 'Checked Angular v20 reactivity docs before summarizing.',
        citations: [
          {
            id: 'cit-1',
            title: 'Angular Signals',
            url: 'https://angular.dev/guide/signals',
            snippet: 'A signal is a wrapper around a value.',
            startIndex: 0,
            endIndex: 15,
            metadata: { source: 'web', rank: 1 },
          },
        ],
        createdAt: new Date('2026-06-15T15:00:00.000Z'),
      },
    ];

    const encoded = serializeChatMessages(messages);
    expect(encoded.messages[0].reasoning).toBe(
      'Checked Angular v20 reactivity docs before summarizing.',
    );
    expect(encoded.messages[0].citations).toEqual(messages[0].citations);

    const decoded = deserializeChatMessages(JSON.stringify(encoded));
    expect(decoded[0].reasoning).toBe('Checked Angular v20 reactivity docs before summarizing.');
    expect(decoded[0].citations).toEqual(messages[0].citations);
  });
});
