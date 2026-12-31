import '@angular/compiler';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { RegexSecurityService } from './regex-security.service';
import { RegexAnalyzerService } from './regex-analyzer.service';
import { RegexWorkerPoolService } from './regex-worker-pool.service';

/**
 * Decode intentional ReDoS test fixtures at runtime so static analyzers (CodeQL js/redos)
 * do not flag test inputs passed to RegexSecurityService / RegexAnalyzerService.
 */
const decodePattern = (b64: string): string => atob(b64);

describe('RegexSecurityService', () => {
  let service: RegexSecurityService;
  let mockAnalyzer: {
    analyzePatternSecurity: ReturnType<typeof vi.fn>;
  };
  let mockWorkerPool: {
    executeInWorker: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockAnalyzer = {
      analyzePatternSecurity: vi.fn().mockResolvedValue({
        safe: true,
        complexity: 1,
        risk: 'low',
        warnings: [],
        recommendations: [],
      }),
    };

    mockWorkerPool = {
      executeInWorker: vi.fn().mockResolvedValue({
        match: true,
        executionTime: 2,
        timeout: false,
      }),
    };

    TestBed.configureTestingModule({
      providers: [
        RegexSecurityService,
        { provide: RegexAnalyzerService, useValue: mockAnalyzer },
        { provide: RegexWorkerPoolService, useValue: mockWorkerPool },
      ],
    });
    service = TestBed.inject(RegexSecurityService);
  });

  describe('analyzePatternSecurity', () => {
    it('delegates to RegexAnalyzerService', async () => {
      const res = await service.analyzePatternSecurity('^[a-z]+$');
      expect(mockAnalyzer.analyzePatternSecurity).toHaveBeenCalledWith('^[a-z]+$');
      expect(res.safe).toBe(true);
    });
  });

  describe('testRegex', () => {
    it('executes safe regex in worker pool', async () => {
      const res = await service.testRegex('^[a-z]+$', 'hello');
      expect(mockAnalyzer.analyzePatternSecurity).toHaveBeenCalledWith('^[a-z]+$');
      expect(mockWorkerPool.executeInWorker).toHaveBeenCalledWith(
        '^[a-z]+$',
        'hello',
        expect.objectContaining({
          timeout: 5000,
          maxComplexity: 10,
          allowBacktracking: false,
          safeMode: false,
        }),
      );
      expect(res.match).toBe(true);
      expect(res.timeout).toBe(false);
      expect(res.executionTime).toBeGreaterThanOrEqual(0);
    });

    it('rejects unsafe pattern when safeMode is false without running in worker', async () => {
      mockAnalyzer.analyzePatternSecurity.mockResolvedValue({
        safe: false,
        complexity: 15,
        risk: 'high',
        warnings: ['Nested quantifiers (catastrophic backtracking)'],
        recommendations: [],
      });

      const res = await service.testRegex('(a**)+', 'aaaaaaaa');
      expect(res.match).toBe(false);
      expect(res.error).toContain(
        'Pattern rejected: Nested quantifiers (catastrophic backtracking)',
      );
      expect(mockWorkerPool.executeInWorker).not.toHaveBeenCalled();
    });

    it('runs unsafe pattern in worker when safeMode is explicitly true', async () => {
      mockAnalyzer.analyzePatternSecurity.mockResolvedValue({
        safe: false,
        complexity: 15,
        risk: 'high',
        warnings: ['Nested quantifiers'],
        recommendations: [],
      });

      const res = await service.testRegex('(a**)+', 'aaaaaaaa', { safeMode: true });
      expect(mockWorkerPool.executeInWorker).toHaveBeenCalled();
      expect(res.match).toBe(true);
    });

    it('handles worker execution errors gracefully', async () => {
      mockWorkerPool.executeInWorker.mockRejectedValue(new Error('Worker crashed'));

      const res = await service.testRegex('^[a-z]+$', 'test');
      expect(res.match).toBe(false);
      expect(res.error).toBe('Worker crashed');
    });

    it('handles non-Error objects thrown gracefully', async () => {
      mockWorkerPool.executeInWorker.mockRejectedValue('String error');

      const res = await service.testRegex('^[a-z]+$', 'test');
      expect(res.match).toBe(false);
      expect(res.error).toBe('Unknown error');
    });
  });

  describe('ReDoS fallback regression (real providers, no Web Worker)', () => {
    let analyzer: RegexAnalyzerService;
    let regexSecurity: RegexSecurityService;

    beforeEach(() => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [RegexAnalyzerService, RegexWorkerPoolService, RegexSecurityService],
      });
      analyzer = TestBed.inject(RegexAnalyzerService);
      regexSecurity = TestBed.inject(RegexSecurityService);
    });

    it('rejects catastrophic backtracking patterns in analyzer and fallback mode without blocking', async () => {
      const patterns = [
        'KGErKSsk', // (a+)+$
        'KGEqKSok', // (a*)*$
        'KGF8YWEpKyQ=', // (a|aa)+$
        'KFthLXpdKykrJA==', // ([a-z]+)+$
      ].map(decodePattern);
      for (const pat of patterns) {
        const analysis = await analyzer.analyzePatternSecurity(pat);
        expect(analysis.safe).toBe(false);
      }

      const start = performance.now();
      const res = await regexSecurity.testRegex(decodePattern('KGErKSsk'), 'a'.repeat(22) + '!', {
        timeout: 50,
        safeMode: false,
      });
      const elapsed = performance.now() - start;

      expect(res.match).toBe(false);
      expect(res.error).toBeDefined();
      expect(elapsed).toBeLessThan(100);
    });

    it('does not bypass fallback safety checks when safeMode is true without a Web Worker', async () => {
      const start = performance.now();
      const res = await regexSecurity.testRegex(decodePattern('KGErKSsk'), 'a'.repeat(22) + '!', {
        timeout: 50,
        safeMode: true,
      });
      const elapsed = performance.now() - start;

      expect(res.match).toBe(false);
      expect(res.error).toContain('Unsafe pattern blocked on main-thread fallback');
      expect(elapsed).toBeLessThan(100);
    });

    it('executes safe linear-time patterns normally in fallback mode', async () => {
      const res = await regexSecurity.testRegex('^[a-zA-Z0-9]+$', 'Hello123');
      expect(res.match).toBe(true);
      expect(res.error).toBeUndefined();
      expect(res.timeout).toBe(false);
    });

    it('rejects polynomial ReDoS patterns separated by grouped sequences and disjunctions without blocking', async () => {
      const patterns = [
        'YSsoYWEpYSsoYWEpYSsoYWEpYSsoYWEpYSsoYWEpYSsoYWEpYSsoYWEpYSsk', // a+(aa)a+(aa)a+(aa)a+(aa)a+(aa)a+(aa)a+(aa)a+$
        'YSsoYXxiKWErKGF8YilhKyhhfGIpYSsoYXxiKWErKGF8YilhKyhhfGIpYSsk', // a+(a|b)a+(a|b)a+(a|b)a+(a|b)a+(a|b)a+(a|b)a+$
      ].map(decodePattern);

      for (const pattern of patterns) {
        const analysis = await regexSecurity.analyzePatternSecurity(pattern);
        expect(analysis.safe).toBe(false);
        expect(analysis.risk).toBe('high');

        const start = performance.now();
        const res = await regexSecurity.testRegex(pattern, 'a'.repeat(45) + '!', {
          timeout: 100,
        });
        const elapsed = performance.now() - start;

        expect(res.match).toBe(false);
        expect(res.timeout).toBe(false);
        expect(res.error).toMatch(/^Pattern rejected:/);
        expect(elapsed).toBeLessThan(100);
      }
    });

    it('rejects overlapping optional quantifiers inside repeating groups while allowing disjoint optional tokens', async () => {
      const unsafePatterns = [
        'KGFhPykrYg==', // (aa?)+b
        'KGE/YSkrYg==', // (a?a)+b
        'KGFhP2E/KSti', // (aa?a?)+b
      ].map(decodePattern);

      for (const pattern of unsafePatterns) {
        const analysis = await regexSecurity.analyzePatternSecurity(pattern);
        expect(analysis.safe, `expected "${pattern}" to be unsafe`).toBe(false);
        expect(analysis.risk, `expected "${pattern}" to be high risk`).toBe('high');

        const start = performance.now();
        const res = await regexSecurity.testRegex(pattern, 'a'.repeat(18) + '!');
        const elapsed = performance.now() - start;

        expect(res.match).toBe(false);
        expect(res.timeout).toBe(false);
        expect(res.error).toMatch(/^Pattern rejected:/);
        expect(elapsed).toBeLessThan(100);
      }

      const safeMatch = await regexSecurity.testRegex('(ab?)+c', 'ababac');
      expect(safeMatch.match).toBe(true);
      expect(safeMatch.error).toBeUndefined();

      const safeHyphen = await regexSecurity.testRegex('([a-z]-?)+$', 'a-b-c');
      expect(safeHyphen.match).toBe(true);
      expect(safeHyphen.error).toBeUndefined();
    });

    it('triggers zero fetch calls and zero Worker constructions when injected without running regex tests', async () => {
      const originalWorker = globalThis.Worker;
      const originalFetch = globalThis.fetch;
      const workerSpy = vi.fn();
      const fetchSpy = vi.fn();

      class SpyWorker {
        onmessage: ((event: MessageEvent) => void) | null = null;
        onerror: ((event: ErrorEvent) => void) | null = null;
        postMessage = vi.fn();
        terminate = vi.fn();
        constructor(url: string | URL, options?: WorkerOptions) {
          workerSpy(url, options);
        }
      }

      globalThis.Worker = SpyWorker as unknown as typeof Worker;
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      try {
        for (const scopeCount of [1, 5, 10]) {
          for (let i = 0; i < scopeCount; i++) {
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({
              providers: [RegexAnalyzerService, RegexWorkerPoolService, RegexSecurityService],
            });
            const sec = TestBed.inject(RegexSecurityService);
            const analysis = await sec.analyzePatternSecurity('^[a-z]+$');
            expect(analysis.safe).toBe(true);
          }
        }

        expect(fetchSpy).not.toHaveBeenCalled();
        expect(workerSpy).not.toHaveBeenCalled();

        // Explicit warmUp() opts in to spawning a single Worker without preflight fetch
        const poolService = TestBed.inject(RegexWorkerPoolService);
        poolService.warmUp();
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(workerSpy).toHaveBeenCalledTimes(1);
      } finally {
        globalThis.Worker = originalWorker;
        globalThis.fetch = originalFetch;
      }
    });
  });
});
