import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { SearchService } from './search.service';
import { injectWorkerPool } from '@angular-helpers/core';
import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('@angular-helpers/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/core')>();
  return {
    ...actual,
    injectWorkerPool: vi.fn().mockImplementation((_url, _options) => {
      return {
        execute: vi.fn(),
        terminate: vi.fn(),
        warmUp: vi.fn(),
      };
    }),
  };
});

describe('SearchService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should be created', () => {
    const service = TestBed.inject(SearchService);
    expect(service).toBeDefined();
  });

  it('should execute search in Web Worker and update results asynchronously', async () => {
    const mockResults = [
      {
        type: 'docs' as const,
        title: 'Angular Helper',
        description: 'Test description',
        url: '/test',
        icon: '🚀',
      },
    ];
    const executeMock = vi.fn().mockResolvedValue(mockResults);
    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
        }) as any,
    );

    const service = TestBed.inject(SearchService);
    service.query.set('angular');

    TestBed.flushEffects();
    await new Promise((resolve) => setTimeout(resolve, 170));

    expect(executeMock).toHaveBeenCalledWith('search', { q: 'angular' });
    expect(service.results()).toEqual(mockResults);
  });

  it('should immediately return empty results without calling the worker if query is empty or whitespace', async () => {
    const executeMock = vi.fn();
    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
        }) as any,
    );

    const service = TestBed.inject(SearchService);
    service.query.set('   ');

    TestBed.flushEffects();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(executeMock).not.toHaveBeenCalled();
    expect(service.results()).toEqual([]);
  });

  it('should cancel previous stale task when rapid typing occurs', async () => {
    let resolveFirst: any;
    const firstPromise = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    const secondPromise = Promise.resolve([
      {
        type: 'docs' as const,
        title: 'Angular Router',
        description: 'Test description',
        url: '/test',
        icon: '🚀',
      },
    ]);

    const executeMock = vi
      .fn()
      .mockImplementationOnce(() => firstPromise)
      .mockImplementationOnce(() => secondPromise);

    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
        }) as any,
    );

    const service = TestBed.inject(SearchService);

    service.query.set('a');
    TestBed.flushEffects();
    await new Promise((resolve) => setTimeout(resolve, 170));

    service.query.set('ab');
    TestBed.flushEffects();
    await new Promise((resolve) => setTimeout(resolve, 170));

    await secondPromise;
    resolveFirst([]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(service.results()).toEqual([
      {
        type: 'docs' as const,
        title: 'Angular Router',
        description: 'Test description',
        url: '/test',
        icon: '🚀',
      },
    ]);
  });

  it('should set searching signal to true during execution and false when complete', async () => {
    let resolveSearch: any;
    const searchPromise = new Promise<any>((resolve) => {
      resolveSearch = resolve;
    });
    const executeMock = vi.fn().mockImplementation(() => searchPromise);
    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
        }) as any,
    );

    const service = TestBed.inject(SearchService);
    expect(service.searching()).toBe(false);

    service.query.set('angular');
    TestBed.flushEffects();
    await new Promise((resolve) => setTimeout(resolve, 170));

    expect(service.searching()).toBe(true);

    resolveSearch([]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(service.searching()).toBe(false);
  });

  it('should fall back to synchronous execution in SSR environment', async () => {
    // Import actual injectWorkerPool so we can verify the actual fallback routing under PLATFORM_ID: 'server'
    const realInjectWorkerPool = await vi
      .importActual<typeof import('@angular-helpers/core')>('@angular-helpers/core')
      .then((m) => m.injectWorkerPool);

    vi.mocked(injectWorkerPool).mockImplementation(realInjectWorkerPool);

    TestBed.configureTestingModule({
      providers: [SearchService, { provide: PLATFORM_ID, useValue: 'server' }],
    });

    const service = TestBed.inject(SearchService);
    service.query.set('security');

    TestBed.flushEffects();
    // Wait for debounce and awaited fallback index loading to complete
    await vi.waitFor(() => {
      expect(service.results().length).toBeGreaterThan(0);
    });

    // Results should be populated using the fallbackExecutor
    const results = service.results();
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].title.toLowerCase()).toContain('security');
  });

  it('should handle worker errors gracefully and reset searching state', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const executeMock = vi.fn().mockRejectedValue(new Error('Worker crashed'));
    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
        }) as any,
    );

    const service = TestBed.inject(SearchService);
    service.query.set('test-error');

    TestBed.flushEffects();
    await new Promise((resolve) => setTimeout(resolve, 170));

    expect(consoleSpy).toHaveBeenCalled();
    expect(service.results()).toEqual([]);
    expect(service.searching()).toBe(false);
    consoleSpy.mockRestore();
  });

  it('should manage modal state via open, close, and toggle and test fallbackExecutor branches', async () => {
    let capturedFallback: ((type: string, data: any) => Promise<any>) | undefined;
    const warmUpMock = vi.fn();
    vi.mocked(injectWorkerPool).mockImplementation((_url, options: any) => {
      capturedFallback = options?.fallbackExecutor;
      return {
        execute: vi.fn().mockResolvedValue([]),
        terminate: vi.fn(),
        warmUp: warmUpMock,
      } as any;
    });

    const service = TestBed.inject(SearchService);
    expect(service.isOpen()).toBe(false);

    service.toggle();
    expect(service.isOpen()).toBe(true);
    expect(service.query()).toBe('');
    expect(warmUpMock).toHaveBeenCalledTimes(1);

    service.toggle();
    expect(service.isOpen()).toBe(false);

    service.open();
    expect(service.isOpen()).toBe(true);
    service.open();
    service.close();
    expect(service.isOpen()).toBe(false);

    expect(capturedFallback).toBeDefined();
    await expect(capturedFallback!('invalid', {})).rejects.toThrow('Unknown task type: invalid');
    expect(await capturedFallback!('search', { q: '   ' })).toEqual([]);

    const tagResults = await capturedFallback!('search', { q: 'worker' });
    expect(tagResults.length).toBeGreaterThan(0);

    const apiDocResults = await capturedFallback!('search', { q: 'injectPlatform' });
    expect(apiDocResults.some((item: any) => item.url === '/docs/core/inject-platform')).toBe(true);
  });

  it('sets status to error on worker failure and recovers when retry() is called', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const recoveredResults = [
      {
        type: 'docs' as const,
        title: 'storage',
        description: 'Storage primitives',
        url: '/docs/storage',
        icon: '💾',
      },
    ];
    const executeMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Worker timeout'))
      .mockResolvedValueOnce(recoveredResults);

    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
          warmUp: vi.fn(),
        }) as any,
    );

    const service = TestBed.inject(SearchService);
    expect(service.status()).toBe('idle');

    service.query.set('storage');
    TestBed.flushEffects();
    await new Promise((resolve) => setTimeout(resolve, 170));

    expect(service.status()).toBe('error');
    expect(service.errorMessage()).toBe('Worker timeout');
    expect(service.results()).toEqual([]);

    service.retry();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(executeMock).toHaveBeenCalledTimes(2);
    expect(service.status()).toBe('ready');
    expect(service.errorMessage()).toBeNull();
    expect(service.results()).toEqual(recoveredResults);

    service.clearQuery();
    expect(service.query()).toBe('');
    expect(service.status()).toBe('idle');
    expect(service.errorMessage()).toBeNull();
    consoleSpy.mockRestore();
  });

  it('allows loadExtraIndex to retry after a failed dynamic import and succeeds once recovered', async () => {
    let capturedFallback: ((type: string, data: any) => Promise<any>) | undefined;
    vi.mocked(injectWorkerPool).mockImplementation((_url, options: any) => {
      capturedFallback = options?.fallbackExecutor;
      return {
        execute: vi.fn().mockResolvedValue([]),
        terminate: vi.fn(),
        warmUp: vi.fn(),
      } as any;
    });

    const service = TestBed.inject(SearchService);
    const originalImport = (service as any).importExtraIndexData.bind(service);
    const importSpy = vi
      .spyOn(service as any, 'importExtraIndexData')
      .mockRejectedValueOnce(new Error('Chunk load failed'))
      .mockImplementationOnce(() => originalImport());

    await expect((service as any).loadExtraIndex()).rejects.toThrow('Chunk load failed');
    expect(importSpy).toHaveBeenCalledTimes(1);

    // Next attempt succeeds once network recovers
    await expect((service as any).loadExtraIndex()).resolves.toBeUndefined();
    expect(importSpy).toHaveBeenCalledTimes(2);

    const results = await capturedFallback!('search', { q: 'injectPlatform' });
    expect(results.some((item: any) => item.url === '/docs/core/inject-platform')).toBe(true);

    // Subsequent calls reuse the loaded index without re-importing
    await (service as any).loadExtraIndex();
    expect(importSpy).toHaveBeenCalledTimes(2);
  });

  it('should pass lazy: true to injectWorkerPool and not spawn a Web Worker during instantiation', async () => {
    const realInjectWorkerPool = await vi
      .importActual<typeof import('@angular-helpers/core')>('@angular-helpers/core')
      .then((m) => m.injectWorkerPool);

    const workerConstructorSpy = vi.fn();
    const originalWorker = globalThis.Worker;
    class SpyWorker {
      terminate = vi.fn();
      constructor(url: any, options: any) {
        workerConstructorSpy(url, options);
      }
    }
    globalThis.Worker = SpyWorker as any;

    try {
      vi.mocked(injectWorkerPool).mockImplementation((url, options) =>
        realInjectWorkerPool(url, options),
      );

      TestBed.configureTestingModule({
        providers: [SearchService, { provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const service = TestBed.inject(SearchService);

      expect(injectWorkerPool).toHaveBeenCalledWith(
        expect.any(URL),
        expect.objectContaining({ lazy: true }),
      );
      expect(workerConstructorSpy).not.toHaveBeenCalled();

      // Opening search warms up the worker exactly once
      service.open();
      expect(workerConstructorSpy).toHaveBeenCalledTimes(1);

      service.open();
      expect(workerConstructorSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.Worker = originalWorker;
    }
  });

  it('should call pool.warmUp() on open() without invoking loadExtraIndex()', () => {
    const warmUpMock = vi.fn();
    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: vi.fn().mockResolvedValue([]),
          terminate: vi.fn(),
          warmUp: warmUpMock,
        }) as any,
    );

    const service = TestBed.inject(SearchService);
    const loadExtraSpy = vi.spyOn(service as any, 'loadExtraIndex');

    service.open();

    expect(warmUpMock).toHaveBeenCalledTimes(1);
    expect(loadExtraSpy).not.toHaveBeenCalled();
  });

  it('should await loadExtraIndex() once in fallbackExecutor and return docs, blog, and demo items on the first query', async () => {
    let capturedFallback: ((type: string, data: any) => Promise<any>) | undefined;
    vi.mocked(injectWorkerPool).mockImplementation((_url, options: any) => {
      capturedFallback = options?.fallbackExecutor;
      return {
        execute: vi.fn().mockResolvedValue([]),
        terminate: vi.fn(),
        warmUp: vi.fn(),
      } as any;
    });

    const service = TestBed.inject(SearchService);
    expect(capturedFallback).toBeDefined();

    // Run concurrent fallback queries before any extra index has been loaded
    const [docsResults, blogResults, demoResults] = await Promise.all([
      capturedFallback!('search', { q: 'injectPlatform' }),
      capturedFallback!('search', { q: 'blog' }),
      capturedFallback!('search', { q: 'camera' }),
    ]);

    expect(
      docsResults.some(
        (item: any) => item.type === 'docs' && item.url === '/docs/core/inject-platform',
      ),
    ).toBe(true);
    expect(
      blogResults.some((item: any) => item.type === 'blog') ||
        (await capturedFallback!('search', { q: 'angular' })).some(
          (item: any) => item.type === 'blog',
        ),
    ).toBe(true);
    expect(demoResults.some((item: any) => item.type === 'demo')).toBe(true);

    // Ensure extra index entries were pushed only once (no duplicate URLs)
    const indexUrls = (service as any).index.map((item: any) => item.url);
    expect(new Set(indexUrls).size).toBe(indexUrls.length);
  });
});
