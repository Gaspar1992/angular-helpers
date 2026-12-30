import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, PLATFORM_ID, type Signal, inject, signal } from '@angular/core';
import type {
  AiAvailability,
  AiPromptMessage,
  AiProvider,
  AiProviderKind,
  AiRegisteredProvider,
  AiRoutingPolicy,
  AiSession,
  AiSessionOptions,
  LanguageModelOptions,
} from '../models/ai.types';
import {
  AI_BUILT_IN_PROVIDER,
  AI_FALLBACK_PROVIDER,
  AI_PROVIDERS,
  AI_ROUTING_POLICY,
} from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { buildAvailabilityOptions, buildSessionOptions } from './ai-session-options';

export interface AiSessionControllerDeps {
  readonly callerName: string;
  readonly options: LanguageModelOptions;
  readonly platformId: object;
  readonly destroyRef: DestroyRef;
  readonly builtInProvider: AiProvider | null;
  readonly fallbackProvider: AiProvider | null;
  readonly registeredProviders: readonly AiRegisteredProvider[] | null;
  readonly routingPolicy: AiRoutingPolicy | null;
  readonly toolRegistry: AiToolRegistry | null;
  readonly onDestroyCallback?: () => void;
  readonly onSessionCreated?: (session: AiSession) => void;
  readonly initialProvider?: AiRegisteredProvider | null;
  readonly initialSession?: AiSession | null;
  readonly initialAvailability?: AiAvailability;
  readonly initialProviderKind?: AiProviderKind;
  readonly initialProviderId?: string | null;
}

export interface ClonedAiSession {
  readonly session: AiSession;
  readonly provider: AiRegisteredProvider;
}

export interface AiSessionController {
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly activeProviderId: Signal<string | null>;
  readonly downloadProgress: Signal<number | null>;
  ensureSession(initialPrompts?: readonly AiPromptMessage[]): Promise<AiSession>;
  acquireIsolatedSession(signal?: AbortSignal): Promise<AiSession>;
  abortPendingSession(): void;
  resetSession(): void;
  cloneSession(): Promise<ClonedAiSession>;
  getActiveSession(): AiSession | null;
  destroy(): void;
  isDestroyed(): boolean;
}

export function isAbortError(err: unknown): boolean {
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

export function createAbortError(signal: AbortSignal): unknown {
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

function availabilityRank(status: AiAvailability): number {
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

function collectRegisteredProviders(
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

function orderCandidates(
  providers: readonly AiRegisteredProvider[],
  options: LanguageModelOptions,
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
 * Internal factory creating an `AiSessionController` from pre-resolved DI dependencies.
 * Used directly by `injectLanguageModel()` (including `clone()` outside an injection context)
 * and via `createAiSessionController()`.
 */
export function createAiSessionControllerFromDeps(
  deps: AiSessionControllerDeps,
): AiSessionController {
  const {
    callerName,
    options,
    platformId,
    destroyRef,
    builtInProvider,
    fallbackProvider,
    registeredProviders,
    routingPolicy,
    toolRegistry,
    onDestroyCallback,
    onSessionCreated,
  } = deps;

  const availability = signal<AiAvailability>(deps.initialAvailability ?? 'unavailable');
  const providerKind = signal<AiProviderKind>(deps.initialProviderKind ?? 'none');
  const activeProviderId = signal<string | null>(
    deps.initialProviderId ?? deps.initialProvider?.id ?? null,
  );
  const downloadProgress = signal<number | null>(null);

  let activeProvider: AiRegisteredProvider | null = deps.initialProvider ?? null;
  let activeSession: AiSession | null = deps.initialSession ?? null;
  let pendingProvider: Promise<AiRegisteredProvider | null> | null = null;
  let pendingSession: Promise<AiSession> | null = null;
  let sessionAbortController: AbortController | null = null;
  let sessionEpoch = 0;
  let destroyed = false;

  const isBrowser = isPlatformBrowser(platformId);
  const availabilityOpts = buildAvailabilityOptions(options);
  const allProviders = collectRegisteredProviders(
    builtInProvider,
    fallbackProvider,
    registeredProviders,
  );
  const effectivePolicy: AiRoutingPolicy =
    options.routingPolicy ?? routingPolicy ?? 'built-in-first';
  const isReadyFirst = options.provider === undefined && effectivePolicy === 'ready-first';

  function probeAvailability(provider: AiProvider): Promise<AiAvailability> {
    return availabilityOpts ? provider.availability(availabilityOpts) : provider.availability();
  }

  async function resolveFromCandidates(
    candidates: readonly AiRegisteredProvider[],
    readyFirst: boolean,
    epoch: number,
  ): Promise<{ readonly entry: AiRegisteredProvider; readonly status: AiAvailability } | null> {
    let firstProbeError: unknown;
    let hasProbeError = false;
    let best: { readonly entry: AiRegisteredProvider; readonly status: AiAvailability } | null =
      null;

    for (const candidate of candidates) {
      if (destroyed || epoch !== sessionEpoch) {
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

      if (destroyed || epoch !== sessionEpoch) {
        return null;
      }

      if (status === 'unavailable') {
        continue;
      }

      if (!readyFirst) {
        return { entry: candidate, status };
      }

      if (status === 'available') {
        return { entry: candidate, status };
      }

      if (!best || availabilityRank(status) > availabilityRank(best.status)) {
        best = { entry: candidate, status };
      }
    }

    if (best) {
      return best;
    }

    if (hasProbeError) {
      throw firstProbeError;
    }

    return null;
  }

  function resolveProvider(): Promise<AiRegisteredProvider | null> {
    if (destroyed) {
      return Promise.resolve(null);
    }

    if (!isBrowser) {
      availability.set('unavailable');
      providerKind.set('none');
      activeProviderId.set(null);
      return Promise.resolve(null);
    }

    if (pendingProvider) {
      return pendingProvider;
    }

    const candidates = orderCandidates(allProviders, options, routingPolicy);
    if (candidates.length === 0) {
      availability.set('unavailable');
      providerKind.set('none');
      activeProviderId.set(null);
      activeProvider = null;
      return Promise.resolve(null);
    }

    const epoch = sessionEpoch;
    const probe = (async (): Promise<AiRegisteredProvider | null> => {
      let firstProbeError: unknown;
      let hasProbeError = false;
      let best: { readonly entry: AiRegisteredProvider; readonly status: AiAvailability } | null =
        null;

      for (const candidate of candidates) {
        if (destroyed || epoch !== sessionEpoch) {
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

        if (destroyed || epoch !== sessionEpoch) {
          return null;
        }

        if (status === 'unavailable') {
          continue;
        }

        if (!isReadyFirst || status === 'available') {
          availability.set(status);
          providerKind.set(candidate.provider.kind);
          activeProviderId.set(candidate.id);
          activeProvider = candidate;
          return candidate;
        }

        if (!best || availabilityRank(status) > availabilityRank(best.status)) {
          best = { entry: candidate, status };
        }
      }

      if (destroyed || epoch !== sessionEpoch) {
        return null;
      }

      if (best) {
        availability.set(best.status);
        providerKind.set(best.entry.provider.kind);
        activeProviderId.set(best.entry.id);
        activeProvider = best.entry;
        return best.entry;
      }

      if (hasProbeError) {
        throw firstProbeError;
      }

      availability.set('unavailable');
      providerKind.set('none');
      activeProviderId.set(null);
      activeProvider = null;
      return null;
    })();

    pendingProvider = probe;
    const clearPendingProvider = (): void => {
      if (pendingProvider === probe) {
        pendingProvider = null;
      }
    };
    probe.then(clearPendingProvider, clearPendingProvider);
    return probe;
  }

  async function createSessionWithFailover(
    primary: AiRegisteredProvider,
    sessionOptions: AiSessionOptions,
    epoch: number,
    abortController: AbortController,
  ): Promise<{ readonly session: AiSession; readonly entry: AiRegisteredProvider }> {
    const attemptCreate = (entry: AiRegisteredProvider): Promise<AiSession> =>
      entry.provider.createSession(sessionOptions, (percent) => {
        if (destroyed || epoch !== sessionEpoch || abortController.signal.aborted) {
          return;
        }
        downloadProgress.set(percent);
        availability.set(percent >= 100 ? 'available' : 'downloading');
      });

    let firstError: unknown;
    try {
      const session = await attemptCreate(primary);
      return { session, entry: primary };
    } catch (err) {
      firstError = err;
    }

    if (destroyed) {
      throw new Error(`${callerName}: handle was destroyed during session creation.`);
    }
    if (epoch !== sessionEpoch) {
      throw new Error(`${callerName}: session was reset during session creation.`);
    }
    if (abortController.signal.aborted) {
      throw createAbortError(abortController.signal);
    }
    if (isAbortError(firstError)) {
      throw firstError;
    }

    // Explicit provider pinning does not fail over to other providers.
    if (options.provider !== undefined) {
      throw firstError;
    }

    const remaining = orderCandidates(allProviders, options, routingPolicy).filter(
      (candidate) => candidate.id !== primary.id,
    );

    if (remaining.length === 0) {
      throw firstError;
    }

    let lastError: unknown = firstError;
    let pool = remaining;

    while (pool.length > 0) {
      let next: { readonly entry: AiRegisteredProvider; readonly status: AiAvailability } | null;
      try {
        next = await resolveFromCandidates(pool, isReadyFirst, epoch);
      } catch {
        break;
      }

      if (destroyed) {
        throw new Error(`${callerName}: handle was destroyed during session creation.`);
      }
      if (epoch !== sessionEpoch) {
        throw new Error(`${callerName}: session was reset during session creation.`);
      }
      if (abortController.signal.aborted) {
        throw createAbortError(abortController.signal);
      }

      if (!next) {
        break;
      }

      pool = pool.filter((candidate) => candidate.id !== next.entry.id);
      downloadProgress.set(null);
      availability.set(next.status);
      providerKind.set(next.entry.provider.kind);
      activeProviderId.set(next.entry.id);

      try {
        const session = await attemptCreate(next.entry);
        return { session, entry: next.entry };
      } catch (err) {
        if (destroyed) {
          throw new Error(`${callerName}: handle was destroyed during session creation.`);
        }
        if (epoch !== sessionEpoch) {
          throw new Error(`${callerName}: session was reset during session creation.`);
        }
        if (abortController.signal.aborted) {
          throw createAbortError(abortController.signal);
        }
        if (isAbortError(err)) {
          throw err;
        }
        lastError = err;
      }
    }

    throw lastError;
  }

  function ensureSession(initialPrompts?: readonly AiPromptMessage[]): Promise<AiSession> {
    if (destroyed) {
      return Promise.reject(new Error(`${callerName}: handle has been destroyed.`));
    }
    if (activeSession) {
      return Promise.resolve(activeSession);
    }
    if (pendingSession) {
      return pendingSession;
    }

    const epoch = sessionEpoch;
    const abortController = new AbortController();
    sessionAbortController = abortController;

    const creation = (async (): Promise<AiSession> => {
      const provider = activeProvider ?? (await resolveProvider());
      if (destroyed) {
        throw new Error(`${callerName}: handle was destroyed during session creation.`);
      }
      if (epoch !== sessionEpoch) {
        throw new Error(`${callerName}: session was reset during session creation.`);
      }
      if (abortController.signal.aborted) {
        throw createAbortError(abortController.signal);
      }
      if (!provider) {
        throw new Error('No AI provider is available in the current environment.');
      }

      const sessionOptions = buildSessionOptions(options, toolRegistry, {
        ...(initialPrompts !== undefined ? { initialPrompts } : {}),
        signal: abortController.signal,
      });

      const { session, entry } = await createSessionWithFailover(
        provider,
        sessionOptions,
        epoch,
        abortController,
      );

      if (destroyed) {
        session.destroy();
        throw new Error(`${callerName}: handle was destroyed during session creation.`);
      }
      if (epoch !== sessionEpoch) {
        session.destroy();
        throw new Error(`${callerName}: session was reset during session creation.`);
      }
      if (abortController.signal.aborted) {
        session.destroy();
        throw createAbortError(abortController.signal);
      }

      activeProvider = entry;
      activeSession = session;
      providerKind.set(entry.provider.kind);
      activeProviderId.set(entry.id);
      availability.set('available');
      onSessionCreated?.(session);
      return session;
    })();

    pendingSession = creation;
    const clearPendingSession = (): void => {
      if (pendingSession === creation) {
        pendingSession = null;
      }
      if (sessionAbortController === abortController) {
        sessionAbortController = null;
      }
    };
    creation.then(clearPendingSession, clearPendingSession);
    return creation;
  }

  function abortPendingSession(): void {
    sessionAbortController?.abort();
    sessionAbortController = null;
    pendingSession = null;
  }

  function resetSession(): void {
    sessionEpoch += 1;
    sessionAbortController?.abort();
    sessionAbortController = null;
    pendingSession = null;
    pendingProvider = null;
    activeSession?.destroy();
    activeSession = null;
    activeProvider = null;
    downloadProgress.set(null);

    if (isBrowser && !destroyed) {
      void resolveProvider().catch(() => undefined);
    }
  }

  async function cloneSession(): Promise<ClonedAiSession> {
    if (destroyed) {
      throw new Error(`${callerName}: handle has been destroyed.`);
    }

    const provider = activeProvider ?? (await resolveProvider());
    if (destroyed) {
      throw new Error(`${callerName}: handle has been destroyed.`);
    }
    if (!provider) {
      throw new Error('No AI provider is available in the current environment.');
    }

    if (activeSession && typeof activeSession.clone === 'function') {
      const cloned = await activeSession.clone();
      if (destroyed) {
        cloned.destroy();
        throw new Error(`${callerName}: handle was destroyed during session clone.`);
      }
      return { session: cloned, provider };
    }

    const epoch = sessionEpoch;
    const abortController = new AbortController();
    const sessionOptions = buildSessionOptions(options, toolRegistry, {
      signal: abortController.signal,
    });
    const created = await createSessionWithFailover(
      provider,
      sessionOptions,
      epoch,
      abortController,
    );
    if (destroyed) {
      created.session.destroy();
      throw new Error(`${callerName}: handle was destroyed during session clone.`);
    }
    return { session: created.session, provider: created.entry };
  }

  async function acquireIsolatedSession(signal?: AbortSignal): Promise<AiSession> {
    if (destroyed) {
      throw new Error(`${callerName}: handle has been destroyed.`);
    }
    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    const baseSession = await ensureSession();
    if (destroyed) {
      throw new Error(`${callerName}: handle was destroyed during session acquisition.`);
    }
    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    if (typeof baseSession.clone === 'function') {
      const cloned = await baseSession.clone(signal ? { signal } : undefined);
      if (destroyed) {
        cloned.destroy();
        throw new Error(`${callerName}: handle was destroyed during session clone.`);
      }
      if (signal?.aborted) {
        cloned.destroy();
        throw createAbortError(signal);
      }
      return cloned;
    }

    // Provider omits clone(): detach an unused cached session on first acquisition so
    // prepare() or downloadable reload() does not incur a duplicate createSession() call,
    // while subsequent acquisitions create fresh isolated sessions.
    if (activeSession === baseSession) {
      activeSession = null;
      return baseSession;
    }

    const provider = activeProvider ?? (await resolveProvider());
    if (destroyed) {
      throw new Error(`${callerName}: handle has been destroyed.`);
    }
    if (signal?.aborted) {
      throw createAbortError(signal);
    }
    if (!provider) {
      throw new Error('No AI provider is available in the current environment.');
    }

    const epoch = sessionEpoch;
    const abortController = new AbortController();
    const onAbort = (): void => {
      abortController.abort(signal?.reason);
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const sessionOptions = buildSessionOptions(options, toolRegistry, {
        signal: abortController.signal,
      });
      const created = await createSessionWithFailover(
        provider,
        sessionOptions,
        epoch,
        abortController,
      );
      if (destroyed) {
        created.session.destroy();
        throw new Error(`${callerName}: handle was destroyed during session creation.`);
      }
      if (signal?.aborted) {
        created.session.destroy();
        throw createAbortError(signal);
      }
      return created.session;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    sessionEpoch += 1;
    sessionAbortController?.abort();
    sessionAbortController = null;
    pendingSession = null;
    pendingProvider = null;
    onDestroyCallback?.();
    activeSession?.destroy();
    activeSession = null;
    activeProvider = null;
  }

  if (isBrowser && !deps.initialSession) {
    void resolveProvider().catch(() => undefined);
  }

  destroyRef.onDestroy(() => {
    destroy();
  });

  return {
    availability: availability.asReadonly(),
    providerKind: providerKind.asReadonly(),
    activeProviderId: activeProviderId.asReadonly(),
    downloadProgress: downloadProgress.asReadonly(),
    ensureSession,
    acquireIsolatedSession,
    abortPendingSession,
    resetSession,
    cloneSession,
    getActiveSession: () => activeSession,
    destroy,
    isDestroyed: () => destroyed,
  };
}

/**
 * Shared internal session lifecycle controller for `injectLanguageModel`,
 * `injectChat`, and `injectStructuredObject`.
 *
 * Probes provider availability passively in the browser without creating a session,
 * preserving Chrome's user-gesture requirement and SSR safety.
 */
export function createAiSessionController(
  callerName: string,
  options: LanguageModelOptions,
  onDestroyCallback?: () => void,
): AiSessionController {
  return createAiSessionControllerFromDeps({
    callerName,
    options,
    platformId: inject(PLATFORM_ID),
    destroyRef: inject(DestroyRef),
    builtInProvider: inject(AI_BUILT_IN_PROVIDER, { optional: true }),
    fallbackProvider: inject(AI_FALLBACK_PROVIDER, { optional: true }),
    registeredProviders: inject(AI_PROVIDERS, { optional: true }),
    routingPolicy: inject(AI_ROUTING_POLICY, { optional: true }),
    toolRegistry: inject(AiToolRegistry, { optional: true }),
    onDestroyCallback,
  });
}
