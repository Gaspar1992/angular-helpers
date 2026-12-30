import { PLATFORM_ID, assertInInjectionContext, computed, inject, signal } from '@angular/core';
import { AI_LANGUAGE_DETECTOR_ADAPTER } from '../tasks.providers';
import type {
  AiLanguageDetectionResult,
  AiLanguageDetectorAdapter,
  AiLanguageDetectorHandle,
  AiLanguageDetectorOptions,
  AiLanguageDetectorSession,
} from '../tasks.types';
import {
  type NativeDownloadProgressMonitor,
  createDownloadMonitor,
  probeNativeTaskAvailability,
  resolveNativeTaskApi,
} from '../utils/native-task-utils';
import { createPromptLanguageDetectorAdapter } from '../utils/prompt-fallback-adapters';
import { createAiTaskController } from '../utils/task-session-controller';

interface NativeLanguageDetectorCreateOptions {
  readonly expectedInputLanguages?: readonly string[];
  readonly signal?: AbortSignal;
  readonly monitor?: (monitor: NativeDownloadProgressMonitor) => void;
}

interface NativeLanguageDetectorSession {
  detect(
    input: string,
    options?: { readonly signal?: AbortSignal },
  ): Promise<readonly AiLanguageDetectionResult[]>;
  destroy?(): void;
}

function createNativeLanguageDetectorAdapter(platformId: object): AiLanguageDetectorAdapter {
  return {
    kind: 'built-in',
    availability(options: AiLanguageDetectorOptions) {
      const api = resolveNativeTaskApi<
        NativeLanguageDetectorCreateOptions,
        NativeLanguageDetectorSession
      >(platformId, 'LanguageDetector', 'languageDetector');
      return probeNativeTaskAvailability(
        api,
        options.expectedInputLanguages
          ? { expectedInputLanguages: options.expectedInputLanguages }
          : undefined,
      );
    },
    async createSession(
      options: AiLanguageDetectorOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiLanguageDetectorSession> {
      const api = resolveNativeTaskApi<
        NativeLanguageDetectorCreateOptions,
        NativeLanguageDetectorSession
      >(platformId, 'LanguageDetector', 'languageDetector');
      if (!api) {
        throw new Error('Built-in LanguageDetector API (window.LanguageDetector) is unavailable.');
      }

      const monitor = createDownloadMonitor(onDownloadProgress);
      const createOpts: NativeLanguageDetectorCreateOptions = {
        ...(options.expectedInputLanguages !== undefined
          ? { expectedInputLanguages: options.expectedInputLanguages }
          : {}),
        ...(signal ? { signal } : {}),
        ...(monitor ? { monitor } : {}),
      };
      const nativeSession = await api.create(
        Object.keys(createOpts).length > 0 ? createOpts : undefined,
      );

      return {
        detect(input: string, callOptions) {
          return nativeSession.detect(input, callOptions);
        },
        destroy() {
          nativeSession.destroy?.();
        },
      };
    },
  };
}

/**
 * Signal-first, SSR-safe handle for the W3C LanguageDetector API (`window.LanguageDetector`)
 * with custom DI adapter (`AI_LANGUAGE_DETECTOR_ADAPTER`) and opt-in structured-prompt
 * `AiProvider` fallback.
 *
 * Availability is probed passively without creating a session so Chrome's user-gesture
 * requirement for `'downloadable'` models is always respected.
 */
export function injectLanguageDetector(
  options: AiLanguageDetectorOptions = {},
): AiLanguageDetectorHandle {
  assertInInjectionContext(injectLanguageDetector);

  const platformId = inject(PLATFORM_ID);
  const results = signal<readonly AiLanguageDetectionResult[]>([]);
  const topLanguage = computed<AiLanguageDetectionResult | null>(() => results()[0] ?? null);

  const controller = createAiTaskController<AiLanguageDetectorOptions, AiLanguageDetectorSession>({
    callerName: 'injectLanguageDetector',
    options,
    nativeAdapter: createNativeLanguageDetectorAdapter(platformId),
    customAdapterToken: AI_LANGUAGE_DETECTOR_ADAPTER,
    createPromptFallbackAdapter: createPromptLanguageDetectorAdapter,
    onReset: () => results.set([]),
  });

  function detect(input: string): Promise<readonly AiLanguageDetectionResult[]> {
    return controller.runTask(
      (session, signal) => session.detect(input, { signal }),
      (detections) => results.set(detections),
    );
  }

  return {
    availability: controller.availability,
    providerKind: controller.providerKind,
    activeProviderId: controller.activeProviderId,
    downloadProgress: controller.downloadProgress,
    isGenerating: controller.isGenerating,
    results: results.asReadonly(),
    topLanguage,
    error: controller.error,
    prepare: controller.prepare,
    detect,
    abort: controller.abort,
    reset: controller.reset,
    destroy: controller.destroy,
  };
}
