import { assertInInjectionContext } from '@angular/core';
import { AI_SUMMARIZER_ADAPTER } from '../tasks.providers';
import type { AiSummarizerHandle, AiSummarizerOptions } from '../tasks.types';
import { createTextTaskHandle } from '../utils/create-text-task';
import { createPromptSummarizerAdapter } from '../utils/prompt-fallback-adapters';

/**
 * Signal-first, SSR-safe handle for the W3C Summarizer API (`window.Summarizer`)
 * with custom DI adapter (`AI_SUMMARIZER_ADAPTER`) and opt-in `AiProvider` prompt fallback.
 *
 * Availability is probed passively without creating a session so Chrome's user-gesture
 * requirement for `'downloadable'` models is always respected.
 */
export function injectSummarizer(options: AiSummarizerOptions = {}): AiSummarizerHandle {
  assertInInjectionContext(injectSummarizer);
  return createTextTaskHandle(
    {
      callerName: 'injectSummarizer',
      globalName: 'Summarizer',
      legacyKey: 'summarizer',
      styleOptionKey: 'type',
      methodName: 'summarize',
      streamingMethodName: 'summarizeStreaming',
      customAdapterToken: AI_SUMMARIZER_ADAPTER,
      createPromptFallbackAdapter: createPromptSummarizerAdapter,
    },
    options,
  );
}
