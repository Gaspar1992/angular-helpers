import { describe, expect, it, vi } from 'vitest';
import { trimTrailingSlash } from '../http-utils';
import {
  AiProviderHttpError,
  createGeminiEmbeddingProvider,
  createHttpProxyEmbeddingProvider,
  createOllamaEmbeddingProvider,
  createOpenAiEmbeddingProvider,
} from '../index';
import { makeJsonResponse } from '../providers.test-utils';

function makeErrorResponse(status: number, statusText: string, body: string): Response {
  return new Response(body, {
    status,
    statusText,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('embedding providers', () => {
  describe('createOpenAiEmbeddingProvider', () => {
    it('embeds single and batch inputs, sorts by index, normalizes vectors, and reports usage', async () => {
      const seenBodies: unknown[] = [];
      const seenUrls: string[] = [];
      const seenAuth: string[] = [];

      const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        seenUrls.push(String(url));
        const headers = init?.headers as Record<string, string>;
        seenAuth.push(headers['Authorization']);
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        seenBodies.push(body);

        if (typeof body['input'] === 'string') {
          return makeJsonResponse({
            model: 'text-embedding-3-small',
            data: [{ index: 0, embedding: [3, 4] }],
            usage: { prompt_tokens: 4, total_tokens: 4 },
          });
        }

        // Return out-of-order indices to verify sorting
        return makeJsonResponse({
          model: 'text-embedding-3-small',
          data: [
            { index: 1, embedding: [0, 5] },
            { index: 0, embedding: [3, 4] },
          ],
          usage: { prompt_tokens: 9, total_tokens: 9 },
        });
      });

      const provider = createOpenAiEmbeddingProvider({
        baseUrl: 'https://api.openai.com/v1/',
        model: 'text-embedding-3-small',
        apiKey: 'sk-test',
        dimensions: 2,
        encodingFormat: 'float',
        normalize: true,
        fetch: mockFetch as typeof fetch,
      });

      const single = await provider.embed('hello');
      expect(seenUrls[0]).toBe('https://api.openai.com/v1/embeddings');
      expect(seenAuth[0]).toBe('Bearer sk-test');
      expect(single.vector).toBeInstanceOf(Float32Array);
      expect(single.vector[0]).toBeCloseTo(0.6, 5);
      expect(single.vector[1]).toBeCloseTo(0.8, 5);
      expect(single.dimensions).toBe(2);
      expect(single.model).toBe('text-embedding-3-small');
      expect(single.usage).toEqual({ inputTokens: 4, totalTokens: 4 });

      const batch = await provider.embedBatch(['first', 'second'], {
        outputFormat: 'number-array',
      });
      expect(Array.isArray(batch.vectors[0])).toBe(true);
      expect(batch.vectors[0][0]).toBeCloseTo(0.6, 5);
      expect(batch.vectors[0][1]).toBeCloseTo(0.8, 5);
      expect(batch.vectors[1]).toEqual([0, 1]);
      expect(batch.results).toHaveLength(2);
      expect(batch.usage).toEqual({ inputTokens: 9, totalTokens: 9 });

      const empty = await provider.embedBatch([]);
      expect(empty.vectors).toEqual([]);
      expect(empty.results).toEqual([]);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('throws AiProviderHttpError on HTTP failure and supports AbortSignal cancellation', async () => {
      const mockFetch = vi.fn(async () =>
        makeErrorResponse(401, 'Unauthorized', '{"error":"bad key"}'),
      );
      const provider = createOpenAiEmbeddingProvider({
        model: 'text-embedding-3-small',
        maxRetries: 0,
        fetch: mockFetch as typeof fetch,
      });

      await expect(provider.embed('fail')).rejects.toBeInstanceOf(AiProviderHttpError);

      const controller = new AbortController();
      controller.abort('cancelled');
      await expect(provider.embed('skip', { signal: controller.signal })).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('createGeminiEmbeddingProvider', () => {
    it('uses :embedContent for single inputs and :batchEmbedContents for batches', async () => {
      const seenUrls: string[] = [];
      const seenBodies: Record<string, unknown>[] = [];
      const seenKeys: string[] = [];

      const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(url);
        seenUrls.push(urlStr);
        const headers = init?.headers as Record<string, string>;
        seenKeys.push(headers['x-goog-api-key']);
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        seenBodies.push(body);

        if (urlStr.endsWith(':embedContent')) {
          return makeJsonResponse({ embedding: { values: [1, 0, 0] } });
        }
        return makeJsonResponse({
          embeddings: [{ values: [1, 0, 0] }, { values: [0, 1, 0] }],
        });
      });

      const provider = createGeminiEmbeddingProvider({
        model: 'text-embedding-004',
        apiKey: 'gm-key',
        taskType: 'RETRIEVAL_DOCUMENT',
        dimensions: 3,
        fetch: mockFetch as typeof fetch,
      });

      const single = await provider.embed('doc one');
      expect(seenUrls[0]).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent',
      );
      expect(seenKeys[0]).toBe('gm-key');
      expect(seenBodies[0]).toMatchObject({
        model: 'models/text-embedding-004',
        content: { parts: [{ text: 'doc one' }] },
        taskType: 'RETRIEVAL_DOCUMENT',
        outputDimensionality: 3,
      });
      expect(Array.from(single.vector)).toEqual([1, 0, 0]);

      const batch = await provider.embedBatch(['a', 'b'], { taskType: 'RETRIEVAL_QUERY' });
      expect(seenUrls[1]).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:batchEmbedContents',
      );
      expect(batch.vectors).toHaveLength(2);
      expect(Array.from(batch.vectors[1])).toEqual([0, 1, 0]);

      const empty = await provider.embedBatch([]);
      expect(empty.vectors).toEqual([]);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('handles HTTP errors and AbortSignal cancellation', async () => {
      const mockFetch = vi.fn(async () =>
        makeErrorResponse(400, 'Bad Request', '{"error":"invalid"}'),
      );
      const provider = createGeminiEmbeddingProvider({
        model: 'models/text-embedding-004',
        maxRetries: 0,
        fetch: mockFetch as typeof fetch,
      });

      await expect(provider.embedBatch(['x'])).rejects.toBeInstanceOf(AiProviderHttpError);

      const controller = new AbortController();
      controller.abort();
      await expect(provider.embedBatch(['x'], { signal: controller.signal })).rejects.toMatchObject(
        {
          name: 'AbortError',
        },
      );
    });
  });

  describe('createOllamaEmbeddingProvider', () => {
    it('targets /api/embed for single and batch inputs and reports prompt_eval_count usage', async () => {
      const seenUrls: string[] = [];
      const seenBodies: Record<string, unknown>[] = [];

      const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        seenUrls.push(String(url));
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        seenBodies.push(body);

        if (typeof body['input'] === 'string') {
          return makeJsonResponse({
            model: 'nomic-embed-text',
            embeddings: [[0.25, 0.75]],
            prompt_eval_count: 6,
          });
        }
        return makeJsonResponse({
          model: 'nomic-embed-text',
          embeddings: [
            [1, 0],
            [0, 1],
          ],
          prompt_eval_count: 11,
        });
      });

      const provider = createOllamaEmbeddingProvider({
        model: 'nomic-embed-text',
        truncate: true,
        keepAlive: '5m',
        fetch: mockFetch as typeof fetch,
      });

      const single = await provider.embed('angular signals');
      expect(seenUrls[0]).toBe('http://localhost:11434/api/embed');
      expect(seenBodies[0]).toMatchObject({
        model: 'nomic-embed-text',
        input: 'angular signals',
        truncate: true,
        keep_alive: '5m',
      });
      expect(single.usage).toEqual({ inputTokens: 6, totalTokens: 6 });

      const batch = await provider.embedBatch(['one', 'two']);
      expect(batch.vectors).toHaveLength(2);
      expect(batch.usage).toEqual({ inputTokens: 11, totalTokens: 11 });
    });

    it('propagates HTTP errors and AbortSignal cancellation', async () => {
      const mockFetch = vi.fn(async () =>
        makeErrorResponse(404, 'Not Found', '{"error":"model not found"}'),
      );
      const provider = createOllamaEmbeddingProvider({
        model: 'missing-model',
        maxRetries: 0,
        fetch: mockFetch as typeof fetch,
      });

      await expect(provider.embed('hi')).rejects.toBeInstanceOf(AiProviderHttpError);

      const controller = new AbortController();
      controller.abort();
      await expect(provider.embed('hi', { signal: controller.signal })).rejects.toMatchObject({
        name: 'AbortError',
      });
    });
  });

  describe('createHttpProxyEmbeddingProvider', () => {
    it('supports default proxy shapes, custom mapRequest/parseResponse, HTTP errors, and abort', async () => {
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (typeof body['input'] === 'string') {
          return makeJsonResponse({
            embedding: [0, 2],
            model: 'bff-embed',
            usage: { inputTokens: 3, totalTokens: 3 },
          });
        }
        return makeJsonResponse({
          embeddings: [
            [1, 0],
            [0, 1],
          ],
          usage: { inputTokens: 7, totalTokens: 7 },
        });
      });

      const provider = createHttpProxyEmbeddingProvider({
        url: '/api/ai/embed',
        model: 'bff-embed',
        apiKey: 'bff-token',
        normalize: true,
        fetch: mockFetch as typeof fetch,
      });

      const single = await provider.embed('hello proxy');
      expect(single.vector[0]).toBeCloseTo(0, 5);
      expect(single.vector[1]).toBeCloseTo(1, 5);
      expect(single.usage).toEqual({ inputTokens: 3, totalTokens: 3 });

      const batch = await provider.embedBatch(['a', 'b']);
      expect(batch.vectors).toHaveLength(2);
      expect(batch.usage).toEqual({ inputTokens: 7, totalTokens: 7 });

      const customFetch = vi.fn(async () =>
        makeJsonResponse({
          customVectors: [[5, 0]],
        }),
      );
      const customProvider = createHttpProxyEmbeddingProvider({
        url: '/api/custom-embed',
        mapRequest: (inputs) => ({ texts: inputs }),
        parseResponse: (payload) => ({
          vectors: payload['customVectors'] as number[][],
          model: 'custom-v1',
        }),
        fetch: customFetch as typeof fetch,
      });

      const customResult = await customProvider.embed('custom', { outputFormat: 'number-array' });
      expect(customResult.vector).toEqual([5, 0]);
      expect(customResult.model).toBe('custom-v1');

      const failingFetch = vi.fn(async () =>
        makeErrorResponse(502, 'Bad Gateway', 'upstream down'),
      );
      const failingProvider = createHttpProxyEmbeddingProvider({
        url: '/api/ai/embed',
        maxRetries: 0,
        fetch: failingFetch as typeof fetch,
      });
      await expect(failingProvider.embed('fail')).rejects.toBeInstanceOf(AiProviderHttpError);

      const controller = new AbortController();
      const abortableFetch = vi.fn(
        async (_url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            const onAbort = () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            };
            if (init?.signal?.aborted) {
              onAbort();
              return;
            }
            init?.signal?.addEventListener('abort', onAbort, { once: true });
          }),
      );
      const abortProvider = createHttpProxyEmbeddingProvider({
        url: '/api/ai/embed',
        maxRetries: 0,
        fetch: abortableFetch as typeof fetch,
      });
      const pending = abortProvider.embed('slow', { signal: controller.signal });
      await Promise.resolve();
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    });
  });

  describe('trimTrailingSlash', () => {
    it('strips trailing slashes in linear time without regex backtracking', () => {
      expect(trimTrailingSlash('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1');
      expect(trimTrailingSlash('https://api.openai.com/v1///')).toBe('https://api.openai.com/v1');
      expect(trimTrailingSlash('https://api.openai.com/v1')).toBe('https://api.openai.com/v1');
      expect(trimTrailingSlash('///')).toBe('');
      expect(trimTrailingSlash('')).toBe('');

      const adversarial = `${'/'.repeat(50_000)}a`;
      const start = performance.now();
      expect(trimTrailingSlash(adversarial)).toBe(adversarial);
      expect(performance.now() - start).toBeLessThan(100);
    });
  });
});
