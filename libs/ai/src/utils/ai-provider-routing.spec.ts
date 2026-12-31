import { describe, expect, it, vi } from 'vitest';
import type { AiAvailability, AiProvider, AiRegisteredProvider } from '../models/ai.types';
import {
  aiAvailabilityRank,
  buildAiProbeAvailabilityOptions,
  collectRegisteredAiProviders,
  createAiProviderProbeManager,
  createAiSessionWithFailover,
  isReadyFirstRouting,
  orderAiProviderCandidates,
  resolveAiProviderFromCandidates,
} from './ai-provider-routing';

function makeProvider(
  kind: 'built-in' | 'fallback',
  availability: AiAvailability | (() => Promise<AiAvailability>) = 'available',
): AiProvider {
  return {
    kind,
    availability:
      typeof availability === 'function'
        ? vi.fn(availability)
        : vi.fn().mockResolvedValue(availability),
    createSession: vi.fn(),
  };
}

describe('ai-provider-routing', () => {
  describe('aiAvailabilityRank', () => {
    it('ranks available > downloading > downloadable > unavailable', () => {
      expect(aiAvailabilityRank('available')).toBeGreaterThan(aiAvailabilityRank('downloading'));
      expect(aiAvailabilityRank('downloading')).toBeGreaterThan(aiAvailabilityRank('downloadable'));
      expect(aiAvailabilityRank('downloadable')).toBeGreaterThan(aiAvailabilityRank('unavailable'));
    });
  });

  describe('collectRegisteredAiProviders', () => {
    it('merges legacy single providers and multi-provider entries with later IDs winning', () => {
      const legacyBuiltIn = makeProvider('built-in');
      const legacyFallback = makeProvider('fallback');
      const customFallbackOverride = makeProvider('fallback');
      const openai = makeProvider('fallback');

      const collected = collectRegisteredAiProviders(legacyBuiltIn, legacyFallback, [
        { id: 'fallback', provider: customFallbackOverride },
        { id: 'openai', provider: openai },
      ]);

      expect(collected.map((entry) => entry.id)).toEqual(['built-in', 'fallback', 'openai']);
      expect(collected[1]?.provider).toBe(customFallbackOverride);
    });
  });

  describe('isReadyFirstRouting', () => {
    it('returns true only when effective policy is ready-first and provider is not pinned', () => {
      expect(isReadyFirstRouting({}, 'ready-first')).toBe(true);
      expect(isReadyFirstRouting({ routingPolicy: 'ready-first' }, 'built-in-first')).toBe(true);
      expect(isReadyFirstRouting({ provider: 'openai' }, 'ready-first')).toBe(false);
      expect(isReadyFirstRouting({ routingPolicy: 'fallback-first' }, 'ready-first')).toBe(false);
      expect(isReadyFirstRouting({}, null)).toBe(false);
    });
  });

  describe('orderAiProviderCandidates', () => {
    const providers: readonly AiRegisteredProvider[] = [
      { id: 'built-in', provider: makeProvider('built-in') },
      { id: 'openai', provider: makeProvider('fallback') },
      { id: 'anthropic', provider: makeProvider('fallback') },
    ];

    it('orders built-in-first by default and fallback-first when requested', () => {
      expect(orderAiProviderCandidates(providers, {}, null).map((e) => e.id)).toEqual([
        'built-in',
        'openai',
        'anthropic',
      ]);
      expect(orderAiProviderCandidates(providers, {}, 'fallback-first').map((e) => e.id)).toEqual([
        'openai',
        'anthropic',
        'built-in',
      ]);
    });

    it('honors explicit ID arrays while deduplicating and ignoring unknown IDs', () => {
      const ordered = orderAiProviderCandidates(
        providers,
        { routingPolicy: ['unknown', 'anthropic', 'anthropic', 'openai'] },
        'built-in-first',
      );
      expect(ordered.map((e) => e.id)).toEqual(['anthropic', 'openai']);
    });

    it('pins a single provider when options.provider is set', () => {
      expect(
        orderAiProviderCandidates(providers, { provider: 'anthropic' }, 'built-in-first').map(
          (e) => e.id,
        ),
      ).toEqual(['anthropic']);
      expect(
        orderAiProviderCandidates(providers, { provider: 'missing' }, 'built-in-first'),
      ).toEqual([]);
    });
  });

  describe('resolveAiProviderFromCandidates', () => {
    it('selects highest-ranked candidate in ready-first mode and recovers from probe errors', async () => {
      const candidates: readonly AiRegisteredProvider[] = [
        {
          id: 'broken',
          provider: makeProvider('fallback', async () => {
            throw new Error('probe boom');
          }),
        },
        { id: 'downloadable', provider: makeProvider('built-in', 'downloadable') },
        { id: 'downloading', provider: makeProvider('fallback', 'downloading') },
      ];

      const resolved = await resolveAiProviderFromCandidates(
        candidates,
        (provider) => provider.availability(),
        { readyFirst: true },
      );

      expect(resolved?.entry.id).toBe('downloading');
      expect(resolved?.status).toBe('downloading');
    });

    it('throws the first probe error when all candidates fail probing', async () => {
      const candidates: readonly AiRegisteredProvider[] = [
        {
          id: 'p1',
          provider: makeProvider('fallback', async () => {
            throw new Error('first probe error');
          }),
        },
        {
          id: 'p2',
          provider: makeProvider('fallback', async () => {
            throw new Error('second probe error');
          }),
        },
      ];

      await expect(
        resolveAiProviderFromCandidates(candidates, (provider) => provider.availability(), {
          readyFirst: false,
        }),
      ).rejects.toThrow('first probe error');
    });

    it('stops early and returns null when isStale becomes true', async () => {
      let stale = false;
      const secondProvider = makeProvider('fallback', 'available');
      const candidates: readonly AiRegisteredProvider[] = [
        {
          id: 'p1',
          provider: makeProvider('built-in', async () => {
            stale = true;
            return 'unavailable';
          }),
        },
        { id: 'p2', provider: secondProvider },
      ];

      const resolved = await resolveAiProviderFromCandidates(
        candidates,
        (provider) => provider.availability(),
        { readyFirst: false, isStale: () => stale },
      );

      expect(resolved).toBeNull();
      expect(secondProvider.availability).not.toHaveBeenCalled();
    });
  });

  describe('buildAiProbeAvailabilityOptions', () => {
    it('returns baseOptions unchanged when signal is omitted and attaches signal non-enumerably when provided', () => {
      expect(buildAiProbeAvailabilityOptions()).toBeUndefined();
      const base = { model: 'gpt-4o-mini' };
      expect(buildAiProbeAvailabilityOptions(base)).toBe(base);

      const controller = new AbortController();
      const withSignal = buildAiProbeAvailabilityOptions(base, controller.signal);
      expect(withSignal).toEqual({ model: 'gpt-4o-mini' });
      expect(Object.keys(withSignal ?? {})).toEqual(['model']);
      expect(withSignal?.signal).toBe(controller.signal);

      const signalOnly = buildAiProbeAvailabilityOptions(undefined, controller.signal);
      expect(signalOnly).toEqual({});
      expect(Object.keys(signalOnly ?? {})).toEqual([]);
      expect(signalOnly?.signal).toBe(controller.signal);
    });
  });

  describe('createAiProviderProbeManager', () => {
    it('caches settled probe results, deduplicates in-flight probes, and tracks unavailable candidates', async () => {
      let resolveProbe!: (status: AiAvailability) => void;
      const availableProvider = makeProvider(
        'fallback',
        () =>
          new Promise<AiAvailability>((resolve) => {
            resolveProbe = resolve;
          }),
      );
      const unavailableProvider = makeProvider('fallback', 'unavailable');

      const manager = createAiProviderProbeManager({
        availabilityOptions: { model: 'claude-3-5-sonnet' },
        isDestroyed: () => false,
        getEpoch: () => 0,
      });

      const candA: AiRegisteredProvider = { id: 'a', provider: availableProvider };
      const candB: AiRegisteredProvider = { id: 'b', provider: unavailableProvider };
      const signal = manager.getSignal();

      // Concurrent probes for the same candidate share a single in-flight promise.
      const p1 = manager.probeCandidate(candA, 0, signal);
      const p2 = manager.probeCandidate(candA, 0, signal);
      expect(p1).toBe(p2);
      expect(availableProvider.availability).toHaveBeenCalledTimes(1);

      resolveProbe('available');
      expect(await p1).toBe('available');
      expect(await manager.probeCandidate(candA, 0, signal)).toBe('available');
      expect(availableProvider.availability).toHaveBeenCalledTimes(1);
      expect(manager.isCandidateExcluded(candA)).toBe(false);

      // Unavailable candidates are cached and reported as excluded.
      expect(await manager.probeCandidate(candB, 0, signal)).toBe('unavailable');
      expect(manager.isCandidateExcluded(candB)).toBe(true);

      // Clearing cache allows fresh re-probing.
      manager.clearCache();
      expect(manager.isCandidateExcluded(candB)).toBe(false);
      expect(await manager.probeCandidate(candB, 0, signal)).toBe('unavailable');
      expect(unavailableProvider.availability).toHaveBeenCalledTimes(2);
    });

    it('gates cache writes by epoch, destroy state, and abort signal, and cleans up rejected probes', async () => {
      let destroyed = false;
      let epoch = 0;
      let resolveStale!: (status: AiAvailability) => void;
      let attempt = 0;

      const provider = makeProvider('fallback', () => {
        attempt += 1;
        if (attempt === 1) {
          return new Promise<AiAvailability>((resolve) => {
            resolveStale = resolve;
          });
        }
        if (attempt === 2) {
          return Promise.reject(new Error('transient probe failure'));
        }
        return Promise.resolve('available');
      });

      const manager = createAiProviderProbeManager({
        isDestroyed: () => destroyed,
        getEpoch: () => epoch,
      });
      const candidate: AiRegisteredProvider = { id: 'p', provider };

      // 1. Epoch advances while probe is in flight -> result must not be cached.
      const sig1 = manager.getSignal();
      const stalePromise = manager.probeCandidate(candidate, epoch, sig1);
      epoch += 1;
      manager.abortActiveProbes();
      expect(sig1.aborted).toBe(true);

      // Fresh signal is allocated after abort.
      const sig2 = manager.getSignal();
      expect(sig2).not.toBe(sig1);
      expect(sig2.aborted).toBe(false);

      resolveStale('unavailable');
      await stalePromise;
      expect(manager.isCandidateExcluded(candidate)).toBe(false);

      // 2. Rejected probe clears in-flight map so a retry succeeds.
      await expect(manager.probeCandidate(candidate, epoch, sig2)).rejects.toThrow(
        'transient probe failure',
      );
      expect(await manager.probeCandidate(candidate, epoch, sig2)).toBe('available');
      expect(provider.availability).toHaveBeenCalledTimes(3);

      // 3. Reset aborts active signal and clears cache; destroyed manager does not cache.
      manager.reset();
      expect(sig2.aborted).toBe(true);
      destroyed = true;
      await manager.probeCandidate(candidate, epoch);
      expect(provider.availability).toHaveBeenCalledTimes(4);
    });
  });

  describe('createAiSessionWithFailover', () => {
    it('fails over across remaining eligible candidates on non-abort errors', async () => {
      const p1: AiRegisteredProvider = { id: 'primary', provider: makeProvider('fallback') };
      const p2: AiRegisteredProvider = {
        id: 'unavailable',
        provider: makeProvider('fallback', 'unavailable'),
      };
      const p3: AiRegisteredProvider = { id: 'backup', provider: makeProvider('fallback') };
      const onFailoverCandidate = vi.fn();
      const abortController = new AbortController();

      const result = await createAiSessionWithFailover<string>({
        primary: p1,
        allProviders: [p1, p2, p3],
        routingOptions: {},
        defaultPolicy: ['primary', 'unavailable', 'backup'],
        signal: abortController.signal,
        attemptCreate: async (entry) => {
          if (entry.id === 'primary') {
            throw new Error('primary failed');
          }
          return `session:${entry.id}`;
        },
        probeAvailability: (provider) => provider.availability(),
        checkLifecycleError: () => null,
        onFailoverCandidate,
      });

      expect(result.session).toBe('session:backup');
      expect(result.entry.id).toBe('backup');
      expect(onFailoverCandidate).toHaveBeenCalledTimes(1);
      expect(onFailoverCandidate).toHaveBeenCalledWith({ entry: p3, status: 'available' });
    });

    it('does not fail over when provider is pinned or when AbortError is thrown', async () => {
      const p1: AiRegisteredProvider = { id: 'primary', provider: makeProvider('fallback') };
      const p2: AiRegisteredProvider = { id: 'backup', provider: makeProvider('fallback') };
      const attemptCreate = vi.fn().mockRejectedValue(new Error('pinned failed'));
      const abortController = new AbortController();

      await expect(
        createAiSessionWithFailover<string>({
          primary: p1,
          allProviders: [p1, p2],
          routingOptions: { provider: 'primary' },
          defaultPolicy: ['primary', 'backup'],
          signal: abortController.signal,
          attemptCreate,
          probeAvailability: (provider) => provider.availability(),
          checkLifecycleError: () => null,
        }),
      ).rejects.toThrow('pinned failed');
      expect(attemptCreate).toHaveBeenCalledTimes(1);

      const abortAttempt = vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError'));
      await expect(
        createAiSessionWithFailover<string>({
          primary: p1,
          allProviders: [p1, p2],
          routingOptions: {},
          defaultPolicy: ['primary', 'backup'],
          signal: abortController.signal,
          attemptCreate: abortAttempt,
          probeAvailability: (provider) => provider.availability(),
          checkLifecycleError: () => null,
        }),
      ).rejects.toThrow('Cancelled');
      expect(abortAttempt).toHaveBeenCalledTimes(1);
    });
  });
});
