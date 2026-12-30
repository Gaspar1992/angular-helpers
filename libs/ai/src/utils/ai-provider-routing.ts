import type {
  AiAvailability,
  AiProvider,
  AiRegisteredProvider,
  AiRoutingPolicy,
} from '../models/ai.types';

/** Per-handle provider routing overrides shared by core and task AI primitives. */
export interface AiProviderRoutingOptions {
  readonly provider?: string;
  readonly routingPolicy?: AiRoutingPolicy;
}

/** A candidate provider paired with its probed availability status. */
export interface ResolvedAiProviderCandidate {
  readonly entry: AiRegisteredProvider;
  readonly status: AiAvailability;
}

/** Result of creating a session with automatic failover across candidate providers. */
export interface CreatedAiProviderSession<Session> {
  readonly session: Session;
  readonly entry: AiRegisteredProvider;
}

/** Configuration for `createAiSessionWithFailover()`. */
export interface CreateAiSessionWithFailoverConfig<Session> {
  readonly primary: AiRegisteredProvider;
  readonly allProviders: readonly AiRegisteredProvider[];
  readonly routingOptions: AiProviderRoutingOptions;
  readonly defaultPolicy: AiRoutingPolicy | null;
  readonly signal: AbortSignal;
  readonly attemptCreate: (entry: AiRegisteredProvider) => Promise<Session>;
  readonly probeAvailability: (provider: AiProvider) => Promise<AiAvailability>;
  readonly checkLifecycleError: () => Error | null;
  readonly isAbortError?: (err: unknown) => boolean;
  readonly createAbortError?: (signal: AbortSignal) => unknown;
  readonly onFailoverCandidate?: (candidate: ResolvedAiProviderCandidate) => void;
}

function defaultIsAbortError(err: unknown): boolean {
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return err.name === 'AbortError';
  }
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'AbortError'
  );
}

function defaultCreateAbortError(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) {
    return signal.reason;
  }
  if (typeof DOMException === 'function') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

/**
 * Ranks normalized `AiAvailability` states for `'ready-first'` provider selection.
 */
export function aiAvailabilityRank(status: AiAvailability): number {
  switch (status) {
    case 'available':
      return 3;
    case 'downloading':
      return 2;
    case 'downloadable':
      return 1;
    default:
      return 0;
  }
}

/**
 * Merges legacy single-provider tokens (`AI_BUILT_IN_PROVIDER`, `AI_FALLBACK_PROVIDER`)
 * and multi-provider registrations (`AI_PROVIDERS`) into a deduplicated list by provider ID.
 */
export function collectRegisteredAiProviders(
  builtInProvider: AiProvider | null,
  fallbackProvider: AiProvider | null,
  registeredProviders: readonly AiRegisteredProvider[] | null,
): readonly AiRegisteredProvider[] {
  const byId = new Map<string, AiRegisteredProvider>();
  if (builtInProvider) {
    byId.set('built-in', { id: 'built-in', provider: builtInProvider });
  }
  if (fallbackProvider) {
    byId.set('fallback', { id: 'fallback', provider: fallbackProvider });
  }
  if (registeredProviders) {
    for (const entry of registeredProviders) {
      byId.set(entry.id, entry);
    }
  }
  return Array.from(byId.values());
}

/**
 * Returns `true` when availability ranking (`'ready-first'`) should be applied
 * during candidate probing.
 */
export function isReadyFirstRouting(
  options: AiProviderRoutingOptions,
  defaultPolicy: AiRoutingPolicy | null,
): boolean {
  const effectivePolicy: AiRoutingPolicy =
    options.routingPolicy ?? defaultPolicy ?? 'built-in-first';
  return options.provider === undefined && effectivePolicy === 'ready-first';
}

/**
 * Orders registered AI providers according to explicit provider pinning (`options.provider`),
 * per-handle `options.routingPolicy`, or the global `defaultPolicy`.
 */
export function orderAiProviderCandidates(
  providers: readonly AiRegisteredProvider[],
  options: AiProviderRoutingOptions,
  defaultPolicy: AiRoutingPolicy | null,
): readonly AiRegisteredProvider[] {
  if (options.provider !== undefined) {
    const match = providers.find((entry) => entry.id === options.provider);
    return match ? [match] : [];
  }

  const effectivePolicy: AiRoutingPolicy =
    options.routingPolicy ?? defaultPolicy ?? 'built-in-first';

  if (Array.isArray(effectivePolicy)) {
    const byId = new Map(providers.map((entry) => [entry.id, entry]));
    const ordered: AiRegisteredProvider[] = [];
    const seen = new Set<string>();
    for (const id of effectivePolicy) {
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);
      const entry = byId.get(id);
      if (entry) {
        ordered.push(entry);
      }
    }
    return ordered;
  }

  if (effectivePolicy === 'fallback-first') {
    return [
      ...providers.filter((entry) => entry.provider.kind !== 'built-in'),
      ...providers.filter((entry) => entry.provider.kind === 'built-in'),
    ];
  }

  return [
    ...providers.filter((entry) => entry.provider.kind === 'built-in'),
    ...providers.filter((entry) => entry.provider.kind !== 'built-in'),
  ];
}

/**
 * Passively probes candidate providers in order, selecting either the first non-unavailable
 * candidate or the highest-ranked candidate when `readyFirst` is enabled.
 */
export async function resolveAiProviderFromCandidates(
  candidates: readonly AiRegisteredProvider[],
  probeAvailability: (provider: AiProvider) => Promise<AiAvailability>,
  options: {
    readonly readyFirst: boolean;
    readonly isStale?: () => boolean;
    readonly onResolved?: (matched: ResolvedAiProviderCandidate | null) => void;
  },
): Promise<ResolvedAiProviderCandidate | null> {
  let firstProbeError: unknown;
  let hasProbeError = false;
  let best: ResolvedAiProviderCandidate | null = null;

  for (const candidate of candidates) {
    if (options.isStale?.()) {
      return null;
    }

    let status: AiAvailability;
    try {
      status = await probeAvailability(candidate.provider);
    } catch (err) {
      if (!hasProbeError) {
        firstProbeError = err;
        hasProbeError = true;
      }
      continue;
    }

    if (options.isStale?.()) {
      return null;
    }

    if (status === 'unavailable') {
      continue;
    }

    if (!options.readyFirst || status === 'available') {
      const matched: ResolvedAiProviderCandidate = { entry: candidate, status };
      options.onResolved?.(matched);
      return matched;
    }

    if (!best || aiAvailabilityRank(status) > aiAvailabilityRank(best.status)) {
      best = { entry: candidate, status };
    }
  }

  if (options.isStale?.()) {
    return null;
  }

  if (best) {
    options.onResolved?.(best);
    return best;
  }

  if (hasProbeError) {
    throw firstProbeError;
  }

  options.onResolved?.(null);
  return null;
}

/**
 * Attempts to create a session using `primary` and automatically fails over to
 * remaining eligible candidates on non-abort errors unless `routingOptions.provider` is pinned.
 */
export async function createAiSessionWithFailover<Session>(
  config: CreateAiSessionWithFailoverConfig<Session>,
): Promise<CreatedAiProviderSession<Session>> {
  const {
    primary,
    allProviders,
    routingOptions,
    defaultPolicy,
    signal,
    attemptCreate,
    probeAvailability,
    checkLifecycleError,
    onFailoverCandidate,
  } = config;

  const isAbort = config.isAbortError ?? defaultIsAbortError;
  const makeAbortError = config.createAbortError ?? defaultCreateAbortError;

  let firstError: unknown;
  try {
    const session = await attemptCreate(primary);
    return { session, entry: primary };
  } catch (err) {
    firstError = err;
  }

  const primaryLifecycleErr = checkLifecycleError();
  if (primaryLifecycleErr) {
    throw primaryLifecycleErr;
  }
  if (signal.aborted) {
    throw makeAbortError(signal);
  }
  if (isAbort(firstError)) {
    throw firstError;
  }

  // Explicit provider pinning does not fail over to other providers.
  if (routingOptions.provider !== undefined) {
    throw firstError;
  }

  const remaining = orderAiProviderCandidates(allProviders, routingOptions, defaultPolicy).filter(
    (candidate) => candidate.id !== primary.id,
  );

  if (remaining.length === 0) {
    throw firstError;
  }

  const readyFirst = isReadyFirstRouting(routingOptions, defaultPolicy);
  let lastError: unknown = firstError;
  let pool = remaining;

  while (pool.length > 0) {
    let next: ResolvedAiProviderCandidate | null;
    try {
      next = await resolveAiProviderFromCandidates(pool, probeAvailability, {
        readyFirst,
        isStale: () => checkLifecycleError() !== null,
      });
    } catch {
      break;
    }

    const probeLifecycleErr = checkLifecycleError();
    if (probeLifecycleErr) {
      throw probeLifecycleErr;
    }
    if (signal.aborted) {
      throw makeAbortError(signal);
    }

    if (!next) {
      break;
    }

    pool = pool.filter((candidate) => candidate.id !== next.entry.id);
    onFailoverCandidate?.(next);

    try {
      const session = await attemptCreate(next.entry);
      return { session, entry: next.entry };
    } catch (err) {
      const retryLifecycleErr = checkLifecycleError();
      if (retryLifecycleErr) {
        throw retryLifecycleErr;
      }
      if (signal.aborted) {
        throw makeAbortError(signal);
      }
      if (isAbort(err)) {
        throw err;
      }
      lastError = err;
    }
  }

  throw lastError;
}
