import { describe, expect, it } from 'vitest';
import { createDeterministicEmbeddingVector, createMockEmbeddingProvider } from './index';

function cosine(a: Float32Array | readonly number[], b: Float32Array | readonly number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

describe('mock embedding helpers', () => {
  it('generates deterministic, normalized vectors where overlapping text scores higher', () => {
    const v1 = createDeterministicEmbeddingVector('Angular signals reactivity', 32);
    const v2 = createDeterministicEmbeddingVector('Angular signals reactivity', 32);
    const vSimilar = createDeterministicEmbeddingVector('Angular signals guide', 32);
    const vDifferent = createDeterministicEmbeddingVector('PostgreSQL vacuum tuning', 32);

    expect(v1).toBeInstanceOf(Float32Array);
    expect(Array.from(v1)).toEqual(Array.from(v2));
    expect(cosine(v1, v2)).toBeCloseTo(1, 5);
    expect(cosine(v1, vSimilar)).toBeGreaterThan(cosine(v1, vDifferent));

    const arr = createDeterministicEmbeddingVector('   ', 8, 'number-array');
    expect(Array.isArray(arr)).toBe(true);
    expect(arr).toHaveLength(8);
    expect(() => createDeterministicEmbeddingVector('x', 0)).toThrow(RangeError);
  });

  it('records calls, supports static vectors map, embedFn, abort, errors, and reset', async () => {
    const provider = createMockEmbeddingProvider({
      dimensions: 4,
      vectors: {
        alpha: [3, 4, 0, 0],
      },
    });

    const single = await provider.embed('alpha', { normalize: true, outputFormat: 'number-array' });
    expect(single.vector).toEqual([0.6, 0.8, 0, 0]);
    expect(single.usage).toEqual({ inputTokens: 1, totalTokens: 1 });

    const batch = await provider.embedBatch(['alpha', 'beta text']);
    expect(batch.vectors).toHaveLength(2);
    expect(batch.results).toHaveLength(2);
    expect(batch.usage).toEqual({ inputTokens: 3, totalTokens: 3 });
    expect(provider.calls).toHaveLength(2);

    provider.reset();
    expect(provider.calls).toHaveLength(0);

    const customProvider = createMockEmbeddingProvider({
      embedFn: (input) => [input.length, 1],
    });
    const customRes = await customProvider.embed('abc');
    expect(Array.from(customRes.vector)).toEqual([3, 1]);

    const failingProvider = createMockEmbeddingProvider({
      failWith: new Error('mock failure'),
    });
    await expect(failingProvider.embed('x')).rejects.toThrow('mock failure');

    const delayedProvider = createMockEmbeddingProvider({ delayMs: 200 });
    const controller = new AbortController();
    const pending = delayedProvider.embed('slow', { signal: controller.signal });
    controller.abort('stop');
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
