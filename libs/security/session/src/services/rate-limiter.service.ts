import {
  DestroyRef,
  Injectable,
  InjectionToken,
  NgZone,
  PLATFORM_ID,
  type Signal,
  computed,
  inject,
  signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { SecureStorageService } from '@angular-helpers/security/crypto';

export type RateLimitPolicy =
  | {
      type: 'token-bucket';
      capacity: number;
      refillPerSecond: number;
      storage?: 'memory' | 'local' | 'session' | 'secure';
    }
  | {
      type: 'sliding-window';
      max: number;
      windowMs: number;
      storage?: 'memory' | 'local' | 'session' | 'secure';
    };

interface PersistedState {
  tokens?: number;
  lastRefillAt?: number;
  timestamps?: number[];
}

export interface RateLimiterConfig {
  /**
   * Policies registered at bootstrap. Can also be set at runtime via
   * {@link RateLimiterService.configure}.
   */
  defaults?: Record<string, RateLimitPolicy>;
}

export const RATE_LIMITER_CONFIG = new InjectionToken<RateLimiterConfig>('RATE_LIMITER_CONFIG');

/**
 * Thrown by {@link RateLimiterService.consume} when the configured capacity is exhausted.
 */
export class RateLimitExceededError extends Error {
  constructor(
    readonly key: string,
    readonly retryAfterMs: number,
  ) {
    super(`Rate limit exceeded for "${key}". Retry after ${retryAfterMs}ms.`);
    this.name = 'RateLimitExceededError';
  }
}

interface BucketState {
  policy: RateLimitPolicy;
  // Token-bucket state
  tokens: number;
  lastRefillAt: number;
  // Sliding-window state
  timestamps: number[];
  // Reactive signal — current remaining units
  remaining: ReturnType<typeof signal<number>>;
  timerId?: ReturnType<typeof setTimeout>;
  // Hydration and background write coordination
  generation: number;
  hydrationPromise: Promise<void> | null;
  dirty: boolean;
  writeScheduled: boolean;
  writePromise: Promise<void> | null;
}

/**
 * Client-side rate limiter with per-key policies. Use to protect the user's own backend
 * from accidental bursts (search-as-you-type, button mashing, automated retries) or to
 * pace client-side operations.
 *
 * Two policies are supported:
 * - **Token bucket**: smooth rate limiting with burst capacity.
 * - **Sliding window**: strict max operations per time window.
 *
 * Unknown keys are fail-open: `canExecute` returns `true`, `consume` is a no-op. Register
 * policies explicitly with {@link configure} or via the `RATE_LIMITER_CONFIG` token.
 *
 * All state is kept in memory for the lifetime of the service instance — cross-tab
 * synchronization is out of scope for v1.
 *
 * @example
 * rateLimiter.configure('search', { type: 'token-bucket', capacity: 5, refillPerSecond: 1 });
 *
 * async search(query: string) {
 *   await rateLimiter.consume('search'); // throws RateLimitExceededError when exhausted
 *   return this.api.search(query);
 * }
 */
@Injectable()
export class RateLimiterService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly ngZone = inject(NgZone, { optional: true });
  private readonly secureStorage = inject(SecureStorageService, { optional: true });

  private readonly buckets = new Map<string, BucketState>();
  private nextGeneration = 0;

  constructor() {
    const config = inject(RATE_LIMITER_CONFIG, { optional: true });
    if (config?.defaults) {
      for (const [key, policy] of Object.entries(config.defaults)) {
        void this.configure(key, policy);
      }
    }
    this.destroyRef.onDestroy(() => {
      const dirtySnapshots: Array<{
        key: string;
        bucket: BucketState;
        snapshot: PersistedState;
      }> = [];

      for (const [key, bucket] of this.buckets.entries()) {
        if (bucket.timerId) {
          clearTimeout(bucket.timerId);
          bucket.timerId = undefined;
        }
        if (bucket.dirty) {
          const storageType = bucket.policy.storage ?? 'memory';
          if (storageType !== 'memory') {
            bucket.dirty = false;
            dirtySnapshots.push({
              key,
              bucket,
              snapshot: this.createSnapshot(bucket),
            });
          }
        }
      }

      for (const { key, bucket, snapshot } of dirtySnapshots) {
        if (bucket.writePromise) {
          void bucket.writePromise.then(() =>
            this.writeSnapshotToStorage(key, bucket.policy, snapshot),
          );
        } else {
          void this.writeSnapshotToStorage(key, bucket.policy, snapshot);
        }
      }

      this.buckets.clear();
    });
  }

  /**
   * Registers or updates the policy for `key`. Re-configuring an existing key resets its state.
   */
  async configure(key: string, policy: RateLimitPolicy): Promise<void> {
    validatePolicy(policy);

    const existing = this.buckets.get(key);
    if (existing) {
      if (existing.timerId) {
        clearTimeout(existing.timerId);
        existing.timerId = undefined;
      }
      existing.dirty = false;
      existing.generation = ++this.nextGeneration;
    }

    const now = Date.now();
    const initialRemaining = policy.type === 'token-bucket' ? policy.capacity : policy.max;
    const generation = ++this.nextGeneration;

    const bucket: BucketState = {
      policy,
      tokens: policy.type === 'token-bucket' ? policy.capacity : 0,
      lastRefillAt: now,
      timestamps: [],
      remaining: signal(initialRemaining),
      generation,
      hydrationPromise: null,
      dirty: false,
      writeScheduled: false,
      writePromise: null,
    };

    this.buckets.set(key, bucket);

    const storageType = policy.storage ?? 'memory';
    if (storageType !== 'memory') {
      const hydration = (async () => {
        if (existing?.writePromise) {
          await existing.writePromise.catch(() => {});
        }
        if (this.buckets.get(key) !== bucket || bucket.generation !== generation) {
          return;
        }

        await this.loadPersistedState(key, bucket, generation);
        if (this.buckets.get(key) !== bucket || bucket.generation !== generation) {
          return;
        }

        const loadTime = Date.now();
        if (bucket.policy.type === 'token-bucket') {
          this.refillTokenBucket(bucket, loadTime);
        } else {
          const windowStart = loadTime - bucket.policy.windowMs;
          bucket.timestamps = bucket.timestamps.filter((t) => t > windowStart);
          bucket.remaining.set(bucket.policy.max - bucket.timestamps.length);
        }

        this.scheduleAutoRefill(key, bucket);
      })().finally(() => {
        if (bucket.hydrationPromise === hydration) {
          bucket.hydrationPromise = null;
        }
      });

      bucket.hydrationPromise = hydration;
      await hydration;
      return;
    }

    this.scheduleAutoRefill(key, bucket);
  }

  /**
   * Attempts to consume `tokens` units from the bucket. Resolves on success; rejects with
   * {@link RateLimitExceededError} when the bucket is exhausted.
   *
   * For undeclared keys, this method resolves immediately without consuming anything
   * (fail-open behaviour — intentional to avoid silent failures when a policy is missing).
   */
  async consume(key: string, tokens = 1): Promise<void> {
    let bucket = this.buckets.get(key);
    if (!bucket) return;

    while (bucket.hydrationPromise) {
      await bucket.hydrationPromise;
      bucket = this.buckets.get(key);
      if (!bucket) return;
    }

    this.consumeSync(key, bucket, tokens);
  }

  private consumeSync(key: string, bucket: BucketState, tokens: number): void {
    const now = Date.now();

    if (bucket.policy.type === 'token-bucket') {
      this.refillTokenBucket(bucket, now);
      if (tokens > bucket.policy.capacity) {
        throw new RateLimitExceededError(key, Infinity);
      }
      if (bucket.tokens < tokens) {
        const deficit = tokens - bucket.tokens;
        const retryAfterMs = Math.ceil((deficit / bucket.policy.refillPerSecond) * 1000);
        throw new RateLimitExceededError(key, retryAfterMs);
      }
      bucket.tokens -= tokens;
      bucket.remaining.set(Math.floor(bucket.tokens));

      this.scheduleAutoRefill(key, bucket);
      this.schedulePersist(key, bucket);
      return;
    }

    // sliding-window
    const windowStart = now - bucket.policy.windowMs;
    bucket.timestamps = bucket.timestamps.filter((t) => t > windowStart);
    if (bucket.timestamps.length + tokens > bucket.policy.max) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryAfterMs = Math.max(0, oldest + bucket.policy.windowMs - now);
      throw new RateLimitExceededError(key, retryAfterMs);
    }
    for (let i = 0; i < tokens; i++) bucket.timestamps.push(now);
    bucket.remaining.set(bucket.policy.max - bucket.timestamps.length);

    this.scheduleAutoRefill(key, bucket);
    this.schedulePersist(key, bucket);
  }

  /**
   * Reactive signal indicating whether a single unit can be consumed from `key` right now.
   * For undeclared keys, returns `signal(true)`.
   */
  canExecute(key: string): Signal<boolean> {
    const bucket = this.buckets.get(key);
    if (!bucket) return signal(true).asReadonly();
    return computed(() => bucket.remaining() >= 1);
  }

  /**
   * Reactive signal holding the remaining capacity for `key`.
   * For undeclared keys, returns `signal(Infinity)`.
   */
  remaining(key: string): Signal<number> {
    const bucket = this.buckets.get(key);
    if (!bucket) return signal(Number.POSITIVE_INFINITY).asReadonly();
    return bucket.remaining.asReadonly();
  }

  /**
   * Flushes pending background persistence writes for `key`, or for all configured keys
   * when `key` is omitted.
   */
  async flush(key?: string): Promise<void> {
    if (key !== undefined) {
      const bucket = this.buckets.get(key);
      if (!bucket) return;
      await this.flushBucket(key, bucket);
      return;
    }

    const entries = Array.from(this.buckets.entries());
    await Promise.all(entries.map(([k, bucket]) => this.flushBucket(k, bucket)));
  }

  /**
   * Resets the counter for `key` to its maximum. No-op for undeclared keys.
   */
  async reset(key: string): Promise<void> {
    const bucket = this.buckets.get(key);
    if (!bucket) return;

    if (bucket.timerId) {
      clearTimeout(bucket.timerId);
      bucket.timerId = undefined;
    }

    const resetGeneration = ++this.nextGeneration;
    bucket.generation = resetGeneration;
    bucket.dirty = false;

    bucket.timestamps = [];
    if (bucket.policy.type === 'token-bucket') {
      bucket.tokens = bucket.policy.capacity;
      bucket.lastRefillAt = Date.now();
      bucket.remaining.set(bucket.policy.capacity);
    } else {
      bucket.remaining.set(bucket.policy.max);
    }

    const inFlightWrite = bucket.writePromise;
    if (inFlightWrite) {
      await inFlightWrite.catch(() => {});
    }

    if (this.buckets.get(key) !== bucket || bucket.generation !== resetGeneration) {
      return;
    }

    const storageType = bucket.policy.storage ?? 'memory';
    if (storageType !== 'memory') {
      const storageKey = `rate-limit:${key}`;
      try {
        if (storageType === 'secure') {
          if (this.secureStorage) {
            await this.secureStorage.remove(storageKey);
          }
        } else if (typeof window !== 'undefined') {
          const storage = storageType === 'local' ? window.localStorage : window.sessionStorage;
          storage.removeItem(storageKey);
        }
      } catch {
        // Ignore storage removal errors in restricted or quota-exceeded environments
      }
    }

    if (bucket.dirty && this.buckets.get(key) === bucket && bucket.generation === resetGeneration) {
      this.schedulePersist(key, bucket);
    }
  }

  private async flushBucket(key: string, bucket: BucketState): Promise<void> {
    while (true) {
      if (bucket.hydrationPromise) {
        await bucket.hydrationPromise;
      }
      if (bucket.writePromise) {
        await bucket.writePromise;
      }
      if (!bucket.dirty || this.buckets.get(key) !== bucket) {
        return;
      }
      await this.startWriteLoop(key, bucket);
    }
  }

  private schedulePersist(key: string, bucket: BucketState): void {
    const storageType = bucket.policy.storage ?? 'memory';
    if (storageType === 'memory') return;

    bucket.dirty = true;
    if (bucket.writeScheduled || bucket.writePromise) {
      return;
    }

    bucket.writeScheduled = true;
    const scheduledGeneration = bucket.generation;
    queueMicrotask(() => {
      bucket.writeScheduled = false;
      if (this.buckets.get(key) !== bucket || bucket.generation !== scheduledGeneration) {
        return;
      }
      if (!bucket.dirty || bucket.writePromise) {
        return;
      }
      void this.startWriteLoop(key, bucket);
    });
  }

  private startWriteLoop(key: string, bucket: BucketState): Promise<void> {
    if (bucket.writePromise) {
      return bucket.writePromise;
    }

    const loopPromise = (async () => {
      while (bucket.dirty && this.buckets.get(key) === bucket) {
        const writeGeneration = bucket.generation;
        bucket.dirty = false;

        const snapshot = this.createSnapshot(bucket);
        await this.savePersistedState(key, bucket, snapshot, writeGeneration);

        if (this.buckets.get(key) !== bucket || bucket.generation !== writeGeneration) {
          return;
        }
      }
    })().finally(() => {
      if (bucket.writePromise === loopPromise) {
        bucket.writePromise = null;
      }
    });

    bucket.writePromise = loopPromise;
    return loopPromise;
  }

  private createSnapshot(bucket: BucketState): PersistedState {
    return bucket.policy.type === 'token-bucket'
      ? { tokens: bucket.tokens, lastRefillAt: bucket.lastRefillAt }
      : { timestamps: [...bucket.timestamps] };
  }

  private async loadPersistedState(
    key: string,
    bucket: BucketState,
    expectedGeneration: number,
  ): Promise<void> {
    const storageType = bucket.policy.storage ?? 'memory';
    if (storageType === 'memory') return;

    const storageKey = `rate-limit:${key}`;
    let state: PersistedState | null = null;

    try {
      if (storageType === 'secure') {
        if (this.secureStorage) {
          state = await this.secureStorage.get<PersistedState>(storageKey);
        }
      } else if (typeof window !== 'undefined') {
        const storage = storageType === 'local' ? window.localStorage : window.sessionStorage;
        const raw = storage.getItem(storageKey);
        if (raw) {
          state = JSON.parse(raw);
        }
      }
    } catch {
      // Ignore storage read errors in restricted or corrupted environments
    }

    if (this.buckets.get(key) !== bucket || bucket.generation !== expectedGeneration) {
      return;
    }

    if (state) {
      if (bucket.policy.type === 'token-bucket') {
        if (typeof state.tokens === 'number') {
          bucket.tokens = state.tokens;
        }
        if (typeof state.lastRefillAt === 'number') {
          bucket.lastRefillAt = state.lastRefillAt;
        }
        bucket.remaining.set(Math.floor(bucket.tokens));
      } else {
        if (Array.isArray(state.timestamps)) {
          bucket.timestamps = state.timestamps;
        }
        bucket.remaining.set(bucket.policy.max - bucket.timestamps.length);
      }
    }
  }

  private async savePersistedState(
    key: string,
    bucket: BucketState,
    state: PersistedState,
    expectedGeneration: number,
  ): Promise<void> {
    if (this.buckets.get(key) !== bucket || bucket.generation !== expectedGeneration) {
      return;
    }
    await this.writeSnapshotToStorage(key, bucket.policy, state);
  }

  private async writeSnapshotToStorage(
    key: string,
    policy: RateLimitPolicy,
    state: PersistedState,
  ): Promise<void> {
    const storageType = policy.storage ?? 'memory';
    if (storageType === 'memory') return;

    const storageKey = `rate-limit:${key}`;

    try {
      if (storageType === 'secure') {
        if (this.secureStorage) {
          await this.secureStorage.set(storageKey, state);
        }
      } else if (typeof window !== 'undefined') {
        const storage = storageType === 'local' ? window.localStorage : window.sessionStorage;
        storage.setItem(storageKey, JSON.stringify(state));
      }
    } catch {
      // Ignore storage write errors in restricted or quota-exceeded environments
    }
  }

  private refillTokenBucket(bucket: BucketState, now: number): void {
    if (bucket.policy.type !== 'token-bucket') return;

    const elapsedSec = (now - bucket.lastRefillAt) / 1000;
    if (elapsedSec <= 0) return;

    const refilled = elapsedSec * bucket.policy.refillPerSecond;
    bucket.tokens = Math.min(bucket.policy.capacity, bucket.tokens + refilled);
    bucket.lastRefillAt = now;
    bucket.remaining.set(Math.floor(bucket.tokens));
  }

  private scheduleAutoRefill(key: string, bucket: BucketState): void {
    if (bucket.timerId) {
      clearTimeout(bucket.timerId);
      bucket.timerId = undefined;
    }

    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const now = Date.now();
    const runOutside = <T>(fn: () => T): T =>
      this.ngZone ? this.ngZone.runOutsideAngular(fn) : fn();

    if (bucket.policy.type === 'token-bucket') {
      if (bucket.tokens >= bucket.policy.capacity) {
        return;
      }

      const currentFloor = Math.floor(bucket.tokens);
      const nextInteger = currentFloor + 1;
      const deficit = nextInteger - bucket.tokens;
      const timeToNextTokenMs = Math.max(
        10,
        Math.ceil((deficit / bucket.policy.refillPerSecond) * 1000),
      );

      bucket.timerId = runOutside(() =>
        setTimeout(() => {
          const tNow = Date.now();
          this.refillTokenBucket(bucket, tNow);
          this.scheduleAutoRefill(key, bucket);
        }, timeToNextTokenMs),
      );
    } else {
      // sliding-window
      const windowStart = now - bucket.policy.windowMs;
      bucket.timestamps = bucket.timestamps.filter((t) => t > windowStart);
      bucket.remaining.set(bucket.policy.max - bucket.timestamps.length);

      if (bucket.timestamps.length === 0) {
        return;
      }

      const oldest = bucket.timestamps[0];
      const timeToExpiryMs = Math.max(10, oldest + bucket.policy.windowMs - now);

      bucket.timerId = runOutside(() =>
        setTimeout(() => {
          this.scheduleAutoRefill(key, bucket);
        }, timeToExpiryMs),
      );
    }
  }
}

function validatePolicy(policy: RateLimitPolicy): void {
  if (policy.type === 'token-bucket') {
    if (policy.capacity <= 0 || policy.refillPerSecond <= 0) {
      throw new RangeError('Token-bucket policy requires capacity > 0 and refillPerSecond > 0');
    }
    return;
  }

  if (policy.max <= 0 || policy.windowMs <= 0) {
    throw new RangeError('Sliding-window policy requires max > 0 and windowMs > 0');
  }
}
