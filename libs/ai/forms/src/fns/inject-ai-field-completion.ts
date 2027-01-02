import {
  DestroyRef,
  type EffectRef,
  assertInInjectionContext,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { aiResource } from '@angular-helpers/ai';
import type { AiFieldCompletionHandle, AiFieldCompletionOptions } from '../forms.types';
import {
  isFieldControlDisabled,
  isReactiveControl,
  readFieldControlValue,
  writeFieldControlValue,
} from '../utils/form-target.utils';

const NO_ACCEPTED_VALUE = Symbol('AI_FIELD_COMPLETION_NO_ACCEPTED_VALUE');

/**
 * Signal-first inline field completion primitive built on top of `aiResource()`.
 *
 * Watches a Reactive `AbstractControl`, Signal Form field, or `WritableSignal`,
 * debounces rapid edits, aborts superseded in-flight streams, surfaces a dismissible
 * `suggestion()` signal, and exposes explicit `accept()` and `dismiss()` actions.
 *
 * Preserves Chrome's user-gesture requirement via `aiResource()`: when `availability()`
 * is `'downloadable'`, stays idle until an explicit `prepare()` or `trigger()` call.
 */
export function injectAiFieldCompletion<T = string>(
  options: AiFieldCompletionOptions<T>,
): AiFieldCompletionHandle {
  assertInInjectionContext(injectAiFieldCompletion);

  const destroyRef = inject(DestroyRef);
  const debounceMs = Math.max(0, options.debounceMs ?? 300);
  const minLength = Math.max(0, options.minLength ?? 3);
  const applyMode = options.applyMode ?? 'replace';

  const {
    control,
    buildPrompt,
    debounceMs: _debounceMs,
    minLength: _minLength,
    applyMode: _applyMode,
    ...resourceOptions
  } = options;

  const debouncedValue = signal<T | undefined>(undefined);
  const dismissed = signal(false);

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let lastAcceptedValue: T | typeof NO_ACCEPTED_VALUE = NO_ACCEPTED_VALUE;
  let destroyed = false;

  const resource = aiResource({
    ...resourceOptions,
    request: () => {
      if (isFieldControlDisabled(control)) {
        return undefined;
      }
      const val = debouncedValue();
      if (val === undefined) {
        return undefined;
      }
      return buildPrompt(val);
    },
  });

  function clearDebounceTimer(): void {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  }

  function meetsMinLength(value: T): boolean {
    if (typeof value === 'string') {
      return value.trim().length >= minLength;
    }
    return value !== null && value !== undefined;
  }

  function scheduleForValue(value: T): void {
    if (destroyed) {
      return;
    }

    clearDebounceTimer();

    if (isFieldControlDisabled(control)) {
      resource.stop();
      debouncedValue.set(undefined);
      return;
    }

    if (lastAcceptedValue !== NO_ACCEPTED_VALUE && Object.is(value, lastAcceptedValue)) {
      lastAcceptedValue = NO_ACCEPTED_VALUE;
      return;
    }
    lastAcceptedValue = NO_ACCEPTED_VALUE;

    dismissed.set(false);
    // Cancel any superseded in-flight stream immediately when input changes.
    resource.stop();

    if (!meetsMinLength(value)) {
      debouncedValue.set(undefined);
      return;
    }

    if (debounceMs === 0) {
      debouncedValue.set(value);
      return;
    }

    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (!destroyed && !isFieldControlDisabled(control)) {
        debouncedValue.set(value);
      }
    }, debounceMs);
  }

  let valueSubscription: { unsubscribe(): void } | null = null;
  let signalWatchEffect: EffectRef | null = null;

  if (isReactiveControl(control)) {
    valueSubscription = control.valueChanges.subscribe((nextValue) => {
      if (isFieldControlDisabled(control)) {
        clearDebounceTimer();
        resource.stop();
        debouncedValue.set(undefined);
        return;
      }
      scheduleForValue(nextValue as T);
    });
  } else {
    let initialized = false;
    let previousValue: T | undefined;
    signalWatchEffect = effect(() => {
      const current = readFieldControlValue(control);
      const disabled = isFieldControlDisabled(control);
      if (!initialized) {
        initialized = true;
        previousValue = current;
        return;
      }
      const valueChanged = !Object.is(current, previousValue);
      previousValue = current;
      untracked(() => {
        if (disabled) {
          clearDebounceTimer();
          resource.stop();
          debouncedValue.set(undefined);
          return;
        }
        if (valueChanged) {
          scheduleForValue(current);
        }
      });
    });
  }

  const suggestion = computed<string | undefined>(() => {
    if (dismissed()) {
      return undefined;
    }
    return resource.partialValue() ?? resource.value();
  });

  const hasSuggestion = computed(() => {
    const current = suggestion();
    return typeof current === 'string' && current.length > 0;
  });

  function computeNextValue(current: T, suggestedText: string): T {
    if (typeof applyMode === 'function') {
      return applyMode(current, suggestedText);
    }
    if (applyMode === 'append' && typeof current === 'string') {
      return `${current}${suggestedText}` as T;
    }
    return suggestedText as T;
  }

  function accept(): boolean {
    const currentSuggestion = suggestion();
    if (!currentSuggestion) {
      return false;
    }

    clearDebounceTimer();
    const currentValue = readFieldControlValue(control);
    const nextValue = computeNextValue(currentValue, currentSuggestion);
    lastAcceptedValue = nextValue;
    dismissed.set(true);
    resource.stop();
    writeFieldControlValue(control, nextValue);
    return true;
  }

  function dismiss(): void {
    clearDebounceTimer();
    dismissed.set(true);
    resource.stop();
  }

  async function trigger(): Promise<string | undefined> {
    if (destroyed || isFieldControlDisabled(control)) {
      return undefined;
    }
    clearDebounceTimer();
    dismissed.set(false);
    const currentValue = readFieldControlValue(control);
    if (!meetsMinLength(currentValue)) {
      debouncedValue.set(undefined);
      return undefined;
    }
    debouncedValue.set(currentValue);
    return await resource.reload();
  }

  async function prepare(): Promise<void> {
    await resource.prepare();
  }

  function stop(): void {
    clearDebounceTimer();
    resource.stop();
  }

  function clear(): void {
    clearDebounceTimer();
    dismissed.set(false);
    lastAcceptedValue = NO_ACCEPTED_VALUE;
    debouncedValue.set(undefined);
    resource.clear();
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    clearDebounceTimer();
    valueSubscription?.unsubscribe();
    valueSubscription = null;
    signalWatchEffect?.destroy();
    signalWatchEffect = null;
    resource.destroy();
  }

  destroyRef.onDestroy(() => {
    destroy();
  });

  return {
    suggestion,
    hasSuggestion,
    status: resource.status,
    isLoading: resource.isLoading,
    error: resource.error,
    availability: resource.availability,
    providerKind: resource.providerKind,
    downloadProgress: resource.downloadProgress,
    accept,
    dismiss,
    trigger,
    prepare,
    stop,
    clear,
    destroy,
  };
}
