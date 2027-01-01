import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  type InjectionToken,
  PLATFORM_ID,
  type Signal,
  inject,
  signal,
} from '@angular/core';
import {
  AI_BUILT_IN_PROVIDER,
  AI_FALLBACK_PROVIDER,
  AI_PROVIDERS,
  AI_ROUTING_POLICY,
  AI_SSR_SUPPORT,
  type AiAvailability,
  type AiProvider,
  type AiProviderKind,
  type AiRegisteredProvider,
  collectRegisteredAiProviders,
  createAiProviderProbeManager,
  createAiSessionWithFailover,
  isReadyFirstRouting,
  orderAiProviderCandidates,
  resolveAiProviderFromCandidates,
} from '@angular-helpers/ai';
import { AI_TASK_PROMPT_FALLBACK } from '../tasks.providers';
import type { AiTaskAdapter, AiTaskBaseOptions, AiTaskSession } from '../tasks.types';

export interface AiTaskControllerConfig<
  Options extends AiTaskBaseOptions,
  Session extends AiTaskSession,
> {
  readonly callerName: string;
  readonly options: Options;
  readonly nativeAdapter: AiTaskAdapter<Options, Session>;
  readonly customAdapterToken: InjectionToken<AiTaskAdapter<Options, Session>>;
  readonly createPromptFallbackAdapter: (provider: AiProvider) => AiTaskAdapter<Options, Session>;
  readonly onReset?: () => void;
}

export interface AiTaskController<Session extends AiTaskSession> {
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly activeProviderId: Signal<string | null>;
  readonly downloadProgress: Signal<number | null>;
  readonly isGenerating: Signal<boolean>;
  readonly error: Signal<unknown>;
  prepare(): Promise<void>;
  runTask<R>(
    operation: (session: Session, signal: AbortSignal) => Promise<R>,
    onResult?: (result: R) => void,
  ): Promise<R>;
  runTextStream(
    operation: (session: Session, signal: AbortSignal) => AsyncIterable<string>,
    onChunk: (accumulated: string) => void,
    onStart: () => void,
  ): Promise<string>;
  abort(): void;
  reset(): void;
  destroy(): void;
}

function createAbortError(abortSignal: AbortSignal): unknown {
  return abortSignal.reason ?? new Error('The operation was aborted.');
}

function isPromptFallbackEnabled(
  options: AiTaskBaseOptions,
  globalFallbackEnabled: boolean,
): boolean {
  if (options.fallback === 'none' || options.fallbackToPrompt === false) {
    return false;
  }
  if (options.fallback === 'prompt' || options.fallbackToPrompt === true) {
    return true;
  }
  return globalFallbackEnabled;
}

interface ResolvedAdapter<Options, Session extends AiTaskSession> {
  readonly adapter: AiTaskAdapter<Options, Session>;
  readonly kind: Exclude<AiProviderKind, 'none'>;
  readonly providerId: string | null;
  readonly promptProvider?: AiRegisteredProvider;
}

/**
 * Shared internal lifecycle controller for all `@angular-helpers/ai/tasks` primitives.
 *
 * Mirrors `createAiSessionController` patterns:
 * - Probes availability passively in the browser without creating a session (user-gesture safe).
 * - Returns `'unavailable'` during SSR without touching `window` or `self`.
 * - Resolves adapters in strict priority: native browser API -> custom per-task DI adapter
 *   -> opt-in `AiProvider` prompt fallback.
 * - Tracks `availability`, `providerKind`, `downloadProgress`, `isGenerating`, and `error`.
 * - Handles `AbortController` cancellation and automatic `DestroyRef` cleanup.
 */
export function createAiTaskController<
  Options extends AiTaskBaseOptions,
  Session extends AiTaskSession,
>(config: AiTaskControllerConfig<Options, Session>): AiTaskController<Session> {
  const { callerName, options, nativeAdapter, customAdapterToken, createPromptFallbackAdapter } =
    config;

  const platformId = inject(PLATFORM_ID);
  const destroyRef = inject(DestroyRef);
  const customAdapter = inject(customAdapterToken, { optional: true });
  const globalPromptFallback = inject(AI_TASK_PROMPT_FALLBACK, { optional: true }) ?? false;
  const builtInPromptProvider = inject(AI_BUILT_IN_PROVIDER, { optional: true });
  const fallbackPromptProvider = inject(AI_FALLBACK_PROVIDER, { optional: true });
  const registeredPromptProviders = inject(AI_PROVIDERS, { optional: true });
  const globalRoutingPolicy = inject(AI_ROUTING_POLICY, { optional: true });
  const globalSsrSupport = inject(AI_SSR_SUPPORT, { optional: true }) ?? false;

  const availability = signal<AiAvailability>('unavailable');
  const providerKind = signal<AiProviderKind>('none');
  const activeProviderId = signal<string | null>(null);
  const downloadProgress = signal<number | null>(null);
  const isGenerating = signal(false);
  const error = signal<unknown>(null);

  let activeAdapter: ResolvedAdapter<Options, Session> | null = null;
  let activeSession: Session | null = null;
  let pendingAdapter: Promise<ResolvedAdapter<Options, Session> | null> | null = null;
  let pendingSession: Promise<Session> | null = null;
  let sessionAbortController: AbortController | null = null;
  let activeAbortController: AbortController | null = null;
  let sessionEpoch = 0;
  let destroyed = false;

  const isBrowser = isPlatformBrowser(platformId);
  const ssrEnabled = options.ssr ?? globalSsrSupport;
  const canExecute = isBrowser || ssrEnabled;
  const promptFallbackAllowed = isPromptFallbackEnabled(options, globalPromptFallback);
  const rawPromptProviders = collectRegisteredAiProviders(
    builtInPromptProvider,
    fallbackPromptProvider,
    registeredPromptProviders,
  );
  // Built-in browser Prompt API providers are never eligible on non-browser (SSR) platforms.
  const allPromptProviders = isBrowser
    ? rawPromptProviders
    : rawPromptProviders.filter((entry) => entry.provider.kind !== 'built-in');
  const isReadyFirst = isReadyFirstRouting(options, globalRoutingPolicy);
  const probeManager = createAiProviderProbeManager({
    availabilityOptions: options.model !== undefined ? { model: options.model } : undefined,
    isDestroyed: () => destroyed,
    getEpoch: () => sessionEpoch,
  });

  function isCurrentRequest(controller: AbortController): boolean {
    return !destroyed && !controller.signal.aborted && activeAbortController === controller;
  }

  function resolveAdapter(): Promise<ResolvedAdapter<Options, Session> | null> {
    if (destroyed) {
      return Promise.resolve(null);
    }

    if (!canExecute) {
      availability.set('unavailable');
      providerKind.set('none');
      activeProviderId.set(null);
      activeAdapter = null;
      return Promise.resolve(null);
    }

    if (pendingAdapter) {
      return pendingAdapter;
    }

    const epoch = sessionEpoch;
    const probeSignal = probeManager.getSignal();
    const isStale = (): boolean => destroyed || epoch !== sessionEpoch;

    const probe = (async (): Promise<ResolvedAdapter<Options, Session> | null> => {
      if (options.provider === undefined) {
        // 1. Native W3C Built-in AI task API (browser-only; always skipped on SSR)
        if (isBrowser) {
          const nativeStatus = await nativeAdapter.availability(options, probeSignal);
          if (isStale() || probeSignal.aborted) {
            return null;
          }
          if (nativeStatus !== 'unavailable') {
            const resolved: ResolvedAdapter<Options, Session> = {
              adapter: nativeAdapter,
              kind: 'built-in',
              providerId: null,
            };
            availability.set(nativeStatus);
            providerKind.set('built-in');
            activeProviderId.set(null);
            activeAdapter = resolved;
            return resolved;
          }
        }

        // 2. Custom per-task DI adapter token (no prompt fallback required; skip built-in on SSR)
        if (customAdapter && (isBrowser || customAdapter.kind !== 'built-in')) {
          const customStatus = await customAdapter.availability(options, probeSignal);
          if (isStale() || probeSignal.aborted) {
            return null;
          }
          if (customStatus !== 'unavailable') {
            const kind = customAdapter.kind ?? 'fallback';
            const resolved: ResolvedAdapter<Options, Session> = {
              adapter: customAdapter,
              kind,
              providerId: null,
            };
            availability.set(customStatus);
            providerKind.set(kind);
            activeProviderId.set(null);
            activeAdapter = resolved;
            return resolved;
          }
        }
      }

      // 3. Opt-in AiProvider prompt fallback
      if (promptFallbackAllowed) {
        const candidates = orderAiProviderCandidates(
          allPromptProviders,
          options,
          globalRoutingPolicy,
        );
        if (candidates.length > 0) {
          const matched = await resolveAiProviderFromCandidates(
            candidates,
            probeManager.probeAvailability,
            {
              readyFirst: isReadyFirst,
              signal: probeSignal,
              probeCandidate: (candidate, sig) =>
                probeManager.probeCandidate(candidate, epoch, sig ?? probeSignal),
              isStale,
            },
          );
          if (isStale() || probeSignal.aborted) {
            return null;
          }
          if (matched) {
            const resolved: ResolvedAdapter<Options, Session> = {
              adapter: createPromptFallbackAdapter(matched.entry.provider),
              kind: matched.entry.provider.kind,
              providerId: matched.entry.id,
              promptProvider: matched.entry,
            };
            availability.set(matched.status);
            providerKind.set(matched.entry.provider.kind);
            activeProviderId.set(matched.entry.id);
            activeAdapter = resolved;
            return resolved;
          }
        }
      }

      if (isStale() || probeSignal.aborted) {
        return null;
      }

      availability.set('unavailable');
      providerKind.set('none');
      activeProviderId.set(null);
      activeAdapter = null;
      return null;
    })();

    pendingAdapter = probe;
    const clearPending = (): void => {
      if (pendingAdapter === probe) {
        pendingAdapter = null;
      }
    };
    probe.then(clearPending, clearPending);
    return probe;
  }

  function ensureSession(): Promise<Session> {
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
    const controller = new AbortController();
    sessionAbortController = controller;

    const creation = (async (): Promise<Session> => {
      try {
        const resolved = activeAdapter ?? (await resolveAdapter());
        if (destroyed) {
          throw new Error(`${callerName}: handle was destroyed during session creation.`);
        }
        if (epoch !== sessionEpoch) {
          throw new Error(`${callerName}: session was reset during session creation.`);
        }
        if (controller.signal.aborted) {
          throw createAbortError(controller.signal);
        }
        if (!resolved) {
          throw new Error(`${callerName}: task API is unavailable in the current environment.`);
        }

        const onProgress = (percent: number): void => {
          if (destroyed || epoch !== sessionEpoch || controller.signal.aborted) {
            return;
          }
          downloadProgress.set(percent);
          availability.set(percent >= 100 ? 'available' : 'downloading');
        };

        let session: Session;
        let finalPromptProvider: AiRegisteredProvider | undefined;

        if (resolved.promptProvider) {
          const created = await createAiSessionWithFailover<Session>({
            primary: resolved.promptProvider,
            allProviders: allPromptProviders,
            routingOptions: options,
            defaultPolicy: globalRoutingPolicy,
            signal: controller.signal,
            attemptCreate: (candidate) =>
              createPromptFallbackAdapter(candidate.provider).createSession(
                options,
                controller.signal,
                onProgress,
              ),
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
            createAbortError,
            onFailoverCandidate: (next) => {
              downloadProgress.set(null);
              availability.set(next.status);
              providerKind.set(next.entry.provider.kind);
              activeProviderId.set(next.entry.id);
            },
          });
          session = created.session;
          finalPromptProvider = created.entry;
        } else {
          session = await resolved.adapter.createSession(options, controller.signal, onProgress);
        }

        if (destroyed) {
          session.destroy();
          throw new Error(`${callerName}: handle was destroyed during session creation.`);
        }
        if (epoch !== sessionEpoch) {
          session.destroy();
          throw new Error(`${callerName}: session was reset during session creation.`);
        }
        if (controller.signal.aborted) {
          session.destroy();
          throw createAbortError(controller.signal);
        }

        if (finalPromptProvider) {
          activeAdapter = {
            adapter: createPromptFallbackAdapter(finalPromptProvider.provider),
            kind: finalPromptProvider.provider.kind,
            providerId: finalPromptProvider.id,
            promptProvider: finalPromptProvider,
          };
          providerKind.set(finalPromptProvider.provider.kind);
          activeProviderId.set(finalPromptProvider.id);
        }

        activeSession = session;
        availability.set('available');
        return session;
      } finally {
        if (sessionAbortController === controller) {
          pendingSession = null;
          sessionAbortController = null;
        }
      }
    })();

    pendingSession = creation;
    return creation;
  }

  function abort(): void {
    activeAbortController?.abort();
    activeAbortController = null;
    sessionAbortController?.abort();
    sessionAbortController = null;
    pendingSession = null;
    probeManager.abortActiveProbes();
    pendingAdapter = null;
    isGenerating.set(false);
  }

  function reset(): void {
    sessionEpoch += 1;
    abort();
    probeManager.clearCache();
    activeSession?.destroy();
    activeSession = null;
    activeAdapter = null;
    error.set(null);
    config.onReset?.();
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    sessionEpoch += 1;
    abort();
    probeManager.clearCache();
    activeSession?.destroy();
    activeSession = null;
    activeAdapter = null;
    pendingAdapter = null;
  }

  async function prepare(): Promise<void> {
    if (destroyed) {
      throw new Error(`${callerName}: handle has been destroyed.`);
    }

    error.set(null);
    const sessionPromise = ensureSession();
    const creationController = sessionAbortController;
    try {
      await sessionPromise;
    } catch (err) {
      if (!destroyed && !creationController?.signal.aborted) {
        error.set(err);
      }
      throw err;
    }
  }

  async function executeRequest<R>(
    execute: (session: Session, controller: AbortController) => Promise<R>,
    onStart?: () => void,
  ): Promise<R> {
    if (destroyed) {
      throw new Error(`${callerName}: handle has been destroyed.`);
    }

    error.set(null);
    onStart?.();
    isGenerating.set(true);
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;

    try {
      const session = await ensureSession();
      if (!isCurrentRequest(controller)) {
        throw createAbortError(controller.signal);
      }

      return await execute(session, controller);
    } catch (err) {
      if (isCurrentRequest(controller)) {
        error.set(err);
      }
      throw err;
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
        isGenerating.set(false);
      }
    }
  }

  function runTask<R>(
    operation: (session: Session, signal: AbortSignal) => Promise<R>,
    onResult?: (result: R) => void,
  ): Promise<R> {
    return executeRequest(async (session, controller) => {
      const result = await operation(session, controller.signal);
      if (isCurrentRequest(controller)) {
        onResult?.(result);
      }
      return result;
    });
  }

  function runTextStream(
    operation: (session: Session, signal: AbortSignal) => AsyncIterable<string>,
    onChunk: (accumulated: string) => void,
    onStart: () => void,
  ): Promise<string> {
    return executeRequest(async (session, controller) => {
      let accumulated = '';
      for await (const chunk of operation(session, controller.signal)) {
        if (!isCurrentRequest(controller)) {
          break;
        }
        accumulated += chunk;
        onChunk(accumulated);
      }
      return accumulated;
    }, onStart);
  }

  // Probe availability passively without creating a session (preserves user-gesture gate).
  if (canExecute) {
    void resolveAdapter().catch(() => undefined);
  }

  destroyRef.onDestroy(() => {
    destroy();
  });

  return {
    availability: availability.asReadonly(),
    providerKind: providerKind.asReadonly(),
    activeProviderId: activeProviderId.asReadonly(),
    downloadProgress: downloadProgress.asReadonly(),
    isGenerating: isGenerating.asReadonly(),
    error: error.asReadonly(),
    prepare,
    runTask,
    runTextStream,
    abort,
    reset,
    destroy,
  };
}
