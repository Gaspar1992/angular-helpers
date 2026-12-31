import type {
  AiAgentTurnResult,
  AiMiddlewareCallContext,
  AiMiddlewareParams,
  AiPromptInput,
  AiPromptOptions,
  AiProvider,
  AiProviderMiddleware,
  AiSession,
  AiSessionOptions,
  AiToolTurnInput,
  DeepPartial,
  WrapAiProviderOptions,
} from '../models/ai.types';

/**
 * Tracks `AiProvider` instances that already have DI-registered `AI_MIDDLEWARE`
 * applied so session controllers do not double-wrap them while still wrapping
 * providers registered outside `provideAi()` (such as `provideAiTesting()`).
 */
const DI_WRAPPED_PROVIDERS = new WeakSet<AiProvider>();

/** @internal */
export function applyDiAiMiddleware(
  provider: AiProvider,
  middlewares: readonly AiProviderMiddleware[] | null | undefined,
  providerId?: string,
): AiProvider {
  if (!middlewares || middlewares.length === 0 || DI_WRAPPED_PROVIDERS.has(provider)) {
    return provider;
  }
  const wrapped = wrapAiProvider(provider, middlewares, providerId ? { providerId } : undefined);
  DI_WRAPPED_PROVIDERS.add(wrapped);
  return wrapped;
}

function createInitialParams(
  operation: AiMiddlewareParams['operation'],
  input: AiPromptInput | AiToolTurnInput,
  options: AiPromptOptions | undefined,
  responseConstraint?: object,
): AiMiddlewareParams {
  return {
    operation,
    input,
    ...(responseConstraint !== undefined ? { responseConstraint } : {}),
    ...(options !== undefined ? { options: { ...options } } : {}),
  };
}

function runBaseGenerate(session: AiSession, params: AiMiddlewareParams): Promise<unknown> {
  switch (params.operation) {
    case 'prompt':
      return session.prompt(params.input as AiPromptInput, params.options);
    case 'promptStructured':
      return session.promptStructured(
        params.input as AiPromptInput,
        params.responseConstraint!,
        params.options,
      );
    case 'promptToolTurn':
      return session.promptToolTurn!(params.input as AiToolTurnInput, params.options);
    default:
      throw new Error(`Unsupported generate operation: ${params.operation}`);
  }
}

function runBaseStream(session: AiSession, params: AiMiddlewareParams): AsyncIterable<unknown> {
  switch (params.operation) {
    case 'promptStreaming':
      return session.promptStreaming(params.input as AiPromptInput, params.options);
    case 'promptStructuredStreaming':
      return session.promptStructuredStreaming!(
        params.input as AiPromptInput,
        params.responseConstraint!,
        params.options,
      );
    case 'promptToolTurnStreaming':
      return session.promptToolTurnStreaming!(params.input as AiToolTurnInput, params.options);
    default:
      throw new Error(`Unsupported stream operation: ${params.operation}`);
  }
}

function executeGenerateChain(
  session: AiSession,
  middlewares: readonly AiProviderMiddleware[],
  context: AiMiddlewareCallContext,
  initialParams: AiMiddlewareParams,
): Promise<unknown> {
  const invoke = async (index: number, currentParams: AiMiddlewareParams): Promise<unknown> => {
    if (index >= middlewares.length) {
      return runBaseGenerate(session, currentParams);
    }

    const mw = middlewares[index];
    const nextParams = mw.transformParams
      ? await mw.transformParams({ params: currentParams, type: 'generate', context })
      : currentParams;

    if (mw.wrapGenerate) {
      return mw.wrapGenerate({
        params: nextParams,
        context,
        doGenerate: () => invoke(index + 1, nextParams),
      });
    }

    return invoke(index + 1, nextParams);
  };

  return invoke(0, initialParams);
}

function executeStreamChain(
  session: AiSession,
  middlewares: readonly AiProviderMiddleware[],
  context: AiMiddlewareCallContext,
  initialParams: AiMiddlewareParams,
): AsyncIterable<unknown> {
  const invoke = async (
    index: number,
    currentParams: AiMiddlewareParams,
  ): Promise<AsyncIterable<unknown>> => {
    if (index >= middlewares.length) {
      return runBaseStream(session, currentParams);
    }

    const mw = middlewares[index];
    const nextParams = mw.transformParams
      ? await mw.transformParams({ params: currentParams, type: 'stream', context })
      : currentParams;

    if (mw.wrapStream) {
      return mw.wrapStream({
        params: nextParams,
        context,
        doStream: () => invoke(index + 1, nextParams),
      });
    }

    return invoke(index + 1, nextParams);
  };

  return {
    async *[Symbol.asyncIterator](): AsyncIterator<unknown> {
      const signal = initialParams.options?.signal;
      if (signal?.aborted) {
        return;
      }

      const stream = await invoke(0, initialParams);
      if (signal?.aborted) {
        return;
      }

      const iterator = stream[Symbol.asyncIterator]();
      try {
        while (true) {
          if (signal?.aborted) {
            return;
          }
          const step = await iterator.next();
          if (step.done) {
            return;
          }
          if (signal?.aborted) {
            return;
          }
          yield step.value;
        }
      } finally {
        if (typeof iterator.return === 'function') {
          await iterator.return();
        }
      }
    },
  };
}

function wrapSession(
  session: AiSession,
  middlewares: readonly AiProviderMiddleware[],
  baseContext: Omit<AiMiddlewareCallContext, 'session'>,
): AiSession {
  const context: AiMiddlewareCallContext = {
    ...baseContext,
    session,
  };

  const wrapped: AiSession = {
    get contextUsage() {
      return session.contextUsage;
    },
    get contextWindow() {
      return session.contextWindow;
    },
    get lastTurnUsage() {
      return session.lastTurnUsage;
    },
    get cumulativeUsage() {
      return session.cumulativeUsage;
    },
    get inputTokens() {
      return session.inputTokens;
    },
    get outputTokens() {
      return session.outputTokens;
    },
    get totalTokens() {
      return session.totalTokens;
    },
    get finishReason() {
      return session.finishReason;
    },
    get lastTurnReasoning() {
      return session.lastTurnReasoning;
    },
    get lastTurnCitations() {
      return session.lastTurnCitations;
    },
    prompt: (input: AiPromptInput, options?: AiPromptOptions): Promise<string> =>
      executeGenerateChain(
        session,
        middlewares,
        context,
        createInitialParams('prompt', input, options),
      ) as Promise<string>,
    promptStreaming: (input: AiPromptInput, options?: AiPromptOptions): AsyncIterable<string> =>
      executeStreamChain(
        session,
        middlewares,
        context,
        createInitialParams('promptStreaming', input, options),
      ) as AsyncIterable<string>,
    promptStructured: <T>(
      input: AiPromptInput,
      responseConstraint: object,
      options?: AiPromptOptions,
    ): Promise<T> =>
      executeGenerateChain(
        session,
        middlewares,
        context,
        createInitialParams('promptStructured', input, options, responseConstraint),
      ) as Promise<T>,
    ...(typeof session.promptStructuredStreaming === 'function'
      ? {
          promptStructuredStreaming: <T>(
            input: AiPromptInput,
            responseConstraint: object,
            options?: AiPromptOptions,
          ): AsyncIterable<DeepPartial<T>> =>
            executeStreamChain(
              session,
              middlewares,
              context,
              createInitialParams('promptStructuredStreaming', input, options, responseConstraint),
            ) as AsyncIterable<DeepPartial<T>>,
        }
      : {}),
    ...(typeof session.promptToolTurn === 'function'
      ? {
          promptToolTurn: (
            input: AiToolTurnInput,
            options?: AiPromptOptions,
          ): Promise<AiAgentTurnResult> =>
            executeGenerateChain(
              session,
              middlewares,
              context,
              createInitialParams('promptToolTurn', input, options),
            ) as Promise<AiAgentTurnResult>,
        }
      : {}),
    ...(typeof session.promptToolTurnStreaming === 'function'
      ? {
          promptToolTurnStreaming: (
            input: AiToolTurnInput,
            options?: AiPromptOptions,
          ): AsyncIterable<AiAgentTurnResult> =>
            executeStreamChain(
              session,
              middlewares,
              context,
              createInitialParams('promptToolTurnStreaming', input, options),
            ) as AsyncIterable<AiAgentTurnResult>,
        }
      : {}),
    ...(typeof session.measureContextUsage === 'function'
      ? {
          measureContextUsage: (input: AiPromptInput, options?: AiPromptOptions) =>
            session.measureContextUsage!(input, options),
        }
      : {}),
    ...(typeof session.append === 'function'
      ? {
          append: (input: AiPromptInput, options?: AiPromptOptions) =>
            session.append!(input, options),
        }
      : {}),
    ...(typeof session.onContextOverflow === 'function'
      ? {
          onContextOverflow: (listener: () => void) => session.onContextOverflow!(listener),
        }
      : {}),
    ...(typeof session.clone === 'function'
      ? {
          clone: async (cloneOptions?: AiPromptOptions): Promise<AiSession> => {
            const cloned = await session.clone!(cloneOptions);
            return wrapSession(cloned, middlewares, baseContext);
          },
        }
      : {}),
    destroy: (): void => {
      session.destroy();
    },
  };

  return wrapped;
}

/**
 * Wraps an `AiProvider` with one or more composable `AiProviderMiddleware` hooks.
 *
 * Middlewares execute in deterministic order for `[m1, m2]`:
 * - `transformParams`: `m1` runs first, then `m2` receives `m1`'s output.
 * - `wrapGenerate` / `wrapStream`: `m1` wraps `m2`, which wraps the underlying provider.
 *
 * Cloned sessions automatically retain the same middleware chain.
 */
export function wrapAiProvider(
  provider: AiProvider,
  middleware: AiProviderMiddleware | readonly AiProviderMiddleware[],
  options?: WrapAiProviderOptions,
): AiProvider {
  const list = Array.isArray(middleware) ? middleware : [middleware];
  if (list.length === 0) {
    return provider;
  }

  const frozenMiddlewares = list.slice();
  const providerId = options?.providerId ?? provider.id;

  return {
    kind: provider.kind,
    ...(providerId !== undefined ? { id: providerId } : {}),
    ...(provider.model !== undefined ? { model: provider.model } : {}),
    availability: (availabilityOptions) => provider.availability(availabilityOptions),
    createSession: async (
      sessionOptions: AiSessionOptions = {},
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiSession> => {
      const normalizedOptions: AiSessionOptions = { ...sessionOptions };
      const session = await provider.createSession(normalizedOptions, onDownloadProgress);
      const model =
        typeof normalizedOptions.model === 'string' && normalizedOptions.model.trim().length > 0
          ? normalizedOptions.model
          : provider.model;
      return wrapSession(session, frozenMiddlewares, {
        ...(providerId !== undefined ? { providerId } : {}),
        providerKind: provider.kind,
        ...(model !== undefined ? { model } : {}),
        sessionOptions: normalizedOptions,
      });
    },
  };
}
