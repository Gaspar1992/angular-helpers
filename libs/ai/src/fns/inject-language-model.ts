import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, PLATFORM_ID, assertInInjectionContext, inject, signal } from '@angular/core';
import type {
  AiAvailability,
  AiAvailabilityOptions,
  AiPromptInput,
  AiProvider,
  AiProviderKind,
  AiSession,
  AiSessionOptions,
  AnyAiToolDescriptor,
  LanguageModelHandle,
  LanguageModelOptions,
} from '../models/ai.types';
import { AI_BUILT_IN_PROVIDER, AI_FALLBACK_PROVIDER } from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';

interface HandleDependencies {
  readonly options: LanguageModelOptions;
  readonly platformId: object;
  readonly destroyRef: DestroyRef;
  readonly builtInProvider: AiProvider | null;
  readonly fallbackProvider: AiProvider | null;
  readonly toolRegistry: AiToolRegistry | null;
  readonly initialProvider?: AiProvider | null;
  readonly initialSession?: AiSession | null;
  readonly initialAvailability?: AiAvailability;
  readonly initialProviderKind?: AiProviderKind;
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
): AiSessionOptions {
  const resolvedTools = resolveSessionTools(options, toolRegistry);
  return {
    ...(options.systemPrompt ? { systemPrompt: options.systemPrompt } : {}),
    ...(options.initialPrompts ? { initialPrompts: options.initialPrompts } : {}),
    ...(options.samplingMode !== undefined ? { samplingMode: options.samplingMode } : {}),
    ...(options.expectedInputs ? { expectedInputs: options.expectedInputs } : {}),
    ...(options.expectedOutputs ? { expectedOutputs: options.expectedOutputs } : {}),
    ...(resolvedTools ? { tools: resolvedTools } : {}),
  };
}

function createLanguageModelHandle(deps: HandleDependencies): LanguageModelHandle {
  const { options, platformId, destroyRef, builtInProvider, fallbackProvider, toolRegistry } = deps;

  const availability = signal<AiAvailability>(deps.initialAvailability ?? 'unavailable');
  const providerKind = signal<AiProviderKind>(deps.initialProviderKind ?? 'none');
  const downloadProgress = signal<number | null>(null);
  const isGenerating = signal(false);
  const text = signal('');
  const error = signal<unknown>(null);
  const contextUsage = signal<number | null>(null);
  const contextWindow = signal<number | null>(null);
  const contextOverflow = signal(false);

  let activeProvider: AiProvider | null = deps.initialProvider ?? null;
  let activeSession: AiSession | null = null;
  let activeAbortController: AbortController | null = null;
  let removeOverflowListener: (() => void) | null = null;
  let sessionEpoch = 0;
  let destroyed = false;

  const isBrowser = isPlatformBrowser(platformId);
  const availabilityOpts = buildAvailabilityOptions(options);

  function syncContextMetrics(session: AiSession | null): void {
    if (!session) {
      contextUsage.set(null);
      contextWindow.set(null);
      return;
    }
    contextUsage.set(typeof session.contextUsage === 'number' ? session.contextUsage : null);
    contextWindow.set(typeof session.contextWindow === 'number' ? session.contextWindow : null);
  }

  function detachSession(): void {
    removeOverflowListener?.();
    removeOverflowListener = null;
    activeSession?.destroy();
    activeSession = null;
  }

  function attachSession(session: AiSession): void {
    removeOverflowListener?.();
    removeOverflowListener = null;
    activeSession = session;
    contextOverflow.set(false);
    syncContextMetrics(session);
    if (typeof session.onContextOverflow === 'function') {
      removeOverflowListener = session.onContextOverflow(() => {
        contextOverflow.set(true);
        syncContextMetrics(session);
      });
    }
  }

  if (deps.initialSession) {
    attachSession(deps.initialSession);
  }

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

  async function createFreshSession(provider: AiProvider): Promise<AiSession> {
    return provider.createSession(buildSessionOptions(options, toolRegistry), (percent) => {
      downloadProgress.set(percent);
      availability.set(percent >= 100 ? 'available' : 'downloading');
    });
  }

  async function ensureSession(): Promise<AiSession> {
    if (destroyed) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }
    if (activeSession) {
      return activeSession;
    }

    const epoch = sessionEpoch;
    const provider = activeProvider ?? (await resolveProvider());
    if (!provider) {
      throw new Error('No AI provider is available in the current environment.');
    }

    const session = await createFreshSession(provider);

    if (destroyed) {
      session.destroy();
      throw new Error('injectLanguageModel: handle was destroyed during session creation.');
    }
    if (epoch !== sessionEpoch) {
      session.destroy();
      throw new Error('injectLanguageModel: handle was reset during session creation.');
    }

    attachSession(session);
    availability.set('available');
    return session;
  }

  function abort(): void {
    activeAbortController?.abort();
    activeAbortController = null;
    isGenerating.set(false);
  }

  function reset(): void {
    sessionEpoch += 1;
    abort();
    detachSession();
    text.set('');
    error.set(null);
    contextUsage.set(null);
    contextWindow.set(null);
    contextOverflow.set(false);
  }

  function destroy(): void {
    destroyed = true;
    sessionEpoch += 1;
    abort();
    detachSession();
    activeProvider = null;
    contextUsage.set(null);
    contextWindow.set(null);
    contextOverflow.set(false);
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
    let session: AiSession | null = null;

    try {
      session = await ensureSession();
      const result = await session.prompt(input, { signal: controller.signal });
      text.set(result);
      return result;
    } catch (err) {
      error.set(err);
      throw err;
    } finally {
      if (session && activeSession === session) {
        syncContextMetrics(session);
      }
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
    let session: AiSession | null = null;

    try {
      session = await ensureSession();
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
      if (session && activeSession === session) {
        syncContextMetrics(session);
      }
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
    let session: AiSession | null = null;

    try {
      session = await ensureSession();
      return await session.promptStructured<T>(input, responseConstraint, {
        signal: controller.signal,
      });
    } catch (err) {
      error.set(err);
      throw err;
    } finally {
      if (session && activeSession === session) {
        syncContextMetrics(session);
      }
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      isGenerating.set(false);
    }
  }

  async function measureContextUsage(input: AiPromptInput): Promise<number | null> {
    error.set(null);
    try {
      const session = await ensureSession();
      if (typeof session.measureContextUsage !== 'function') {
        return null;
      }
      return await session.measureContextUsage(input);
    } catch (err) {
      error.set(err);
      throw err;
    }
  }

  async function append(input: AiPromptInput): Promise<void> {
    error.set(null);
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;
    let session: AiSession | null = null;

    try {
      session = await ensureSession();
      if (typeof session.append !== 'function') {
        throw new Error('Active AI provider does not support session.append().');
      }
      await session.append(input, { signal: controller.signal });
    } catch (err) {
      error.set(err);
      throw err;
    } finally {
      if (session && activeSession === session) {
        syncContextMetrics(session);
      }
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
    }
  }

  async function clone(): Promise<LanguageModelHandle> {
    error.set(null);
    try {
      if (destroyed) {
        throw new Error('injectLanguageModel: handle has been destroyed.');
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
        throw new Error('injectLanguageModel: handle was destroyed during session clone.');
      }

      return createLanguageModelHandle({
        options,
        platformId,
        destroyRef,
        builtInProvider,
        fallbackProvider,
        toolRegistry,
        initialProvider: provider,
        initialSession: clonedSession,
        initialAvailability: 'available',
        initialProviderKind: provider.kind,
      });
    } catch (err) {
      error.set(err);
      throw err;
    }
  }

  // Probe availability passively without creating a session (preserves user-gesture gate).
  if (isBrowser && !deps.initialSession) {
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
    contextUsage: contextUsage.asReadonly(),
    contextWindow: contextWindow.asReadonly(),
    contextOverflow: contextOverflow.asReadonly(),
    prepare,
    prompt,
    promptStreaming,
    promptStructured,
    measureContextUsage,
    append,
    abort,
    reset,
    clone,
    destroy,
  };
}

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

  return createLanguageModelHandle({
    options,
    platformId,
    destroyRef,
    builtInProvider,
    fallbackProvider,
    toolRegistry,
  });
}
