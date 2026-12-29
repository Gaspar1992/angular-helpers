import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, PLATFORM_ID, type Signal, inject, signal } from '@angular/core';
import type {
  AiAvailability,
  AiAvailabilityOptions,
  AiProvider,
  AiProviderKind,
  AiSession,
  AiSessionOptions,
  AnyAiToolDescriptor,
  LanguageModelOptions,
} from '../models/ai.types';
import { AI_BUILT_IN_PROVIDER, AI_FALLBACK_PROVIDER } from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';

export interface AiSessionControllerDeps {
  readonly platformId: object;
  readonly destroyRef: DestroyRef;
  readonly builtInProvider: AiProvider | null;
  readonly fallbackProvider: AiProvider | null;
  readonly toolRegistry: AiToolRegistry | null;
}

export interface AiSessionControllerConfig {
  readonly callerName: string;
  readonly options: LanguageModelOptions;
  readonly deps?: AiSessionControllerDeps;
  readonly initialProvider?: AiProvider | null;
  readonly initialSession?: AiSession | null;
  readonly initialAvailability?: AiAvailability;
  readonly initialProviderKind?: AiProviderKind;
  readonly onSessionAttach?: (session: AiSession) => void;
  readonly onSessionDetach?: () => void;
  readonly onDestroy?: () => void;
}

export interface AiSessionController {
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly downloadProgress: Signal<number | null>;
  ensureSession(): Promise<AiSession>;
  cloneSession(): Promise<{ readonly provider: AiProvider; readonly session: AiSession }>;
  getActiveSession(): AiSession | null;
  getPendingSessionSignal(): AbortSignal | null;
  abortPendingSession(): void;
  resetSession(): void;
  destroy(): void;
  isDestroyed(): boolean;
}

export function createAbortError(signal: AbortSignal): unknown {
  return signal.reason ?? new Error('The operation was aborted.');
}

function buildAvailabilityOptions(
  options: LanguageModelOptions,
): AiAvailabilityOptions | undefined {
  if (
    options.samplingMode === undefined &&
    options.expectedInputs === undefined &&
    options.expectedOutputs === undefined
  ) {
    return undefined;
  }

  return {
    ...(options.samplingMode !== undefined ? { samplingMode: options.samplingMode } : {}),
    ...(options.expectedInputs !== undefined ? { expectedInputs: options.expectedInputs } : {}),
    ...(options.expectedOutputs !== undefined ? { expectedOutputs: options.expectedOutputs } : {}),
  };
}

function resolveSessionTools(
  options: LanguageModelOptions,
  toolRegistry: AiToolRegistry | null,
): readonly AnyAiToolDescriptor[] | undefined {
  if (options.tools === 'registered') {
    if (!toolRegistry) {
      return [];
    }
    return toolRegistry.tools().map((tool) => ({
      ...tool,
      execute: (args: never, client?: unknown) => toolRegistry.execute(tool.name, args, client),
    }));
  }

  return options.tools;
}

function buildSessionOptions(
  options: LanguageModelOptions,
  toolRegistry: AiToolRegistry | null,
  signal?: AbortSignal,
): AiSessionOptions {
  const resolvedTools = resolveSessionTools(options, toolRegistry);
  return {
    ...(options.systemPrompt ? { systemPrompt: options.systemPrompt } : {}),
    ...(options.initialPrompts ? { initialPrompts: options.initialPrompts } : {}),
    ...(options.samplingMode !== undefined ? { samplingMode: options.samplingMode } : {}),
    ...(options.expectedInputs ? { expectedInputs: options.expectedInputs } : {}),
    ...(options.expectedOutputs ? { expectedOutputs: options.expectedOutputs } : {}),
    ...(resolvedTools ? { tools: resolvedTools } : {}),
    ...(signal ? { signal } : {}),
  };
}

/**
 * Shared internal session lifecycle controller for `injectLanguageModel`,
 * `injectChat`, and `injectStructuredObject`.
 *
 * Probes provider availability passively in the browser without creating a session,
 * preserving Chrome's user-gesture requirement and SSR safety.
 */
export function createAiSessionController(config: AiSessionControllerConfig): AiSessionController {
  const { callerName, options } = config;
  const platformId = config.deps?.platformId ?? inject(PLATFORM_ID);
  const destroyRef = config.deps?.destroyRef ?? inject(DestroyRef);
  const builtInProvider =
    config.deps !== undefined
      ? config.deps.builtInProvider
      : inject(AI_BUILT_IN_PROVIDER, { optional: true });
  const fallbackProvider =
    config.deps !== undefined
      ? config.deps.fallbackProvider
      : inject(AI_FALLBACK_PROVIDER, { optional: true });
  const toolRegistry =
    config.deps !== undefined
      ? config.deps.toolRegistry
      : inject(AiToolRegistry, { optional: true });

  const availability = signal<AiAvailability>(config.initialAvailability ?? 'unavailable');
  const providerKind = signal<AiProviderKind>(config.initialProviderKind ?? 'none');
  const downloadProgress = signal<number | null>(null);

  let activeProvider: AiProvider | null = config.initialProvider ?? null;
  let activeSession: AiSession | null = null;
  let pendingSession: Promise<AiSession> | null = null;
  let sessionAbortController: AbortController | null = null;
  let sessionEpoch = 0;
  let destroyed = false;

  const isBrowser = isPlatformBrowser(platformId);
  const availabilityOpts = buildAvailabilityOptions(options);

  function detachSession(): void {
    config.onSessionDetach?.();
    activeSession?.destroy();
    activeSession = null;
  }

  function attachSession(session: AiSession): void {
    config.onSessionDetach?.();
    activeSession = session;
    config.onSessionAttach?.(session);
  }

  if (config.initialSession) {
    attachSession(config.initialSession);
  }

  function probeAvailability(provider: AiProvider): Promise<AiAvailability> {
    return availabilityOpts ? provider.availability(availabilityOpts) : provider.availability();
  }

  async function resolveProvider(): Promise<AiProvider | null> {
    if (destroyed) {
      return null;
    }

    if (!isBrowser) {
      availability.set('unavailable');
      providerKind.set('none');
      return null;
    }

    if (builtInProvider) {
      const builtInStatus = await probeAvailability(builtInProvider);
      if (destroyed) {
        return null;
      }
      if (builtInStatus !== 'unavailable') {
        availability.set(builtInStatus);
        providerKind.set('built-in');
        activeProvider = builtInProvider;
        return builtInProvider;
      }
    }

    if (fallbackProvider) {
      const fallbackStatus = await probeAvailability(fallbackProvider);
      if (destroyed) {
        return null;
      }
      if (fallbackStatus !== 'unavailable') {
        availability.set(fallbackStatus);
        providerKind.set('fallback');
        activeProvider = fallbackProvider;
        return fallbackProvider;
      }
    }

    if (destroyed) {
      return null;
    }

    availability.set('unavailable');
    providerKind.set('none');
    activeProvider = null;
    return null;
  }

  async function createFreshSession(
    provider: AiProvider,
    controller?: AbortController,
  ): Promise<AiSession> {
    return provider.createSession(
      buildSessionOptions(options, toolRegistry, controller?.signal),
      (percent) => {
        if (destroyed || controller?.signal.aborted) {
          return;
        }
        downloadProgress.set(percent);
        availability.set(percent >= 100 ? 'available' : 'downloading');
      },
    );
  }

  async function ensureSession(): Promise<AiSession> {
    if (destroyed) {
      throw new Error(`${callerName}: handle has been destroyed.`);
    }
    if (activeSession) {
      return activeSession;
    }
    if (pendingSession) {
      return pendingSession;
    }

    const epoch = sessionEpoch;
    const controller = new AbortController();
    sessionAbortController = controller;

    const creation = (async (): Promise<AiSession> => {
      try {
        const provider = activeProvider ?? (await resolveProvider());
        if (destroyed) {
          throw new Error(`${callerName}: handle was destroyed during session creation.`);
        }
        if (controller.signal.aborted) {
          throw createAbortError(controller.signal);
        }
        if (!provider) {
          throw new Error('No AI provider is available in the current environment.');
        }

        const session = await createFreshSession(provider, controller);

        if (destroyed) {
          session.destroy();
          throw new Error(`${callerName}: handle was destroyed during session creation.`);
        }
        if (epoch !== sessionEpoch) {
          session.destroy();
          throw new Error(`${callerName}: handle was reset during session creation.`);
        }
        if (controller.signal.aborted) {
          session.destroy();
          throw createAbortError(controller.signal);
        }

        attachSession(session);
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

  async function cloneSession(): Promise<{
    readonly provider: AiProvider;
    readonly session: AiSession;
  }> {
    if (destroyed) {
      throw new Error(`${callerName}: handle has been destroyed.`);
    }

    const provider = activeProvider ?? (await resolveProvider());
    if (!provider) {
      throw new Error('No AI provider is available in the current environment.');
    }

    const clonedSession =
      activeSession && typeof activeSession.clone === 'function'
        ? await activeSession.clone()
        : await createFreshSession(provider);

    if (destroyed) {
      clonedSession.destroy();
      throw new Error(`${callerName}: handle was destroyed during session clone.`);
    }

    return { provider, session: clonedSession };
  }

  function abortPendingSession(): void {
    sessionAbortController?.abort();
    sessionAbortController = null;
    pendingSession = null;
  }

  function resetSession(): void {
    sessionEpoch += 1;
    abortPendingSession();
    detachSession();
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    sessionEpoch += 1;
    abortPendingSession();
    config.onDestroy?.();
    detachSession();
    activeProvider = null;
  }

  // Probe availability passively without creating a session (preserves user-gesture gate).
  if (isBrowser && !config.initialSession) {
    void resolveProvider();
  }

  destroyRef.onDestroy(() => {
    destroy();
  });

  return {
    availability: availability.asReadonly(),
    providerKind: providerKind.asReadonly(),
    downloadProgress: downloadProgress.asReadonly(),
    ensureSession,
    cloneSession,
    getActiveSession: () => activeSession,
    getPendingSessionSignal: () => sessionAbortController?.signal ?? null,
    abortPendingSession,
    resetSession,
    destroy,
    isDestroyed: () => destroyed,
  };
}
