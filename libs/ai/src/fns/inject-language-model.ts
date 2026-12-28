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
  InferJsonSchema,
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

function createAbortError(signal: AbortSignal): unknown {
  return signal.reason ?? new Error('The operation was aborted.');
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
  let pendingSession: Promise<AiSession> | null = null;
  let sessionAbortController: AbortController | null = null;
  let activeAbortController: AbortController | null = null;
  let removeOverflowListener: (() => void) | null = null;
  let sessionEpoch = 0;
  let destroyed = false;

  const isBrowser = isPlatformBrowser(platformId);
  const availabilityOpts = buildAvailabilityOptions(options);

  function isCurrentRequest(controller: AbortController): boolean {
    return !destroyed && !controller.signal.aborted && activeAbortController === controller;
  }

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
      throw new Error('injectLanguageModel: handle has been destroyed.');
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
          throw new Error('injectLanguageModel: handle was destroyed during session creation.');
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
          throw new Error('injectLanguageModel: handle was destroyed during session creation.');
        }
        if (epoch !== sessionEpoch) {
          session.destroy();
          throw new Error('injectLanguageModel: handle was reset during session creation.');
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

  function abort(): void {
    activeAbortController?.abort();
    activeAbortController = null;
    sessionAbortController?.abort();
    sessionAbortController = null;
    pendingSession = null;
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
    let session: AiSession | null = null;

    try {
      session = await ensureSession();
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
      if (session && activeSession === session) {
        syncContextMetrics(session);
      }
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
    let session: AiSession | null = null;

    try {
      session = await ensureSession();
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
      if (session && activeSession === session) {
        syncContextMetrics(session);
      }
      if (activeAbortController === controller) {
        activeAbortController = null;
        isGenerating.set(false);
      }
    }
  }

  async function promptStructured<T = never, const Schema extends object = object>(
    input: string,
    responseConstraint: Schema,
  ): Promise<[T] extends [never] ? InferJsonSchema<Schema> : T> {
    if (destroyed) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    isGenerating.set(true);
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;
    let session: AiSession | null = null;

    try {
      session = await ensureSession();
      if (!isCurrentRequest(controller)) {
        throw createAbortError(controller.signal);
      }

      return await session.promptStructured<[T] extends [never] ? InferJsonSchema<Schema> : T>(
        input,
        responseConstraint,
        { signal: controller.signal },
      );
    } catch (err) {
      if (isCurrentRequest(controller)) {
        error.set(err);
      }
      throw err;
    } finally {
      if (session && activeSession === session) {
        syncContextMetrics(session);
      }
      if (activeAbortController === controller) {
        activeAbortController = null;
        isGenerating.set(false);
      }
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
      if (!destroyed) {
        error.set(err);
      }
      throw err;
    }
  }

  async function append(input: AiPromptInput): Promise<void> {
    if (destroyed) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;
    let session: AiSession | null = null;

    try {
      session = await ensureSession();
      if (!isCurrentRequest(controller)) {
        throw createAbortError(controller.signal);
      }
      if (typeof session.append !== 'function') {
        throw new Error('Active AI provider does not support session.append().');
      }
      await session.append(input, { signal: controller.signal });
    } catch (err) {
      if (isCurrentRequest(controller)) {
        error.set(err);
      }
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
      if (!destroyed) {
        error.set(err);
      }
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
 * Signal-first, SSR-safe handle for browser-native AI (`window.LanguageModel`)
 * with pluggable fallback provider support.
 *
 * Availability is probed passively without triggering a model download; call
 * `prepare()` or a prompt method inside a user gesture to create a session.
 */
export function injectLanguageModel(options: LanguageModelOptions = {}): LanguageModelHandle {
  assertInInjectionContext(injectLanguageModel);

  return createLanguageModelHandle({
    options,
    platformId: inject(PLATFORM_ID),
    destroyRef: inject(DestroyRef),
    builtInProvider: inject(AI_BUILT_IN_PROVIDER, { optional: true }),
    fallbackProvider: inject(AI_FALLBACK_PROVIDER, { optional: true }),
    toolRegistry: inject(AiToolRegistry, { optional: true }),
  });
}
