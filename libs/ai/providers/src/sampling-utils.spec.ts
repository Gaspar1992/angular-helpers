import { describe, expect, it } from 'vitest';
import type { AiSamplingPreset } from '@angular-helpers/ai';
import { resolveAiSamplingMode } from './sampling-utils';

describe('resolveAiSamplingMode', () => {
  it('returns undefined when samplingMode is omitted', () => {
    expect(resolveAiSamplingMode(undefined)).toBeUndefined();
  });

  it('maps all seven W3C sampling presets and legacy string aliases', () => {
    const presets: readonly AiSamplingPreset[] = [
      'most-predictable',
      'predictable',
      'slightly-predictable',
      'balanced',
      'slightly-creative',
      'creative',
      'most-creative',
    ];

    for (const preset of presets) {
      const resolved = resolveAiSamplingMode(preset);
      expect(resolved?.preset).toBe(preset);
      expect(typeof resolved?.temperature).toBe('number');
      expect(typeof resolved?.topP).toBe('number');
      expect(typeof resolved?.topK).toBe('number');
    }

    expect(resolveAiSamplingMode('greedy')).toEqual({
      preset: 'most-predictable',
      temperature: 0,
      topP: 0.1,
      topK: 1,
    });
    expect(resolveAiSamplingMode('default')).toEqual({
      preset: 'balanced',
      temperature: 0.7,
      topP: 0.8,
      topK: 20,
    });
  });

  it('maps legacy object temperature, topK, topP, and mode across all threshold bands', () => {
    expect(resolveAiSamplingMode({ mode: 'greedy' })).toEqual({
      preset: 'most-predictable',
      temperature: 0,
      topP: 0.1,
      topK: 1,
    });

    expect(resolveAiSamplingMode({ temperature: 0 })?.preset).toBe('most-predictable');
    expect(resolveAiSamplingMode({ temperature: 0.25 })?.preset).toBe('predictable');
    expect(resolveAiSamplingMode({ temperature: 0.5 })?.preset).toBe('slightly-predictable');
    expect(resolveAiSamplingMode({ temperature: 0.8 })?.preset).toBe('balanced');
    expect(resolveAiSamplingMode({ temperature: 1.0 })?.preset).toBe('slightly-creative');
    expect(resolveAiSamplingMode({ temperature: 1.25 })?.preset).toBe('creative');
    expect(resolveAiSamplingMode({ temperature: 1.6 })?.preset).toBe('most-creative');

    expect(resolveAiSamplingMode({ topK: 1 })?.preset).toBe('most-predictable');
    expect(resolveAiSamplingMode({ topK: 3 })?.preset).toBe('predictable');
    expect(resolveAiSamplingMode({ topK: 8 })?.preset).toBe('slightly-predictable');
    expect(resolveAiSamplingMode({ topK: 20 })?.preset).toBe('balanced');
    expect(resolveAiSamplingMode({ topK: 40 })?.preset).toBe('slightly-creative');
    expect(resolveAiSamplingMode({ topK: 80 })?.preset).toBe('creative');
    expect(resolveAiSamplingMode({ topK: 120 })?.preset).toBe('most-creative');

    expect(resolveAiSamplingMode({ topP: 0.1 })?.preset).toBe('most-predictable');
    expect(resolveAiSamplingMode({ topP: 0.3 })?.preset).toBe('predictable');
    expect(resolveAiSamplingMode({ topP: 0.55 })?.preset).toBe('slightly-predictable');
    expect(resolveAiSamplingMode({ topP: 0.75 })?.preset).toBe('balanced');
    expect(resolveAiSamplingMode({ topP: 0.88 })?.preset).toBe('slightly-creative');
    expect(resolveAiSamplingMode({ topP: 0.94 })?.preset).toBe('creative');
    expect(resolveAiSamplingMode({ topP: 0.99 })?.preset).toBe('most-creative');

    // Preserves explicit numeric values and falls back to balanced on empty config
    expect(resolveAiSamplingMode({ temperature: 0.42, topP: 0.77, topK: 9.6 })).toEqual({
      preset: 'slightly-predictable',
      temperature: 0.42,
      topP: 0.77,
      topK: 10,
    });
    expect(resolveAiSamplingMode({})).toEqual({
      preset: 'balanced',
      temperature: 0.7,
      topP: 0.8,
      topK: 20,
    });
  });
});
