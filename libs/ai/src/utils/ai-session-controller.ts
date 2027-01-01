import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injector, PLATFORM_ID, type Signal, inject, signal } from '@angular/core';
import type {
  AiAvailability,
  AiInterceptorFn,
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
  AI_INTERCEPTORS,
  AI_MIDDLEWARE,
  AI_PROVIDERS,
  AI_ROUTING_POLICY,
  AI_SSR_SUPPORT,
} from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { applyDiAiInterceptors } from './ai-interceptors';
import { resolveDiAiInterceptors } from './ai-middleware';
import {
  type ResolvedAiProviderCandidate,
  collectRegisteredAiProviders,
  createAiProviderProbeManager,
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
  readonly interceptors?: readonly AiInterceptorFn[] | null;
  readonly injector?: Injector | null;
  readonly middlewares?: readonly AiProviderMiddleware[] | null;
  readonly ssrEnabled?: boolean;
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
  readonly availabilitySettled: Signal<boolean>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly activeProviderId: Signal<string | null>;
  readonly downloadProgress: Signal<number | null>;
  whenAvailabilitySettled(): Promise<void>;
  resolveProvider(): Promise<ResolvedAiProviderCandidate | null>;
  ensureSession(initialPrompts?: readonly AiPromptMessage[]): Promise<AiSession>;
  hasPendingSession(): boolean;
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
    interceptors,
    injector,
    middlewares,
    onDestroyCallback,
    onSessionCreated,
  } = deps;

  const isBrowser = isPlatformBrowser(platformId);
  const ssrEnabled = options.ssr ?? deps.ssrEnabled ?? false;
  const canExecute = isBrowser || ssrEnabled;

  const availability = signal<AiAvailability>(deps.initialAvailability ?? 'unavailable');
  const availabilitySettled = signal<boolean>(!canExecute || Boolean(deps.initialSession));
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
  let sessionEpoch = 0;
  let destroyed = false;
  const availabilityWaiters = new Set<() => void>();

  function flushAvailabilityWaiters(): void {
    if (availabilityWaiters.size === 0) {
      return;
    }
    const waiters = Array.from(availabilityWaiters);
    availabilityWaiters.clear();
    for (const wake of waiters) {
      wake();
    }
  }

  function markAvailabilitySettled(): void {
    if (!availabilitySettled()) {
      availabilitySettled.set(true);
    }
    flushAvailabilityWaiters();
  }

  function whenAvailabilitySettled(): Promise<void> {
    if (destroyed || availabilitySettled() || !pendingProvider) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      availabilityWaiters.add(resolve);
    });
  }
  const availabilityOpts = buildAvailabilityOptions(options);
  const rawProviders = collectRegisteredAiProviders(
    builtInProvider,
    fallbackProvider,
    registeredProviders,
  );
  const resolvedInterceptors = resolveDiAiInterceptors(interceptors, middlewares);
  const wrappedProviders: readonly AiRegisteredProvider[] =
    resolvedInterceptors.length > 0
      ? rawProviders.map((entry) => ({
          id: entry.id,
          provider: applyDiAiInterceptors(entry.provider, resolvedInterceptors, injector, entry.id),
        }))
      : rawProviders;
  // Built-in browser Prompt API providers are never eligible on non-browser (SSR) platforms.
  const allProviders: readonly AiRegisteredProvider[] = isBrowser
    ? wrappedProviders
    : wrappedProviders.filter((entry) => entry.provider.kind !== 'built-in');
  const isReadyFirst = isReadyFirstRouting(options, routingPolicy);
  const probeManager = createAiProviderProbeManager({
    availabilityOptions: availabilityOpts,
    isDestroyed: () => destroyed,
    getEpoch: () => sessionEpoch,
  });

  function resolveProvider(): Promise<ResolvedAiProviderCandidate | null> {
    if (destroyed) {
      flushAvailabilityWaiters();
      return Promise.resolve(null);
    }

    if (!canExecute) {
      availability.set('unavailable');
      providerKind.set('none');
      activeProviderId.set(null);
      activeProvider = null;
      markAvailabilitySettled();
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
      markAvailabilitySettled();
      return Promise.resolve(null);
    }

    availabilitySettled.set(false);
    const epoch = sessionEpoch;
    const probeSignal = probeManager.getSignal();
    const probe = resolveAiProviderFromCandidates(candidates, probeManager.probeAvailability, {
      readyFirst: isReadyFirst,
      signal: probeSignal,
      probeCandidate: (candidate, sig) =>
        probeManager.probeCandidate(candidate, epoch, sig ?? probeSignal),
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
        markAvailabilitySettled();
      },
    });

    pendingProvider = probe;
    const onProbeSettled = (): void => {
      if (pendingProvider === probe) {
        pendingProvider = null;
      }
      if (!destroyed && epoch === sessionEpoch && !probeSignal.aborted) {
        markAvailabilitySettled();
      }
    };
    probe.then(onProbeSettled, onProbeSettled);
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
      probeAvailability: probeManager.probeAvailability,
      probeCandidate: (candidate, sig) =>
        probeManager.probeCandidate(candidate, epoch, sig ?? probeManager.getSignal()),
      getProbeSignal: () => probeManager.getSignal(),
      isCandidateExcluded: (candidate) => probeManager.isCandidateExcluded(candidate),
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
    probeManager.abortActiveProbes();
    pendingProvider = null;
    flushAvailabilityWaiters();
  }

  function resetSession(): void {
    sessionEpoch += 1;
    probeManager.reset();
    sessionAbortController?.abort();
    sessionAbortController = null;
    pendingSession = null;
    pendingProvider = null;
    activeSession?.destroy();
    activeSession = null;
    activeProvider = null;
    downloadProgress.set(null);
    availabilitySettled.set(!canExecute || destroyed);

    if (canExecute && !destroyed) {
      void resolveProvider().catch(() => undefined);
    } else {
      flushAvailabilityWaiters();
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
    probeManager.reset();
    sessionAbortController?.abort();
    sessionAbortController = null;
    pendingSession = null;
    pendingProvider = null;
    flushAvailabilityWaiters();
    onDestroyCallback?.();
    activeSession?.destroy();
    activeSession = null;
    activeProvider = null;
  }

  if (canExecute && !deps.initialSession) {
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
    availabilitySettled: availabilitySettled.asReadonly(),
    providerKind: providerKind.asReadonly(),
    activeProviderId: activeProviderId.asReadonly(),
    downloadProgress: downloadProgress.asReadonly(),
    whenAvailabilitySettled,
    resolveProvider,
    ensureSession,
    hasPendingSession: () => pendingSession !== null || sessionAbortController !== null,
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
    interceptors: inject(AI_INTERCEPTORS, { optional: true }),
    injector: inject(Injector, { optional: true }),
    middlewares: inject(AI_MIDDLEWARE, { optional: true }),
    ssrEnabled: inject(AI_SSR_SUPPORT, { optional: true }) ?? false,
    onDestroyCallback,
  });
}
