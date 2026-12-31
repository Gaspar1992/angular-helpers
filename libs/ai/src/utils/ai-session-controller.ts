import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, PLATFORM_ID, type Signal, inject, signal } from '@angular/core';
import type {
  AiAvailability,
  AiAvailabilityOptions,
  AiPromptMessage,
  AiProvider,
  AiProviderKind,
  AiProviderMiddleware,
  AiRegisteredProvider,
  AiRoutingPolicy,
  AiSession,
  AiSessionOptions,
  LanguageModelOptions,
} from '../models/ai.types';
import {
  AI_BUILT_IN_PROVIDER,
  AI_FALLBACK_PROVIDER,
  AI_MIDDLEWARE,
  AI_PROVIDERS,
  AI_ROUTING_POLICY,
} from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { applyDiAiMiddleware } from './ai-middleware';
import {
  type ResolvedAiProviderCandidate,
  collectRegisteredAiProviders,
  createAiSessionWithFailover,
  isReadyFirstRouting,
  orderAiProviderCandidates,
  resolveAiProviderFromCandidates,
} from './ai-provider-routing';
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
  readonly middlewares?: readonly AiProviderMiddleware[] | null;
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
  abortPendingSession(): void;
  resetSession(): void;

  acquireIsolatedSession(signal?: AbortSignal): Promise<AiSession>;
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
    middlewares,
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
  let pendingProvider: Promise<ResolvedAiProviderCandidate | null> | null = null;
  let pendingSession: Promise<AiSession> | null = null;
  let sessionAbortController: AbortController | null = null;
  let probeAbortController: AbortController | null = null;
  const probeCache = new Map<string, AiAvailability>();
  const inFlightProbes = new Map<string, Promise<AiAvailability>>();
  let sessionEpoch = 0;
  let destroyed = false;

  const isBrowser = isPlatformBrowser(platformId);
  const availabilityOpts = buildAvailabilityOptions(options);
  const rawProviders = collectRegisteredAiProviders(
    builtInProvider,
    fallbackProvider,
    registeredProviders,
  );
  const allProviders: readonly AiRegisteredProvider[] =
    middlewares && middlewares.length > 0
      ? rawProviders.map((entry) => ({
          id: entry.id,
          provider: applyDiAiMiddleware(entry.provider, middlewares, entry.id),
        }))
      : rawProviders;
  const isReadyFirst = isReadyFirstRouting(options, routingPolicy);

  function getOrCreateProbeAbortController(): AbortController {
    if (!probeAbortController || probeAbortController.signal.aborted) {
      probeAbortController = new AbortController();
    }
    return probeAbortController;
  }

  function abortActiveProbes(): void {
    probeAbortController?.abort();
    probeAbortController = null;
    inFlightProbes.clear();
  }

  function buildProbeAvailabilityOptions(signal?: AbortSignal): AiAvailabilityOptions | undefined {
    if (!signal) {
      return availabilityOpts;
    }
    const opts: AiAvailabilityOptions = availabilityOpts ? { ...availabilityOpts } : {};
    // Attach `signal` as non-enumerable so callers inspecting capability fields
    // (or asserting deep equality on capability options) continue to see only capability keys,
    // while `options?.signal` remains directly accessible to providers.
    Object.defineProperty(opts, 'signal', {
      value: signal,
      enumerable: false,
      configurable: true,
    });
    return opts;
  }

  function probeAvailability(provider: AiProvider, signal?: AbortSignal): Promise<AiAvailability> {
    const opts = buildProbeAvailabilityOptions(signal);
    return opts ? provider.availability(opts) : provider.availability();
  }

  function probeCandidate(
    candidate: AiRegisteredProvider,
    epoch: number,
    signal: AbortSignal,
  ): Promise<AiAvailability> {
    const cached = probeCache.get(candidate.id);
    if (cached !== undefined) {
      return Promise.resolve(cached);
    }

    const existing = inFlightProbes.get(candidate.id);
    if (existing) {
      return existing;
    }

    let rawPromise: Promise<AiAvailability>;
    try {
      rawPromise = probeAvailability(candidate.provider, signal);
    } catch (err) {
      return Promise.reject(err);
    }

    inFlightProbes.set(candidate.id, rawPromise);
    rawPromise.then(
      (status) => {
        if (inFlightProbes.get(candidate.id) === rawPromise) {
          inFlightProbes.delete(candidate.id);
        }
        if (!destroyed && epoch === sessionEpoch && !signal.aborted) {
          probeCache.set(candidate.id, status);
        }
      },
      () => {
        if (inFlightProbes.get(candidate.id) === rawPromise) {
          inFlightProbes.delete(candidate.id);
        }
      },
    );
    return rawPromise;
  }

  function resolveProvider(): Promise<ResolvedAiProviderCandidate | null> {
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

    const candidates = orderAiProviderCandidates(allProviders, options, routingPolicy);
    if (candidates.length === 0) {
      availability.set('unavailable');
      providerKind.set('none');
      activeProviderId.set(null);
      activeProvider = null;
      return Promise.resolve(null);
    }

    const epoch = sessionEpoch;
    const probeSignal = getOrCreateProbeAbortController().signal;
    const probe = resolveAiProviderFromCandidates(candidates, probeAvailability, {
      readyFirst: isReadyFirst,
      signal: probeSignal,
      probeCandidate: (candidate, sig) => probeCandidate(candidate, epoch, sig ?? probeSignal),
      isStale: () => destroyed || epoch !== sessionEpoch,
      onResolved: (matched) => {
        if (matched) {
          availability.set(matched.status);
          providerKind.set(matched.entry.provider.kind);
          activeProviderId.set(matched.entry.id);
          activeProvider = matched.entry;
        } else {
          availability.set('unavailable');
          providerKind.set('none');
          activeProviderId.set(null);
          activeProvider = null;
        }
      },
    });

    pendingProvider = probe;
    const clearPendingProvider = (): void => {
      if (pendingProvider === probe) {
        pendingProvider = null;
      }
    };
    probe.then(clearPendingProvider, clearPendingProvider);
    return probe;
  }

  function createSessionWithFailover(
    primary: AiRegisteredProvider,
    sessionOptions: AiSessionOptions,
    epoch: number,
    abortController: AbortController,
  ): Promise<{ readonly session: AiSession; readonly entry: AiRegisteredProvider }> {
    return createAiSessionWithFailover<AiSession>({
      primary,
      allProviders,
      routingOptions: options,
      defaultPolicy: routingPolicy,
      signal: abortController.signal,
      attemptCreate: (entry) =>
        entry.provider.createSession(sessionOptions, (percent) => {
          if (destroyed || epoch !== sessionEpoch || abortController.signal.aborted) {
            return;
          }
          downloadProgress.set(percent);
          availability.set(percent >= 100 ? 'available' : 'downloading');
        }),
      probeAvailability,
      probeCandidate: (candidate, sig) =>
        probeCandidate(candidate, epoch, sig ?? getOrCreateProbeAbortController().signal),
      getProbeSignal: () => getOrCreateProbeAbortController().signal,
      isCandidateExcluded: (candidate) => probeCache.get(candidate.id) === 'unavailable',
      checkLifecycleError: () => {
        if (destroyed) {
          return new Error(`${callerName}: handle was destroyed during session creation.`);
        }
        if (epoch !== sessionEpoch) {
          return new Error(`${callerName}: session was reset during session creation.`);
        }
        return null;
      },
      isAbortError,
      createAbortError,
      onFailoverCandidate: (next) => {
        downloadProgress.set(null);
        availability.set(next.status);
        providerKind.set(next.entry.provider.kind);
        activeProviderId.set(next.entry.id);
      },
    });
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
      const provider = activeProvider ?? (await resolveProvider())?.entry ?? null;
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
    abortActiveProbes();
    pendingProvider = null;
  }

  function resetSession(): void {
    sessionEpoch += 1;
    abortActiveProbes();
    probeCache.clear();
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

    const provider = activeProvider ?? (await resolveProvider())?.entry ?? null;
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

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    sessionEpoch += 1;
    abortActiveProbes();
    probeCache.clear();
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

    const provider = activeProvider ?? (await resolveProvider())?.entry ?? null;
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

  return {
    availability: availability.asReadonly(),
    providerKind: providerKind.asReadonly(),
    activeProviderId: activeProviderId.asReadonly(),
    downloadProgress: downloadProgress.asReadonly(),
    ensureSession,
    abortPendingSession,
    resetSession,
    acquireIsolatedSession,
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
    middlewares: inject(AI_MIDDLEWARE, { optional: true }),
    onDestroyCallback,
  });
}
