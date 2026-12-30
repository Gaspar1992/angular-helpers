import { cloneSerializableResponse } from './clone-serializable-response';
import type { CompiledCacheInvalidationFilter } from './worker-cache-registry';
import type { SerializableResponse } from './worker-interceptor.types';

/**
 * Tracks metadata and invalidation state for an active in-flight cacheable request.
 */
export interface InFlightRecord {
  cacheKey: string;
  url: string;
  rawUrl: string;
  tags: readonly string[];
  invalidated: boolean;
  promise?: Promise<SerializableResponse>;
}

/**
 * Represents a deduplicated in-flight request entry and whether multiple
 * callers share its eventual response.
 */
export interface InFlightEntry {
  promise: Promise<SerializableResponse>;
  shared: boolean;
}

/**
 * Shared coordinator for tracking active in-flight requests, deduplicating
 * concurrent identical requests with safe response cloning, and marking
 * matching flights as invalidated.
 */
export interface InFlightTracker<TFlight extends InFlightRecord = InFlightRecord> {
  /** Registers an active flight so mid-flight invalidations can mark it stale. */
  addFlight(flight: TFlight): void;
  /** Unregisters an active flight. */
  removeFlight(flight: TFlight): void;
  /**
   * Executes a request with optional in-flight deduplication and shared
   * response cloning, tracking the flight for mid-flight cache invalidation.
   */
  run(
    flight: TFlight,
    deduplicate: boolean,
    execute: (flight: TFlight) => Promise<SerializableResponse>,
  ): Promise<SerializableResponse>;
  /**
   * Marks all matching active flights as invalidated, removes deduplication
   * entries whose stored promise matches the invalidated flight, and invokes
   * an optional per-flight callback.
   */
  invalidate(
    compiled: CompiledCacheInvalidationFilter,
    onInvalidate?: (flight: TFlight) => void,
  ): void;
}

/**
 * Returns true when a response is eligible for caching: its flight was not
 * invalidated, `response.ok` is not explicitly `false`, and its HTTP status is 2xx.
 */
export function isCacheableResponse(
  response: SerializableResponse | null | undefined,
  invalidated = false,
): response is SerializableResponse {
  return (
    !invalidated &&
    response !== null &&
    response !== undefined &&
    response.ok !== false &&
    response.status >= 200 &&
    response.status < 300
  );
}

/**
 * Creates an isolated in-flight request tracker for a cache interceptor instance.
 */
export function createInFlightTracker<
  TFlight extends InFlightRecord = InFlightRecord,
>(): InFlightTracker<TFlight> {
  const inFlight = new Map<string, InFlightEntry>();
  const activeFlights = new Set<TFlight>();

  return {
    addFlight(flight: TFlight): void {
      activeFlights.add(flight);
    },

    removeFlight(flight: TFlight): void {
      activeFlights.delete(flight);
    },

    run(
      flight: TFlight,
      deduplicate: boolean,
      execute: (flight: TFlight) => Promise<SerializableResponse>,
    ): Promise<SerializableResponse> {
      if (!deduplicate) {
        activeFlights.add(flight);
        let requestPromise: Promise<SerializableResponse>;
        try {
          requestPromise = execute(flight);
        } catch (err) {
          activeFlights.delete(flight);
          return Promise.reject(err);
        }
        return requestPromise.finally(() => {
          activeFlights.delete(flight);
        });
      }

      const existingInFlight = inFlight.get(flight.cacheKey);
      if (existingInFlight) {
        activeFlights.delete(flight);
        existingInFlight.shared = true;
        return existingInFlight.promise.then(cloneSerializableResponse);
      }

      activeFlights.add(flight);

      let requestPromise: Promise<SerializableResponse>;
      try {
        requestPromise = execute(flight);
      } catch (err) {
        activeFlights.delete(flight);
        return Promise.reject(err);
      }

      const entry: InFlightEntry = {
        promise: requestPromise,
        shared: false,
      };

      const trackedPromise = requestPromise.finally(() => {
        activeFlights.delete(flight);
        if (inFlight.get(flight.cacheKey) === entry) {
          inFlight.delete(flight.cacheKey);
        }
      });

      flight.promise = trackedPromise;
      entry.promise = trackedPromise;
      inFlight.set(flight.cacheKey, entry);
      return trackedPromise.then((response) =>
        entry.shared ? cloneSerializableResponse(response) : response,
      );
    },

    invalidate(
      compiled: CompiledCacheInvalidationFilter,
      onInvalidate?: (flight: TFlight) => void,
    ): void {
      for (const flight of activeFlights) {
        if (compiled.matches(flight)) {
          flight.invalidated = true;
          if (flight.promise && inFlight.get(flight.cacheKey)?.promise === flight.promise) {
            inFlight.delete(flight.cacheKey);
          }
          onInvalidate?.(flight);
        }
      }
    },
  };
}
