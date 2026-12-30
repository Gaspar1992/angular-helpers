import { assertInInjectionContext } from '@angular/core';
import { AI_REWRITER_ADAPTER } from '../tasks.providers';
import type { AiRewriterHandle, AiRewriterOptions } from '../tasks.types';
import { createTextTaskHandle } from '../utils/create-text-task';
import { createPromptRewriterAdapter } from '../utils/prompt-fallback-adapters';

/**
 * Signal-first, SSR-safe handle for the W3C Rewriter API (`window.Rewriter`)
 * with custom DI adapter (`AI_REWRITER_ADAPTER`) and opt-in `AiProvider` prompt fallback.
 *
 * Availability is probed passively without creating a session so Chrome's user-gesture
 * requirement for `'downloadable'` models is always respected.
 */
export function injectRewriter(options: AiRewriterOptions = {}): AiRewriterHandle {
  assertInInjectionContext(injectRewriter);
  return createTextTaskHandle(
    {
      callerName: 'injectRewriter',
      globalName: 'Rewriter',
      legacyKey: 'rewriter',
      styleOptionKey: 'tone',
      methodName: 'rewrite',
      streamingMethodName: 'rewriteStreaming',
      customAdapterToken: AI_REWRITER_ADAPTER,
      createPromptFallbackAdapter: createPromptRewriterAdapter,
    },
    options,
  );
}
