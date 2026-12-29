import { DestroyRef, PLATFORM_ID, assertInInjectionContext, inject, signal } from '@angular/core';
import type {
  AiAvailability,
  AiPromptInput,
  AiProvider,
  AiProviderKind,
  AiSession,
  InferJsonSchema,
  LanguageModelHandle,
  LanguageModelOptions,
} from '../models/ai.types';
import { AI_BUILT_IN_PROVIDER, AI_FALLBACK_PROVIDER } from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import {
  type AiSessionControllerDeps,
  createAbortError,
  createAiSessionController,
} from '../utils/ai-session-controller';

interface HandleDependencies extends AiSessionControllerDeps {
  readonly options: LanguageModelOptions;
  readonly initialProvider?: AiProvider | null;
  readonly initialSession?: AiSession | null;
  readonly initialAvailability?: AiAvailability;
  readonly initialProviderKind?: AiProviderKind;
}

function createLanguageModelHandle(deps: HandleDependencies): LanguageModelHandle {
  const { options, platformId, destroyRef, builtInProvider, fallbackProvider, toolRegistry } = deps;

  const isGenerating = signal(false);
  const text = signal('');
  const error = signal<unknown>(null);
  const contextUsage = signal<number | null>(null);
  const contextWindow = signal<number | null>(null);
  const contextOverflow = signal(false);

  let activeAbortController: AbortController | null = null;
  let removeOverflowListener: (() => void) | null = null;

  function syncContextMetrics(session: AiSession | null): void {
    if (!session) {
      contextUsage.set(null);
      contextWindow.set(null);
      return;
    }
    contextUsage.set(typeof session.contextUsage === 'number' ? session.contextUsage : null);
    contextWindow.set(typeof session.contextWindow === 'number' ? session.contextWindow : null);
  }

  function clearOverflowListener(): void {
    removeOverflowListener?.();
    removeOverflowListener = null;
  }

  function abortActiveRequest(): void {
    activeAbortController?.abort();
    activeAbortController = null;
    isGenerating.set(false);
  }

  const sessionController = createAiSessionController({
    callerName: 'injectLanguageModel',
    options,
    deps: {
      platformId,
      destroyRef,
      builtInProvider,
      fallbackProvider,
      toolRegistry,
    },
    initialProvider: deps.initialProvider,
    initialSession: deps.initialSession,
    initialAvailability: deps.initialAvailability,
    initialProviderKind: deps.initialProviderKind,
    onSessionDetach: clearOverflowListener,
    onSessionAttach: (session) => {
      contextOverflow.set(false);
      syncContextMetrics(session);
      if (typeof session.onContextOverflow === 'function') {
        removeOverflowListener = session.onContextOverflow(() => {
          contextOverflow.set(true);
          syncContextMetrics(session);
        });
      }
    },
    onDestroy: () => {
      abortActiveRequest();
      contextUsage.set(null);
      contextWindow.set(null);
      contextOverflow.set(false);
    },
  });

  function isCurrentRequest(controller: AbortController): boolean {
    return (
      !sessionController.isDestroyed() &&
      !controller.signal.aborted &&
      activeAbortController === controller
    );
  }

  function abort(): void {
    abortActiveRequest();
    sessionController.abortPendingSession();
  }

  function reset(): void {
    sessionController.resetSession();
    abortActiveRequest();
    text.set('');
    error.set(null);
    contextUsage.set(null);
    contextWindow.set(null);
    contextOverflow.set(false);
  }

  function destroy(): void {
    sessionController.destroy();
  }

  async function prepare(): Promise<void> {
    if (sessionController.isDestroyed()) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    const sessionPromise = sessionController.ensureSession();
    const creationSignal = sessionController.getPendingSessionSignal();
    try {
      await sessionPromise;
    } catch (err) {
      if (!sessionController.isDestroyed() && !creationSignal?.aborted) {
        error.set(err);
      }
      throw err;
    }
  }

  async function runRequest<T>(
    tracksGenerating: boolean,
    fn: (session: AiSession, controller: AbortController) => Promise<T>,
  ): Promise<T> {
    if (sessionController.isDestroyed()) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    if (tracksGenerating) {
      isGenerating.set(true);
    }
    activeAbortController?.abort();
    const controller = new AbortController();
    activeAbortController = controller;
    let session: AiSession | null = null;

    try {
      session = await sessionController.ensureSession();
      if (!isCurrentRequest(controller)) {
        throw createAbortError(controller.signal);
      }
      return await fn(session, controller);
    } catch (err) {
      if (isCurrentRequest(controller)) {
        error.set(err);
      }
      throw err;
    } finally {
      if (session && sessionController.getActiveSession() === session) {
        syncContextMetrics(session);
      }
      if (activeAbortController === controller) {
        activeAbortController = null;
        if (tracksGenerating) {
          isGenerating.set(false);
        }
      }
    }
  }

  async function prompt(input: string): Promise<string> {
    return runRequest(true, async (session, controller) => {
      const result = await session.prompt(input, { signal: controller.signal });
      if (isCurrentRequest(controller)) {
        text.set(result);
      }
      return result;
    });
  }

  async function promptStreaming(input: string): Promise<string> {
    if (sessionController.isDestroyed()) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }
    text.set('');
    return runRequest(true, async (session, controller) => {
      let accumulated = '';
      for await (const chunk of session.promptStreaming(input, { signal: controller.signal })) {
        if (!isCurrentRequest(controller)) {
          break;
        }
        accumulated += chunk;
        text.set(accumulated);
      }
      return accumulated;
    });
  }

  async function promptStructured<T = never, const Schema extends object = object>(
    input: string,
    responseConstraint: Schema,
  ): Promise<[T] extends [never] ? InferJsonSchema<Schema> : T> {
    return runRequest(true, (session, controller) =>
      session.promptStructured<[T] extends [never] ? InferJsonSchema<Schema> : T>(
        input,
        responseConstraint,
        { signal: controller.signal },
      ),
    );
  }

  async function measureContextUsage(input: AiPromptInput): Promise<number | null> {
    error.set(null);
    try {
      const session = await sessionController.ensureSession();
      if (typeof session.measureContextUsage !== 'function') {
        return null;
      }
      return await session.measureContextUsage(input);
    } catch (err) {
      if (!sessionController.isDestroyed()) {
        error.set(err);
      }
      throw err;
    }
  }

  async function append(input: AiPromptInput): Promise<void> {
    return runRequest(false, async (session, controller) => {
      if (typeof session.append !== 'function') {
        throw new Error('Active AI provider does not support session.append().');
      }
      await session.append(input, { signal: controller.signal });
    });
  }

  async function clone(): Promise<LanguageModelHandle> {
    error.set(null);
    try {
      const { provider, session: clonedSession } = await sessionController.cloneSession();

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
      if (!sessionController.isDestroyed()) {
        error.set(err);
      }
      throw err;
    }
  }

  return {
    availability: sessionController.availability,
    providerKind: sessionController.providerKind,
    downloadProgress: sessionController.downloadProgress,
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
