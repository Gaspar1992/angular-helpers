import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  PLATFORM_ID,
  assertInInjectionContext,
  inject,
  runInInjectionContext,
} from '@angular/core';
import type { AbstractControl, AsyncValidatorFn, ValidationErrors } from '@angular/forms';
import { type AiPromptInput, injectStructuredObject } from '@angular-helpers/ai';
import type { AiAsyncValidatorOptions, AiSemanticValidationError } from '../forms.types';

const SEMANTIC_VALIDATION_SCHEMA = {
  type: 'object',
  properties: {
    valid: { type: 'boolean' },
    reason: { type: 'string' },
  },
  required: ['valid'],
} as const;

const DEFAULT_VALIDATION_MESSAGE = 'Value did not meet semantic validation criteria.';

function isEmptyControlValue(value: unknown): boolean {
  if (value === null || value === undefined) {
    return true;
  }
  if (typeof value === 'string') {
    return value.trim().length === 0;
  }
  return false;
}

function buildDefaultValidationPrompt(criteria: string, value: unknown): AiPromptInput {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  return (
    `Evaluate whether the following form field value satisfies this validation criterion:\n` +
    `Criteria: ${criteria}\n` +
    `Value: ${serialized}\n` +
    `Respond with JSON matching { "valid": boolean, "reason"?: string }.`
  );
}

/**
 * Creates a debounced, abortable Angular `AsyncValidatorFn` for semantic AI validation.
 *
 * Returns standard Angular `ValidationErrors` (`{ [errorKey]: { reason, message, value } }`)
 * when a control value violates the prompt criteria, or `null` when valid.
 *
 * Superseding edits cancel pending debounce timers and abort in-flight AI requests.
 * Preserves Chrome's user-gesture requirement by never triggering model downloads when
 * provider `availability()` is `'downloadable'`, and disposes active sessions on destroy.
 */
export function createAiAsyncValidator<T = unknown>(
  options: AiAsyncValidatorOptions<T>,
): AsyncValidatorFn {
  if (options.injector) {
    const { injector, ...rest } = options;
    return runInInjectionContext(injector, () => createAiAsyncValidator(rest));
  }

  assertInInjectionContext(createAiAsyncValidator);

  const platformId = inject(PLATFORM_ID);
  const destroyRef = inject(DestroyRef);
  const isBrowser = isPlatformBrowser(platformId);

  const debounceMs = Math.max(0, options.debounceMs ?? 400);
  const errorKey = options.errorKey ?? 'aiSemantic';
  const defaultMessage = options.defaultMessage ?? DEFAULT_VALIDATION_MESSAGE;
  const skipEmpty = options.skipEmpty ?? true;

  const {
    criteria,
    buildPrompt,
    debounceMs: _debounceMs,
    errorKey: _errorKey,
    defaultMessage: _defaultMessage,
    skipEmpty: _skipEmpty,
    onError,
    injector: _injector,
    ...modelOptions
  } = options;

  const evaluator = injectStructuredObject({
    ...modelOptions,
    schema: SEMANTIC_VALIDATION_SCHEMA,
  });

  let validationEpoch = 0;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let resolvePending: ((errors: ValidationErrors | null) => void) | null = null;
  let destroyed = false;

  function cancelPending(): void {
    validationEpoch += 1;
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (resolvePending) {
      const resolve = resolvePending;
      resolvePending = null;
      resolve(null);
    }
    evaluator.stop();
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    cancelPending();
    evaluator.destroy();
  });

  return (control: AbstractControl): Promise<ValidationErrors | null> => {
    cancelPending();

    if (destroyed || !isBrowser) {
      return Promise.resolve(null);
    }

    const value = control.value as T;
    if (skipEmpty && isEmptyControlValue(value)) {
      return Promise.resolve(null);
    }

    const prompt = buildPrompt
      ? buildPrompt(value, control as AbstractControl<T>)
      : criteria
        ? buildDefaultValidationPrompt(criteria, value)
        : undefined;

    if (prompt === undefined) {
      return Promise.resolve(null);
    }

    const epoch = validationEpoch;

    return new Promise<ValidationErrors | null>((resolve) => {
      let settled = false;
      const finish = (result: ValidationErrors | null): void => {
        if (settled) {
          return;
        }
        settled = true;
        if (resolvePending === finish) {
          resolvePending = null;
        }
        resolve(result);
      };

      resolvePending = finish;

      const execute = async (): Promise<void> => {
        // Allow initial provider availability probe microtask to settle when debounceMs is 0.
        if (evaluator.availability() === 'unavailable') {
          await Promise.resolve();
        }

        if (destroyed || epoch !== validationEpoch) {
          finish(null);
          return;
        }

        // Preserve Chrome user-gesture rules: never trigger model downloads on validation.
        if (evaluator.availability() !== 'available') {
          finish(null);
          return;
        }

        try {
          const result = await evaluator.submit(prompt);
          if (destroyed || epoch !== validationEpoch || result === undefined) {
            finish(null);
            return;
          }

          if (!result.valid) {
            const reason = result.reason?.trim() || defaultMessage;
            const payload: AiSemanticValidationError = {
              reason,
              message: reason,
              value,
            };
            finish({ [errorKey]: payload });
            return;
          }

          finish(null);
        } catch (err) {
          if (destroyed || epoch !== validationEpoch) {
            finish(null);
            return;
          }
          const customError = onError?.(err, control as AbstractControl<T>);
          finish(customError ?? null);
        }
      };

      if (debounceMs === 0) {
        void execute();
        return;
      }

      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        void execute();
      }, debounceMs);
    });
  };
}
