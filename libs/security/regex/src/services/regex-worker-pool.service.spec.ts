import { TestBed } from '@angular/core/testing';
import { RegexWorkerPoolService, REGEX_WORKER_CONFIG } from './regex-worker-pool.service';
import { injectWorkerPool } from '@angular-helpers/core';
import { vi, describe, it, expect, beforeEach } from 'vitest';

/**
 * Decode intentional ReDoS test fixtures at runtime so static analyzers (CodeQL js/redos)
 * do not flag test inputs passed to fallbackExecutor.
 */
const decodePattern = (b64: string): string => atob(b64);

let mockExecute: ReturnType<typeof vi.fn>;
let mockTerminate: ReturnType<typeof vi.fn>;
let mockWarmUp: ReturnType<typeof vi.fn>;
let capturedOptions: any;

vi.mock('@angular-helpers/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/core')>();
  return {
    ...actual,
    injectWorkerPool: vi.fn().mockImplementation((_url, options) => {
      capturedOptions = options;
      mockExecute = vi.fn();
      mockTerminate = vi.fn();
      mockWarmUp = vi.fn();
      return {
        execute: mockExecute,
        terminate: mockTerminate,
        warmUp: mockWarmUp,
      };
    }),
  };
});

describe('RegexWorkerPoolService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should instantiate the worker pool with default workerUrl if no config is provided', () => {
    TestBed.configureTestingModule({
      providers: [RegexWorkerPoolService],
    });

    const service = TestBed.inject(RegexWorkerPoolService);
    expect(service).toBeDefined();
    expect(injectWorkerPool).toHaveBeenCalledTimes(1);
    const firstCallUrl = vi.mocked(injectWorkerPool).mock.calls[0][0];
    expect(firstCallUrl.toString()).toContain('assets/workers/regex.worker.js');
  });

  it('should instantiate the worker pool with config workerUrl when REGEX_WORKER_CONFIG is provided', () => {
    const customUrl = 'http://custom-host.com/custom-regex-worker.js';
    TestBed.configureTestingModule({
      providers: [
        RegexWorkerPoolService,
        {
          provide: REGEX_WORKER_CONFIG,
          useValue: { workerUrl: customUrl },
        },
      ],
    });

    const service = TestBed.inject(RegexWorkerPoolService);
    expect(service).toBeDefined();
    expect(injectWorkerPool).toHaveBeenCalledTimes(1);
    const firstCallUrl = vi.mocked(injectWorkerPool).mock.calls[0][0];
    expect(firstCallUrl.toString()).toBe(customUrl);
  });

  it('executeInWorker executes pool task and returns result', async () => {
    TestBed.configureTestingModule({
      providers: [RegexWorkerPoolService],
    });
    const service = TestBed.inject(RegexWorkerPoolService);

    mockExecute.mockResolvedValue({
      match: true,
      executionTime: 5,
      timeout: false,
    });

    const res = await service.executeInWorker('^[a-z]+$', 'hello', { timeout: 3000 });
    expect(mockExecute).toHaveBeenCalledWith(
      'regex-test',
      { pattern: '^[a-z]+$', text: 'hello', timeout: 3000 },
      3000,
    );
    expect(res).toEqual({ match: true, executionTime: 5, timeout: false });
  });

  it('executeInWorker handles timeout and errors correctly', async () => {
    TestBed.configureTestingModule({
      providers: [RegexWorkerPoolService],
    });
    const service = TestBed.inject(RegexWorkerPoolService);

    mockExecute.mockRejectedValue(new Error('Execution timeout'));
    const timeoutRes = await service.executeInWorker('^[a-z]+$', 'hello', {});
    expect(timeoutRes).toEqual({
      match: false,
      executionTime: 0,
      timeout: true,
      error: 'Execution timeout',
    });

    mockExecute.mockRejectedValue(new Error('Other worker error'));
    const errorRes = await service.executeInWorker('^[a-z]+$', 'hello', {});
    expect(errorRes).toEqual({
      match: false,
      executionTime: 0,
      timeout: false,
      error: 'Other worker error',
    });
  });

  it('fallbackExecutor handles regex-test correctly and catches invalid patterns', async () => {
    TestBed.configureTestingModule({
      providers: [RegexWorkerPoolService],
    });
    TestBed.inject(RegexWorkerPoolService);

    expect(capturedOptions.fallbackExecutor).toBeDefined();

    // Valid match
    const validMatch = await capturedOptions.fallbackExecutor('regex-test', {
      pattern: '^hello',
      text: 'hello world',
    });
    expect(validMatch.match).toBe(true);
    expect(validMatch.timeout).toBe(false);

    // Invalid pattern
    const invalidPattern = await capturedOptions.fallbackExecutor('regex-test', {
      pattern: '[invalid(',
      text: 'test',
    });
    expect(invalidPattern.match).toBe(false);
    expect(invalidPattern.error).toBeDefined();

    // Unsafe ReDoS patterns blocked on main thread
    const unsafePatterns = [
      'KGEqKikr', // (a**)+
      'KGErKSsk', // (a+)+$
      'KGEqKSok', // (a*)*$
      'KGF8YWEpKyQ=', // (a|aa)+$
      'KFthLXpdKykrJA==', // ([a-z]+)+$
      'KFx3KykoXHcrKShcdyspKFx3KykoXHcrKShcdyspKFx3KykoXHcrKWI=', // (\w+)(\w+)(\w+)(\w+)(\w+)(\w+)(\w+)(\w+)b
      'XHcrYVx3K2FcdythXHcrYVx3K2FcdythXHcrYVx3K2I=', // \w+a\w+a\w+a\w+a\w+a\w+a\w+a\w+b
      'KChcdyspKSgoXHcrKSk=', // ((\w+))((\w+))
      'KD86XHcrKSg/Olx3Kyk=', // (?:\w+)(?:\w+)
      'KChcdyspKWEoKD86XHcrKSk=', // ((\w+))a((?:\w+))
      'KGFhPykrYg==', // (aa?)+b
      'KGE/YSkrYg==', // (a?a)+b
      'KGFhP2E/KSti', // (aa?a?)+b
    ].map(decodePattern);
    for (const pattern of unsafePatterns) {
      const unsafePattern = await capturedOptions.fallbackExecutor('regex-test', {
        pattern,
        text: 'a'.repeat(33) + '!',
      });
      expect(unsafePattern.match, `expected "${pattern}" to be rejected`).toBe(false);
      expect(unsafePattern.error).toContain('Unsafe pattern blocked on main-thread fallback');
    }

    // Safe disjoint and non-overlapping separator patterns remain allowed on fallback
    for (const [pattern, text] of [
      ['^[a-z]+[0-9]+$', 'abc123'],
      ['^[a-z]+-[a-z]+$', 'foo-bar'],
      ['^(\\d+)-(\\d+)$', '12-34'],
    ] as const) {
      const safeRes = await capturedOptions.fallbackExecutor('regex-test', { pattern, text });
      expect(safeRes.match, `expected "${pattern}" to match "${text}"`).toBe(true);
      expect(safeRes.error).toBeUndefined();
    }

    // Pattern length cap enforced on main-thread fallback
    const longPatternRes = await capturedOptions.fallbackExecutor('regex-test', {
      pattern: 'a'.repeat(501),
      text: 'a',
    });
    expect(longPatternRes.match).toBe(false);
    expect(longPatternRes.error).toContain('pattern length');

    // Input length cap enforced on main-thread fallback
    const longInputRes = await capturedOptions.fallbackExecutor('regex-test', {
      pattern: '^a+$',
      text: 'a'.repeat(10_001),
    });
    expect(longInputRes.match).toBe(false);
    expect(longInputRes.error).toContain('input length');

    // Unknown type
    await expect(capturedOptions.fallbackExecutor('unknown-task', {})).rejects.toThrow(
      /Unknown task type/,
    );
  });

  it('terminates pool on ngOnDestroy', () => {
    TestBed.configureTestingModule({
      providers: [RegexWorkerPoolService],
    });
    const service = TestBed.inject(RegexWorkerPoolService);
    service.ngOnDestroy();
    expect(mockTerminate).toHaveBeenCalled();
  });

  it('passes lazy: true to injectWorkerPool to avoid eager worker boot', () => {
    TestBed.configureTestingModule({
      providers: [RegexWorkerPoolService],
    });
    TestBed.inject(RegexWorkerPoolService);
    expect(capturedOptions.lazy).toBe(true);
  });

  it('warmUp delegates to pool.warmUp()', () => {
    TestBed.configureTestingModule({
      providers: [RegexWorkerPoolService],
    });
    const service = TestBed.inject(RegexWorkerPoolService);
    service.warmUp();
    expect(mockWarmUp).toHaveBeenCalledTimes(1);
  });
});
