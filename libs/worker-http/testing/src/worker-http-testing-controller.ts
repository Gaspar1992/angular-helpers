import type { TestWorkerRequest } from './test-worker-request';
import type {
  CacheInvalidationMatcher,
  RecordedCacheInvalidation,
  WorkerRequestMatcher,
} from './worker-http-testing.types';

/**
 * Controller to be injected into tests that allows mocking and flushing
 * worker HTTP requests and asserting cache invalidation calls.
 *
 * Registered via `provideWorkerHttpTesting()`.
 */
export abstract class WorkerHttpTestingController {
  /**
   * Search for requests that match the given parameter, without any expectations.
   * Matched requests are removed from the list of open requests.
   */
  abstract match(match: WorkerRequestMatcher): TestWorkerRequest[];

  /**
   * Expect that a single request has been made which matches the given URL,
   * request criteria, or predicate, and return its `TestWorkerRequest` mock.
   *
   * Throws if zero or more than one request matches.
   */
  abstract expectOne(match: WorkerRequestMatcher, description?: string): TestWorkerRequest;

  /**
   * Expect that no requests have been made which match the given parameter.
   *
   * Throws if one or more requests match.
   */
  abstract expectNone(match: WorkerRequestMatcher, description?: string): void;

  /**
   * Verify that no unmatched requests are outstanding.
   *
   * Throws an error detailing all remaining open requests if any exist.
   */
  abstract verify(opts?: { ignoreCancelled?: boolean }): void;

  /**
   * Read-only list of all `invalidateCache()` and `clearCache()` calls recorded
   * by the testing backend.
   */
  abstract readonly cacheInvalidations: readonly RecordedCacheInvalidation[];

  /**
   * Expect that a recorded `invalidateCache()` or `clearCache()` call matches
   * the given filter criteria or predicate, consuming and returning the matched record.
   *
   * Throws if no unconsumed invalidation record matches.
   */
  abstract expectCacheInvalidation(
    matcher?: CacheInvalidationMatcher,
    description?: string,
  ): RecordedCacheInvalidation;

  /**
   * Clears all recorded cache invalidation history from the controller.
   */
  abstract clearRecordedCacheInvalidations(): void;
}
