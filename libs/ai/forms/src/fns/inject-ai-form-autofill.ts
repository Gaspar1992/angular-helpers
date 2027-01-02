import {
  DestroyRef,
  assertInInjectionContext,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import {
  type AiPromptInput,
  type AiSchema,
  AiSchemaValidationError,
  type AiSchemaValidationIssue,
  type DeepPartial,
  type InferAiSchema,
  injectStructuredObject,
} from '@angular-helpers/ai';
import type {
  AiFormAutofillApplyOptions,
  AiFormAutofillApplyResult,
  AiFormAutofillHandle,
  AiFormAutofillOptions,
  AiFormTarget,
} from '../forms.types';
import {
  applyAiSchemaErrorsToForm,
  collectSkippedDirtyFields,
  isReactiveControl,
  patchFormTarget,
  readFormSnapshot,
  restoreFormSnapshot,
} from '../utils/form-target.utils';

const EMPTY_FIELD_ERRORS: Readonly<Record<string, readonly AiSchemaValidationIssue[]>> =
  Object.freeze({});

/**
 * Signal-first AI form autofill primitive built on top of `injectStructuredObject()`.
 *
 * Streams `DeepPartial<T>` previews into a Reactive `FormGroup` or Signal Form target
 * with dirty-field protection enabled by default (`preserveDirty: true`), staged preview
 * and selective `apply()`, one-step `revert()` snapshots, and path-indexed
 * `AiSchemaValidationError` mapping onto matching form controls.
 *
 * Preserves Chrome's user-gesture requirement: never auto-creates or downloads models
 * inside constructors or effects.
 */
export function injectAiFormAutofill<
  const Schema extends AiSchema,
  TForm extends AiFormTarget<InferAiSchema<Schema>> = AiFormTarget<InferAiSchema<Schema>>,
>(options: AiFormAutofillOptions<Schema, TForm>): AiFormAutofillHandle<InferAiSchema<Schema>> {
  assertInInjectionContext(injectAiFormAutofill);

  type Output = InferAiSchema<Schema>;

  const destroyRef = inject(DestroyRef);
  const defaultPreserveDirty = options.preserveDirty ?? true;
  const mode = options.mode ?? 'preview';
  const validationErrorKey = options.validationErrorKey ?? 'aiSchema';

  const {
    form,
    preserveDirty: _preserveDirty,
    mode: _mode,
    validationErrorKey: _validationErrorKey,
    arrayItemFactories,
    recordEntryFactories,
    ...structuredOptions
  } = options;

  const structured = injectStructuredObject(structuredOptions);

  const previewDismissed = signal(false);
  const formStateVersion = signal(0);
  const fieldErrors =
    signal<Readonly<Record<string, readonly AiSchemaValidationIssue[]>>>(EMPTY_FIELD_ERRORS);
  const canRevert = signal(false);

  let revertSnapshot: unknown = undefined;
  let hasRevertSnapshot = false;
  let clearControlErrors: (() => void) | null = null;
  let liveRunActive = false;
  let liveSnapshotCaptured = false;
  let isPatchingForm = false;
  let formMutatedDuringPatch = false;

  const preview = computed<DeepPartial<Output> | undefined>(() =>
    previewDismissed() ? undefined : structured.object(),
  );
  const hasPreview = computed(() => preview() !== undefined);
  const skippedFields = computed<readonly string[]>(() => {
    formStateVersion();
    return collectSkippedDirtyFields(form, preview(), defaultPreserveDirty);
  });

  // Track Reactive Form value/status changes so `skippedFields()` stays reactive to dirty edits.
  const subscriptions: Array<{ unsubscribe(): void }> = [];
  if (isReactiveControl(form)) {
    subscriptions.push(
      form.valueChanges.subscribe(() => {
        if (isPatchingForm) {
          formMutatedDuringPatch = true;
          return;
        }
        formStateVersion.update((v) => v + 1);
      }),
      form.statusChanges.subscribe(() => {
        if (isPatchingForm) {
          formMutatedDuringPatch = true;
          return;
        }
        formStateVersion.update((v) => v + 1);
      }),
    );
  }

  function runFormPatch(
    partial: unknown,
    patchOptions: {
      readonly preserveDirty: boolean;
      readonly fields?: readonly string[];
      readonly streaming?: boolean;
    },
  ): AiFormAutofillApplyResult {
    isPatchingForm = true;
    formMutatedDuringPatch = false;
    try {
      return patchFormTarget(form, partial, {
        ...patchOptions,
        arrayItemFactories,
        recordEntryFactories,
      });
    } finally {
      isPatchingForm = false;
      if (formMutatedDuringPatch) {
        formMutatedDuringPatch = false;
        formStateVersion.update((v) => v + 1);
      }
    }
  }

  function clearValidationErrors(): void {
    clearControlErrors?.();
    clearControlErrors = null;
    fieldErrors.set(EMPTY_FIELD_ERRORS);
  }

  function captureSnapshotIfNeeded(force: boolean): void {
    if (force || !liveSnapshotCaptured) {
      revertSnapshot = readFormSnapshot(form);
      hasRevertSnapshot = true;
      liveSnapshotCaptured = true;
    }
  }

  const livePatchEffect =
    mode === 'live'
      ? effect(() => {
          const currentPreview = structured.object();
          if (!liveRunActive || currentPreview === undefined) {
            return;
          }
          untracked(() => {
            captureSnapshotIfNeeded(false);
            const result = runFormPatch(currentPreview, {
              preserveDirty: defaultPreserveDirty,
              streaming: true,
            });
            if (result.appliedFields.length > 0) {
              canRevert.set(true);
            }
          });
        })
      : null;

  function cleanupSubscriptions(): void {
    livePatchEffect?.destroy();
    for (const sub of subscriptions) {
      sub.unsubscribe();
    }
    subscriptions.length = 0;
  }

  destroyRef.onDestroy(() => {
    liveRunActive = false;
    cleanupSubscriptions();
  });

  async function prepare(): Promise<void> {
    await structured.prepare();
  }

  async function autofill(input: AiPromptInput): Promise<Output | undefined> {
    clearValidationErrors();
    previewDismissed.set(false);
    liveSnapshotCaptured = false;
    liveRunActive = mode === 'live';

    try {
      const result = await structured.submit(input);
      if (result !== undefined && mode === 'live') {
        captureSnapshotIfNeeded(false);
        const applyRes = runFormPatch(result, {
          preserveDirty: defaultPreserveDirty,
          streaming: false,
        });
        if (applyRes.appliedFields.length > 0) {
          canRevert.set(true);
        }
      }
      return result;
    } catch (err) {
      if (err instanceof AiSchemaValidationError) {
        const mapped = applyAiSchemaErrorsToForm(form, err, validationErrorKey);
        clearControlErrors = mapped.clear;
        fieldErrors.set(mapped.fieldErrors);
      }
      throw err;
    } finally {
      liveRunActive = false;
    }
  }

  function apply(
    applyOptions?: AiFormAutofillApplyOptions | readonly string[],
  ): AiFormAutofillApplyResult {
    const currentPreview = preview();
    if (currentPreview === undefined) {
      return { appliedFields: [], skippedFields: [] };
    }

    const normalized: AiFormAutofillApplyOptions = Array.isArray(applyOptions)
      ? { fields: applyOptions }
      : ((applyOptions as AiFormAutofillApplyOptions | undefined) ?? {});

    const preserveDirty = normalized.preserveDirty ?? defaultPreserveDirty;
    const preApplySnapshot = readFormSnapshot(form);
    const result = runFormPatch(currentPreview, {
      preserveDirty,
      fields: normalized.fields,
    });

    if (result.appliedFields.length > 0) {
      revertSnapshot = preApplySnapshot;
      hasRevertSnapshot = true;
      canRevert.set(true);
      if (!isReactiveControl(form)) {
        formStateVersion.update((v) => v + 1);
      }
    }

    return result;
  }

  function revert(): boolean {
    if (!hasRevertSnapshot) {
      return false;
    }
    isPatchingForm = true;
    formMutatedDuringPatch = false;
    try {
      restoreFormSnapshot(form, revertSnapshot, arrayItemFactories, recordEntryFactories);
    } finally {
      isPatchingForm = false;
      formMutatedDuringPatch = false;
    }
    revertSnapshot = undefined;
    hasRevertSnapshot = false;
    canRevert.set(false);
    formStateVersion.update((v) => v + 1);
    return true;
  }

  function discard(): void {
    structured.stop();
    previewDismissed.set(true);
    clearValidationErrors();
  }

  function stop(): void {
    liveRunActive = false;
    structured.stop();
  }

  function clear(): void {
    liveRunActive = false;
    previewDismissed.set(false);
    clearValidationErrors();
    revertSnapshot = undefined;
    hasRevertSnapshot = false;
    canRevert.set(false);
    structured.clear();
  }

  function destroy(): void {
    liveRunActive = false;
    clearValidationErrors();
    cleanupSubscriptions();
    structured.destroy();
  }

  return {
    preview,
    hasPreview,
    skippedFields,
    fieldErrors: fieldErrors.asReadonly(),
    canRevert: canRevert.asReadonly(),
    isLoading: structured.isLoading,
    status: structured.status,
    error: structured.error,
    availability: structured.availability,
    providerKind: structured.providerKind,
    activeProviderId: structured.activeProviderId,
    downloadProgress: structured.downloadProgress,
    prepare,
    autofill,
    apply,
    revert,
    discard,
    clearValidationErrors,
    stop,
    clear,
    destroy,
  };
}
