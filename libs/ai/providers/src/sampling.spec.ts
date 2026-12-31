import { describe, expect, it } from 'vitest';
import { normalizeAiSamplingMode, type AiSamplingPreset } from '@angular-helpers/ai';
import { resolveAiSampling } from './sampling';

describe('resolveAiSampling()', () => {
  it('returns undefined when samplingMode is omitted', () => {
    expect(resolveAiSampling(undefined)).toBeUndefined();
  });

  it('maps all seven W3C AiSamplingPreset values and round-trips with BuiltInPromptAdapter.normalizeAiSamplingMode()', () => {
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
      const resolved = resolveAiSampling(preset);
      expect(resolved).toBeDefined();
      expect(typeof resolved?.temperature).toBe('number');
      expect(typeof resolved?.topP).toBe('number');
      expect(typeof resolved?.topK).toBe('number');

      // Every resolved parameter must round-trip back to the exact same W3C preset.
      expect(normalizeAiSamplingMode({ temperature: resolved!.temperature })).toBe(preset);
      expect(normalizeAiSamplingMode({ topP: resolved!.topP })).toBe(preset);
      expect(normalizeAiSamplingMode({ topK: resolved!.topK })).toBe(preset);
    }

    expect(resolveAiSampling('most-predictable')).toEqual({
      temperature: 0,
      topP: 0.1,
      topK: 1,
    });
    expect(resolveAiSampling('balanced')).toEqual({
      temperature: 0.7,
      topP: 0.8,
      topK: 20,
    });
    expect(resolveAiSampling('most-creative')).toEqual({
      temperature: 1.5,
      topP: 1,
      topK: 100,
    });
  });

  it('maps legacy string literals default and greedy', () => {
    expect(resolveAiSampling('default')).toEqual(resolveAiSampling('balanced'));
    expect(resolveAiSampling('greedy')).toEqual(resolveAiSampling('most-predictable'));
    expect(resolveAiSampling('unknown-preset' as AiSamplingPreset)).toEqual(
      resolveAiSampling('balanced'),
    );
  });

  it('maps AiLegacySamplingConfig objects with clamping and mode fallbacks', () => {
    expect(resolveAiSampling({ mode: 'greedy' })).toEqual({
      temperature: 0,
      topP: 0.1,
      topK: 1,
    });
    expect(resolveAiSampling({ mode: 'default' })).toEqual({
      temperature: 0.7,
      topP: 0.8,
      topK: 20,
    });
    expect(resolveAiSampling({ mode: 'top-k', topK: 12.6 })).toEqual({
      topK: 13,
    });
    expect(resolveAiSampling({ mode: 'top-p', topP: 1.5, temperature: -0.4 })).toEqual({
      temperature: 0,
      topP: 1,
    });
    expect(resolveAiSampling({ mode: 'greedy', topK: 5 })).toEqual({
      temperature: 0,
      topK: 5,
    });
    expect(
      resolveAiSampling({
        temperature: Number.NaN,
        topP: Number.POSITIVE_INFINITY,
        topK: Number.NaN,
      }),
    ).toEqual({
      temperature: 0.7,
      topP: 0.8,
      topK: 20,
    });
  });
});
