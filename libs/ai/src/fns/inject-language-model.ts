import {
  DestroyRef,
  Injector,
  PLATFORM_ID,
  assertInInjectionContext,
  inject,
  signal,
} from '@angular/core';
import type {
  AiAvailability,
  AiInterceptorFn,
  AiPromptInput,
  AiProvider,
  AiProviderKind,
  AiProviderMiddleware,
  AiRegisteredProvider,
  AiRoutingPolicy,
  AiSchema,
  AiSession,
  InferAiSchema,
  LanguageModelHandle,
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
import { createAbortErrorFromSignal, isAbortError } from '../utils/abort-utils';
import { createContextMetrics } from '../utils/ai-chat-helpers';
import { resolveJsonSchemaConstraint, validateAiSchema } from '@angular-helpers/ai/utils';
import { createAiSessionControllerFromDeps } from '../utils/ai-session-controller';
import { createAiTurnMetadata } from '../utils/ai-turn-metadata';

interface HandleDependencies {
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
  readonly initialProvider?: AiRegisteredProvider | null;
  readonly initialSession?: AiSession | null;
  readonly initialAvailability?: AiAvailability;
  readonly initialProviderKind?: AiProviderKind;
  readonly initialProviderId?: string | null;
}

function createLanguageModelHandle(deps: HandleDependencies): LanguageModelHandle {
  const isGenerating = signal(false);
  const text = signal('');
  const error = signal<unknown>(null);
  const { contextUsage, contextWindow, lastTurnUsage, cumulativeUsage, syncContextMetrics } =
    createContextMetrics();
  const turnMetadata = createAiTurnMetadata();
  const contextOverflow = signal(false);

  let activeAbortController: AbortController | null = null;
  let attachedSession: AiSession | null = null;
  let removeOverflowListener: (() => void) | null = null;

  function detachOverflowListener(): void {
    removeOverflowListener?.();
    removeOverflowListener = null;
    attachedSession = null;
  }

  function attachSession(session: AiSession): void {
    if (attachedSession === session) {
      return;
    }
    detachOverflowListener();
    attachedSession = session;
    contextOverflow.set(false);
    syncContextMetrics(session);
    if (typeof session.onContextOverflow === 'function') {
      removeOverflowListener = session.onContextOverflow(() => {
        contextOverflow.set(true);
        syncContextMetrics(session);
      });
    }
  }

  function abortActiveRequest(): void {
    activeAbortController?.abort();
    activeAbortController = null;
    isGenerating.set(false);
  }

  const controller = createAiSessionControllerFromDeps({
    callerName: 'injectLanguageModel',
    options: deps.options,
    platformId: deps.platformId,
    destroyRef: deps.destroyRef,
    builtInProvider: deps.builtInProvider,
    fallbackProvider: deps.fallbackProvider,
    registeredProviders: deps.registeredProviders,
    routingPolicy: deps.routingPolicy,
    toolRegistry: deps.toolRegistry,
    interceptors: deps.interceptors,
    injector: deps.injector,
    middlewares: deps.middlewares,
    ssrEnabled: deps.ssrEnabled,
    initialProvider: deps.initialProvider,
    initialSession: deps.initialSession,
    initialAvailability: deps.initialAvailability,
    initialProviderKind: deps.initialProviderKind,
    initialProviderId: deps.initialProviderId,
    onSessionCreated: attachSession,
    onDestroyCallback: () => {
      abortActiveRequest();
      detachOverflowListener();
      syncContextMetrics(null);
      turnMetadata.reset();
      contextOverflow.set(false);
    },
  });

  if (deps.initialSession) {
    attachSession(deps.initialSession);
  }

  function isCurrentRequest(requestController: AbortController): boolean {
    return (
      !controller.isDestroyed() &&
      !requestController.signal.aborted &&
      activeAbortController === requestController
    );
  }

  function abort(): void {
    abortActiveRequest();
    controller.abortPendingSession();
  }

  function reset(): void {
    abortActiveRequest();
    detachOverflowListener();
    controller.resetSession();
    text.set('');
    error.set(null);
    syncContextMetrics(null);
    turnMetadata.reset();
    contextOverflow.set(false);
  }

  function destroy(): void {
    controller.destroy();
  }

  async function prepare(): Promise<void> {
    if (controller.isDestroyed()) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    try {
      await controller.ensureSession();
    } catch (err) {
      if (!controller.isDestroyed() && !isAbortError(err)) {
        error.set(err);
      }
      throw err;
    }
  }

  async function prompt(input: AiPromptInput): Promise<string> {
    if (controller.isDestroyed()) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    turnMetadata.reset();
    isGenerating.set(true);
    activeAbortController?.abort();
    const requestController = new AbortController();
    activeAbortController = requestController;
    let session: AiSession | null = null;

    try {
      session = await controller.ensureSession();
      if (!isCurrentRequest(requestController)) {
        throw createAbortErrorFromSignal(requestController.signal);
      }

      const promptOptions = turnMetadata.createPromptOptions(requestController.signal, () =>
        isCurrentRequest(requestController),
      );
      const result = await session.prompt(input, promptOptions);
      if (isCurrentRequest(requestController)) {
        text.set(result);
      }
      return result;
    } catch (err) {
      if (isCurrentRequest(requestController)) {
        error.set(err);
      }
      throw err;
    } finally {
      if (session && controller.getActiveSession() === session) {
        syncContextMetrics(session);
        if (isCurrentRequest(requestController)) {
          turnMetadata.syncFromSession(session);
        }
      }
      if (activeAbortController === requestController) {
        activeAbortController = null;
        isGenerating.set(false);
      }
    }
  }

  async function promptStreaming(input: AiPromptInput): Promise<string> {
    if (controller.isDestroyed()) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    text.set('');
    turnMetadata.reset();
    isGenerating.set(true);
    activeAbortController?.abort();
    const requestController = new AbortController();
    activeAbortController = requestController;
    let session: AiSession | null = null;

    try {
      session = await controller.ensureSession();
      if (!isCurrentRequest(requestController)) {
        throw createAbortErrorFromSignal(requestController.signal);
      }

      const promptOptions = turnMetadata.createPromptOptions(requestController.signal, () =>
        isCurrentRequest(requestController),
      );
      let accumulated = '';
      for await (const chunk of session.promptStreaming(input, promptOptions)) {
        if (!isCurrentRequest(requestController)) {
          break;
        }
        accumulated += chunk;
        text.set(accumulated);
      }
      return accumulated;
    } catch (err) {
      if (isCurrentRequest(requestController)) {
        error.set(err);
      }
      throw err;
    } finally {
      if (session && controller.getActiveSession() === session) {
        syncContextMetrics(session);
        if (isCurrentRequest(requestController)) {
          turnMetadata.syncFromSession(session);
        }
      }
      if (activeAbortController === requestController) {
        activeAbortController = null;
        isGenerating.set(false);
      }
    }
  }

  async function promptStructured<T = never, const Schema extends AiSchema = object>(
    input: AiPromptInput,
    responseConstraint: Schema,
  ): Promise<[T] extends [never] ? InferAiSchema<Schema> : T> {
    if (controller.isDestroyed()) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    turnMetadata.reset();
    isGenerating.set(true);
    activeAbortController?.abort();
    const requestController = new AbortController();
    activeAbortController = requestController;
    let session: AiSession | null = null;

    try {
      session = await controller.ensureSession();
      if (!isCurrentRequest(requestController)) {
        throw createAbortErrorFromSignal(requestController.signal);
      }

      const jsonConstraint = resolveJsonSchemaConstraint(responseConstraint);
      const promptOptions = turnMetadata.createPromptOptions(requestController.signal, () =>
        isCurrentRequest(requestController),
      );
      const rawResult = await session.promptStructured<
        [T] extends [never] ? InferAiSchema<Schema> : T
      >(input, jsonConstraint, promptOptions);

      if (!isCurrentRequest(requestController)) {
        throw createAbortErrorFromSignal(requestController.signal);
      }

      return await validateAiSchema<[T] extends [never] ? InferAiSchema<Schema> : T>(
        responseConstraint,
        rawResult,
      );
    } catch (err) {
      if (isCurrentRequest(requestController)) {
        error.set(err);
      }
      throw err;
    } finally {
      if (session && controller.getActiveSession() === session) {
        syncContextMetrics(session);
        if (isCurrentRequest(requestController)) {
          turnMetadata.syncFromSession(session);
        }
      }
      if (activeAbortController === requestController) {
        activeAbortController = null;
        isGenerating.set(false);
      }
    }
  }

  async function measureContextUsage(input: AiPromptInput): Promise<number | null> {
    error.set(null);
    try {
      const session = await controller.ensureSession();
      if (typeof session.measureContextUsage !== 'function') {
        return null;
      }
      return await session.measureContextUsage(input);
    } catch (err) {
      if (!controller.isDestroyed()) {
        error.set(err);
      }
      throw err;
    }
  }

  async function append(input: AiPromptInput): Promise<void> {
    if (controller.isDestroyed()) {
      throw new Error('injectLanguageModel: handle has been destroyed.');
    }

    error.set(null);
    activeAbortController?.abort();
    const requestController = new AbortController();
    activeAbortController = requestController;
    let session: AiSession | null = null;

    try {
      session = await controller.ensureSession();
      if (!isCurrentRequest(requestController)) {
        throw createAbortErrorFromSignal(requestController.signal);
      }
      if (typeof session.append !== 'function') {
        throw new Error('Active AI provider does not support session.append().');
      }
      await session.append(input, { signal: requestController.signal });
    } catch (err) {
      if (isCurrentRequest(requestController)) {
        error.set(err);
      }
      throw err;
    } finally {
      if (session && controller.getActiveSession() === session) {
        syncContextMetrics(session);
      }
      if (activeAbortController === requestController) {
        activeAbortController = null;
      }
    }
  }

  async function clone(): Promise<LanguageModelHandle> {
    error.set(null);
    try {
      const cloned = await controller.cloneSession();
      return createLanguageModelHandle({
        ...deps,
        initialProvider: cloned.provider,
        initialSession: cloned.session,
        initialAvailability: 'available',
        initialProviderKind: cloned.provider.provider.kind,
        initialProviderId: cloned.provider.id,
      });
    } catch (err) {
      if (!controller.isDestroyed()) {
        error.set(err);
      }
      throw err;
    }
  }

  return {
    availability: controller.availability,
    providerKind: controller.providerKind,
    activeProviderId: controller.activeProviderId,
    downloadProgress: controller.downloadProgress,
    isGenerating: isGenerating.asReadonly(),
    text: text.asReadonly(),
    reasoning: turnMetadata.reasoning,
    citations: turnMetadata.citations,
    error: error.asReadonly(),
    contextUsage,
    contextWindow,
    contextOverflow: contextOverflow.asReadonly(),
    lastTurnUsage,
    cumulativeUsage,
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
 * with pluggable multi-provider routing and failover support.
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
    registeredProviders: inject(AI_PROVIDERS, { optional: true }),
    routingPolicy: inject(AI_ROUTING_POLICY, { optional: true }),
    toolRegistry: inject(AiToolRegistry, { optional: true }),
    interceptors: inject(AI_INTERCEPTORS, { optional: true }),
    injector: inject(Injector, { optional: true }),
    middlewares: inject(AI_MIDDLEWARE, { optional: true }),
    ssrEnabled: inject(AI_SSR_SUPPORT, { optional: true }) ?? false,
  });
}
