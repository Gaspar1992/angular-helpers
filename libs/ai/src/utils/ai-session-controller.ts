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
  let destroyed = false;

  const isBrowser = isPlatformBrowser(platformId);
  const availabilityOpts = buildAvailabilityOptions(options);

  function probeAvailability(provider: AiProvider): Promise<AiAvailability> {
    return availabilityOpts ? provider.availability(availabilityOpts) : provider.availability();
  }

  async function resolveProvider(): Promise<AiProvider | null> {
    if (!isBrowser) {
      availability.set('unavailable');
      providerKind.set('none');
      return null;
    }

    if (builtInProvider) {
      const builtInStatus = await probeAvailability(builtInProvider);
      if (builtInStatus !== 'unavailable') {
        availability.set(builtInStatus);
        providerKind.set('built-in');
        activeProvider = builtInProvider;
        return builtInProvider;
      }
    }

    if (fallbackProvider) {
      const fallbackStatus = await probeAvailability(fallbackProvider);
      if (fallbackStatus !== 'unavailable') {
        availability.set(fallbackStatus);
        providerKind.set('fallback');
        activeProvider = fallbackProvider;
        return fallbackProvider;
      }
    }

    availability.set('unavailable');
    providerKind.set('none');
    activeProvider = null;
    return null;
  }

  async function ensureSession(initialPrompts?: readonly AiPromptMessage[]): Promise<AiSession> {
    if (destroyed) {
      throw new Error(`${callerName}: handle has been destroyed.`);
    }
    if (activeSession) {
      return activeSession;
    }

    const provider = activeProvider ?? (await resolveProvider());
    if (!provider) {
      throw new Error('No AI provider is available in the current environment.');
    }

    const sessionOptions = buildSessionOptions(
      options,
      toolRegistry,
      initialPrompts !== undefined ? { initialPrompts } : undefined,
    );

    const session = await provider.createSession(sessionOptions, (percent) => {
      downloadProgress.set(percent);
      availability.set(percent >= 100 ? 'available' : 'downloading');
    });

    if (destroyed) {
      session.destroy();
      throw new Error(`${callerName}: handle was destroyed during session creation.`);
    }

    activeSession = session;
    availability.set('available');
    return session;
  }

  function resetSession(): void {
    activeSession?.destroy();
    activeSession = null;
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    onDestroyCallback?.();
    activeSession?.destroy();
    activeSession = null;
    activeProvider = null;
  }

  if (isBrowser) {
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
    resetSession,
    destroy,
    isDestroyed: () => destroyed,
  };
}
