import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, PLATFORM_ID, type Signal, inject, signal } from '@angular/core';
import type {
  AiAvailability,
  AiPromptMessage,
  AiProvider,
  AiProviderKind,
  AiSession,
  LanguageModelOptions,
} from '../models/ai.types';
import { AI_BUILT_IN_PROVIDER, AI_FALLBACK_PROVIDER } from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { buildAvailabilityOptions, buildSessionOptions } from './ai-session-options';

export interface AiSessionController {
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly downloadProgress: Signal<number | null>;
  ensureSession(initialPrompts?: readonly AiPromptMessage[]): Promise<AiSession>;
  resetSession(): void;
  destroy(): void;
  isDestroyed(): boolean;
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
  const platformId = inject(PLATFORM_ID);
  const destroyRef = inject(DestroyRef);
  const builtInProvider = inject(AI_BUILT_IN_PROVIDER, { optional: true });
  const fallbackProvider = inject(AI_FALLBACK_PROVIDER, { optional: true });
  const toolRegistry = inject(AiToolRegistry, { optional: true });

  const availability = signal<AiAvailability>('unavailable');
  const providerKind = signal<AiProviderKind>('none');
  const downloadProgress = signal<number | null>(null);

  let activeProvider: AiProvider | null = null;
  let activeSession: AiSession | null = null;
  let pendingProvider: Promise<AiProvider | null> | null = null;
  let pendingSession: Promise<AiSession> | null = null;
  let sessionEpoch = 0;
  let destroyed = false;

  const isBrowser = isPlatformBrowser(platformId);
  const availabilityOpts = buildAvailabilityOptions(options);

  function probeAvailability(provider: AiProvider): Promise<AiAvailability> {
    return availabilityOpts ? provider.availability(availabilityOpts) : provider.availability();
  }

  function resolveProvider(): Promise<AiProvider | null> {
    if (destroyed) {
      return Promise.resolve(null);
    }

    if (!isBrowser) {
      availability.set('unavailable');
      providerKind.set('none');
      return Promise.resolve(null);
    }

    if (pendingProvider) {
      return pendingProvider;
    }

    if (!builtInProvider && !fallbackProvider) {
      availability.set('unavailable');
      providerKind.set('none');
      activeProvider = null;
      return Promise.resolve(null);
    }

    const probe = (async (): Promise<AiProvider | null> => {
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

    const creation = (async (): Promise<AiSession> => {
      const provider = activeProvider ?? (await resolveProvider());
      if (destroyed) {
        throw new Error(`${callerName}: handle was destroyed during session creation.`);
      }
      if (epoch !== sessionEpoch) {
        throw new Error(`${callerName}: session was reset during session creation.`);
      }
      if (!provider) {
        throw new Error('No AI provider is available in the current environment.');
      }

      const sessionOptions = buildSessionOptions(
        options,
        toolRegistry,
        initialPrompts !== undefined ? { initialPrompts } : undefined,
      );

      const session = await provider.createSession(sessionOptions, (percent) => {
        if (destroyed || epoch !== sessionEpoch) {
          return;
        }
        downloadProgress.set(percent);
        availability.set(percent >= 100 ? 'available' : 'downloading');
      });

      if (destroyed) {
        session.destroy();
        throw new Error(`${callerName}: handle was destroyed during session creation.`);
      }
      if (epoch !== sessionEpoch) {
        session.destroy();
        throw new Error(`${callerName}: session was reset during session creation.`);
      }

      activeSession = session;
      availability.set('available');
      return session;
    })();

    pendingSession = creation;
    const clearPendingSession = (): void => {
      if (pendingSession === creation) {
        pendingSession = null;
      }
    };
    creation.then(clearPendingSession, clearPendingSession);
    return creation;
  }

  function resetSession(): void {
    sessionEpoch += 1;
    pendingSession = null;
    activeSession?.destroy();
    activeSession = null;
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    sessionEpoch += 1;
    pendingSession = null;
    pendingProvider = null;
    onDestroyCallback?.();
    activeSession?.destroy();
    activeSession = null;
    activeProvider = null;
  }

  if (isBrowser) {
    void resolveProvider().catch(() => undefined);
  }

  destroyRef.onDestroy(() => {
    destroy();
  });

  return {
    availability: availability.asReadonly(),
    providerKind: providerKind.asReadonly(),
    downloadProgress: downloadProgress.asReadonly(),
    ensureSession,
    resetSession,
    destroy,
    isDestroyed: () => destroyed,
  };
}
