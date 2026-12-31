import type { AiSamplingMode, AiSamplingPreset } from '@angular-helpers/ai';
import type { AiWireSampling } from './providers.types';

const PRESET_DEFAULTS: Readonly<
  Record<
    AiSamplingPreset,
    { readonly temperature: number; readonly topP: number; readonly topK: number }
  >
> = {
  'most-predictable': { temperature: 0, topP: 0.1, topK: 1 },
  predictable: { temperature: 0.2, topP: 0.3, topK: 3 },
  'slightly-predictable': { temperature: 0.45, topP: 0.55, topK: 8 },
  balanced: { temperature: 0.7, topP: 0.8, topK: 20 },
  'slightly-creative': { temperature: 0.95, topP: 0.9, topK: 40 },
  creative: { temperature: 1.15, topP: 0.95, topK: 80 },
  'most-creative': { temperature: 1.4, topP: 1, topK: 100 },
};

const W3C_SAMPLING_PRESETS: ReadonlySet<AiSamplingPreset> = new Set<AiSamplingPreset>([
  'most-predictable',
  'predictable',
  'slightly-predictable',
  'balanced',
  'slightly-creative',
  'creative',
  'most-creative',
]);

/**
 * Normalizes both W3C `AiSamplingPreset` strings and legacy `AiSamplingMode` values
 * into the canonical `AiSamplingPreset` using the same thresholds as `normalizeAiSamplingMode()`.
 * Kept local to `@angular-helpers/ai/providers` to avoid top-level runtime imports from `@angular-helpers/ai`.
 */
function toSamplingPreset(mode: AiSamplingMode): AiSamplingPreset {
  if (typeof mode === 'string') {
    if (W3C_SAMPLING_PRESETS.has(mode as AiSamplingPreset)) {
      return mode as AiSamplingPreset;
    }
    if (mode === 'greedy') {
      return 'most-predictable';
    }
    return 'balanced';
  }

  if (mode.mode === 'greedy') {
    return 'most-predictable';
  }

  if (typeof mode.temperature === 'number' && Number.isFinite(mode.temperature)) {
    if (mode.temperature <= 0) {
      return 'most-predictable';
    }
    if (mode.temperature <= 0.3) {
      return 'predictable';
    }
    if (mode.temperature <= 0.55) {
      return 'slightly-predictable';
    }
    if (mode.temperature <= 0.85) {
      return 'balanced';
    }
    if (mode.temperature <= 1.05) {
      return 'slightly-creative';
    }
    if (mode.temperature <= 1.3) {
      return 'creative';
    }
    return 'most-creative';
  }

  if (typeof mode.topK === 'number' && Number.isFinite(mode.topK)) {
    if (mode.topK <= 1) {
      return 'most-predictable';
    }
    if (mode.topK <= 3) {
      return 'predictable';
    }
    if (mode.topK <= 8) {
      return 'slightly-predictable';
    }
    if (mode.topK <= 20) {
      return 'balanced';
    }
    if (mode.topK <= 40) {
      return 'slightly-creative';
    }
    if (mode.topK <= 80) {
      return 'creative';
    }
    return 'most-creative';
  }

  if (typeof mode.topP === 'number' && Number.isFinite(mode.topP)) {
    if (mode.topP <= 0.1) {
      return 'most-predictable';
    }
    if (mode.topP <= 0.35) {
      return 'predictable';
    }
    if (mode.topP <= 0.6) {
      return 'slightly-predictable';
    }
    if (mode.topP <= 0.8) {
      return 'balanced';
    }
    if (mode.topP <= 0.9) {
      return 'slightly-creative';
    }
    if (mode.topP <= 0.95) {
      return 'creative';
    }
    return 'most-creative';
  }

  return 'balanced';
}

/**
 * Resolves `AiSessionOptions.samplingMode` (W3C preset string, `'default'`, `'greedy'`,
 * or legacy `{ mode, temperature, topP, topK }` object) into numeric wire sampling parameters.
 * Returns `undefined` when `mode` is not specified so providers keep their native defaults.
 */
export function resolveAiSamplingMode(mode?: AiSamplingMode): AiWireSampling | undefined {
  if (mode === undefined) {
    return undefined;
  }

  const preset = toSamplingPreset(mode);
  const defaults = PRESET_DEFAULTS[preset];

  if (typeof mode === 'string') {
    return {
      preset,
      temperature: defaults.temperature,
      topP: defaults.topP,
      topK: defaults.topK,
    };
  }

  const hasExplicitTemperature =
    typeof mode.temperature === 'number' && Number.isFinite(mode.temperature);
  const hasExplicitTopP = typeof mode.topP === 'number' && Number.isFinite(mode.topP);
  const hasExplicitTopK = typeof mode.topK === 'number' && Number.isFinite(mode.topK);

  const temperature = hasExplicitTemperature ? mode.temperature! : defaults.temperature;
  const topP = hasExplicitTopP
    ? mode.topP!
    : !hasExplicitTemperature && !hasExplicitTopK
      ? defaults.topP
      : undefined;
  const topK = hasExplicitTopK
    ? Math.max(1, Math.round(mode.topK!))
    : !hasExplicitTemperature && !hasExplicitTopP
      ? defaults.topK
      : undefined;

  return {
    preset,
    temperature,
    ...(topP !== undefined ? { topP } : {}),
    ...(topK !== undefined ? { topK } : {}),
  };
}
