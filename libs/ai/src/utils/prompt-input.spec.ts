import { describe, expect, it } from 'vitest';
import type { AiPromptInput } from '../models/ai.types';
import { extractPromptContentParts, promptInputToText } from './prompt-input';

describe('promptInputToText', () => {
  it('returns plain strings unchanged', () => {
    expect(promptInputToText('Hello world')).toBe('Hello world');
    expect(promptInputToText('')).toBe('');
  });

  it('extracts text from a single message with string or multimodal content', () => {
    expect(promptInputToText({ role: 'user', content: 'Single message' })).toBe('Single message');

    const imageBytes = new Uint8Array([1, 2, 3]);
    const audioBlob = new Blob(['audio'], { type: 'audio/wav' });
    const multimodal: AiPromptInput = {
      role: 'user',
      content: [
        { type: 'text', value: 'Describe this image' },
        { type: 'image', value: imageBytes },
        { type: 'audio', value: audioBlob },
        { type: 'text', value: 'and transcribe the clip.' },
      ],
    };

    expect(promptInputToText(multimodal)).toBe('Describe this image\nand transcribe the clip.');
  });

  it('returns empty string for binary-only messages or empty arrays', () => {
    const imageBytes = new Uint8Array([9, 8, 7]);
    expect(
      promptInputToText({
        role: 'user',
        content: [{ type: 'image', value: imageBytes }],
      }),
    ).toBe('');
    expect(promptInputToText([])).toBe('');
  });

  it('concatenates text across multi-message arrays while omitting binary parts', () => {
    const imageBytes = new Uint8Array([4, 5, 6]);
    const input: AiPromptInput = [
      {
        role: 'user',
        content: [
          { type: 'text', value: 'Analyze receipt' },
          { type: 'image', value: imageBytes },
        ],
      },
      { role: 'assistant', content: '{"total":', prefix: true },
    ];

    expect(promptInputToText(input)).toBe('Analyze receipt\n{"total":');
  });
});

describe('extractPromptContentParts', () => {
  it('returns undefined for strings and string-only messages', () => {
    expect(extractPromptContentParts('Plain text')).toBeUndefined();
    expect(extractPromptContentParts({ role: 'user', content: 'Plain' })).toBeUndefined();
    expect(
      extractPromptContentParts([
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: '{', prefix: true },
      ]),
    ).toBeUndefined();
  });

  it('extracts parts from single multimodal messages and mixed arrays', () => {
    const imageBytes = new Uint8Array([1, 2, 3]);
    const singleParts = extractPromptContentParts({
      role: 'user',
      content: [
        { type: 'text', value: 'Look' },
        { type: 'image', value: imageBytes },
      ],
    });
    expect(singleParts).toEqual([
      { type: 'text', value: 'Look' },
      { type: 'image', value: imageBytes },
    ]);

    const mixedParts = extractPromptContentParts([
      { role: 'user', content: 'Intro' },
      { role: 'user', content: [{ type: 'image', value: imageBytes }] },
    ]);
    expect(mixedParts).toEqual([
      { type: 'text', value: 'Intro' },
      { type: 'image', value: imageBytes },
    ]);
  });
});
