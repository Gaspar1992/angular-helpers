import type { AiLegacySamplingConfig, AiSamplingMode, AiSamplingPreset } from '@angular-helpers/ai';

/** Normalized sampling parameters resolved from an `AiSamplingMode`. */
export interface AiResolvedSampling {
  readonly temperature?: number;
  readonly topP?: number;
  readonly topK?: number;
}

const SAMPLING_PRESETS: Readonly<Record<AiSamplingPreset, Required<AiResolvedSampling>>> = {
  'most-predictable': { temperature: 0, topP: 0.1, topK: 1 },
  predictable: { temperature: 0.2, topP: 0.3, topK: 3 },
  'slightly-predictable': { temperature: 0.45, topP: 0.55, topK: 8 },
  balanced: { temperature: 0.7, topP: 0.8, topK: 20 },
  'slightly-creative': { temperature: 0.95, topP: 0.9, topK: 40 },
  creative: { temperature: 1.2, topP: 0.95, topK: 80 },
  'most-creative': { temperature: 1.5, topP: 1, topK: 100 },
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveLegacySamplingConfig(config: AiLegacySamplingConfig): AiResolvedSampling {
  const hasTemperature = isFiniteNumber(config.temperature);
  const hasTopP = isFiniteNumber(config.topP);
  const hasTopK = isFiniteNumber(config.topK);

  if (!hasTemperature && !hasTopP && !hasTopK) {
    if (config.mode === 'greedy') {
      return { ...SAMPLING_PRESETS['most-predictable'] };
    }
    return { ...SAMPLING_PRESETS['balanced'] };
  }

  return {
    ...(hasTemperature
      ? { temperature: Math.max(0, config.temperature!) }
      : config.mode === 'greedy'
        ? { temperature: 0 }
        : {}),
    ...(hasTopP ? { topP: clamp(config.topP!, 0, 1) } : {}),
    ...(hasTopK ? { topK: Math.max(1, Math.round(config.topK!)) } : {}),
  };
}

/**
 * Resolves a W3C `AiSamplingPreset`, `'default'`, `'greedy'`, or legacy
 * `AiLegacySamplingConfig` into normalized `{ temperature, topP, topK }` values
 * aligned with `BuiltInPromptAdapter` presets.
 *
 * Returns `undefined` when `samplingMode` is `undefined`.
 */
export function resolveAiSampling(
  samplingMode: AiSamplingMode | undefined,
): AiResolvedSampling | undefined {
  if (samplingMode === undefined) {
    return undefined;
  }

  if (typeof samplingMode === 'string') {
    if (samplingMode === 'greedy') {
      return { ...SAMPLING_PRESETS['most-predictable'] };
    }
    if (samplingMode === 'default') {
      return { ...SAMPLING_PRESETS['balanced'] };
    }
    const preset = SAMPLING_PRESETS[samplingMode as AiSamplingPreset];
    if (preset) {
      return { ...preset };
    }
    return { ...SAMPLING_PRESETS['balanced'] };
  }

  return resolveLegacySamplingConfig(samplingMode);
}
