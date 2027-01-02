import {
  Component,
  PLATFORM_ID,
  PendingTasks,
  TransferState,
  makeStateKey,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AI_MIDDLEWARE,
  type AiEmbeddingResult,
  type AiInterceptorFn,
  type AiInterceptorRequest,
  type AiProviderMiddleware,
  type AiTelemetryErrorEvent,
  type AiTelemetryFinishEvent,
  type AiTelemetryStartEvent,
  createAiTelemetryMiddleware,
  injectAiAgent,
  provideAi,
  withAiInterceptors,
  withFallbackProvider,
  withMiddleware,
  withSsrSupport,
} from '@angular-helpers/ai';
import {
  createMockAiProvider,
  createMockAiSession,
  createMockEmbeddingProvider,
} from '@angular-helpers/ai/testing';
import {
  AI_EMBEDDING_PROVIDER,
  AI_EMBEDDING_PROVIDERS,
  type AiVectorStore,
  type RagRetrievalToolResult,
  chunkCode,
  chunkMarkdown,
  chunkText,
  cosineSimilarity,
  createInMemoryVectorStore,
  createRagRetrievalTool,
  dotProduct,
  formatRagContext,
  injectEmbedding,
  injectRagRetriever,
  normalizeVector,
  toRagCitations,
  vectorMagnitude,
  withEmbeddingProvider,
  withEmbeddingProviders,
} from './index';

interface FakeIndexedDbControl {
  failOpenOnce?: DOMException | null;
  blockOpenOnce?: boolean;
  throwOnOpenOnce?: Error | null;
}

function createFakeIndexedDbFactory(control: FakeIndexedDbControl = {}): {
  factory: IDBFactory;
  stores: Map<string, Map<string, unknown>>;
  getOpenCount: () => number;
  getCloseCount: () => number;
  triggerVersionChange: () => void;
  triggerClose: () => void;
} {
  const stores = new Map<string, Map<string, unknown>>();
  let openCount = 0;
  let closeCount = 0;
  let activeDb: {
    onversionchange: (() => void) | null;
    onclose: (() => void) | null;
    close: () => void;
  } | null = null;

  const factory = {
    open(dbName: string) {
      openCount += 1;

      if (control.throwOnOpenOnce) {
        const err = control.throwOnOpenOnce;
        control.throwOnOpenOnce = null;
        throw err;
      }

      const request = {
        result: null as unknown,
        error: null as DOMException | null,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onblocked: null as (() => void) | null,
      };

      queueMicrotask(() => {
        if (control.blockOpenOnce) {
          control.blockOpenOnce = false;
          request.onblocked?.();
          return;
        }
        if (control.failOpenOnce) {
          request.error = control.failOpenOnce;
          control.failOpenOnce = null;
          request.onerror?.();
          return;
        }

        const db = {
          onversionchange: null as (() => void) | null,
          onclose: null as (() => void) | null,
          objectStoreNames: {
            contains: (name: string) => stores.has(`${dbName}:${name}`),
          },
          createObjectStore: (name: string) => {
            if (!stores.has(`${dbName}:${name}`)) {
              stores.set(`${dbName}:${name}`, new Map());
            }
          },
          transaction: (storeName: string) => {
            const key = `${dbName}:${storeName}`;
            if (!stores.has(key)) {
              stores.set(key, new Map());
            }
            const map = stores.get(key)!;
            const tx = {
              error: null as DOMException | null,
              oncomplete: null as (() => void) | null,
              onerror: null as (() => void) | null,
              onabort: null as (() => void) | null,
              objectStore: () => ({
                put: (value: { id: string }) => {
                  map.set(value.id, value);
                },
                delete: (id: string) => {
                  map.delete(id);
                },
                clear: () => {
                  map.clear();
                },
                getAll: () => {
                  const req = {
                    result: Array.from(map.values()),
                    error: null as DOMException | null,
                    onsuccess: null as (() => void) | null,
                    onerror: null as (() => void) | null,
                  };
                  queueMicrotask(() => req.onsuccess?.());
                  return req;
                },
              }),
            };
            queueMicrotask(() => {
              queueMicrotask(() => tx.oncomplete?.());
            });
            return tx;
          },
          close: () => {
            closeCount += 1;
            db.onclose?.();
          },
        };

        activeDb = db;
        request.result = db;
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });

      return request;
    },
  } as unknown as IDBFactory;

  return {
    factory,
    stores,
    getOpenCount: () => openCount,
    getCloseCount: () => closeCount,
    triggerVersionChange: () => {
      activeDb?.onversionchange?.();
    },
    triggerClose: () => {
      activeDb?.onclose?.();
    },
  };
}

describe('@angular-helpers/ai/rag', () => {
  const originalIndexedDb = globalThis.indexedDB;

  afterEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true,
    });
  });

  describe('vector math utilities', () => {
    it('computes dotProduct, vectorMagnitude, normalizeVector, and cosineSimilarity accurately', () => {
      expect(dotProduct([1, 2, 3], [4, 5, 6])).toBe(32);
      expect(dotProduct(new Float32Array([2, -1]), new Float32Array([3, 4]))).toBe(2);
      expect(() => dotProduct([1, 2], [1])).toThrow(RangeError);

      expect(vectorMagnitude([3, 4])).toBe(5);
      expect(vectorMagnitude([])).toBe(0);

      const normalizedF32 = normalizeVector([3, 4]);
      expect(normalizedF32).toBeInstanceOf(Float32Array);
      expect(normalizedF32[0]).toBeCloseTo(0.6, 5);
      expect(normalizedF32[1]).toBeCloseTo(0.8, 5);

      const normalizedArr = normalizeVector([0, 0], 'number-array');
      expect(normalizedArr).toEqual([0, 0]);

      expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 5);
      expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5);
      expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1, 5);
      expect(cosineSimilarity([0, 0], [1, 0])).toBe(0);
      expect(cosineSimilarity([], [])).toBe(0);
      expect(() => cosineSimilarity([1, 2], [1, 2, 3])).toThrow(RangeError);
    });
  });

  describe('chunkText', () => {
    it('produces deterministic overlapping chunks respecting word boundaries and separators', () => {
      const text = 'Angular signals provide fine-grained reactivity for modern web applications.';
      const chunks1 = chunkText(text, { chunkSize: 30, overlap: 8 });
      const chunks2 = chunkText(text, { chunkSize: 30, overlap: 8 });

      expect(chunks1).toEqual(chunks2);
      expect(chunks1.length).toBeGreaterThan(2);
      expect(chunks1[0].index).toBe(0);
      expect(chunks1[0].content.length).toBeLessThanOrEqual(30);

      const paraChunks = chunkText('Paragraph one.\n\nParagraph two.\n\nParagraph three.', {
        chunkSize: 50,
        overlap: 0,
        separator: '\n\n',
      });
      expect(paraChunks.map((c) => c.content)).toEqual([
        'Paragraph one.',
        'Paragraph two.',
        'Paragraph three.',
      ]);

      expect(chunkText('   ')).toEqual([]);
      expect(() => chunkText('abc', { chunkSize: 0 })).toThrow(RangeError);
      expect(() => chunkText('abc', { chunkSize: 10, overlap: 10 })).toThrow(RangeError);
    });
  });

  describe('createInMemoryVectorStore', () => {
    it('ranks top-K results deterministically and filters metadata by object and predicate', async () => {
      const store = createInMemoryVectorStore<{ category: string; version: number }>();

      await store.upsert([
        {
          id: 'doc-b',
          content: 'Beta guide',
          vector: [1, 0, 0],
          metadata: { category: 'docs', version: 2 },
        },
        {
          id: 'doc-a',
          content: 'Alpha guide',
          vector: [1, 0, 0],
          metadata: { category: 'docs', version: 1 },
        },
        {
          id: 'doc-c',
          content: 'Gamma blog',
          vector: [0.8, 0.6, 0],
          metadata: { category: 'blog', version: 2 },
        },
        {
          id: 'doc-d',
          content: 'Delta',
          vector: [0, 1, 0],
          metadata: { category: 'docs', version: 2 },
        },
      ]);

      expect(await store.count()).toBe(4);
      expect((await store.get('doc-a'))?.content).toBe('Alpha guide');

      // Tie-break on equal score (1.0) sorts deterministically by document.id ascending
      const top2 = await store.query([1, 0, 0], { topK: 2 });
      expect(top2.map((r) => r.document.id)).toEqual(['doc-a', 'doc-b']);

      const filteredObj = await store.query([1, 0, 0], {
        topK: 5,
        filter: { category: 'docs', version: 2 },
        minScore: 0.5,
      });
      expect(filteredObj.map((r) => r.document.id)).toEqual(['doc-b']);

      const filteredFn = await store.query([1, 0, 0], {
        filter: (meta) => (meta?.version ?? 0) >= 2,
      });
      expect(filteredFn.map((r) => r.document.id)).toEqual(['doc-b', 'doc-c', 'doc-d']);

      expect(formatRagContext(top2, { header: 'Sources:', includeScore: true })).toContain(
        '[1] (doc-a (score: 1.0000))',
      );

      await store.delete(['doc-a', 'doc-d']);
      expect(await store.count()).toBe(2);

      const aborted = new AbortController();
      aborted.abort();
      await expect(store.query([1, 0, 0], { signal: aborted.signal })).rejects.toMatchObject({
        name: 'AbortError',
      });

      await store.clear();
      expect(await store.count()).toBe(0);
    });

    it('persists and hydrates vectors via IndexedDB in browser environments', async () => {
      const { factory } = createFakeIndexedDbFactory();
      Object.defineProperty(globalThis, 'indexedDB', {
        value: factory,
        configurable: true,
        writable: true,
      });

      const store1 = createInMemoryVectorStore<{ topic: string }>({
        persistence: { dbName: 'rag-test-db', storeName: 'vecs', platformId: 'browser' },
      });
      await store1.upsert({
        id: 'persisted-1',
        content: 'Persisted chunk',
        vector: new Float32Array([0.6, 0.8]),
        metadata: { topic: 'signals' },
      });

      const store2 = createInMemoryVectorStore<{ topic: string }>({
        persistence: { dbName: 'rag-test-db', storeName: 'vecs', platformId: 'browser' },
      });
      const matches = await store2.query([0.6, 0.8], { topK: 1 });
      expect(matches).toHaveLength(1);
      expect(matches[0].document.id).toBe('persisted-1');
      expect(matches[0].document.metadata).toEqual({ topic: 'signals' });

      await store2.delete('persisted-1');
      const store3 = createInMemoryVectorStore({
        persistence: { dbName: 'rag-test-db', storeName: 'vecs', platformId: 'browser' },
      });
      expect(await store3.count()).toBe(0);
    });

    it('reuses a single IndexedDB handle across sequential hydrate, upsert, delete, and clear calls', async () => {
      const { factory, getOpenCount, getCloseCount } = createFakeIndexedDbFactory();
      Object.defineProperty(globalThis, 'indexedDB', {
        value: factory,
        configurable: true,
        writable: true,
      });

      const store = createInMemoryVectorStore({
        persistence: { dbName: 'rag-reuse-db', storeName: 'vecs', platformId: 'browser' },
      });

      await store.hydrate();
      await store.upsert({ id: 'd1', content: 'First', vector: new Float32Array([1, 0]) });
      await store.upsert({ id: 'd2', content: 'Second', vector: new Float32Array([0, 1]) });
      await store.delete('d1');
      await store.clear();

      expect(getOpenCount()).toBe(1);
      expect(getCloseCount()).toBe(0);
    });

    it('persists vectors natively as Float32Array and hydrates legacy number[] records', async () => {
      const { factory, stores } = createFakeIndexedDbFactory();
      Object.defineProperty(globalThis, 'indexedDB', {
        value: factory,
        configurable: true,
        writable: true,
      });

      const store1 = createInMemoryVectorStore<{ kind: string }>({
        persistence: { dbName: 'rag-f32-db', storeName: 'vecs', platformId: 'browser' },
      });

      await store1.upsert([
        {
          id: 'from-f32',
          content: 'Native float32',
          vector: new Float32Array([0.6, 0.8]),
          metadata: { kind: 'f32' },
        },
        {
          id: 'from-array',
          content: 'Converted number array',
          vector: [1, 0],
          metadata: { kind: 'arr' },
        },
      ]);

      const rawStore = stores.get('rag-f32-db:vecs')!;
      const persistedF32 = rawStore.get('from-f32') as { vector: unknown };
      const persistedArr = rawStore.get('from-array') as { vector: unknown };
      expect(persistedF32.vector).toBeInstanceOf(Float32Array);
      expect(persistedArr.vector).toBeInstanceOf(Float32Array);
      expect(Array.from(persistedArr.vector as Float32Array)).toEqual([1, 0]);

      // Inject a legacy number[] record directly into IndexedDB storage
      rawStore.set('legacy-1', {
        id: 'legacy-1',
        content: 'Legacy record',
        vector: [0, 1],
        metadata: { kind: 'legacy' },
      });

      const store2 = createInMemoryVectorStore<{ kind: string }>({
        persistence: { dbName: 'rag-f32-db', storeName: 'vecs', platformId: 'browser' },
      });
      await store2.hydrate();

      const hydratedF32 = await store2.get('from-f32');
      const hydratedLegacy = await store2.get('legacy-1');
      expect(hydratedF32?.vector).toBe(persistedF32.vector);
      expect(hydratedLegacy?.vector).toBeInstanceOf(Float32Array);
      expect(Array.from(hydratedLegacy!.vector as Float32Array)).toEqual([0, 1]);

      const legacyMatches = await store2.query([0, 1], { topK: 1 });
      expect(legacyMatches[0].document.id).toBe('legacy-1');
      expect(legacyMatches[0].score).toBeCloseTo(1, 5);
    });

    it('recovers and reopens IndexedDB after onversionchange, onclose, onerror, onblocked, and sync open throws', async () => {
      const control: FakeIndexedDbControl = {};
      const { factory, getOpenCount, getCloseCount, triggerVersionChange, triggerClose } =
        createFakeIndexedDbFactory(control);
      Object.defineProperty(globalThis, 'indexedDB', {
        value: factory,
        configurable: true,
        writable: true,
      });

      const store = createInMemoryVectorStore({
        persistence: { dbName: 'rag-lifecycle-db', storeName: 'vecs', platformId: 'browser' },
      });

      // 1. Synchronous open() throw resets dbPromise so next call succeeds
      control.throwOnOpenOnce = new Error('Sync open error');
      await expect(store.hydrate()).rejects.toThrow('Sync open error');
      expect(getOpenCount()).toBe(1);

      // 2. Async onerror resets dbPromise so next call succeeds
      control.failOpenOnce = new DOMException('Async open error', 'UnknownError');
      await expect(store.hydrate()).rejects.toThrow('Async open error');
      expect(getOpenCount()).toBe(2);

      // 3. Async onblocked resets dbPromise so next call succeeds
      control.blockOpenOnce = true;
      await expect(store.hydrate()).rejects.toThrow(/blocked/);
      expect(getOpenCount()).toBe(3);

      // 4. Subsequent open succeeds and caches the handle
      await store.upsert({ id: 'doc-1', content: 'One', vector: [1, 0] });
      expect(getOpenCount()).toBe(4);
      expect(getCloseCount()).toBe(0);

      // 5. onversionchange closes handle and clears cache -> next op reopens
      triggerVersionChange();
      expect(getCloseCount()).toBe(1);
      await store.upsert({ id: 'doc-2', content: 'Two', vector: [0, 1] });
      expect(getOpenCount()).toBe(5);

      // 6. Unexpected onclose clears cache -> next op reopens
      triggerClose();
      await store.delete('doc-1');
      expect(getOpenCount()).toBe(6);
      expect(await store.count()).toBe(1);
    });

    it('degrades IndexedDB persistence safely to no-op on SSR (!isPlatformBrowser)', async () => {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      const serverStore = createInMemoryVectorStore({
        persistence: { dbName: 'ssr-db', platformId: 'server' },
      });

      await serverStore.hydrate();
      await serverStore.upsert({ id: 'ssr-1', content: 'Server doc', vector: [1, 0] });
      const results = await serverStore.query([1, 0], { topK: 1 });
      expect(results).toHaveLength(1);
      expect(results[0].document.id).toBe('ssr-1');
      await serverStore.clear();
      expect(await serverStore.count()).toBe(0);
    });

    it('updates cached norms across upsert overwrites and IndexedDB hydration', async () => {
      const { factory } = createFakeIndexedDbFactory();
      Object.defineProperty(globalThis, 'indexedDB', {
        value: factory,
        configurable: true,
        writable: true,
      });

      const store1 = createInMemoryVectorStore({
        persistence: { dbName: 'rag-norm-db', storeName: 'vecs', platformId: 'browser' },
      });

      await store1.upsert({ id: 'doc-1', content: 'v1', vector: [3, 4] });
      let res = await store1.query([3, 4], { topK: 1 });
      expect(res[0].score).toBeCloseTo(1, 12);

      // Overwrite existing document with a different non-unit vector and verify cached norm updates
      await store1.upsert({ id: 'doc-1', content: 'v2', vector: [0, 5] });
      expect((await store1.get('doc-1'))?.content).toBe('v2');
      res = await store1.query([3, 4], { topK: 1 });
      expect(res[0].score).toBeCloseTo(cosineSimilarity([3, 4], [0, 5]), 12);

      // Hydrate into a fresh store and verify cached norm matches cosineSimilarity on non-unit vectors
      const store2 = createInMemoryVectorStore({
        persistence: { dbName: 'rag-norm-db', storeName: 'vecs', platformId: 'browser' },
      });
      await store2.hydrate();
      const hydratedRes = await store2.query([6, 8], { topK: 1 });
      expect(hydratedRes).toHaveLength(1);
      expect(hydratedRes[0].document.id).toBe('doc-1');
      expect(hydratedRes[0].score).toBeCloseTo(cosineSimilarity([6, 8], [0, 5]), 12);
    });

    it('handles zero-magnitude vectors, empty vectors, and dimension mismatch RangeError', async () => {
      const store = createInMemoryVectorStore<{ group?: string }>();
      await store.upsert([
        { id: 'zero-doc', content: 'zero', vector: [0, 0], metadata: { group: 'a' } },
        { id: 'unit-doc', content: 'unit', vector: [1, 0], metadata: { group: 'a' } },
      ]);

      const zeroQueryRes = await store.query([0, 0], { topK: 5 });
      expect(zeroQueryRes.map((r) => [r.document.id, r.score])).toEqual([
        ['unit-doc', 0],
        ['zero-doc', 0],
      ]);

      const unitQueryRes = await store.query([1, 0], { topK: 5 });
      expect(unitQueryRes.map((r) => [r.document.id, r.score])).toEqual([
        ['unit-doc', 1],
        ['zero-doc', 0],
      ]);

      // Zero-magnitude query against mismatched dimensions must still throw RangeError
      await expect(store.query([0, 0, 0])).rejects.toThrow(RangeError);

      // Zero-magnitude stored doc with mismatched dimensions must throw when filter-matched
      await store.upsert({
        id: 'wrong-dim-zero',
        content: 'wrong dim',
        vector: [0, 0, 0],
        metadata: { group: 'b' },
      });
      await expect(store.query([1, 0])).rejects.toThrow(RangeError);
      // Excluded by filter -> should not throw
      const filteredRes = await store.query([1, 0], { filter: { group: 'a' } });
      expect(filteredRes).toHaveLength(2);

      // Empty vectors return score 0
      const emptyStore = createInMemoryVectorStore();
      await emptyStore.upsert({ id: 'empty-1', content: 'empty', vector: [] });
      const emptyRes = await emptyStore.query([], { topK: 1 });
      expect(emptyRes).toHaveLength(1);
      expect(emptyRes[0].score).toBe(0);
    });

    it('preserves object metadata filter edge cases for empty and undefined-valued filters', async () => {
      const store = createInMemoryVectorStore<{ category?: string; tag?: string }>();
      await store.upsert([
        { id: 'no-meta', content: 'none', vector: [1, 0] },
        { id: 'empty-meta', content: 'empty', vector: [1, 0], metadata: {} },
        {
          id: 'docs-meta',
          content: 'docs',
          vector: [1, 0],
          metadata: { category: 'docs', tag: 'v1' },
        },
      ]);

      // Empty object filter matches all documents, including those without metadata
      const emptyFilterRes = await store.query([1, 0], { filter: {}, topK: 5 });
      expect(emptyFilterRes.map((r) => r.document.id)).toEqual([
        'docs-meta',
        'empty-meta',
        'no-meta',
      ]);

      // Filter with only undefined-valued keys excludes documents with undefined metadata
      const undefOnlyFilterRes = await store.query([1, 0], {
        filter: { category: undefined },
        topK: 5,
      });
      expect(undefOnlyFilterRes.map((r) => r.document.id)).toEqual(['docs-meta', 'empty-meta']);

      // Filter with defined and undefined keys matches defined keys and ignores undefined keys
      const mixedFilterRes = await store.query([1, 0], {
        filter: { category: 'docs', tag: undefined },
        topK: 5,
      });
      expect(mixedFilterRes.map((r) => r.document.id)).toEqual(['docs-meta']);
    });

    it('preserves deterministic localeCompare tie-breaking for small and large bounded topK', async () => {
      const store = createInMemoryVectorStore();
      const docs = [];
      for (let i = 0; i < 120; i += 1) {
        // Create bands of tied scores and distinct scores in non-sorted insertion order
        const angle = (i % 15) * 0.1;
        const id = `doc-${String((i * 37) % 120).padStart(3, '0')}`;
        docs.push({
          id,
          content: `Doc ${id}`,
          vector: [Math.cos(angle), Math.sin(angle)],
        });
      }
      await store.upsert(docs);

      const queryVec = [1, 0];
      const reference = docs
        .map((document) => ({ document, score: cosineSimilarity(queryVec, document.vector) }))
        .sort((a, b) =>
          b.score !== a.score ? b.score - a.score : a.document.id.localeCompare(b.document.id),
        );

      // Small topK (insertion-sorted path)
      const smallRes = await store.query(queryVec, { topK: 5 });
      expect(smallRes.map((r) => r.document.id)).toEqual(
        reference.slice(0, 5).map((r) => r.document.id),
      );
      for (let i = 0; i < smallRes.length; i += 1) {
        expect(smallRes[i].score).toBeCloseTo(reference[i].score, 12);
      }

      // Large topK > 64 (min-heap path)
      const largeRes = await store.query(queryVec, { topK: 75 });
      expect(largeRes.map((r) => r.document.id)).toEqual(
        reference.slice(0, 75).map((r) => r.document.id),
      );
      for (let i = 0; i < largeRes.length; i += 1) {
        expect(largeRes[i].score).toBeCloseTo(reference[i].score, 12);
      }

      // Boundary topK values
      expect(await store.query(queryVec, { topK: 0 })).toEqual([]);
      expect(await store.query(queryVec, { topK: -5 })).toEqual([]);
      expect(await store.query(queryVec, { topK: Number.NaN })).toEqual([]);
      expect(await store.query(queryVec, { topK: Number.NEGATIVE_INFINITY })).toEqual([]);
      expect(await store.query(queryVec, { topK: 0.5 })).toEqual([]);
      expect((await store.query(queryVec, { topK: 2.9 })).length).toBe(2);
      expect((await store.query(queryVec, { topK: Number.POSITIVE_INFINITY })).length).toBe(120);
    });
  });

  describe('injectEmbedding & withEmbeddingProvider', () => {
    it('resolves DI embedding provider, updates reactive signals, aborts stale requests, and cleans up on destroy', async () => {
      let abortedCount = 0;
      const resolvers: Array<() => void> = [];

      const slowProvider = createMockEmbeddingProvider({
        embedFn: (input, opts) =>
          new Promise<number[]>((resolve, reject) => {
            opts?.signal?.addEventListener('abort', () => {
              abortedCount += 1;
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
            resolvers.push(() => resolve([input.length, 1]));
          }),
      });

      @Component({
        selector: 'test-embedding-host',
        template: '',
      })
      class HostComponent {
        readonly embedding = injectEmbedding();
      }

      TestBed.configureTestingModule({
        imports: [HostComponent],
        providers: [provideAi(withEmbeddingProvider(() => slowProvider))],
      });

      expect(TestBed.inject(AI_EMBEDDING_PROVIDER)).toBe(slowProvider);

      const fixture = TestBed.createComponent(HostComponent);
      const handle = fixture.componentInstance.embedding;

      const firstPromise = handle.embed('first');
      expect(handle.isLoading()).toBe(true);

      const secondPromise = handle.embed('second-longer');
      await expect(firstPromise).rejects.toMatchObject({ name: 'AbortError' });
      expect(abortedCount).toBe(1);
      expect(handle.isLoading()).toBe(true);

      // Resolve the second request
      resolvers[1]();
      const secondResult = await secondPromise;
      expect(secondResult.dimensions).toBe(2);
      expect(handle.isLoading()).toBe(false);
      expect(handle.error()).toBeNull();
      expect(handle.result()).toEqual(secondResult);
      expect(handle.results()).toHaveLength(1);
      expect(handle.usage()).toEqual({ inputTokens: 1, totalTokens: 1 });

      // Start a third request and destroy component to verify DestroyRef cleanup
      const thirdPromise = handle.embed('in-flight-on-destroy');
      fixture.destroy();
      await expect(thirdPromise).rejects.toMatchObject({ name: 'AbortError' });
      expect(abortedCount).toBe(2);
    });

    it('surfaces non-abort errors via error() signal and supports embedBatch & clear', async () => {
      const mockProvider = createMockEmbeddingProvider({ dimensions: 8 });
      const failingProvider = createMockEmbeddingProvider({ failWith: new Error('network down') });

      TestBed.configureTestingModule({
        providers: [provideAi(withEmbeddingProvider(mockProvider))],
      });

      const handle = TestBed.runInInjectionContext(() => injectEmbedding());
      const batch = await handle.embedBatch(['one', 'two']);
      expect(batch.results).toHaveLength(2);
      expect(handle.results()).toHaveLength(2);

      handle.clear();
      expect(handle.results()).toEqual([]);
      expect(handle.result()).toBeNull();
      expect(handle.usage()).toBeNull();

      const failingHandle = TestBed.runInInjectionContext(() =>
        injectEmbedding({ provider: failingProvider }),
      );
      await expect(failingHandle.embed('boom')).rejects.toThrow('network down');
      expect(failingHandle.error()).toBeInstanceOf(Error);
      expect(failingHandle.isLoading()).toBe(false);

      await expect(failingHandle.embedBatch(['a'])).rejects.toThrow('network down');
      expect(failingHandle.error()).toBeInstanceOf(Error);

      // External AbortSignal forwarding
      const extController = new AbortController();
      const delayedHandle = TestBed.runInInjectionContext(() =>
        injectEmbedding({ provider: createMockEmbeddingProvider({ delayMs: 100 }) }),
      );
      const pendingExt = delayedHandle.embed('wait', { signal: extController.signal });
      extController.abort(new Error('external abort'));
      await expect(pendingExt).rejects.toThrow('external abort');

      const preAborted = new AbortController();
      preAborted.abort('already aborted');
      await expect(
        delayedHandle.embedBatch(['x'], { signal: preAborted.signal }),
      ).rejects.toMatchObject({
        name: 'AbortError',
      });
    });

    it('throws a clear error when no AiEmbeddingProvider is configured', async () => {
      TestBed.configureTestingModule({});
      const handle = TestBed.runInInjectionContext(() => injectEmbedding());
      await expect(handle.embed('hello')).rejects.toThrow(/no AiEmbeddingProvider configured/i);
    });
  });

  describe('injectRagRetriever', () => {
    it('indexes text, retrieves ranked results, aborts stale reactive queries, and cleans up on destroy', async () => {
      const store = createInMemoryVectorStore<{ section: string }>();
      let abortedQueries = 0;

      const provider = createMockEmbeddingProvider({
        dimensions: 32,
        delayMs: 25,
      });
      const origEmbed = provider.embed.bind(provider);
      provider.embed = (input, opts) => {
        opts?.signal?.addEventListener('abort', () => {
          abortedQueries += 1;
        });
        return origEmbed(input, opts);
      };

      const searchQuery = signal('');

      @Component({
        selector: 'test-rag-host',
        template: '',
      })
      class RagHostComponent {
        readonly retriever = injectRagRetriever({
          store,
          query: searchQuery,
          topK: 2,
        });
      }

      TestBed.configureTestingModule({
        imports: [RagHostComponent],
        providers: [provideAi(withEmbeddingProvider(provider))],
      });

      const fixture = TestBed.createComponent(RagHostComponent);
      const retriever = fixture.componentInstance.retriever;

      await retriever.indexText(
        'signals-doc',
        'Angular signals enable fine-grained reactive UI updates without Zone.js overhead.',
        { metadata: { section: 'reactivity' } },
      );
      await retriever.indexText(
        'router-doc',
        'Angular Router handles lazy-loaded routes, route guards, and resolvers.',
        { metadata: { section: 'routing' } },
      );

      // Rapid reactive query changes abort the first in-flight request
      searchQuery.set('router guards');
      fixture.detectChanges();
      searchQuery.set('signals reactivity');
      fixture.detectChanges();

      await new Promise((resolve) => setTimeout(resolve, 60));

      expect(abortedQueries).toBeGreaterThanOrEqual(1);
      expect(retriever.isLoading()).toBe(false);
      expect(retriever.error()).toBeNull();
      expect(retriever.queryText()).toBe('signals reactivity');
      expect(retriever.results().length).toBeGreaterThan(0);
      expect(retriever.results()[0].document.id).toBe('signals-doc');
      expect(retriever.context()).toContain('Angular signals');
      expect(retriever.buildGroundedPrompt('Explain signals')).toContain('Angular signals');

      // Destroy while a request is in flight
      searchQuery.set('lazy routes');
      fixture.detectChanges();
      fixture.destroy();
      expect(abortedQueries).toBeGreaterThanOrEqual(2);
    });

    it('runs safely under SSR PLATFORM_ID without browser globals', async () => {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      const provider = createMockEmbeddingProvider({ dimensions: 16 });
      const store = createInMemoryVectorStore({
        persistence: { dbName: 'ssr-rag', platformId: 'server' },
      });

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withEmbeddingProvider(provider)),
        ],
      });

      const retriever = TestBed.runInInjectionContext(() => injectRagRetriever({ store, topK: 1 }));
      expect(formatRagContext([])).toBe('');
      expect(retriever.buildGroundedPrompt('plain prompt')).toBe('plain prompt');
      expect(await retriever.retrieve('   ')).toEqual([]);
      expect(await retriever.indexText('empty', '   ')).toEqual([]);

      await retriever.indexText('ssr-doc', 'Server side rendering in Angular works seamlessly.', {
        chunking: false,
      });
      const matches = await retriever.retrieve('Server side rendering');

      expect(matches).toHaveLength(1);
      expect(matches[0].document.id).toBe('ssr-doc');
      expect(retriever.isLoading()).toBe(false);

      retriever.clear();
      expect(retriever.results()).toEqual([]);
      expect(retriever.queryText()).toBe('');

      const failingRetriever = TestBed.runInInjectionContext(() =>
        injectRagRetriever({
          store,
          provider: createMockEmbeddingProvider({ failWith: new Error('embed error') }),
        }),
      );
      await expect(failingRetriever.retrieve('fail query')).rejects.toThrow('embed error');
      expect(failingRetriever.error()).toBeInstanceOf(Error);
      expect(failingRetriever.isLoading()).toBe(false);
    });

    it('throws when no AiEmbeddingProvider is configured for injectRagRetriever', async () => {
      const store = createInMemoryVectorStore();
      TestBed.configureTestingModule({});
      const retriever = TestBed.runInInjectionContext(() => injectRagRetriever({ store }));
      await expect(retriever.retrieve('hello')).rejects.toThrow(
        /no AiEmbeddingProvider configured/i,
      );
      await expect(retriever.retrieve('   ')).rejects.toThrow(/no AiEmbeddingProvider configured/i);
    });

    it('aborts prior request and resets state on empty/whitespace query without setting isLoading', async () => {
      const store = createInMemoryVectorStore();
      let aborted = false;

      const slowProvider = createMockEmbeddingProvider({
        embedFn: (_input, opts) =>
          new Promise<number[]>((_resolve, reject) => {
            opts?.signal?.addEventListener('abort', () => {
              aborted = true;
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      });

      TestBed.configureTestingModule({
        providers: [provideAi(withEmbeddingProvider(slowProvider))],
      });

      const retriever = TestBed.runInInjectionContext(() => injectRagRetriever({ store }));
      const inFlight = retriever.retrieve('angular signals');
      expect(retriever.isLoading()).toBe(true);

      const emptyResult = await retriever.retrieve('   ');
      expect(emptyResult).toEqual([]);
      expect(aborted).toBe(true);
      expect(retriever.queryText()).toBe('   ');
      expect(retriever.results()).toEqual([]);
      expect(retriever.error()).toBeNull();
      expect(retriever.isLoading()).toBe(false);

      await expect(inFlight).rejects.toMatchObject({ name: 'AbortError' });
      expect(retriever.error()).toBeNull();
      expect(retriever.isLoading()).toBe(false);
    });
  });

  describe('createRagRetrievalTool', () => {
    it('integrates with injectAiAgent() so an agent can invoke semantic retrieval as a tool', async () => {
      const embeddingProvider = createMockEmbeddingProvider({ dimensions: 32 });
      const store = createInMemoryVectorStore<{ source: string }>();

      const batch = await embeddingProvider.embedBatch([
        'Refunds are processed within 5 business days of approval.',
        'Shipping takes 2 to 3 business days for domestic orders.',
      ]);
      await store.upsert([
        {
          id: 'policy-refund',
          content: 'Refunds are processed within 5 business days of approval.',
          vector: batch.vectors[0],
          metadata: { source: 'policies.md' },
        },
        {
          id: 'policy-shipping',
          content: 'Shipping takes 2 to 3 business days for domestic orders.',
          vector: batch.vectors[1],
          metadata: { source: 'policies.md' },
        },
      ]);

      const ragTool = createRagRetrievalTool({
        store,
        provider: embeddingProvider,
        name: 'search_policies',
        defaultTopK: 1,
      });

      let turn = 0;
      const mockLlm = createMockAiProvider({
        session: createMockAiSession({
          promptToolTurn: async (input) => {
            turn += 1;
            if (turn === 1) {
              return {
                text: '',
                toolCalls: [
                  {
                    id: 'call-1',
                    name: 'search_policies',
                    args: { query: 'How long do refunds take?' },
                  },
                ],
                finishReason: 'tool-calls',
              };
            }
            const toolMsg = input.messages.find((m) => m.role === 'tool');
            return {
              text: `Grounded answer from tool: ${toolMsg?.content ?? ''}`,
              toolCalls: [],
              finishReason: 'stop',
            };
          },
        }),
      });

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => mockLlm))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [ragTool],
        }),
      );

      await agent.run('How long do refunds take?');
      const assistantMessages = agent.messages().filter((m) => m.role === 'assistant');
      const finalAnswer = assistantMessages[assistantMessages.length - 1]?.content ?? '';
      expect(finalAnswer).toContain('Refunds are processed within 5 business days');
      expect(
        agent.steps().some((step) => step.toolCalls.some((c) => c.name === 'search_policies')),
      ).toBe(true);
    });
  });

  describe('AI interceptors, middleware & telemetry for RAG embeddings', () => {
    it('invokes DI-registered AI_INTERCEPTORS, withMiddleware(), and standalone AI_MIDDLEWARE in order for embed() and embedBatch()', async () => {
      const order: string[] = [];
      const seenRequests: AiInterceptorRequest[] = [];
      const starts: AiTelemetryStartEvent[] = [];
      const finishes: AiTelemetryFinishEvent[] = [];
      const errors: AiTelemetryErrorEvent[] = [];

      const firstInterceptor: AiInterceptorFn = async (req, next) => {
        order.push(`i1:before:${req.operation}`);
        seenRequests.push(req);
        const result = await next(req);
        order.push(`i1:after:${req.operation}:${req.session.inputTokens ?? 'none'}`);
        return result;
      };

      const chatOnlyInterceptor: AiInterceptorFn = (req, next) => {
        if (req.operation === 'prompt') {
          return Promise.resolve('blocked-chat');
        }
        order.push(`chat-only:passthrough:${req.operation}`);
        return next(req);
      };

      const telemetryMiddleware = createAiTelemetryMiddleware({
        onStart: (event) => {
          order.push(`telemetry:start:${event.operation}`);
          starts.push(event);
        },
        onFinish: (event) => {
          order.push(`telemetry:finish:${event.operation}`);
          finishes.push(event);
        },
        onError: (event) => {
          errors.push(event);
        },
      });

      const standaloneMiddleware: AiProviderMiddleware = {
        name: 'standalone-mw',
        transformParams: ({ params }) => {
          order.push(`standalone:transform:${params.operation}`);
          if (params.operation === 'embed' && typeof params.input === 'string') {
            return { ...params, input: params.input.trim() };
          }
          return params;
        },
        wrapGenerate: async ({ doGenerate, params }) => {
          order.push(`standalone:before:${params.operation}`);
          const res = await doGenerate();
          order.push(`standalone:after:${params.operation}`);
          return res;
        },
      };

      const rawProvider = createMockEmbeddingProvider({
        dimensions: 4,
        model: 'text-embedding-3-small',
      });
      const embedSpy = vi.spyOn(rawProvider, 'embed');
      const embedBatchSpy = vi.spyOn(rawProvider, 'embedBatch');

      TestBed.configureTestingModule({
        providers: [
          provideAi(
            withAiInterceptors(firstInterceptor, chatOnlyInterceptor),
            withMiddleware(telemetryMiddleware),
            withEmbeddingProvider('openai-embed', () => rawProvider),
          ),
          { provide: AI_MIDDLEWARE, multi: true, useValue: standaloneMiddleware },
        ],
      });

      const handle = TestBed.runInInjectionContext(() => injectEmbedding());
      const single = await handle.embed('  hello world  ');
      expect(single.dimensions).toBe(4);
      expect(embedSpy).toHaveBeenCalledWith(
        'hello world',
        expect.objectContaining({ model: 'text-embedding-3-small' }),
      );

      expect(order).toEqual([
        'i1:before:embed',
        'chat-only:passthrough:embed',
        'telemetry:start:embed',
        'standalone:transform:embed',
        'standalone:before:embed',
        'standalone:after:embed',
        'telemetry:finish:embed',
        'i1:after:embed:2',
      ]);

      expect(seenRequests[0].providerId).toBe('openai-embed');
      expect(seenRequests[0].model).toBe('text-embedding-3-small');
      expect(starts[0].attributes['gen_ai.operation.name']).toBe('embed');
      expect(starts[0].attributes['gen_ai.provider.name']).toBe('openai-embed');
      expect(finishes[0].inputTokens).toBe(2);
      expect(finishes[0].totalTokens).toBe(2);
      expect(errors).toHaveLength(0);

      order.length = 0;
      const store = createInMemoryVectorStore();
      const retriever = TestBed.runInInjectionContext(() => injectRagRetriever({ store }));
      await retriever.indexText('doc-1', 'Angular signals and RAG', { chunking: false });
      expect(embedBatchSpy).toHaveBeenCalledTimes(1);
      expect(order).toEqual([
        'i1:before:embedBatch',
        'chat-only:passthrough:embedBatch',
        'telemetry:start:embedBatch',
        'standalone:transform:embedBatch',
        'standalone:before:embedBatch',
        'standalone:after:embedBatch',
        'telemetry:finish:embedBatch',
        'i1:after:embedBatch:4',
      ]);

      const matches = await retriever.retrieve('Angular signals');
      expect(matches).toHaveLength(1);
      expect(finishes).toHaveLength(3);
      expect(finishes[1].operation).toBe('embedBatch');
      expect(finishes[2].operation).toBe('embed');
    });

    it('supports interceptor short-circuiting and applies DI interceptors to explicit provider overrides without double-wrapping', async () => {
      const calls: string[] = [];
      const cachedResult: AiEmbeddingResult = {
        vector: new Float32Array([1, 0, 0, 0]),
        dimensions: 4,
        model: 'cached-model',
        usage: { inputTokens: 0, totalTokens: 0 },
      };

      const cacheInterceptor: AiInterceptorFn = (req, next) => {
        calls.push(`${req.operation}:${String(req.input)}`);
        if (req.operation === 'embed' && req.input === 'cached-query') {
          return Promise.resolve(cachedResult);
        }
        return next(req);
      };

      const explicitProvider = createMockEmbeddingProvider({ dimensions: 4 });
      const embedSpy = vi.spyOn(explicitProvider, 'embed');

      TestBed.configureTestingModule({
        providers: [provideAi(withAiInterceptors(cacheInterceptor))],
      });

      const handle = TestBed.runInInjectionContext(() =>
        injectEmbedding({ provider: explicitProvider }),
      );

      const hit = await handle.embed('cached-query');
      expect(hit).toBe(cachedResult);
      expect(embedSpy).not.toHaveBeenCalled();

      const miss = await handle.embed('fresh-query');
      expect(miss.dimensions).toBe(4);
      expect(embedSpy).toHaveBeenCalledTimes(1);
      expect(calls).toEqual(['embed:cached-query', 'embed:fresh-query']);
    });
  });

  describe('Multi-provider embedding failover & abort cancellation', () => {
    it('fails over automatically from primary to backup provider on non-abort errors for embed() and embedBatch()', async () => {
      const telemetryEvents: string[] = [];
      const primaryProvider = createMockEmbeddingProvider({
        failWith: new Error('primary 503 unavailable'),
        model: 'primary-embed',
      });
      const backupProvider = createMockEmbeddingProvider({
        dimensions: 6,
        model: 'backup-embed',
      });

      const primaryEmbedSpy = vi.spyOn(primaryProvider, 'embed');
      const primaryBatchSpy = vi.spyOn(primaryProvider, 'embedBatch');
      const backupEmbedSpy = vi.spyOn(backupProvider, 'embed');
      const backupBatchSpy = vi.spyOn(backupProvider, 'embedBatch');

      const telemetry = createAiTelemetryMiddleware({
        onStart: (e) => telemetryEvents.push(`start:${e.providerId}:${e.operation}`),
        onFinish: (e) => telemetryEvents.push(`finish:${e.providerId}:${e.operation}`),
        onError: (e) => telemetryEvents.push(`error:${e.providerId}:${e.operation}`),
      });

      TestBed.configureTestingModule({
        providers: [
          provideAi(
            withMiddleware(telemetry),
            withEmbeddingProvider('primary', () => primaryProvider),
            withEmbeddingProvider('backup', () => backupProvider),
          ),
        ],
      });

      expect(TestBed.inject(AI_EMBEDDING_PROVIDERS)).toHaveLength(2);

      const handle = TestBed.runInInjectionContext(() => injectEmbedding());
      const res = await handle.embed('resilient query');
      expect(res.dimensions).toBe(6);
      expect(res.model).toBe('backup-embed');
      expect(primaryEmbedSpy).toHaveBeenCalledTimes(1);
      expect(backupEmbedSpy).toHaveBeenCalledTimes(1);

      const batch = await handle.embedBatch(['doc a', 'doc b']);
      expect(batch.results).toHaveLength(2);
      expect(primaryBatchSpy).toHaveBeenCalledTimes(1);
      expect(backupBatchSpy).toHaveBeenCalledTimes(1);

      expect(telemetryEvents).toEqual([
        'start:primary:embed',
        'error:primary:embed',
        'start:backup:embed',
        'finish:backup:embed',
        'start:primary:embedBatch',
        'error:primary:embedBatch',
        'start:backup:embedBatch',
        'finish:backup:embedBatch',
      ]);
    });

    it('supports withEmbeddingProviders() ordered failover and cancels failover immediately on abort', async () => {
      const abortController = new AbortController();
      const primaryProvider = createMockEmbeddingProvider({
        embedFn: (_input, opts) =>
          new Promise<number[]>((_resolve, reject) => {
            opts?.signal?.addEventListener('abort', () => {
              const err = new Error('User cancelled');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      });
      const backupProvider = createMockEmbeddingProvider({ dimensions: 4 });
      const backupSpy = vi.spyOn(backupProvider, 'embed');

      TestBed.configureTestingModule({
        providers: [
          provideAi(
            withEmbeddingProviders(
              { id: 'primary', provider: () => primaryProvider },
              { id: 'backup', provider: () => backupProvider },
            ),
          ),
        ],
      });

      const handle = TestBed.runInInjectionContext(() => injectEmbedding());
      const pending = handle.embed('cancel me', { signal: abortController.signal });
      abortController.abort();

      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      expect(backupSpy).not.toHaveBeenCalled();
      expect(handle.error()).toBeNull();

      // Pre-aborted signal must not invoke any provider
      const preAborted = new AbortController();
      preAborted.abort();
      await expect(handle.embed('never run', { signal: preAborted.signal })).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(backupSpy).not.toHaveBeenCalled();
    });

    it('rethrows the last error when all configured embedding providers fail', async () => {
      const p1 = createMockEmbeddingProvider({ failWith: new Error('first failed') });
      const p2 = createMockEmbeddingProvider({ failWith: new Error('second failed') });

      TestBed.configureTestingModule({
        providers: [provideAi(withEmbeddingProviders(p1, p2))],
      });

      const handle = TestBed.runInInjectionContext(() => injectEmbedding());
      await expect(handle.embed('all fail')).rejects.toThrow('second failed');
      expect(handle.error()).toBeInstanceOf(Error);
    });
  });

  describe('injectRagRetriever SSR gating, PendingTasks & TransferState hydration', () => {
    it('does not trigger reactive embedding calls on SSR when AI_SSR_SUPPORT is false (default)', async () => {
      const store = createInMemoryVectorStore();
      const provider = createMockEmbeddingProvider({ dimensions: 8 });
      const embedSpy = vi.spyOn(provider, 'embed');

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withEmbeddingProvider(provider)),
        ],
      });

      const query = signal('Angular signals');
      const retriever = TestBed.runInInjectionContext(() =>
        injectRagRetriever({ store, query, topK: 2 }),
      );

      TestBed.tick();
      await Promise.resolve();

      expect(embedSpy).not.toHaveBeenCalled();
      expect(retriever.results()).toEqual([]);
      expect(retriever.isLoading()).toBe(false);
    });

    it('executes reactive retrieval inside PendingTasks.run() on SSR, serializes plain JSON to TransferState, and hydrates on browser with zero duplicate embed() calls', async () => {
      const serverProvider = createMockEmbeddingProvider({ dimensions: 8 });
      const serverStore = createInMemoryVectorStore<{ readonly topic: string }>();
      const batch = await serverProvider.embedBatch([
        'Angular signals provide fine-grained reactivity.',
        'TransferState avoids duplicate network calls during hydration.',
      ]);
      await serverStore.upsert([
        {
          id: 'doc-signals',
          content: 'Angular signals provide fine-grained reactivity.',
          vector: batch.vectors[0],
          metadata: { topic: 'signals' },
        },
        {
          id: 'doc-ssr',
          content: 'TransferState avoids duplicate network calls during hydration.',
          vector: batch.vectors[1],
          metadata: { topic: 'ssr' },
        },
      ]);

      const serverEmbedSpy = vi.spyOn(serverProvider, 'embed');
      const pendingTaskPromises: Promise<unknown>[] = [];

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withEmbeddingProvider(serverProvider), withSsrSupport()),
        ],
      });

      const pendingTasks = TestBed.inject(PendingTasks);
      const runSpy = vi.spyOn(pendingTasks, 'run').mockImplementation((fn) => {
        pendingTaskPromises.push(fn());
      });
      const serverTransferState = TestBed.inject(TransferState);

      const serverQuery = signal('TransferState hydration');
      const serverRetriever = TestBed.runInInjectionContext(() =>
        injectRagRetriever({
          store: serverStore,
          query: serverQuery,
          topK: 1,
          transferKey: 'rag-docs-search',
        }),
      );

      TestBed.tick();
      expect(runSpy).toHaveBeenCalledTimes(1);
      await Promise.all(pendingTaskPromises);

      expect(serverEmbedSpy).toHaveBeenCalledTimes(1);
      expect(serverRetriever.results()).toHaveLength(1);
      expect(serverRetriever.queryText()).toBe('TransferState hydration');
      expect(serverRetriever.context()).toContain('TransferState');

      const transferKey = makeStateKey<{
        readonly query: string;
        readonly results: readonly {
          readonly document: {
            readonly id: string;
            readonly content: string;
            readonly vector: number[];
            readonly metadata?: { readonly topic: string };
          };
          readonly score: number;
        }[];
      }>('rag-docs-search');
      expect(serverTransferState.hasKey(transferKey)).toBe(true);
      const payload = serverTransferState.get(transferKey, null);
      expect(payload).not.toBeNull();
      expect(payload?.query).toBe('TransferState hydration');
      // Float32Array must be serialized as a plain JSON number[] array
      expect(Array.isArray(payload?.results[0]?.document.vector)).toBe(true);
      expect(() => JSON.stringify(payload)).not.toThrow();

      // Simulate browser hydration using the serialized TransferState payload
      const serializedJson = JSON.parse(serverTransferState.toJson()) as Record<string, unknown>;
      TestBed.resetTestingModule();

      const browserProvider = createMockEmbeddingProvider({ dimensions: 8 });
      const browserEmbedSpy = vi.spyOn(browserProvider, 'embed');
      const browserStore = createInMemoryVectorStore<{ readonly topic: string }>();
      await browserStore.upsert([
        {
          id: 'doc-signals',
          content: 'Angular signals provide fine-grained reactivity.',
          vector: batch.vectors[0],
          metadata: { topic: 'signals' },
        },
      ]);

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          provideAi(withEmbeddingProvider(browserProvider)),
        ],
      });

      const browserTransferState = TestBed.inject(TransferState);
      for (const [k, v] of Object.entries(serializedJson)) {
        browserTransferState.set(makeStateKey<unknown>(k), v);
      }

      const browserQuery = signal('TransferState hydration');
      const browserRetriever = TestBed.runInInjectionContext(() =>
        injectRagRetriever({
          store: browserStore,
          query: browserQuery,
          topK: 1,
          transferKey: 'rag-docs-search',
        }),
      );

      // Hydrated synchronously before any effect runs — zero loading flash and zero embed() calls
      expect(browserRetriever.queryText()).toBe('TransferState hydration');
      expect(browserRetriever.results()).toHaveLength(1);
      expect(browserRetriever.context()).toContain('TransferState');
      expect(browserRetriever.isLoading()).toBe(false);
      expect(browserTransferState.hasKey(transferKey)).toBe(false);

      TestBed.tick();
      await Promise.resolve();
      expect(browserEmbedSpy).not.toHaveBeenCalled();

      // Subsequent query change triggers a fresh client retrieval
      browserQuery.set('Angular signals');
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(browserEmbedSpy).toHaveBeenCalledTimes(1);
      expect(browserRetriever.queryText()).toBe('Angular signals');
      expect(browserRetriever.results()[0]?.document.id).toBe('doc-signals');
    });

    it('derives deterministic TransferState key when transferKey is omitted and supports per-handle ssr overrides', async () => {
      const provider = createMockEmbeddingProvider({ dimensions: 8 });
      const embedSpy = vi.spyOn(provider, 'embed');
      const store = createInMemoryVectorStore();
      const vec = (await provider.embed('hello world')).vector;
      await store.upsert([{ id: 'd1', content: 'hello world', vector: vec }]);
      embedSpy.mockClear();

      // Per-handle ssr: false opts out even when withSsrSupport() is enabled
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withEmbeddingProvider(provider), withSsrSupport()),
        ],
      });

      TestBed.runInInjectionContext(() =>
        injectRagRetriever({ store, query: signal('hello world'), ssr: false }),
      );
      TestBed.tick();
      await Promise.resolve();
      expect(embedSpy).not.toHaveBeenCalled();

      // Per-handle ssr: true enables SSR even without global withSsrSupport()
      TestBed.resetTestingModule();
      const pendingTaskPromises: Promise<unknown>[] = [];
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withEmbeddingProvider(provider)),
        ],
      });

      vi.spyOn(TestBed.inject(PendingTasks), 'run').mockImplementation((fn) => {
        pendingTaskPromises.push(fn());
      });
      const transferState = TestBed.inject(TransferState);

      TestBed.runInInjectionContext(() =>
        injectRagRetriever({ store, query: signal('hello world'), topK: 1, ssr: true }),
      );
      TestBed.tick();
      await Promise.all(pendingTaskPromises);

      const serialized = JSON.parse(transferState.toJson()) as Record<string, unknown>;
      const keys = Object.keys(serialized);
      expect(keys).toHaveLength(1);
      expect(keys[0]).toMatch(/^@angular-helpers\/ai:rag:[0-9a-f]{8}$/);
    });

    it('enforces SSR PendingTasks timeout guard, aborts hung embeddings, and leaves TransferState empty', async () => {
      vi.useFakeTimers();
      try {
        let capturedSignal: AbortSignal | undefined;
        const hungProvider = createMockEmbeddingProvider({
          embedFn: (_input, opts) => {
            capturedSignal = opts?.signal;
            return new Promise<number[]>(() => {
              // Intentionally never resolves to simulate a hung embedding backend
            });
          },
        });
        const store = createInMemoryVectorStore();
        const pendingTaskPromises: Promise<unknown>[] = [];

        TestBed.configureTestingModule({
          providers: [
            { provide: PLATFORM_ID, useValue: 'server' },
            provideAi(withEmbeddingProvider(hungProvider), withSsrSupport({ timeoutMs: 200 })),
          ],
        });

        vi.spyOn(TestBed.inject(PendingTasks), 'run').mockImplementation((fn) => {
          pendingTaskPromises.push(fn());
        });
        const transferState = TestBed.inject(TransferState);

        const retriever = TestBed.runInInjectionContext(() =>
          injectRagRetriever({
            store,
            query: signal('slow query'),
            transferKey: 'timed-out-rag',
          }),
        );

        TestBed.tick();
        await vi.advanceTimersByTimeAsync(200);
        await Promise.all(pendingTaskPromises);

        expect(capturedSignal?.aborted).toBe(true);
        expect(retriever.isLoading()).toBe(false);
        expect(retriever.results()).toEqual([]);
        expect(transferState.hasKey(makeStateKey('timed-out-rag'))).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('skips TransferState serialization when document metadata is not plain JSON-serializable', async () => {
      const provider = createMockEmbeddingProvider({ dimensions: 4 });
      const store = createInMemoryVectorStore<Record<string, unknown>>();
      const circular: Record<string, unknown> = { label: 'loop' };
      circular['self'] = circular;

      const vec = (await provider.embed('circular doc')).vector;
      await store.upsert([{ id: 'c1', content: 'circular doc', vector: vec, metadata: circular }]);

      const pendingTaskPromises: Promise<unknown>[] = [];
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withEmbeddingProvider(provider), withSsrSupport()),
        ],
      });

      vi.spyOn(TestBed.inject(PendingTasks), 'run').mockImplementation((fn) => {
        pendingTaskPromises.push(fn());
      });
      const transferState = TestBed.inject(TransferState);

      const retriever = TestBed.runInInjectionContext(() =>
        injectRagRetriever({
          store,
          query: signal('circular doc'),
          transferKey: 'circular-rag',
        }),
      );

      TestBed.tick();
      await Promise.all(pendingTaskPromises);

      expect(retriever.results()).toHaveLength(1);
      expect(transferState.hasKey(makeStateKey('circular-rag'))).toBe(false);
    });
  });

  describe('Source-scoped prefix cleanup & indexText re-indexing', () => {
    it('deletes matching prefixes from memory and IndexedDB without touching sibling IDs', async () => {
      const { factory, stores } = createFakeIndexedDbFactory();
      Object.defineProperty(globalThis, 'indexedDB', {
        value: factory,
        configurable: true,
        writable: true,
      });

      const store = createInMemoryVectorStore({
        persistence: { dbName: 'rag-prefix-db', storeName: 'vecs', platformId: 'browser' },
      });

      await store.upsert([
        { id: 'doc', content: 'Root doc', vector: [1, 0] },
        { id: 'doc#0', content: 'Chunk 0', vector: [1, 0] },
        { id: 'doc#1', content: 'Chunk 1', vector: [1, 0] },
        { id: 'doc-other', content: 'Other doc', vector: [0, 1] },
        { id: 'doc-other#0', content: 'Other chunk 0', vector: [0, 1] },
      ]);

      await store.deleteByPrefix('doc#');

      expect(await store.get('doc')).toBeDefined();
      expect(await store.get('doc#0')).toBeUndefined();
      expect(await store.get('doc#1')).toBeUndefined();
      expect(await store.get('doc-other')).toBeDefined();
      expect(await store.get('doc-other#0')).toBeDefined();
      expect(await store.count()).toBe(3);

      const rawStore = stores.get('rag-prefix-db:vecs')!;
      expect(Array.from(rawStore.keys()).sort()).toEqual(['doc', 'doc-other', 'doc-other#0']);

      // Verify hydration into a fresh store reflects the IndexedDB deletions
      const store2 = createInMemoryVectorStore({
        persistence: { dbName: 'rag-prefix-db', storeName: 'vecs', platformId: 'browser' },
      });
      await store2.hydrate();
      expect(await store2.count()).toBe(3);
      expect(await store2.get('doc#0')).toBeUndefined();
    });

    it('removes all prior chunk IDs in memory and IndexedDB when re-indexing with shorter, single-chunk, or empty text', async () => {
      const { factory, stores } = createFakeIndexedDbFactory();
      Object.defineProperty(globalThis, 'indexedDB', {
        value: factory,
        configurable: true,
        writable: true,
      });

      const provider = createMockEmbeddingProvider({ dimensions: 8 });
      const store = createInMemoryVectorStore<{ readonly source: string }>({
        persistence: { dbName: 'rag-reindex-db', storeName: 'vecs', platformId: 'browser' },
      });

      TestBed.configureTestingModule({
        providers: [provideAi(withEmbeddingProvider(provider))],
      });

      const retriever = TestBed.runInInjectionContext(() => injectRagRetriever({ store }));

      // Index an unrelated sibling document to ensure isolation
      await retriever.indexText('guide-v2', 'Sibling document that must remain untouched.', {
        chunking: false,
      });

      // 1. Index a 4-chunk document
      const fourChunks = await retriever.indexText(
        'guide',
        'Section one content.\n\nSection two content.\n\nSection three content.\n\nSection four content.',
        { chunking: { chunkSize: 30, overlap: 0, separator: '\n\n' } },
      );
      expect(fourChunks.map((d) => d.id)).toEqual(['guide#0', 'guide#1', 'guide#2', 'guide#3']);
      expect(await store.count()).toBe(5);

      // 2. Re-index with shorter 2-chunk text -> guide#2 and guide#3 must disappear
      const twoChunks = await retriever.indexText(
        'guide',
        'Updated section one.\n\nUpdated section two.',
        { chunking: { chunkSize: 30, overlap: 0, separator: '\n\n' } },
      );
      expect(twoChunks.map((d) => d.id)).toEqual(['guide#0', 'guide#1']);
      expect(await store.get('guide#2')).toBeUndefined();
      expect(await store.get('guide#3')).toBeUndefined();
      expect(await store.count()).toBe(3);

      // 3. Re-index with single-chunk text -> guide#0 and guide#1 must disappear, replaced by guide
      const singleChunk = await retriever.indexText('guide', 'Short single chunk.', {
        chunking: { chunkSize: 100, overlap: 0 },
      });
      expect(singleChunk.map((d) => d.id)).toEqual(['guide']);
      expect(await store.get('guide')).toBeDefined();
      expect(await store.get('guide#0')).toBeUndefined();
      expect(await store.get('guide#1')).toBeUndefined();
      expect(await store.count()).toBe(2);

      // 4. Re-index back to multi-chunk -> single 'guide' ID must disappear
      const expanded = await retriever.indexText('guide', 'Part A.\n\nPart B.', {
        chunking: { chunkSize: 20, overlap: 0, separator: '\n\n' },
      });
      expect(expanded.map((d) => d.id)).toEqual(['guide#0', 'guide#1']);
      expect(await store.get('guide')).toBeUndefined();
      expect(await store.count()).toBe(3);

      // 5. Re-index with empty/whitespace text -> all guide* chunks removed, sibling preserved
      const empty = await retriever.indexText('guide', '   \n\t  ');
      expect(empty).toEqual([]);
      expect(await store.get('guide')).toBeUndefined();
      expect(await store.get('guide#0')).toBeUndefined();
      expect(await store.get('guide#1')).toBeUndefined();
      expect(await store.get('guide-v2')).toBeDefined();
      expect(await store.count()).toBe(1);

      const rawStore = stores.get('rag-reindex-db:vecs')!;
      expect(Array.from(rawStore.keys())).toEqual(['guide-v2']);
    });

    it('remains compatible with custom AiVectorStore adapters that do not implement deleteByPrefix', async () => {
      const backing = new Map<string, { id: string; content: string; vector: number[] }>();
      const deleteSpy = vi.fn(async (ids: string | readonly string[]) => {
        const list = Array.isArray(ids) ? ids : [ids];
        for (const id of list) {
          backing.delete(id);
        }
      });

      const customStore: AiVectorStore = {
        upsert: async (docs) => {
          const list = Array.isArray(docs) ? docs : [docs];
          for (const d of list) {
            backing.set(d.id, { id: d.id, content: d.content, vector: Array.from(d.vector) });
          }
        },
        query: async () => [],
        delete: deleteSpy,
        clear: async () => backing.clear(),
        get: async (id) => backing.get(id),
        count: async () => backing.size,
      };

      TestBed.configureTestingModule({
        providers: [
          provideAi(withEmbeddingProvider(createMockEmbeddingProvider({ dimensions: 4 }))),
        ],
      });

      const retriever = TestBed.runInInjectionContext(() =>
        injectRagRetriever({ store: customStore }),
      );

      await retriever.indexText('custom-1', 'Initial content', { chunking: false });
      expect(await customStore.count()).toBe(1);

      await retriever.indexText('custom-1', '   ', { chunking: false });
      expect(deleteSpy).toHaveBeenCalledWith('custom-1');
      expect(await customStore.count()).toBe(0);
    });
  });

  describe('Hybrid BM25 + vector search (RRF) and custom rerank hooks', () => {
    it('ranks exact lexical identifier matches higher than cosine-only search when hybrid mode is enabled', async () => {
      const store = createInMemoryVectorStore<{ readonly category: string }>();

      // doc-semantic has slightly higher cosine similarity (1.0 vs 0.95),
      // while doc-exact contains the exact technical identifier NG0203 and injectRagRetriever.
      await store.upsert([
        {
          id: 'doc-semantic',
          content: 'General dependency injection overview for Angular components and services.',
          vector: [1, 0, 0],
          metadata: { category: 'guide' },
        },
        {
          id: 'doc-exact',
          content:
            'Troubleshooting NG0203: injectRagRetriever must be called inside an injection context.',
          vector: [0.95, 0.31225, 0],
          metadata: { category: 'errors' },
        },
        {
          id: 'doc-unrelated',
          content: 'Routing animations and lazy loading strategies.',
          vector: [0, 1, 0],
          metadata: { category: 'routing' },
        },
      ]);

      // Baseline cosine-only query ranks doc-semantic first
      const cosineOnly = await store.query([1, 0, 0], { topK: 3 });
      expect(cosineOnly[0].document.id).toBe('doc-semantic');

      // Hybrid BM25 + RRF ranks doc-exact first because of exact lexical matches
      const hybridResults = await store.query([1, 0, 0], {
        topK: 3,
        queryText: 'NG0203 injectRagRetriever',
        hybrid: true,
      });
      expect(hybridResults[0].document.id).toBe('doc-exact');
      expect(hybridResults[0].score).toBeGreaterThan(hybridResults[1].score);

      // Custom hybrid options with queryText inside hybrid object and metadata filter
      const filteredHybrid = await store.query([1, 0, 0], {
        topK: 2,
        filter: { category: 'errors' },
        hybrid: {
          queryText: 'NG0203',
          vectorWeight: 0.5,
          lexicalWeight: 2.0,
          rrfK: 30,
        },
      });
      expect(filteredHybrid.map((r) => r.document.id)).toEqual(['doc-exact']);

      // Hybrid enabled without queryText falls back cleanly to pure cosine similarity
      const fallbackCosine = await store.query([1, 0, 0], {
        topK: 2,
        hybrid: true,
      });
      expect(fallbackCosine[0].document.id).toBe('doc-semantic');
      expect(fallbackCosine[0].score).toBeCloseTo(1, 5);
    });

    it('invokes synchronous and asynchronous rerank hooks and honors topK and AbortSignal', async () => {
      const store = createInMemoryVectorStore<{ readonly priority: number }>();
      await store.upsert([
        { id: 'd1', content: 'First doc', vector: [1, 0], metadata: { priority: 1 } },
        { id: 'd2', content: 'Second doc', vector: [0.9, 0.4359], metadata: { priority: 10 } },
        { id: 'd3', content: 'Third doc', vector: [0.8, 0.6], metadata: { priority: 5 } },
      ]);

      const rerankSpy = vi.fn(
        async (
          candidates: readonly {
            readonly document: {
              readonly id: string;
              readonly metadata?: { readonly priority: number };
            };
            readonly score: number;
          }[],
        ) =>
          [...candidates]
            .sort(
              (a, b) => (b.document.metadata?.priority ?? 0) - (a.document.metadata?.priority ?? 0),
            )
            .map((entry) => ({
              ...entry,
              score: (entry.document.metadata?.priority ?? 0) / 10,
            })),
      );

      const reranked = await store.query([1, 0], {
        topK: 2,
        queryText: 'priority docs',
        hybrid: true,
        rerank: rerankSpy,
      });

      expect(rerankSpy).toHaveBeenCalledTimes(1);
      expect(rerankSpy.mock.calls[0][1]).toMatchObject({
        queryText: 'priority docs',
        topK: 2,
      });
      expect(reranked.map((r) => r.document.id)).toEqual(['d2', 'd3']);
      expect(reranked[0].score).toBe(1);

      // Abort during async rerank rejects with AbortError
      const controller = new AbortController();
      await expect(
        store.query([1, 0], {
          topK: 2,
          signal: controller.signal,
          rerank: async (candidates) => {
            controller.abort();
            return candidates;
          },
        }),
      ).rejects.toMatchObject({ name: 'AbortError' });
    });
  });

  describe('Structure-aware Markdown and code chunking', () => {
    it('preserves heading boundaries and fenced code blocks in markdown mode without splitting mid-fence', () => {
      const markdown = [
        '# Signals Overview',
        '',
        'Angular signals provide fine-grained reactivity.',
        '',
        '```ts',
        'const count = signal(0);',
        '// # this comment inside a fence is not a heading',
        'count.update((n) => n + 1);',
        '```',
        '',
        '## Computed Signals',
        '',
        'Computed signals derive memoized values lazily.',
      ].join('\n');

      // When sections fit within chunkSize, headings keep each section distinct and fences stay intact
      const sectionChunks = chunkText(markdown, {
        mode: 'markdown',
        chunkSize: 220,
        overlap: 0,
      });

      expect(sectionChunks).toHaveLength(2);
      expect(sectionChunks[0].content).toContain('# Signals Overview');
      expect(sectionChunks[0].content).toContain('```ts');
      expect(sectionChunks[0].content).toContain(
        '// # this comment inside a fence is not a heading',
      );
      expect(sectionChunks[0].content).toContain('```');
      expect(sectionChunks[1].content).toMatch(/^## Computed Signals/);
      expect(sectionChunks[1].content).toContain('Computed signals derive memoized values lazily.');

      // Smaller chunkSize splits between paragraph and code fence without breaking mid-fence
      const blockChunks = chunkMarkdown(markdown, { chunkSize: 120, overlap: 0 });
      expect(blockChunks.length).toBeGreaterThanOrEqual(3);
      const codeChunk = blockChunks.find((c) => c.content.includes('```ts'));
      expect(codeChunk).toBeDefined();
      expect(codeChunk!.content.startsWith('```ts')).toBe(true);
      expect(codeChunk!.content.endsWith('```')).toBe(true);

      // Verify exact character offsets align with the original text
      for (const chunk of blockChunks) {
        expect(markdown.slice(chunk.start, chunk.end)).toBe(chunk.content);
      }

      expect(chunkMarkdown('   ')).toEqual([]);
      expect(() => chunkMarkdown('abc', { chunkSize: 0 })).toThrow(RangeError);
    });

    it('preserves top-level declarations and decorators in code mode when blocks fit within chunkSize', () => {
      const code = [
        '/** Adds two numbers. */',
        'export function add(a: number, b: number): number {',
        '  return a + b;',
        '}',
        '',
        '@Injectable({ providedIn: "root" })',
        'export class MathService {',
        '  multiply(a: number, b: number): number {',
        '    return a * b;',
        '  }',
        '}',
        '',
        'export const VERSION = "1.0.0";',
      ].join('\n');

      const chunks = chunkText(code, { mode: 'code', chunkSize: 150, overlap: 0 });
      expect(chunks).toHaveLength(3);
      expect(chunks[0].content).toContain('/** Adds two numbers. */');
      expect(chunks[0].content).toContain('export function add');
      expect(chunks[1].content).toContain('@Injectable');
      expect(chunks[1].content).toContain('export class MathService');
      expect(chunks[1].content.endsWith('}')).toBe(true);
      expect(chunks[2].content).toBe('export const VERSION = "1.0.0";');

      for (const chunk of chunks) {
        expect(code.slice(chunk.start, chunk.end)).toBe(chunk.content);
      }

      // Direct helper matches mode: 'code'
      expect(chunkCode(code, { chunkSize: 150, overlap: 0 })).toEqual(chunks);
      expect(chunkCode('   ')).toEqual([]);
      expect(() => chunkCode('const x = 1;', { chunkSize: 10, overlap: 10 })).toThrow(RangeError);
    });
  });

  describe('Structured AiCitation mapping, retriever citations(), and retrieval tool citations', () => {
    it('maps AiVectorSearchResult entries to accessible AiCitation objects via toRagCitations()', () => {
      expect(toRagCitations([])).toEqual([]);

      const citations = toRagCitations(
        [
          {
            score: 0.94,
            document: {
              id: 'angular-signals#0',
              content:
                'Angular   signals\nprovide   fine-grained reactivity for templates and computed values across modern applications.',
              vector: [1, 0],
              metadata: {
                title: 'Angular Signals Guide',
                url: 'https://angular.dev/guide/signals',
                section: 'reactivity',
                start: 0,
                end: 112,
              },
            },
          },
          {
            score: 0.72,
            document: {
              id: 'plain-doc#2',
              content: 'Fallback title and metadata without explicit url.',
              vector: [0, 1],
            },
          },
        ],
        { maxSnippetLength: 60 },
      );

      expect(citations).toHaveLength(2);
      expect(citations[0]).toEqual({
        id: 'angular-signals#0',
        title: 'Angular Signals Guide',
        url: 'https://angular.dev/guide/signals',
        snippet: 'Angular signals provide fine-grained reactivity for…',
        startIndex: 0,
        endIndex: 112,
        metadata: {
          title: 'Angular Signals Guide',
          url: 'https://angular.dev/guide/signals',
          section: 'reactivity',
          start: 0,
          end: 112,
          score: 0.94,
          rank: 1,
        },
      });
      expect(citations[1]).toEqual({
        id: 'plain-doc#2',
        title: 'plain-doc',
        snippet: 'Fallback title and metadata without explicit url.',
        metadata: {
          score: 0.72,
          rank: 2,
        },
      });
    });

    it('exposes reactive citations() on injectRagRetriever() and structured citations on createRagRetrievalTool()', async () => {
      const provider = createMockEmbeddingProvider({ dimensions: 16 });
      const store = createInMemoryVectorStore<{
        readonly title: string;
        readonly url: string;
        readonly topic: string;
      }>();

      TestBed.configureTestingModule({
        providers: [provideAi(withEmbeddingProvider(provider))],
      });

      const retriever = TestBed.runInInjectionContext(() =>
        injectRagRetriever({ store, topK: 2, hybrid: true }),
      );

      expect(retriever.citations()).toEqual([]);

      await retriever.indexText(
        'signals-guide',
        'Angular signals enable fine-grained reactive updates using signal() and computed().',
        {
          chunking: false,
          metadata: {
            title: 'Signals Guide',
            url: 'https://angular.dev/guide/signals',
            topic: 'signals',
          },
        },
      );

      await retriever.retrieve('signal computed');
      const retrieverCitations = retriever.citations();
      expect(retrieverCitations).toHaveLength(1);
      expect(retrieverCitations[0]).toMatchObject({
        id: 'signals-guide',
        title: 'Signals Guide',
        url: 'https://angular.dev/guide/signals',
        snippet: expect.stringContaining('Angular signals'),
        metadata: expect.objectContaining({
          topic: 'signals',
          rank: 1,
        }),
      });
      expect(typeof retrieverCitations[0].metadata?.['score']).toBe('number');
      // Backward-compatible context string remains intact
      expect(retriever.context()).toContain('[1] (signals-guide)');

      retriever.clear();
      expect(retriever.citations()).toEqual([]);

      // Verify createRagRetrievalTool() returns structured citations alongside context & matches
      const tool = createRagRetrievalTool({
        store,
        provider,
        defaultTopK: 1,
        hybrid: true,
      });

      const toolResult = (await tool.execute({
        query: 'signal computed',
      })) as RagRetrievalToolResult<{
        readonly title: string;
        readonly url: string;
        readonly topic: string;
      }>;

      expect(toolResult.context).toContain('[1] (signals-guide)');
      expect(toolResult.citations).toHaveLength(1);
      expect(toolResult.citations[0]).toMatchObject({
        id: 'signals-guide',
        title: 'Signals Guide',
        url: 'https://angular.dev/guide/signals',
        snippet: expect.stringContaining('Angular signals'),
        metadata: expect.objectContaining({
          topic: 'signals',
          rank: 1,
        }),
      });
    });
  });
});
