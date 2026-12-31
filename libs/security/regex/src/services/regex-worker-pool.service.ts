import { DestroyRef, Injectable, InjectionToken, type OnDestroy, inject } from '@angular/core';
import { WorkerPool, injectPlatform, injectWorkerPool } from '@angular-helpers/core';
import {
  REGEX_SECURITY_DEFAULTS,
  type RegexSecurityConfig,
  type RegexTestResult,
} from './regex-types';
import { RegexAnalyzerService } from './regex-analyzer.service';
import { REGEX_WORKER_INLINE } from '../workers/regex.worker.inline';

export interface RegexWorkerConfig {
  workerUrl?: string | URL;
}

export const REGEX_WORKER_CONFIG = new InjectionToken<RegexWorkerConfig>('REGEX_WORKER_CONFIG');

/** Maximum pattern length permitted during synchronous main-thread fallback execution. */
const MAX_FALLBACK_PATTERN_LENGTH = 500;

/** Maximum input text length permitted during synchronous main-thread fallback execution. */
const MAX_FALLBACK_INPUT_LENGTH = 10_000;

/**
 * Service responsible for managing Web Workers for safe regex execution.
 * Avoids creating a new worker for every single execution.
 */
@Injectable()
export class RegexWorkerPoolService implements OnDestroy {
  private readonly config = inject(REGEX_WORKER_CONFIG, { optional: true });
  private readonly defaults = inject(REGEX_SECURITY_DEFAULTS, { optional: true });
  private readonly destroyRef = inject(DestroyRef, { optional: true });
  private readonly analyzer =
    inject(RegexAnalyzerService, { optional: true }) ?? new RegexAnalyzerService();
  private pool: WorkerPool;

  constructor() {
    const { document } = injectPlatform();
    let workerUrl: URL | string;

    if (this.config?.workerUrl) {
      workerUrl = this.config.workerUrl;
    } else {
      workerUrl = document
        ? new URL('assets/workers/regex.worker.js', document.baseURI)
        : new URL('assets/workers/regex.worker.js', 'https://example.com'); // SSR: never instantiated
    }

    this.pool = injectWorkerPool(workerUrl, {
      defaultTimeout: this.defaults?.defaultTimeout || 5000,
      lazy: true,
      fallbackWorkerCode: REGEX_WORKER_INLINE,
      fallbackExecutor: async (type, data) => {
        if (type !== 'regex-test') throw new Error(`Unknown task type: ${type}`);
        const { pattern, text } = data as { pattern: string; text: string };
        try {
          if (typeof pattern !== 'string' || typeof text !== 'string') {
            throw new Error('Unsafe pattern blocked on main-thread fallback: invalid input types');
          }
          if (pattern.length > MAX_FALLBACK_PATTERN_LENGTH) {
            throw new Error(
              `Unsafe pattern blocked on main-thread fallback: pattern length (${pattern.length}) exceeds limit (${MAX_FALLBACK_PATTERN_LENGTH})`,
            );
          }
          if (text.length > MAX_FALLBACK_INPUT_LENGTH) {
            throw new Error(
              `Unsafe pattern blocked on main-thread fallback: input length (${text.length}) exceeds limit (${MAX_FALLBACK_INPUT_LENGTH})`,
            );
          }

          const analysis = await this.analyzer.analyzePatternSecurity(pattern);
          if (!analysis.safe || analysis.risk !== 'low') {
            const reason =
              analysis.warnings.length > 0
                ? analysis.warnings.join(', ')
                : `risk level '${analysis.risk}'`;
            throw new Error(`Unsafe pattern blocked on main-thread fallback: ${reason}`);
          }

          const start = Date.now();
          const regex = new RegExp(pattern);
          const match = regex.test(text);
          return {
            match,
            executionTime: Date.now() - start,
            timeout: false,
          } as RegexTestResult;
        } catch (e: unknown) {
          return {
            match: false,
            executionTime: 0,
            timeout: false,
            error: e instanceof Error ? e.message : String(e),
          } as RegexTestResult;
        }
      },
    });

    this.destroyRef?.onDestroy(() => {
      this.pool.terminate();
    });
  }

  /**
   * Pre-initializes the underlying Web Worker pool so the first regex test
   * does not incur worker startup latency.
   */
  warmUp(): void {
    this.pool.warmUp();
  }

  /**
   * Executes the regular expression in a Web Worker
   */
  async executeInWorker(
    pattern: string,
    text: string,
    config: RegexSecurityConfig,
  ): Promise<RegexTestResult> {
    const timeout = config.timeout || this.defaults?.defaultTimeout || 5000;
    try {
      return await this.pool.execute<RegexTestResult>(
        'regex-test',
        {
          pattern,
          text,
          timeout,
        },
        timeout,
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        match: false,
        executionTime: 0,
        timeout: message === 'Execution timeout',
        error: message,
      };
    }
  }

  ngOnDestroy(): void {
    this.pool.terminate();
  }
}
