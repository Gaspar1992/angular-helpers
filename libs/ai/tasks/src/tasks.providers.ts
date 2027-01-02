import { InjectionToken } from '@angular/core';
import type { AiFeature } from '@angular-helpers/ai';
import type {
  AiLanguageDetectorAdapter,
  AiProofreaderAdapter,
  AiRewriterAdapter,
  AiSummarizerAdapter,
  AiTranslatorAdapter,
  AiWriterAdapter,
} from './tasks.types';

/** DI token for a custom summarizer adapter used when `window.Summarizer` is unavailable. */
export const AI_SUMMARIZER_ADAPTER = new InjectionToken<AiSummarizerAdapter>(
  'AI_SUMMARIZER_ADAPTER',
);

/** DI token for a custom translator adapter used when `window.Translator` is unavailable. */
export const AI_TRANSLATOR_ADAPTER = new InjectionToken<AiTranslatorAdapter>(
  'AI_TRANSLATOR_ADAPTER',
);

/** DI token for a custom language detector adapter used when `window.LanguageDetector` is unavailable. */
export const AI_LANGUAGE_DETECTOR_ADAPTER = new InjectionToken<AiLanguageDetectorAdapter>(
  'AI_LANGUAGE_DETECTOR_ADAPTER',
);

/** DI token for a custom writer adapter used when `window.Writer` is unavailable. */
export const AI_WRITER_ADAPTER = new InjectionToken<AiWriterAdapter>('AI_WRITER_ADAPTER');

/** DI token for a custom rewriter adapter used when `window.Rewriter` is unavailable. */
export const AI_REWRITER_ADAPTER = new InjectionToken<AiRewriterAdapter>('AI_REWRITER_ADAPTER');

/** DI token for a custom proofreader adapter used when `window.Proofreader` is unavailable. */
export const AI_PROOFREADER_ADAPTER = new InjectionToken<AiProofreaderAdapter>(
  'AI_PROOFREADER_ADAPTER',
);

/**
 * DI token enabling opt-in prompt-based fallback for all `@angular-helpers/ai/tasks` primitives
 * via the configured `AiProvider` (`AI_BUILT_IN_PROVIDER` / `AI_FALLBACK_PROVIDER`).
 * Defaults to `false` so applications never incur silent prompt or cloud costs.
 */
export const AI_TASK_PROMPT_FALLBACK = new InjectionToken<boolean>('AI_TASK_PROMPT_FALLBACK');

/**
 * Opts all `@angular-helpers/ai/tasks` primitives into prompt-based fallback via the
 * configured `AiProvider` whenever the native W3C Built-in AI task API (and any custom
 * per-task DI adapter) is unavailable.
 *
 * Pass to `provideAi(withBuiltInPrompt(), withFallbackProvider(...), withTaskPromptFallback())`.
 * Individual handles can still opt out with `{ fallback: 'none' }` or `{ fallbackToPrompt: false }`.
 */
export function withTaskPromptFallback(): AiFeature {
  return {
    kind: 'task-prompt-fallback',
    providers: [
      {
        provide: AI_TASK_PROMPT_FALLBACK,
        useValue: true,
      },
    ],
  };
}
