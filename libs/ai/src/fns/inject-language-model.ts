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
  let activeAbortController: AbortController | null = null;
  let destroyed = false;

  const isBrowser = isPlatformBrowser(platformId);

  async function resolveProvider(): Promise<AiProvider | null> {
    if (!isBrowser) {
      availability.set('unavailable');
      providerKind.set('none');
      return null;
    }

    if (builtInProvider) {
      const builtInStatus = await builtInProvider.availability();
      if (builtInStatus !== 'unavailable') {
        availability.set(builtInStatus);
        providerKind.set('built-in');
        activeProvider = builtInProvider;
        return builtInProvider;
      }
    }

    if (fallbackProvider) {
      const fallbackStatus = await fallbackProvider.availability();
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

  async function ensureSession(): Promise<AiSession> {
    if (destroyed) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }
    if (activeSession) {
      return activeSession;
    }

    const provider = activeProvider ?? (await resolveProvider());
    if (!provider) {
      throw new Error('No AI provider is available in the current environment.');
    }

    const resolvedTools =
      options.tools === 'registered' ? (toolRegistry?.tools() ?? []) : options.tools;

    const session = await provider.createSession(
      {
        ...(options.systemPrompt ? { systemPrompt: options.systemPrompt } : {}),
        ...(resolvedTools ? { tools: resolvedTools } : {}),
      },
      (percent) => {
        downloadProgress.set(percent);
        availability.set(percent >= 100 ? 'available' : 'downloading');
      },
    );

    if (destroyed) {
      session.destroy();
      throw new Error('injectLanguageModel: handle was destroyed during session creation.');
    }

    activeSession = session;
    availability.set('available');
    return session;
  }

  function abort(): void {
    activeAbortController?.abort();
    activeAbortController = null;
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
    error.set(null);
    try {
      await ensureSession();
    } catch (err) {
      error.set(err);
      throw err;
    }
  }

  async function prompt(input: string): Promise<string> {
    error.set(null);
    isGenerating.set(true);
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;

    try {
      const session = await ensureSession();
      const result = await session.prompt(input, { signal: controller.signal });
      text.set(result);
      return result;
    } catch (err) {
      error.set(err);
      throw err;
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      isGenerating.set(false);
    }
  }

  async function promptStreaming(input: string): Promise<string> {
    error.set(null);
    text.set('');
    isGenerating.set(true);
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;

    try {
      const session = await ensureSession();
      let accumulated = '';
      for await (const chunk of session.promptStreaming(input, { signal: controller.signal })) {
        accumulated += chunk;
        text.set(accumulated);
      }
      return accumulated;
    } catch (err) {
      error.set(err);
      throw err;
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      isGenerating.set(false);
    }
  }

  async function promptStructured<T>(input: string, responseConstraint: object): Promise<T> {
    error.set(null);
    isGenerating.set(true);
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;

    try {
      const session = await ensureSession();
      return await session.promptStructured<T>(input, responseConstraint, {
        signal: controller.signal,
      });
    } catch (err) {
      error.set(err);
      throw err;
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      isGenerating.set(false);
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
