import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { injectAiAgent, provideAi, withFallbackProvider } from '@angular-helpers/ai';
import {
  createMockAiProvider,
  createMockAiSession,
  createMockEmbeddingProvider,
} from '@angular-helpers/ai/testing';
import {
  AI_EMBEDDING_PROVIDER,
  chunkText,
  cosineSimilarity,
  createInMemoryVectorStore,
  createRagRetrievalTool,
  dotProduct,
  formatRagContext,
  injectEmbedding,
  injectRagRetriever,
  normalizeVector,
  vectorMagnitude,
  withEmbeddingProvider,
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
});
