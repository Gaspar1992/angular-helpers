import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Injector,
  NgZone,
  PLATFORM_ID,
  type Signal,
  assertInInjectionContext,
  inject,
  resource,
  runInInjectionContext,
} from '@angular/core';
import type { AbstractControl, AsyncValidatorFn, ValidationErrors } from '@angular/forms';
import {
  type AiPromptInput,
  type LanguageModelOptions,
  injectStructuredObject,
} from '@angular-helpers/ai';
import type {
  AiAsyncValidatorOptions,
  AiSemanticValidationError,
  AiSignalFormAsyncValidatorFn,
  AiSignalFormAsyncValidatorOptions,
  AiSignalFormAsyncValidatorParams,
  AiSignalFormAsyncValidatorSchemaOptions,
  AiSignalFormValidationError,
  AiSignalFormValidatorContext,
  AiSignalFormValidatorTarget,
} from '../forms.types';
import { isSignalFormField } from '../utils/form-target.utils';

const SEMANTIC_VALIDATION_SCHEMA = {
  type: 'object',
  properties: {
    valid: { type: 'boolean' },
    reason: { type: 'string' },
  },
  required: ['valid'],
} as const;

const DEFAULT_VALIDATION_MESSAGE = 'Value did not meet semantic validation criteria.';
const DEFAULT_AVAILABILITY_TIMEOUT_MS = 2000;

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

function readSignalFormValidatorTargetValue<T>(target: AiSignalFormValidatorTarget<T>): T {
  if (isSignalFormField<T>(target)) {
    return target().value();
  }
  if (typeof target === 'function') {
    return target();
  }
  return target.value();
}

interface SemanticValidatorEngineOptions<T, TTarget, TError> {
  readonly criteria?: string;
  readonly buildPrompt?: (value: T, target: TTarget) => AiPromptInput | undefined;
  readonly debounceMs?: number;
  readonly availabilityTimeoutMs?: number;
  readonly defaultMessage?: string;
  readonly skipEmpty?: boolean;
  readonly onError?: (error: unknown, target: TTarget) => TError | null | void;
  readonly formatInvalid: (reason: string, value: T) => TError;
  readonly modelOptions: LanguageModelOptions;
}

function createSemanticValidationRunner<T, TTarget, TError>(
  options: SemanticValidatorEngineOptions<T, TTarget, TError>,
  readValue: (target: TTarget) => T,
): (target: TTarget, abortSignal?: AbortSignal) => Promise<TError | null> {
  const platformId = inject(PLATFORM_ID);
  const destroyRef = inject(DestroyRef);
  const ngZone = inject(NgZone, { optional: true });
  const isBrowser = isPlatformBrowser(platformId);

  const debounceMs = Math.max(0, options.debounceMs ?? 400);
  const availabilityTimeoutMs = Math.max(
    0,
    options.availabilityTimeoutMs ?? DEFAULT_AVAILABILITY_TIMEOUT_MS,
  );
  const defaultMessage = options.defaultMessage ?? DEFAULT_VALIDATION_MESSAGE;
  const skipEmpty = options.skipEmpty ?? true;

  const evaluator = injectStructuredObject({
    ...options.modelOptions,
    schema: SEMANTIC_VALIDATION_SCHEMA,
  });

  let validationEpoch = 0;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let probeTimer: ReturnType<typeof setTimeout> | null = null;
  let resolveProbeWait: (() => void) | null = null;
  let resolvePending: ((errors: TError | null) => void) | null = null;
  let destroyed = false;

  function clearProbeWait(): void {
    if (probeTimer !== null) {
      clearTimeout(probeTimer);
      probeTimer = null;
    }
    if (resolveProbeWait) {
      const wake = resolveProbeWait;
      resolveProbeWait = null;
      wake();
    }
  }

  function cancelPending(): void {
    validationEpoch += 1;
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    clearProbeWait();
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

  async function waitForAvailabilitySettlement(
    epoch: number,
    onLeaveAngularZone: () => void,
  ): Promise<void> {
    if (evaluator.availability() !== 'unavailable' || evaluator.availabilitySettled?.()) {
      return;
    }

    // Yield one microtask first so fast local/mock probes settle without timer overhead.
    await Promise.resolve();
    if (
      destroyed ||
      epoch !== validationEpoch ||
      evaluator.availability() !== 'unavailable' ||
      evaluator.availabilitySettled?.()
    ) {
      return;
    }

    if (availabilityTimeoutMs === 0) {
      return;
    }

    const settledPromise = evaluator.whenAvailabilitySettled?.();
    if (!settledPromise) {
      return;
    }

    await new Promise<void>((resolve) => {
      let done = false;
      const finishWait = (): void => {
        if (done) {
          return;
        }
        done = true;
        if (probeTimer !== null) {
          clearTimeout(probeTimer);
          probeTimer = null;
        }
        if (resolveProbeWait === finishWait) {
          resolveProbeWait = null;
        }
        resolve();
      };

      resolveProbeWait = finishWait;

      const scheduleWait = (): void => {
        probeTimer = setTimeout(finishWait, availabilityTimeoutMs);
        void settledPromise.then(finishWait, finishWait);
      };

      if (ngZone) {
        onLeaveAngularZone();
        ngZone.runOutsideAngular(scheduleWait);
      } else {
        scheduleWait();
      }
    });
  }

  return (target: TTarget, abortSignal?: AbortSignal): Promise<TError | null> => {
    cancelPending();

    if (destroyed || !isBrowser || abortSignal?.aborted) {
      return Promise.resolve(null);
    }

    const value = readValue(target);
    if (skipEmpty && isEmptyControlValue(value)) {
      return Promise.resolve(null);
    }

    const prompt = options.buildPrompt
      ? options.buildPrompt(value, target)
      : options.criteria
        ? buildDefaultValidationPrompt(options.criteria, value)
        : undefined;

    if (prompt === undefined) {
      return Promise.resolve(null);
    }

    const epoch = validationEpoch;

    return new Promise<TError | null>((resolve) => {
      let settled = false;
      let leftAngularZone = false;
      const onAbort = (): void => {
        if (epoch === validationEpoch) {
          cancelPending();
        }
      };
      const finish = (result: TError | null): void => {
        if (settled) {
          return;
        }
        settled = true;
        abortSignal?.removeEventListener('abort', onAbort);
        if (resolvePending === finish) {
          resolvePending = null;
        }
        if (leftAngularZone && ngZone && !NgZone.isInAngularZone()) {
          ngZone.run(() => resolve(result));
          return;
        }
        resolve(result);
      };

      resolvePending = finish;
      abortSignal?.addEventListener('abort', onAbort, { once: true });

      const execute = async (): Promise<void> => {
        await waitForAvailabilitySettlement(epoch, () => {
          leftAngularZone = true;
        });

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
            finish(options.formatInvalid(reason, value));
            return;
          }

          finish(null);
        } catch (err) {
          if (destroyed || epoch !== validationEpoch) {
            finish(null);
            return;
          }
          const customError = options.onError?.(err, target);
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

/**
 * Creates a debounced, abortable Angular `AsyncValidatorFn` for semantic AI validation.
 *
 * Returns standard Angular `ValidationErrors` (`{ [errorKey]: { reason, message, value } }`)
 * when a control value violates the prompt criteria, or `null` when valid.
 *
 * Waits for initial async provider availability probes within `availabilityTimeoutMs`,
 * cancels pending debounce timers and aborts in-flight AI requests on superseding edits,
 * preserves Chrome's user-gesture requirement by never triggering model downloads when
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

  const errorKey = options.errorKey ?? 'aiSemantic';
  const {
    criteria,
    buildPrompt,
    debounceMs,
    availabilityTimeoutMs,
    errorKey: _errorKey,
    defaultMessage,
    skipEmpty,
    onError,
    injector: _injector,
    ...modelOptions
  } = options;

  const runner = createSemanticValidationRunner<T, AbstractControl<T>, ValidationErrors>(
    {
      criteria,
      buildPrompt,
      debounceMs,
      availabilityTimeoutMs,
      defaultMessage,
      skipEmpty,
      onError,
      modelOptions,
      formatInvalid: (reason, value) => {
        const payload: AiSemanticValidationError = {
          reason,
          message: reason,
          value,
        };
        return { [errorKey]: payload };
      },
    },
    (control) => control.value,
  );

  return (control: AbstractControl): Promise<ValidationErrors | null> =>
    runner(control as AbstractControl<T>);
}

/**
 * Creates a debounced, abortable semantic AI async validator for Angular Signal Forms
 * without statically importing `@angular/forms/signals`.
 *
 * Accepts an `AiSignalFormField<T>`, a Signal Forms `FieldContext`-compatible object,
 * or a plain `Signal<T>` and resolves to a structurally typed `AiSignalFormValidationError`
 * (`{ kind, message, reason, value }`) when invalid, or `null` when valid.
 *
 * Shares the same bounded availability probe wait, debounce/abort cancellation, destroy
 * cleanup, and Chrome `'downloadable'` user-gesture safeguards as `createAiAsyncValidator()`.
 */
export function createAiSignalFormValidator<T = unknown>(
  options: AiSignalFormAsyncValidatorOptions<T>,
): AiSignalFormAsyncValidatorFn<T> {
  if (options.injector) {
    const { injector, ...rest } = options;
    return runInInjectionContext(injector, () => createAiSignalFormValidator(rest));
  }

  assertInInjectionContext(createAiSignalFormValidator);

  const capturedInjector = inject(Injector);
  const errorKey = options.errorKey ?? 'aiSemantic';
  const skipEmpty = options.skipEmpty ?? true;
  const {
    criteria,
    buildPrompt,
    debounceMs,
    availabilityTimeoutMs,
    errorKey: _errorKey,
    defaultMessage,
    skipEmpty: _skipEmpty,
    onError,
    injector: _injector,
    ...modelOptions
  } = options;

  const runner = createSemanticValidationRunner<
    T,
    AiSignalFormValidatorTarget<T>,
    AiSignalFormValidationError
  >(
    {
      criteria,
      buildPrompt,
      debounceMs,
      availabilityTimeoutMs,
      defaultMessage,
      skipEmpty,
      onError,
      modelOptions,
      formatInvalid: (reason, value) => ({
        kind: errorKey,
        message: reason,
        reason,
        value,
      }),
    },
    readSignalFormValidatorTargetValue,
  );

  const asSchemaValidator = (): AiSignalFormAsyncValidatorSchemaOptions<T> => ({
    params: (
      ctx: AiSignalFormValidatorContext<T>,
    ): AiSignalFormAsyncValidatorParams<T> | undefined => {
      if (ctx.state?.disabled?.() === true) {
        return undefined;
      }
      const value = ctx.value();
      if (skipEmpty && isEmptyControlValue(value)) {
        return undefined;
      }
      return { value, context: ctx };
    },
    factory: (params: Signal<AiSignalFormAsyncValidatorParams<T> | undefined>) =>
      resource({
        params,
        injector: capturedInjector,
        loader: async ({ params: current, abortSignal }) => runner(current.context, abortSignal),
      }),
    onSuccess: (result) => result ?? null,
    onError: (error, ctx) => onError?.(error, ctx) ?? null,
  });

  const validatorFn = ((target: AiSignalFormValidatorTarget<T>) =>
    runner(target)) as AiSignalFormAsyncValidatorFn<T>;

  Object.defineProperty(validatorFn, 'asSchemaValidator', {
    value: asSchemaValidator,
    enumerable: true,
  });

  return validatorFn;
}
