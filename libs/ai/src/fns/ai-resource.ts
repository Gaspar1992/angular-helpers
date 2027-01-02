import { isPlatformBrowser } from '@angular/common';
import {
  type EffectRef,
  PLATFORM_ID,
  PendingTasks,
  type StateKey,
  TransferState,
  assertInInjectionContext,
  computed,
  effect,
  inject,
  makeStateKey,
  signal,
  untracked,
} from '@angular/core';
import type {
  AiCitation,
  AiCumulativeUsage,
  AiPromptInput,
  AiPromptMessage,
  AiResourceHandle,
  AiResourceOptions,
  AiResourceSchemaOptions,
  AiResourceStatus,
  AiResourceTextOptions,
  AiSchema,
  AiSession,
  AiTurnUsage,
  DeepPartial,
  InferAiSchema,
} from '../models/ai.types';
import { AI_SSR_SUPPORT, AI_SSR_TIMEOUT_MS } from '../providers/ai.providers';
import { createContextMetrics } from '../utils/ai-chat-helpers';
import { resolveJsonSchemaConstraint, validateAiSchema } from '../utils/ai-schema';
import { isAbortError } from '../utils/abort-utils';
import { createAiSessionController } from '../utils/ai-session-controller';
import { createAiTurnMetadata } from '../utils/ai-turn-metadata';
import { promptInputToText } from '../utils/prompt-input';

const NO_REQUEST = Symbol('AI_RESOURCE_NO_REQUEST');
const DEFAULT_SSR_TIMEOUT_MS = 10_000;
const TRANSFER_KEY_PREFIX = '@angular-helpers/ai:resource:';

interface AiResourceTransferPayload {
  readonly value: unknown;
  readonly status: 'resolved';
  readonly lastTurnUsage?: AiTurnUsage;
  readonly cumulativeUsage?: AiCumulativeUsage;
  readonly reasoning?: string;
  readonly citations?: readonly AiCitation[];
}

interface AiResourceTransferMetadata {
  readonly lastTurnUsage: AiTurnUsage | null;
  readonly cumulativeUsage: AiCumulativeUsage | null;
  readonly reasoning: string;
  readonly citations: readonly AiCitation[];
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function canonicalizeJson(value: unknown, seen = new Set<object>()): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value !== 'object') {
    return 'null';
  }
  if (seen.has(value)) {
    return '"[Circular]"';
  }
  if (Array.isArray(value)) {
    seen.add(value);
    const items = value.map((item) => canonicalizeJson(item, seen));
    seen.delete(value);
    return `[${items.join(',')}]`;
  }
  seen.add(value);
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const entries: string[] = [];
  for (const key of keys) {
    const prop = record[key];
    if (prop === undefined || typeof prop === 'function' || typeof prop === 'symbol') {
      continue;
    }
    entries.push(`${JSON.stringify(key)}:${canonicalizeJson(prop, seen)}`);
  }
  seen.delete(value);
  return `{${entries.join(',')}}`;
}

function fingerprintPromptInput(input: AiPromptInput): string {
  if (typeof input === 'string') {
    return `s:${input}`;
  }
  if (Array.isArray(input)) {
    return `a:${input.map((msg) => `${msg.role}:${promptInputToText(msg)}`).join('\u001e')}`;
  }
  const message = input as AiPromptMessage;
  return `m:${message.role}:${promptInputToText(message)}`;
}

function resolveTransferStateKey<Schema extends AiSchema>(
  options: AiResourceOptions<Schema>,
  req: AiPromptInput,
): StateKey<AiResourceTransferPayload> {
  if (options.transferKey !== undefined && options.transferKey.length > 0) {
    return makeStateKey<AiResourceTransferPayload>(options.transferKey);
  }

  const schemaFingerprint =
    options.schema !== undefined
      ? `schema:${fnv1aHex(canonicalizeJson(resolveJsonSchemaConstraint(options.schema)))}`
      : 'text';

  const canonical = [
    options.provider ?? '',
    options.model ?? '',
    options.systemPrompt ?? '',
    schemaFingerprint,
    fingerprintPromptInput(req),
  ].join('\u001f');
  return makeStateKey<AiResourceTransferPayload>(`${TRANSFER_KEY_PREFIX}${fnv1aHex(canonical)}`);
}

function isPlainJsonSerializable(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (typeof value !== 'object') {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }

  if (Array.isArray(value)) {
    seen.add(value);
    for (const item of value) {
      if (!isPlainJsonSerializable(item, seen)) {
        seen.delete(value);
        return false;
      }
    }
    seen.delete(value);
    return true;
  }

  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }

  seen.add(value);
  for (const propValue of Object.values(value)) {
    if (propValue !== undefined && !isPlainJsonSerializable(propValue, seen)) {
      seen.delete(value);
      return false;
    }
  }
  seen.delete(value);
  return true;
}

function isTransferPayload(value: unknown): value is AiResourceTransferPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    (value as { status?: unknown }).status === 'resolved' &&
    'value' in value &&
    (value as { value?: unknown }).value !== undefined
  );
}

function isPlainRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function writeTransferState<Schema extends AiSchema>(
  transferState: TransferState,
  options: AiResourceOptions<Schema>,
  req: AiPromptInput,
  result: unknown,
  metadata?: AiResourceTransferMetadata,
): void {
  if (!isPlainJsonSerializable(result)) {
    return;
  }
  const key = resolveTransferStateKey(options, req);
  const payload: AiResourceTransferPayload = {
    value: result,
    status: 'resolved',
    ...(metadata?.lastTurnUsage && isPlainJsonSerializable(metadata.lastTurnUsage)
      ? { lastTurnUsage: metadata.lastTurnUsage }
      : {}),
    ...(metadata?.cumulativeUsage && isPlainJsonSerializable(metadata.cumulativeUsage)
      ? { cumulativeUsage: metadata.cumulativeUsage }
      : {}),
    ...(typeof metadata?.reasoning === 'string' && metadata.reasoning.length > 0
      ? { reasoning: metadata.reasoning }
      : {}),
    ...(metadata?.citations &&
    metadata.citations.length > 0 &&
    isPlainJsonSerializable(metadata.citations)
      ? { citations: metadata.citations }
      : {}),
  };
  transferState.set(key, payload);
}

/**
 * Declarative, signal-driven AI resource primitive backed by either the browser's
 * built-in Prompt API or a configured fallback provider.
 *
 * Automatically reruns and aborts prior in-flight prompts whenever signals read
 * inside `request()` change, skips execution when `request()` returns `undefined`,
 * and validates structured outputs at runtime when `schema` is provided (supporting
 * both `const` JSON Schema objects and Standard Schema v1 validators).
 *
 * Runs each execution in an isolated session by default (`sessionMode: 'stateless'`)
 * by cloning a pristine cached base session (or creating a fresh ephemeral session
 * when the provider omits `clone()`) and destroying it when the run settles or aborts.
 * Set `sessionMode: 'stateful'` to opt in to retaining prior turns across reloads.
 *
 * Preserves Chrome's user-gesture requirement: when `availability()` is `'downloadable'`,
 * `aiResource()` stays idle until an explicit `prepare()` or `reload()` gesture.
 */
export function aiResource<const Schema extends AiSchema>(
  options: AiResourceSchemaOptions<Schema>,
): AiResourceHandle<InferAiSchema<Schema>>;
export function aiResource(options: AiResourceTextOptions): AiResourceHandle<string>;
export function aiResource<const Schema extends AiSchema = AiSchema>(
  options: AiResourceOptions<Schema>,
): AiResourceHandle<unknown> {
  assertInInjectionContext(aiResource);

  const platformId = inject(PLATFORM_ID);
  const isBrowser = isPlatformBrowser(platformId);
  const globalSsrSupport = inject(AI_SSR_SUPPORT, { optional: true }) ?? false;
  const globalSsrTimeoutMs = inject(AI_SSR_TIMEOUT_MS, { optional: true });
  const transferState = inject(TransferState, { optional: true });
  const pendingTasks = inject(PendingTasks, { optional: true });
  const ssrEnabled = options.ssr ?? globalSsrSupport;
  const effectiveSsrTimeoutMs =
    options.ssrTimeoutMs ?? globalSsrTimeoutMs ?? DEFAULT_SSR_TIMEOUT_MS;
  const sessionMode = options.sessionMode ?? 'stateless';

  const value = signal<unknown>(undefined);
  const partialValue = signal<DeepPartial<unknown> | undefined>(undefined);
  const status = signal<AiResourceStatus>('idle');
  const isLoading = computed(() => status() === 'loading' || status() === 'streaming');
  const error = signal<unknown>(null);
  const prepared = signal(false);
  const { lastTurnUsage, cumulativeUsage, syncContextMetrics, restoreUsageMetrics } =
    createContextMetrics();
  const turnMetadata = createAiTurnMetadata();

  let activeAbortController: AbortController | null = null;
  let lastTriggeredRequest: AiPromptInput | typeof NO_REQUEST = NO_REQUEST;
  let hydratedInitialFingerprint: string | null = null;
  let effectRef: EffectRef | null = null;
  const activeEphemeralCleanups = new Set<() => void>();

  // Hydrate synchronously from TransferState before the initial effect() runs to prevent
  // loading flashes, layout shifts, and duplicate initial LLM provider calls on the browser.
  if (isBrowser && transferState) {
    const initialRequest = untracked(() => options.request());
    if (initialRequest !== undefined) {
      const transferKey = resolveTransferStateKey(options, initialRequest);
      if (transferState.hasKey(transferKey)) {
        const transferred = transferState.get(transferKey, null);
        transferState.remove(transferKey);
        if (isTransferPayload(transferred)) {
          value.set(transferred.value);
          partialValue.set(transferred.value as DeepPartial<unknown>);
          status.set('resolved');
          restoreUsageMetrics({
            ...(isPlainRecordObject(transferred.lastTurnUsage)
              ? { lastTurnUsage: transferred.lastTurnUsage as AiTurnUsage }
              : {}),
            ...(isPlainRecordObject(transferred.cumulativeUsage)
              ? { cumulativeUsage: transferred.cumulativeUsage as AiCumulativeUsage }
              : {}),
          });
          turnMetadata.restore({
            ...(typeof transferred.reasoning === 'string'
              ? { reasoning: transferred.reasoning }
              : {}),
            ...(Array.isArray(transferred.citations) ? { citations: transferred.citations } : {}),
          });
          lastTriggeredRequest = initialRequest;
          hydratedInitialFingerprint = fingerprintPromptInput(initialRequest);
        }
      }
    }
  }

  function trackEphemeralSession(session: AiSession): () => void {
    let sessionDestroyed = false;
    const cleanup = (): void => {
      if (sessionDestroyed) {
        return;
      }
      sessionDestroyed = true;
      activeEphemeralCleanups.delete(cleanup);
      session.destroy();
    };
    activeEphemeralCleanups.add(cleanup);
    return cleanup;
  }

  function destroyAllEphemeralSessions(): void {
    for (const cleanup of Array.from(activeEphemeralCleanups)) {
      cleanup();
    }
  }

  function isCurrentRequest(abortController: AbortController): boolean {
    return (
      !controller.isDestroyed() &&
      !abortController.signal.aborted &&
      activeAbortController === abortController
    );
  }

  function stop(): void {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    if (controller.hasPendingSession()) {
      controller.abortPendingSession();
    }
    const currentStatus = status();
    if (currentStatus === 'loading' || currentStatus === 'streaming') {
      status.set(value() !== undefined ? 'resolved' : 'idle');
    }
  }

  const controller = createAiSessionController('aiResource', options, () => {
    stop();
    destroyAllEphemeralSessions();
  });

  function destroy(): void {
    effectRef?.destroy();
    effectRef = null;
    syncContextMetrics(null);
    turnMetadata.reset();
    controller.destroy();
  }

  function clear(): void {
    stop();
    lastTriggeredRequest = NO_REQUEST;
    hydratedInitialFingerprint = null;
    value.set(undefined);
    partialValue.set(undefined);
    error.set(null);
    status.set('idle');
    syncContextMetrics(null);
    turnMetadata.reset();
    controller.resetSession();
  }

  async function prepare(): Promise<void> {
    error.set(null);
    try {
      await controller.ensureSession();
      prepared.set(true);
    } catch (err) {
      if (!controller.isDestroyed() && !isAbortError(err)) {
        error.set(err);
        status.set('error');
      }
      throw err;
    }
  }

  async function executeRequest(
    input: AiPromptInput,
    abortController: AbortController,
  ): Promise<unknown> {
    if (activeAbortController && activeAbortController !== abortController) {
      activeAbortController.abort();
    }
    activeAbortController = abortController;
    error.set(null);
    turnMetadata.reset();
    status.set('loading');

    // Force non-streaming execution during SSR so complete output is serialized to TransferState.
    const shouldStream = isBrowser && options.stream !== false;
    const schema = options.schema;
    let cleanupEphemeralSession: (() => void) | null = null;
    let removeAbortListener: (() => void) | null = null;
    let activeTurnSession: AiSession | null = null;

    try {
      let session: AiSession;
      if (sessionMode === 'stateless') {
        session = await controller.acquireIsolatedSession(abortController.signal);
        activeTurnSession = session;
        const cleanup = trackEphemeralSession(session);
        cleanupEphemeralSession = cleanup;
        if (abortController.signal.aborted) {
          cleanup();
          return undefined;
        }
        const onAbort = (): void => {
          cleanup();
        };
        abortController.signal.addEventListener('abort', onAbort, { once: true });
        removeAbortListener = () => {
          abortController.signal.removeEventListener('abort', onAbort);
        };
      } else {
        session = await controller.ensureSession();
        activeTurnSession = session;
      }

      if (!isCurrentRequest(abortController)) {
        return undefined;
      }

      const promptOptions = turnMetadata.createPromptOptions(abortController.signal, () =>
        isCurrentRequest(abortController),
      );

      if (schema !== undefined) {
        const responseConstraint = resolveJsonSchemaConstraint(schema);

        if (shouldStream && typeof session.promptStructuredStreaming === 'function') {
          let lastPartial: DeepPartial<unknown> | undefined;
          for await (const partial of session.promptStructuredStreaming<unknown>(
            input,
            responseConstraint,
            promptOptions,
          )) {
            if (!isCurrentRequest(abortController)) {
              return undefined;
            }
            status.set('streaming');
            lastPartial = partial;
            partialValue.set(partial);
          }

          if (!isCurrentRequest(abortController)) {
            return undefined;
          }

          const validated = await validateAiSchema(schema, lastPartial);
          if (!isCurrentRequest(abortController)) {
            return undefined;
          }

          partialValue.set(validated as DeepPartial<unknown>);
          value.set(validated);
          status.set('resolved');
          return validated;
        }

        const rawResult = await session.promptStructured<unknown>(
          input,
          responseConstraint,
          promptOptions,
        );

        if (!isCurrentRequest(abortController)) {
          return undefined;
        }

        const validated = await validateAiSchema(schema, rawResult);
        if (!isCurrentRequest(abortController)) {
          return undefined;
        }

        partialValue.set(validated as DeepPartial<unknown>);
        value.set(validated);
        status.set('resolved');
        return validated;
      }

      if (shouldStream) {
        let accumulated = '';
        for await (const chunk of session.promptStreaming(input, promptOptions)) {
          if (!isCurrentRequest(abortController)) {
            return undefined;
          }
          accumulated += chunk;
          status.set('streaming');
          partialValue.set(accumulated as DeepPartial<unknown>);
          value.set(accumulated);
        }

        if (!isCurrentRequest(abortController)) {
          return undefined;
        }

        partialValue.set(accumulated as DeepPartial<unknown>);
        value.set(accumulated);
        status.set('resolved');
        return accumulated;
      }

      const textResult = await session.prompt(input, promptOptions);
      if (!isCurrentRequest(abortController)) {
        return undefined;
      }

      partialValue.set(textResult as DeepPartial<unknown>);
      value.set(textResult);
      status.set('resolved');
      return textResult;
    } catch (err) {
      if (!isCurrentRequest(abortController) || isAbortError(err)) {
        if (activeAbortController === abortController) {
          status.set(value() !== undefined ? 'resolved' : 'idle');
        }
        return undefined;
      }
      error.set(err);
      status.set('error');
      throw err;
    } finally {
      if (activeTurnSession && isCurrentRequest(abortController)) {
        syncContextMetrics(activeTurnSession);
        turnMetadata.syncFromSession(activeTurnSession);
      }
      removeAbortListener?.();
      cleanupEphemeralSession?.();
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
    }
  }

  async function reload(): Promise<unknown> {
    const req = untracked(() => options.request());
    if (req === undefined) {
      clear();
      return undefined;
    }

    prepared.set(true);
    hydratedInitialFingerprint = null;
    lastTriggeredRequest = req;
    const abortController = new AbortController();
    return await executeRequest(req, abortController);
  }

  effectRef = effect((onCleanup) => {
    const req = options.request();
    const isPrepared = prepared();

    if ((!isBrowser && !ssrEnabled) || controller.isDestroyed()) {
      return;
    }

    if (req === undefined) {
      untracked(() => {
        lastTriggeredRequest = NO_REQUEST;
        hydratedInitialFingerprint = null;
        if (activeAbortController) {
          activeAbortController.abort();
          activeAbortController = null;
        }
        value.set(undefined);
        partialValue.set(undefined);
        error.set(null);
        status.set('idle');
        turnMetadata.reset();
      });
      return;
    }

    if (options.autoPrepare === false && !isPrepared) {
      return;
    }

    if (!isBrowser) {
      if (Object.is(req, lastTriggeredRequest)) {
        return;
      }

      lastTriggeredRequest = req;
      const abortController = new AbortController();

      onCleanup(() => {
        abortController.abort();
        if (activeAbortController === abortController) {
          activeAbortController = null;
        }
      });

      const runSsrTask = async (): Promise<void> => {
        let timeoutId: ReturnType<typeof setTimeout> | null = null;
        const timeoutPromise =
          effectiveSsrTimeoutMs > 0
            ? new Promise<'timeout'>((resolve) => {
                timeoutId = setTimeout(() => {
                  abortController.abort();
                  resolve('timeout');
                }, effectiveSsrTimeoutMs);
              })
            : null;

        const workPromise = untracked(async (): Promise<void> => {
          const resolved = await controller.resolveProvider();
          if (
            controller.isDestroyed() ||
            abortController.signal.aborted ||
            !resolved ||
            resolved.status !== 'available'
          ) {
            if (Object.is(lastTriggeredRequest, req)) {
              lastTriggeredRequest = NO_REQUEST;
            }
            return;
          }

          const result = await executeRequest(req, abortController);
          if (
            !controller.isDestroyed() &&
            !abortController.signal.aborted &&
            status() === 'resolved' &&
            result !== undefined &&
            transferState
          ) {
            writeTransferState(transferState, options, req, result, {
              lastTurnUsage: lastTurnUsage(),
              cumulativeUsage: cumulativeUsage(),
              reasoning: turnMetadata.reasoning(),
              citations: turnMetadata.citations(),
            });
          }
        }).catch(() => undefined);

        try {
          if (timeoutPromise) {
            await Promise.race([workPromise, timeoutPromise]);
          } else {
            await workPromise;
          }
        } finally {
          if (timeoutId !== null) {
            clearTimeout(timeoutId);
          }
        }
      };

      if (pendingTasks) {
        pendingTasks.run(runSsrTask);
      } else {
        void runSsrTask();
      }
      return;
    }

    const avail = controller.availability();

    // Preserve Chrome's user-gesture requirement: never auto-download when 'downloadable'.
    if (avail !== 'available') {
      return;
    }

    if (
      Object.is(req, lastTriggeredRequest) ||
      (hydratedInitialFingerprint !== null &&
        fingerprintPromptInput(req) === hydratedInitialFingerprint)
    ) {
      lastTriggeredRequest = req;
      return;
    }

    hydratedInitialFingerprint = null;
    lastTriggeredRequest = req;
    const abortController = new AbortController();

    onCleanup(() => {
      abortController.abort();
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
    });

    void untracked(() => executeRequest(req, abortController)).catch(() => undefined);
  });

  return {
    value: value.asReadonly(),
    partialValue: partialValue.asReadonly(),
    status: status.asReadonly(),
    isLoading,
    reasoning: turnMetadata.reasoning,
    citations: turnMetadata.citations,
    error: error.asReadonly(),
    availability: controller.availability,
    providerKind: controller.providerKind,
    activeProviderId: controller.activeProviderId,
    downloadProgress: controller.downloadProgress,
    lastTurnUsage,
    cumulativeUsage,
    hasValue: () => value() !== undefined,
    prepare,
    reload,
    stop,
    clear,
    destroy,
  };
}
