import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, PLATFORM_ID, assertInInjectionContext, inject, signal } from '@angular/core';
import type {
  AiAvailability,
  AiProvider,
  AiProviderKind,
  AiSession,
  LanguageModelHandle,
  LanguageModelOptions,
} from '../models/ai.types';
import { AI_BUILT_IN_PROVIDER, AI_FALLBACK_PROVIDER } from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';

/**
 * Signal-first handle for inbound LLM inference backed by either the browser's
 * built-in Prompt API or a configured fallback provider.
 *
 * Sessions are never auto-created in the constructor or an `effect()` so Chrome's
 * user-gesture requirement for `'downloadable'` models is always respected.
 * Call `prepare()` or a prompt method from a user interaction.
 */
export function injectLanguageModel(options: LanguageModelOptions = {}): LanguageModelHandle {
  assertInInjectionContext(injectLanguageModel);

  const platformId = inject(PLATFORM_ID);
  const destroyRef = inject(DestroyRef);
  const builtInProvider = inject(AI_BUILT_IN_PROVIDER, { optional: true });
  const fallbackProvider = inject(AI_FALLBACK_PROVIDER, { optional: true });
  const toolRegistry = inject(AiToolRegistry, { optional: true });

  const availability = signal<AiAvailability>('unavailable');
  const providerKind = signal<AiProviderKind>('none');
  const downloadProgress = signal<number | null>(null);
  const isGenerating = signal(false);
  const text = signal('');
  const error = signal<unknown>(null);

  let activeProvider: AiProvider | null = null;
  let activeSession: AiSession | null = null;
  let pendingSession: Promise<AiSession> | null = null;
  let sessionAbortController: AbortController | null = null;
  let activeAbortController: AbortController | null = null;
  let destroyed = false;

  const isBrowser = isPlatformBrowser(platformId);

  function isCurrentRequest(controller: AbortController): boolean {
    return !destroyed && !controller.signal.aborted && activeAbortController === controller;
  }

  function createAbortError(signal: AbortSignal): unknown {
    return signal.reason ?? new Error('The operation was aborted.');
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
      const builtInStatus = await builtInProvider.availability();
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
      const fallbackStatus = await fallbackProvider.availability();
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

  async function ensureSession(): Promise<AiSession> {
    if (destroyed) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }
    if (activeSession) {
      return activeSession;
    }
    if (pendingSession) {
      return pendingSession;
    }

    const controller = new AbortController();
    sessionAbortController = controller;

    const creation = (async (): Promise<AiSession> => {
      try {
        const provider = activeProvider ?? (await resolveProvider());
        if (destroyed) {
          throw new Error('injectLanguageModel: handle was destroyed during session creation.');
        }
        if (controller.signal.aborted) {
          throw createAbortError(controller.signal);
        }
        if (!provider) {
          throw new Error('No AI provider is available in the current environment.');
        }

        const resolvedTools =
          options.tools === 'registered' ? (toolRegistry?.tools() ?? []) : options.tools;

        const session = await provider.createSession(
          {
            ...(options.systemPrompt ? { systemPrompt: options.systemPrompt } : {}),
            ...(resolvedTools ? { tools: resolvedTools } : {}),
            signal: controller.signal,
          },
          (percent) => {
            if (destroyed || controller.signal.aborted) {
              return;
            }
            downloadProgress.set(percent);
            availability.set(percent >= 100 ? 'available' : 'downloading');
          },
        );

        if (destroyed) {
          session.destroy();
          throw new Error('injectLanguageModel: handle was destroyed during session creation.');
        }
        if (controller.signal.aborted) {
          session.destroy();
          throw createAbortError(controller.signal);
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
    isGenerating.set(false);
  }

  function destroy(): void {
    destroyed = true;
    abort();
    activeSession?.destroy();
    activeSession = null;
    activeProvider = null;
  }

  async function prepare(): Promise<void> {
    if (destroyed) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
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

  async function prompt(input: string): Promise<string> {
    if (destroyed) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    isGenerating.set(true);
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;

    try {
      const session = await ensureSession();
      if (!isCurrentRequest(controller)) {
        throw createAbortError(controller.signal);
      }

      const result = await session.prompt(input, { signal: controller.signal });
      if (isCurrentRequest(controller)) {
        text.set(result);
      }
      return result;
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

  async function promptStreaming(input: string): Promise<string> {
    if (destroyed) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    text.set('');
    isGenerating.set(true);
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;

    try {
      const session = await ensureSession();
      if (!isCurrentRequest(controller)) {
        throw createAbortError(controller.signal);
      }

      let accumulated = '';
      for await (const chunk of session.promptStreaming(input, { signal: controller.signal })) {
        if (!isCurrentRequest(controller)) {
          break;
        }
        accumulated += chunk;
        text.set(accumulated);
      }
      return accumulated;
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

  async function promptStructured<T>(input: string, responseConstraint: object): Promise<T> {
    if (destroyed) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    isGenerating.set(true);
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;

    try {
      const session = await ensureSession();
      if (!isCurrentRequest(controller)) {
        throw createAbortError(controller.signal);
      }

      return await session.promptStructured<T>(input, responseConstraint, {
        signal: controller.signal,
      });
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

  // Probe availability passively without creating a session (preserves user-gesture gate).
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
    isGenerating: isGenerating.asReadonly(),
    text: text.asReadonly(),
    error: error.asReadonly(),
    prepare,
    prompt,
    promptStreaming,
    promptStructured,
    abort,
    destroy,
  };
}
