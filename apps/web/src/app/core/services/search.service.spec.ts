import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { SearchService } from './search.service';
import { buildSearchIndex, searchIndex } from '../search/search-index';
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

    TestBed.tick();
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

    TestBed.tick();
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
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 170));

    service.query.set('ab');
    TestBed.tick();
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
    TestBed.tick();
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

    TestBed.tick();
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

    TestBed.tick();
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

  it('produces identical ranked results between fallbackExecutor and the worker search engine', async () => {
    let capturedFallback: ((type: string, data: any) => Promise<any>) | undefined;
    vi.mocked(injectWorkerPool).mockImplementation((_url, options: any) => {
      capturedFallback = options?.fallbackExecutor;
      return {
        execute: vi.fn().mockResolvedValue([]),
        terminate: vi.fn(),
        warmUp: vi.fn(),
      } as any;
    });

    TestBed.inject(SearchService);
    expect(capturedFallback).toBeDefined();

    const workerIndex = buildSearchIndex();
    for (const q of [
      'injectWorkerPool',
      'injectBattery',
      'watchBatteryInfo',
      'battery',
      'injectClipbord',
    ]) {
      const fallbackResults = await capturedFallback!('search', { q });
      const workerResults = searchIndex(workerIndex, q);
      expect(fallbackResults).toEqual(workerResults);
    }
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

  it('should call pool.warmUp() on open() without invoking loadSearchEngine()', () => {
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
    const loadEngineSpy = vi.spyOn(service as any, 'loadSearchEngine');

    service.open();

    expect(warmUpMock).toHaveBeenCalledTimes(1);
    expect(loadEngineSpy).not.toHaveBeenCalled();
  });

  it('should await loadSearchEngine() once in fallbackExecutor and return docs, blog, and demo items on the first query', async () => {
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

    // Run concurrent fallback queries before the search engine has been loaded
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

    // Ensure the search engine was initialized once and cached
    const engine = await (service as any).enginePromise;
    expect(engine).toBeDefined();
    expect(await (service as any).loadSearchEngine()).toBe(engine);
  });

  it('hides Angular v22-only and experimental results when DocsVersionService is set to v21', async () => {
    const { AngularVersion, DocsVersionService } =
      await import('../../docs/services/docs-version.service');

    const mockResults = [
      {
        type: 'docs' as const,
        title: 'injectPlatform()',
        description: 'v21+ compatible',
        url: '/docs/core/inject-platform',
        icon: '⚡',
      },
      {
        type: 'docs' as const,
        title: 'debouncedSignal()',
        description: 'v22 only',
        url: '/docs/core/debounced-signal',
        icon: '⚡',
      },
      {
        type: 'docs' as const,
        title: 'Web Bluetooth',
        description: 'experimental',
        url: '/docs/browser-web-apis/web-bluetooth',
        icon: '🌐',
      },
    ];
    const executeMock = vi.fn().mockResolvedValue(mockResults);
    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
          warmUp: vi.fn(),
        }) as any,
    );

    const versionService = TestBed.inject(DocsVersionService);
    const service = TestBed.inject(SearchService);
    service.query.set('signal');

    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 170));

    // Under v22 (default), all 3 results are returned
    expect(service.results().length).toBe(3);

    // Switching to v21 hides debounced-signal (since: v22) and web-bluetooth (experimental)
    versionService.setVersion(AngularVersion.v21);
    TestBed.tick();
    await vi.waitFor(() => {
      expect(service.results().map((r) => r.url)).toEqual(['/docs/core/inject-platform']);
    });

    // searchSuggestions also respects v21
    const suggestions = await service.searchSuggestions('signal');
    expect(suggestions.map((r) => r.url)).toEqual(['/docs/core/inject-platform']);
  });

  it('hides v22-only routes in v21 mode while keeping /docs/yjs and /docs/testing and restores them when switching to v22', async () => {
    const { AngularVersion, DocsVersionService } =
      await import('../../docs/services/docs-version.service');

    const mockResults = [
      {
        type: 'docs' as const,
        title: 'exposeSignalAsTool',
        description: 'WebMCP tool bridging',
        url: '/docs/ai/expose-signal-as-tool',
        icon: '🔌',
      },
      {
        type: 'docs' as const,
        title: 'debouncedSignal',
        description: 'Debounced signal operator',
        url: '/docs/core/debounced-signal',
        icon: '⚡',
      },
      {
        type: 'docs' as const,
        title: 'Yjs CRDT',
        description: 'Collaborative editing',
        url: '/docs/yjs',
        icon: '🔄',
      },
      {
        type: 'docs' as const,
        title: 'Testing Utilities',
        description: 'Testing helpers',
        url: '/docs/testing',
        icon: '🧪',
      },
      {
        type: 'docs' as const,
        title: 'Core',
        description: 'Core helpers',
        url: '/docs/core',
        icon: '⚡',
      },
      {
        type: 'docs' as const,
        title: 'Storage',
        description: 'Storage helpers',
        url: '/docs/storage',
        icon: '💾',
      },
    ];
    const executeMock = vi.fn().mockResolvedValue(mockResults);
    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
          warmUp: vi.fn(),
        }) as any,
    );

    const versionService = TestBed.inject(DocsVersionService);
    versionService.setVersion(AngularVersion.v21);

    const service = TestBed.inject(SearchService);
    service.query.set('docs');

    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 170));

    await vi.waitFor(() => {
      expect(service.results().map((r) => r.url)).toEqual([
        '/docs/yjs',
        '/docs/testing',
        '/docs/core',
        '/docs/storage',
      ]);
    });

    const v21Suggestions = await service.searchSuggestions('docs');
    expect(v21Suggestions.map((r) => r.url)).toEqual([
      '/docs/yjs',
      '/docs/testing',
      '/docs/core',
      '/docs/storage',
    ]);

    // Switching back to v22 immediately restores v22-only routes without re-querying
    versionService.setVersion(AngularVersion.v22);
    TestBed.tick();
    expect(service.results().map((r) => r.url)).toEqual([
      '/docs/ai/expose-signal-as-tool',
      '/docs/core/debounced-signal',
      '/docs/yjs',
      '/docs/testing',
      '/docs/core',
      '/docs/storage',
    ]);

    const v22Suggestions = await service.searchSuggestions('docs');
    expect(v22Suggestions.map((r) => r.url)).toEqual([
      '/docs/ai/expose-signal-as-tool',
      '/docs/core/debounced-signal',
      '/docs/yjs',
      '/docs/testing',
      '/docs/core',
      '/docs/storage',
    ]);
  });

  it('includes /docs/yjs and /docs/testing in real search index queries in v21 and v22 while excluding v22-only routes in v21', async () => {
    const { AngularVersion, DocsVersionService } =
      await import('../../docs/services/docs-version.service');

    const realInjectWorkerPool = await vi
      .importActual<typeof import('@angular-helpers/core')>('@angular-helpers/core')
      .then((m) => m.injectWorkerPool);
    vi.mocked(injectWorkerPool).mockImplementation(realInjectWorkerPool);

    TestBed.configureTestingModule({
      providers: [SearchService, { provide: PLATFORM_ID, useValue: 'server' }],
    });

    const versionService = TestBed.inject(DocsVersionService);
    versionService.setVersion(AngularVersion.v21);
    const service = TestBed.inject(SearchService);

    const v21YjsSuggestions = await service.searchSuggestions('yjs', 10);
    expect(v21YjsSuggestions.some((r) => r.url === '/docs/yjs')).toBe(true);

    const v21TestingSuggestions = await service.searchSuggestions('testing', 10);
    expect(v21TestingSuggestions.some((r) => r.url === '/docs/testing')).toBe(true);

    const v21WebMcpSuggestions = await service.searchSuggestions('exposeSignalAsTool', 10);
    expect(v21WebMcpSuggestions.some((r) => r.url === '/docs/ai/expose-signal-as-tool')).toBe(
      false,
    );

    versionService.setVersion(AngularVersion.v22);

    const v22YjsSuggestions = await service.searchSuggestions('yjs', 10);
    expect(v22YjsSuggestions.some((r) => r.url === '/docs/yjs')).toBe(true);

    const v22TestingSuggestions = await service.searchSuggestions('testing', 10);
    expect(v22TestingSuggestions.some((r) => r.url === '/docs/testing')).toBe(true);

    const v22WebMcpSuggestions = await service.searchSuggestions('exposeSignalAsTool', 10);
    expect(v22WebMcpSuggestions.some((r) => r.url === '/docs/ai/expose-signal-as-tool')).toBe(true);
  });

  it('should set searching immediately before debounce and update settledQuery on completion', async () => {
    let resolveSearch: (value: any[]) => void = () => undefined;
    const searchPromise = new Promise<any[]>((resolve) => {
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
    expect(service.settledQuery()).toBe('');

    service.query.set('  Angular ');
    TestBed.tick();

    // Immediately active during the 150ms debounce window before worker runs
    expect(service.searching()).toBe(true);
    expect(service.settledQuery()).toBe('');
    expect(executeMock).not.toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, 170));
    expect(executeMock).toHaveBeenCalledWith('search', { q: '  Angular ' });
    expect(service.searching()).toBe(true);
    expect(service.settledQuery()).toBe('');

    resolveSearch([]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(service.searching()).toBe(false);
    expect(service.settledQuery()).toBe('angular');
  });

  it('should advance settledQuery and clear searching when the worker rejects', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const executeMock = vi.fn().mockRejectedValue(new Error('Worker failed'));
    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
        }) as any,
    );

    const service = TestBed.inject(SearchService);
    service.query.set('Broken Query');
    TestBed.tick();

    expect(service.searching()).toBe(true);
    expect(service.settledQuery()).toBe('');

    await new Promise((resolve) => setTimeout(resolve, 170));

    expect(service.searching()).toBe(false);
    expect(service.settledQuery()).toBe('broken query');
    expect(service.results()).toEqual([]);
    consoleSpy.mockRestore();
  });

  it('should reset searching to false when input reverts to the already settled query during debounce', async () => {
    const executeMock = vi.fn().mockResolvedValue([
      {
        type: 'docs' as const,
        title: 'Storage',
        description: 'Storage package',
        url: '/docs/storage',
        icon: '💾',
      },
    ]);
    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
        }) as any,
    );

    const service = TestBed.inject(SearchService);
    service.query.set('storage');
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 170));

    expect(service.searching()).toBe(false);
    expect(service.settledQuery()).toBe('storage');
    expect(executeMock).toHaveBeenCalledTimes(1);

    // Type a new character, then revert back to 'storage' before 150ms elapses
    service.query.set('storagex');
    TestBed.tick();
    expect(service.searching()).toBe(true);

    service.query.set('storage');
    TestBed.tick();
    expect(service.searching()).toBe(false);
    expect(service.settledQuery()).toBe('storage');

    // Wait past debounce window to confirm distinctUntilChanged skipped re-querying
    await new Promise((resolve) => setTimeout(resolve, 170));
    expect(executeMock).toHaveBeenCalledTimes(1);
    expect(service.searching()).toBe(false);
    expect(service.settledQuery()).toBe('storage');
  });

  it('should reset searching and settledQuery when the query is cleared', async () => {
    const executeMock = vi.fn().mockResolvedValue([]);
    vi.mocked(injectWorkerPool).mockImplementation(
      () =>
        ({
          execute: executeMock,
          terminate: vi.fn(),
        }) as any,
    );

    const service = TestBed.inject(SearchService);
    service.query.set('battery');
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 170));
    expect(service.settledQuery()).toBe('battery');

    service.query.set('   ');
    TestBed.tick();
    expect(service.searching()).toBe(false);
    expect(service.settledQuery()).toBe('');
  });
});
