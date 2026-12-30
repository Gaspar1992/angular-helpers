import { assertInInjectionContext } from '@angular/core';
import { AI_WRITER_ADAPTER } from '../tasks.providers';
import type { AiWriterHandle, AiWriterOptions } from '../tasks.types';
import { createTextTaskHandle } from '../utils/create-text-task';
import { createPromptWriterAdapter } from '../utils/prompt-fallback-adapters';

/**
 * Signal-first, SSR-safe handle for the W3C Writer API (`window.Writer`)
 * with custom DI adapter (`AI_WRITER_ADAPTER`) and opt-in `AiProvider` prompt fallback.
 *
 * Availability is probed passively without creating a session so Chrome's user-gesture
 * requirement for `'downloadable'` models is always respected.
 */
export function injectWriter(options: AiWriterOptions = {}): AiWriterHandle {
  assertInInjectionContext(injectWriter);
  return createTextTaskHandle(
    {
      callerName: 'injectWriter',
      globalName: 'Writer',
      legacyKey: 'writer',
      styleOptionKey: 'tone',
      methodName: 'write',
      streamingMethodName: 'writeStreaming',
      customAdapterToken: AI_WRITER_ADAPTER,
      createPromptFallbackAdapter: createPromptWriterAdapter,
    },
    options,
  );
}
