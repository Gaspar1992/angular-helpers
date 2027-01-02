import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import {
  AI_EMBEDDING_PROVIDER,
  injectEmbedding,
  injectRagRetriever,
  type AiVectorDocument,
} from '@angular-helpers/ai/rag';
import { AiEmbeddingTestingController, createMockVectorStore, provideAiRagTesting } from './index';

async function flushMicrotasks(count = 4): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await Promise.resolve();
  }
}

describe('@angular-helpers/ai/testing RAG harness', () => {
  describe('provideAiRagTesting() and AiEmbeddingTestingController', () => {
    it('binds AI_EMBEDDING_PROVIDER and supports expectOne(), flush(), error(), and verify() with injectEmbedding()', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideAiRagTesting({
            id: 'rag-test-provider',
            model: 'test-embed-v2',
            dimensions: 4,
          }),
        ],
      });

      const controller = TestBed.inject(AiEmbeddingTestingController);
      const provider = TestBed.inject(AI_EMBEDDING_PROVIDER);
      expect(provider.id).toBe('rag-test-provider');
      expect(provider.model).toBe('test-embed-v2');

      const embedding = TestBed.runInInjectionContext(() => injectEmbedding());
      expect(embedding.isLoading()).toBe(false);

      // 1. Single embed() with explicit vector
      const pendingSingle = embedding.embed('Angular signals');
      expect(embedding.isLoading()).toBe(true);

      const req1 = controller.expectOne('Angular signals');
      expect(req1.method).toBe('embed');
      expect(req1.input).toBe('Angular signals');
      expect(req1.inputs).toEqual(['Angular signals']);
      expect(req1.model).toBe('test-embed-v2');

      req1.flush([1, 0, 0, 0], { usage: { inputTokens: 2, totalTokens: 2 } });
      const singleResult = await pendingSingle;

      expect(embedding.isLoading()).toBe(false);
      expect(singleResult.vector).toEqual([1, 0, 0, 0]);
      expect(singleResult.dimensions).toBe(4);
      expect(singleResult.model).toBe('test-embed-v2');
      expect(embedding.usage()).toEqual({ inputTokens: 2, totalTokens: 2 });

      // Settled guard
      expect(() => req1.flush([0, 1, 0, 0])).toThrow(/already settled/i);

      // 2. Batch embedBatch() with auto-generated deterministic vectors
      const pendingBatch = embedding.embedBatch(['alpha doc', 'beta doc']);
      const req2 = controller.expectOne({
        method: 'embedBatch',
        inputs: ['alpha doc', 'beta doc'],
      });
      req2.flush();
      const batchResult = await pendingBatch;

      expect(batchResult.vectors).toHaveLength(2);
      expect(batchResult.results).toHaveLength(2);
      expect(batchResult.vectors[0]).toBeInstanceOf(Float32Array);
      expect(batchResult.vectors[0].length).toBe(4);
      expect(embedding.results()).toHaveLength(2);

      // 3. Error injection and recovery
      const pendingErr = embedding.embed('broken query');
      controller.expectOne(/broken/).error(new Error('Embedding service unavailable'));
      await expect(pendingErr).rejects.toThrow('Embedding service unavailable');
      expect(embedding.error()).toBeInstanceOf(Error);
      expect(embedding.isLoading()).toBe(false);

      controller.expectNone();
      controller.verify();
    });

    it('supports match(), expectNone(), verify() failure diagnostics, and AbortSignal cancellation', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiRagTesting()],
      });

      const controller = TestBed.inject(AiEmbeddingTestingController);
      const provider = TestBed.inject(AI_EMBEDDING_PROVIDER);

      const p1 = provider.embed('doc-1', { model: 'custom-model' });
      const p2 = provider.embed('doc-2');

      controller.expectNone('doc-3');
      expect(() => controller.expectNone('doc-1')).toThrow(/Expected zero matching/);
      expect(() => controller.expectOne()).toThrow(/found 2/);
      expect(() => controller.verify()).toThrow(/unmatched request/);

      const matched = controller.match({ model: 'custom-model' });
      expect(matched).toHaveLength(1);
      expect(() => controller.verify()).toThrow(/unmatched request/);

      matched[0].flush([0.5, 0.5]);
      expect((await p1).vector).toEqual([0.5, 0.5]);

      const req2 = controller.expectOne((req) => req.input === 'doc-2');
      expect(() => controller.verify()).toThrow(/unfulfilled request/);
      req2.flush([0, 1]);
      await p2;

      // AbortSignal cancellation settles and removes the pending request
      const abortController = new AbortController();
      const abortedPromise = provider.embed('cancel-me', { signal: abortController.signal });
      const reqAbort = controller.expectOne('cancel-me');
      abortController.abort('user cancelled');
      expect(reqAbort.aborted).toBe(true);
      expect(reqAbort.settled).toBe(true);
      await expect(abortedPromise).rejects.toMatchObject({ name: 'AbortError' });

      controller.verify();
    });

    it('integrates with injectRagRetriever() and createMockVectorStore() in TestBed', async () => {
      interface DocMeta extends Record<string, unknown> {
        readonly category: string;
      }

      const store = createMockVectorStore<DocMeta>({
        initialDocuments: [
          {
            id: 'doc-signals',
            content: 'Angular signals provide fine-grained reactivity.',
            vector: [1, 0, 0],
            metadata: { category: 'core' },
          },
          {
            id: 'doc-router',
            content: 'Angular Router handles lazy routes.',
            vector: [0, 1, 0],
            metadata: { category: 'routing' },
          },
        ],
      });

      TestBed.configureTestingModule({
        providers: [provideAiRagTesting({ dimensions: 3 })],
      });

      const controller = TestBed.inject(AiEmbeddingTestingController);
      const retriever = TestBed.runInInjectionContext(() =>
        injectRagRetriever<DocMeta>({
          store,
          topK: 2,
        }),
      );

      const pendingRetrieve = retriever.retrieve('How do signals work?');
      await flushMicrotasks();
      expect(retriever.isLoading()).toBe(true);

      const req = controller.expectOne('How do signals work?');
      req.flush([0.98, 0.02, 0]);

      const matches = await pendingRetrieve;
      expect(retriever.isLoading()).toBe(false);
      expect(matches).toHaveLength(2);
      expect(matches[0].document.id).toBe('doc-signals');
      expect(matches[0].score).toBeGreaterThan(matches[1].score);
      expect(retriever.context()).toContain('fine-grained reactivity');

      expect(store.queryCalls).toHaveLength(1);
      expect(store.queryCalls[0].vector).toEqual([0.98, 0.02, 0]);

      // Error recovery path
      const failingRetrieve = retriever.retrieve('Fail once');
      await flushMicrotasks();
      controller.expectOne('Fail once').error(new Error('Rate limited'));
      await expect(failingRetrieve).rejects.toThrow('Rate limited');
      expect(retriever.error()).toBeInstanceOf(Error);
      expect(retriever.isLoading()).toBe(false);

      controller.verify();
    });
  });

  describe('createMockVectorStore()', () => {
    interface TestMeta extends Record<string, unknown> {
      readonly topic: string;
      readonly version?: number;
    }

    const docA: AiVectorDocument<TestMeta> = {
      id: 'a',
      content: 'Alpha signals',
      vector: [1, 0],
      metadata: { topic: 'signals', version: 22 },
    };
    const docB: AiVectorDocument<TestMeta> = {
      id: 'b',
      content: 'Beta routing',
      vector: [0, 1],
      metadata: { topic: 'routing', version: 21 },
    };
    const docC: AiVectorDocument<TestMeta> = {
      id: 'c',
      content: 'Gamma signals',
      vector: [1, 0],
      metadata: { topic: 'signals', version: 21 },
    };

    it('records upsert, query, delete, get, count, and clear calls with deterministic cosine ranking', async () => {
      const store = createMockVectorStore<TestMeta>();

      await store.upsert(docA);
      await store.upsert([docB, docC]);
      expect(await store.count()).toBe(3);
      expect((await store.get('a'))?.content).toBe('Alpha signals');

      // Ties break deterministically by document.id ascending ('a' before 'c')
      const results = await store.query([1, 0], { topK: 2 });
      expect(results.map((r) => r.document.id)).toEqual(['a', 'c']);
      expect(results[0].score).toBeCloseTo(1, 5);
      expect(results[1].score).toBeCloseTo(1, 5);

      // Metadata object filter + predicate filter + minScore
      const filteredObj = await store.query([1, 0], { filter: { topic: 'routing' } });
      expect(filteredObj.map((r) => r.document.id)).toEqual(['b']);

      const filteredFn = await store.query([1, 0], {
        filter: (meta) => meta?.version === 22,
        minScore: 0.9,
      });
      expect(filteredFn.map((r) => r.document.id)).toEqual(['a']);

      await store.delete('b');
      await store.delete(['c']);
      expect(await store.count()).toBe(1);
      expect(store.snapshot().map((d) => d.id)).toEqual(['a']);

      expect(store.upsertCalls).toHaveLength(2);
      expect(store.queryCalls).toHaveLength(3);
      expect(store.deleteCalls).toEqual([['b'], ['c']]);
      expect(store.calls.map((c) => c.method)).toEqual([
        'upsert',
        'upsert',
        'count',
        'get',
        'query',
        'query',
        'query',
        'delete',
        'delete',
        'count',
      ]);

      await store.clear();
      expect(await store.count()).toBe(0);

      store.reset(true);
      expect(store.calls).toHaveLength(0);
      expect(store.upsertCalls).toHaveLength(0);
      expect(store.queryCalls).toHaveLength(0);
      expect(store.deleteCalls).toHaveLength(0);
    });

    it('supports configurable static/dynamic searchResults, custom scoreFn, error injection, and AbortSignal', async () => {
      const store = createMockVectorStore<TestMeta>({
        searchResults: [
          { document: docB, score: 0.4 },
          { document: docA, score: 0.95 },
        ],
      });

      const staticResults = await store.query([0, 0], { minScore: 0.5 });
      expect(staticResults).toEqual([{ document: docA, score: 0.95 }]);

      store.setSearchResults((_vec, opts) => [
        { document: docC, score: opts?.topK === 1 ? 0.99 : 0.5 },
      ]);
      const dynamicResults = await store.query([0, 0], { topK: 1 });
      expect(dynamicResults).toEqual([{ document: docC, score: 0.99 }]);

      // Custom scoreFn when searchResults is cleared
      const scoredStore = createMockVectorStore<TestMeta>({
        initialDocuments: [docA, docB],
        scoreFn: (_vec, doc) => (doc.id === 'b' ? 0.9 : 0.2),
      });
      const customScored = await scoredStore.query([1, 0]);
      expect(customScored.map((r) => r.document.id)).toEqual(['b', 'a']);

      // Error injection
      store.setUpsertError(new Error('upsert failed'));
      await expect(store.upsert(docA)).rejects.toThrow('upsert failed');
      store.setUpsertError(null);

      store.setQueryError(new Error('query failed'));
      await expect(store.query([1, 0])).rejects.toThrow('query failed');
      store.setQueryError(null);

      store.setDeleteError(new Error('delete failed'));
      await expect(store.delete('a')).rejects.toThrow('delete failed');
      store.setDeleteError(null);

      // AbortSignal
      const abortController = new AbortController();
      abortController.abort('cancelled');
      await expect(store.query([1, 0], { signal: abortController.signal })).rejects.toMatchObject({
        name: 'AbortError',
      });
    });
  });
});
