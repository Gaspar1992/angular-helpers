import { PLATFORM_ID, assertInInjectionContext, computed, inject, signal } from '@angular/core';
import { AI_PROOFREADER_ADAPTER } from '../tasks.providers';
import type {
  AiProofreadCorrection,
  AiProofreaderAdapter,
  AiProofreaderHandle,
  AiProofreaderOptions,
  AiProofreaderSession,
  AiProofreadResult,
} from '../tasks.types';
import {
  type NativeDownloadProgressMonitor,
  createDownloadMonitor,
  probeNativeTaskAvailability,
  resolveNativeTaskApi,
} from '../utils/native-task-utils';
import { createPromptProofreaderAdapter } from '../utils/prompt-fallback-adapters';
import { createAiTaskController } from '../utils/task-session-controller';

interface NativeProofreaderCreateOptions {
  readonly expectedInputLanguages?: readonly string[];
  readonly includeCorrectionTypes?: boolean;
  readonly includeCorrectionExplanations?: boolean;
  readonly correctionExplanationLanguage?: string;
  readonly signal?: AbortSignal;
  readonly monitor?: (monitor: NativeDownloadProgressMonitor) => void;
}

interface NativeProofreaderSession {
  proofread(input: string, options?: { readonly signal?: AbortSignal }): Promise<AiProofreadResult>;
  destroy?(): void;
}

function buildNativeProofreaderOptions(
  options: AiProofreaderOptions,
  signal?: AbortSignal,
  onDownloadProgress?: (percent: number) => void,
): NativeProofreaderCreateOptions {
  const monitor = createDownloadMonitor(onDownloadProgress);
  return {
    ...(options.expectedInputLanguages !== undefined
      ? { expectedInputLanguages: options.expectedInputLanguages }
      : {}),
    ...(options.includeCorrectionTypes !== undefined
      ? { includeCorrectionTypes: options.includeCorrectionTypes }
      : {}),
    ...(options.includeCorrectionExplanations !== undefined
      ? { includeCorrectionExplanations: options.includeCorrectionExplanations }
      : {}),
    ...(options.correctionExplanationLanguage !== undefined
      ? { correctionExplanationLanguage: options.correctionExplanationLanguage }
      : {}),
    ...(signal ? { signal } : {}),
    ...(monitor ? { monitor } : {}),
  };
}

function createNativeProofreaderAdapter(platformId: object): AiProofreaderAdapter {
  return {
    kind: 'built-in',
    availability(options: AiProofreaderOptions) {
      const api = resolveNativeTaskApi<NativeProofreaderCreateOptions, NativeProofreaderSession>(
        platformId,
        'Proofreader',
        'proofreader',
      );
      const nativeOpts = buildNativeProofreaderOptions(options);
      return probeNativeTaskAvailability(
        api,
        Object.keys(nativeOpts).length > 0 ? nativeOpts : undefined,
      );
    },
    async createSession(
      options: AiProofreaderOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiProofreaderSession> {
      const api = resolveNativeTaskApi<NativeProofreaderCreateOptions, NativeProofreaderSession>(
        platformId,
        'Proofreader',
        'proofreader',
      );
      if (!api) {
        throw new Error('Built-in Proofreader API (window.Proofreader) is unavailable.');
      }

      const createOpts = buildNativeProofreaderOptions(options, signal, onDownloadProgress);
      const nativeSession = await api.create(
        Object.keys(createOpts).length > 0 ? createOpts : undefined,
      );

      return {
        proofread(input: string, callOptions) {
          return nativeSession.proofread(input, callOptions);
        },
        destroy() {
          nativeSession.destroy?.();
        },
      };
    },
  };
}

/**
 * Signal-first, SSR-safe handle for the W3C Proofreader API (`window.Proofreader`)
 * with custom DI adapter (`AI_PROOFREADER_ADAPTER`) and opt-in structured-prompt
 * `AiProvider` fallback (`withTaskPromptFallback()`).
 *
 * Availability is probed passively without creating a session so Chrome's user-gesture
 * requirement for `'downloadable'` models is always respected.
 */
export function injectProofreader(options: AiProofreaderOptions = {}): AiProofreaderHandle {
  assertInInjectionContext(injectProofreader);

  const platformId = inject(PLATFORM_ID);
  const result = signal<AiProofreadResult | null>(null);
  const correctedInput = computed<string>(() => result()?.correctedInput ?? '');
  const corrections = computed<readonly AiProofreadCorrection[]>(() => result()?.corrections ?? []);

  const controller = createAiTaskController<AiProofreaderOptions, AiProofreaderSession>({
    callerName: 'injectProofreader',
    options,
    nativeAdapter: createNativeProofreaderAdapter(platformId),
    customAdapterToken: AI_PROOFREADER_ADAPTER,
    createPromptFallbackAdapter: createPromptProofreaderAdapter,
    onReset: () => result.set(null),
  });

  function proofread(input: string): Promise<AiProofreadResult> {
    return controller.runTask(
      (session, signal) => session.proofread(input, { signal }),
      (proofreadResult) => result.set(proofreadResult),
    );
  }

  return {
    availability: controller.availability,
    providerKind: controller.providerKind,
    activeProviderId: controller.activeProviderId,
    downloadProgress: controller.downloadProgress,
    isGenerating: controller.isGenerating,
    result: result.asReadonly(),
    correctedInput,
    corrections,
    error: controller.error,
    prepare: controller.prepare,
    proofread,
    abort: controller.abort,
    reset: controller.reset,
    destroy: controller.destroy,
  };
}
