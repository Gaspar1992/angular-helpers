import type { Feature, VectorSourceConfig } from '../models/types';

export function resolveVectorSourceConfig(
  src: VectorSourceConfig | string | Feature[] | undefined,
  fallback: VectorSourceConfig,
): VectorSourceConfig {
  if (typeof src === 'string') {
    return { ...fallback, url: src };
  }
  if (Array.isArray(src)) {
    return { ...fallback, features: src };
  }
  if (src && typeof src === 'object') {
    return { ...fallback, ...src };
  }
  return fallback;
}
