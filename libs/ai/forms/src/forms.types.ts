import type { Injector, ResourceRef, Signal, WritableSignal } from '@angular/core';
import type { AbstractControl, FormGroup, ValidationErrors } from '@angular/forms';
import type {
  AiAvailability,
  AiPromptInput,
  AiProviderKind,
  AiResourceBaseOptions,
  AiResourceStatus,
  AiSchema,
  AiSchemaValidationError,
  AiSchemaValidationIssue,
  AiStructuredObjectOptions,
  AiStructuredObjectStatus,
  DeepPartial,
  InferAiSchema,
  LanguageModelOptions,
} from '@angular-helpers/ai';

/**
 * Structural validation error entry compatible with Angular Signal Forms `ValidationError`
 * and WCAG 2.2 accessible error summaries (`aria-invalid` / `aria-describedby`).
 */
export interface AiSignalFormValidationError {
  readonly kind: string;
  readonly message?: string;
  readonly reason?: string;
  readonly issues?: readonly AiSchemaValidationIssue[];
  readonly value?: unknown;
}

/**
 * Structural subset of an Angular Signal Forms `FieldState<T>` required by
 * `@angular-helpers/ai/forms`. Defined structurally so `@angular-helpers/ai/forms`
 * stays compatible with Angular 20, 21, and 22 without statically importing
 * `@angular/forms/signals`.
 */
export interface AiSignalFormState<T = unknown> {
  readonly value: WritableSignal<T>;
  readonly dirty: Signal<boolean>;
  /**
   * Optional disabled state signal matching Angular Signal Forms `FieldState.disabled`.
   */
  readonly disabled?: Signal<boolean>;
  /**
   * Optional readonly reactive error list matching Angular Signal Forms `FieldState.errors`.
   */
  readonly errors?: Signal<readonly AiSignalFormValidationError[]>;
}

/**
 * Structural validation error entry targeted to a specific Signal Form field tree,
 * compatible with Angular 22 `ValidationError.WithOptionalFieldTree` (`fieldTree`)
 * and Angular 21 `ValidationError.WithOptionalField` (`field`).
 */
export interface AiSignalFormTreeValidationError<
  TFieldTree = AiSignalFormField<unknown>,
> extends AiSignalFormValidationError {
  readonly fieldTree?: TFieldTree;
  readonly field?: TFieldTree;
}

/**
 * Structural `validate(path, logic)` validator function for a single Angular Signal Forms field.
 */
export type AiSignalFormFieldValidatorFn<T = unknown> = (
  ctx: AiSignalFormValidatorContext<T>,
) => readonly AiSignalFormValidationError[];

/**
 * Structural `validateTree(path, logic)` validator function for an Angular Signal Forms tree.
 */
export type AiSignalFormTreeValidatorFn<T = unknown> = <TFieldTree = AiSignalFormField<T>>(ctx: {
  readonly value: Signal<T>;
  readonly fieldTree?: TFieldTree;
  readonly field?: TFieldTree;
  readonly pathKeys?: Signal<readonly string[]>;
}) => readonly AiSignalFormTreeValidationError<TFieldTree>[];

/**
 * Structural Signal Forms schema error bridge that surfaces AI schema validation errors
 * through Angular 21 and 22 `validate()` / `validateTree()` rules into native readonly
 * `FieldState.errors()` signals without statically importing `@angular/forms/signals`.
 */
export interface AiSignalFormErrorBridge<T = unknown> {
  /** Reactive path-indexed map of active AI validation errors (using `''` for root). */
  readonly errors: Signal<Readonly<Record<string, readonly AiSignalFormValidationError[]>>>;
  /**
   * `validateTree`-compatible schema validator that routes errors to matching child fields
   * and integrates automatically with `applyAiSchemaErrorsToForm()` and `injectAiFormAutofill()`.
   */
  readonly validateTree: AiSignalFormTreeValidatorFn<T>;
  /**
   * Returns a `validate`-compatible field schema validator for a single dot-delimited field path.
   * When `path` is omitted, derives the path from `ctx.pathKeys?.()`.
   */
  validateField<TField = unknown>(path?: string): AiSignalFormFieldValidatorFn<TField>;
  /**
   * Associates a Signal Form `FieldTree` with this bridge so `applyAiSchemaErrorsToForm(form, err)`
   * and `injectAiFormAutofill({ form })` write directly into this bridge.
   */
  bind(target: AiSignalFormField<T>): void;
  /** Applies an `AiSchemaValidationError` onto this bridge and returns the grouped issues and cleanup handle. */
  applySchemaError(
    error: AiSchemaValidationError,
    errorKey?: string,
  ): {
    readonly fieldErrors: Readonly<Record<string, readonly AiSchemaValidationIssue[]>>;
    readonly clear: () => void;
  };
  /** Clears errors matching `errorKey`, or all errors when `errorKey` is omitted. */
  clear(errorKey?: string): void;
}

/**
 * Structural subset of an Angular Signal Forms `FieldTree<T>` (callable field returning
 * its `AiSignalFormState<T>`, with optional nested child field trees for object properties
 * and indexed child field trees for array elements).
 */
export type AiSignalFormField<T = unknown> = (() => AiSignalFormState<T>) & {
  readonly [K in keyof T as K extends 'length' ? never : K]?: AiSignalFormField<T[K]>;
} & {
  readonly length?: number;
};

/**
 * Form target accepted by `injectAiFormAutofill()`: either an Angular Reactive `FormGroup`
 * or an Angular Signal Form field tree (`AiSignalFormField<T>`).
 */
export type AiFormTarget<T = Record<string, unknown>> = FormGroup | AiSignalFormField<T>;

/**
 * Single-field target accepted by `injectAiFieldCompletion()`:
 * a Reactive `AbstractControl<T>`, a Signal Form field (`AiSignalFormField<T>`),
 * or a `WritableSignal<T>`.
 */
export type AiFieldControl<T = string> =
  | AbstractControl<T>
  | AiSignalFormField<T>
  | WritableSignal<T>;

/**
 * Mutation mode for `injectAiFormAutofill()`:
 * - `'preview'` (default): Stages streamed `DeepPartial<T>` updates in `preview()` until `apply()` is called.
 * - `'live'`: Progressively patches non-dirty controls as partial updates stream in while recording a revert snapshot.
 */
export type AiFormAutofillMode = 'preview' | 'live';

/**
 * Factory function creating a new Angular Reactive `AbstractControl` item for a `FormArray`
 * during autofill expansion or snapshot restoration.
 */
export type AiFormArrayItemFactory = (item?: unknown, index?: number) => AbstractControl;

/**
 * Factory function creating a new Angular Reactive `AbstractControl` entry for a `FormRecord`
 * during autofill expansion or snapshot restoration.
 */
export type AiFormRecordEntryFactory = (value?: unknown, key?: string) => AbstractControl;

/** Options for `injectAiFormAutofill()`. */
export interface AiFormAutofillOptions<
  Schema extends AiSchema,
  TForm extends AiFormTarget<InferAiSchema<Schema>> = AiFormTarget<InferAiSchema<Schema>>,
> extends AiStructuredObjectOptions<Schema> {
  /** Target Reactive `FormGroup` or Signal Form field tree. */
  readonly form: TForm;
  /**
   * When `true` (default), dirty controls/fields are never overwritten by AI autofill.
   */
  readonly preserveDirty?: boolean;
  /**
   * Controls whether streamed partial updates are staged (`'preview'`, default) or
   * patched into non-dirty controls progressively (`'live'`).
   */
  readonly mode?: AiFormAutofillMode;
  /**
   * Validation error key attached to matching Reactive Form controls (and Signal Form fields)
   * when `AiSchemaValidationError` is thrown. Defaults to `'aiSchema'`.
   */
  readonly validationErrorKey?: string;
  /**
   * Optional map of dot-delimited `FormArray` paths (e.g. `'items'`, `'invoice.lines'`,
   * or `'orders.*.lines'`) to factory functions that create new `AbstractControl` instances
   * when autofill populates empty or growing `FormArray` controls or restores array lengths on `revert()`.
   */
  readonly arrayItemFactories?: Readonly<Record<string, AiFormArrayItemFactory>>;
  /**
   * Optional map of dot-delimited `FormRecord` paths (e.g. `''` for a root `FormRecord`,
   * `'metadata'`, or `'items.*.attributes'`) to factory functions that create new
   * `AbstractControl` instances when autofill adds missing dynamic keys to a `FormRecord`.
   * When omitted for a path, a default `FormControl` is created for each new key.
   */
  readonly recordEntryFactories?: Readonly<Record<string, AiFormRecordEntryFactory>>;
}

/** Options passed to `AiFormAutofillHandle.apply()`. */
export interface AiFormAutofillApplyOptions {
  /**
   * Optional list of dot-delimited field paths (e.g. `['title', 'address.city']`)
   * to selectively apply. When omitted, all eligible fields in `preview()` are applied.
   */
  readonly fields?: readonly string[];
  /**
   * Overrides `preserveDirty` for this apply call when explicitly set.
   */
  readonly preserveDirty?: boolean;
}

/** Result returned by `AiFormAutofillHandle.apply()`. */
export interface AiFormAutofillApplyResult {
  /** Dot-delimited paths of controls/fields that were updated. */
  readonly appliedFields: readonly string[];
  /** Dot-delimited paths of controls/fields that were skipped due to dirty protection. */
  readonly skippedFields: readonly string[];
}

/** Validation error payload attached to Reactive Form controls for schema validation issues. */
export interface AiFormSchemaControlError {
  readonly message: string;
  readonly issues: readonly AiSchemaValidationIssue[];
}

/** Signal-first handle returned by `injectAiFormAutofill()`. */
export interface AiFormAutofillHandle<T> {
  /** Current streamed or final `DeepPartial<T>` preview, or `undefined` when cleared/discarded. */
  readonly preview: Signal<DeepPartial<T> | undefined>;
  /** True when a non-undefined preview is currently staged. */
  readonly hasPreview: Signal<boolean>;
  /** Dot-delimited paths in `preview()` that are skipped because the target control is dirty. */
  readonly skippedFields: Signal<readonly string[]>;
  /**
   * Path-indexed `AiSchemaValidationIssue` entries from the most recent `AiSchemaValidationError`
   * (empty string `''` represents root-level issues).
   */
  readonly fieldErrors: Signal<Readonly<Record<string, readonly AiSchemaValidationIssue[]>>>;
  /** True when a one-step revert snapshot is available to restore prior form values. */
  readonly canRevert: Signal<boolean>;
  readonly isLoading: Signal<boolean>;
  readonly status: Signal<AiStructuredObjectStatus>;
  readonly error: Signal<unknown>;
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly activeProviderId?: Signal<string | null>;
  readonly downloadProgress: Signal<number | null>;
  /** Explicitly prepares the underlying AI session from a user gesture. */
  prepare(): Promise<void>;
  /** Streams structured autofill output for the given prompt input. */
  autofill(input: AiPromptInput): Promise<T | undefined>;
  /**
   * Applies staged `preview()` values (all or a selective `fields` subset) onto the target form,
   * respecting `preserveDirty` and capturing a one-step revert snapshot before mutating.
   */
  apply(options?: AiFormAutofillApplyOptions | readonly string[]): AiFormAutofillApplyResult;
  /** Restores the form to the snapshot captured before the last `apply()` or `'live'` autofill. */
  revert(): boolean;
  /** Clears the staged preview and any attached AI schema validation errors without mutating form values. */
  discard(): void;
  /** Removes AI schema validation errors attached to Reactive Form controls and clears `fieldErrors()`. */
  clearValidationErrors(): void;
  /** Aborts any in-flight autofill stream. */
  stop(): void;
  /** Stops active work, clears preview/errors/snapshots, and resets the underlying session. */
  clear(): void;
  /** Aborts active work and disposes subscriptions and AI sessions. */
  destroy(): void;
}

/** Strategy for applying an accepted completion onto the target field control. */
export type AiFieldCompletionApplyMode<T = string> =
  | 'replace'
  | 'append'
  | ((currentValue: T, suggestion: string) => T);

/** Options for `injectAiFieldCompletion()`. */
export interface AiFieldCompletionOptions<T = string> extends Omit<
  AiResourceBaseOptions,
  'request'
> {
  /** Target Reactive control, Signal Form field, or WritableSignal. */
  readonly control: AiFieldControl<T>;
  /**
   * Builds the prompt input for the current control value.
   * Return `undefined` to skip requesting a completion.
   */
  readonly buildPrompt: (value: T) => AiPromptInput | undefined;
  /**
   * Debounce delay in milliseconds after control edits before invoking AI.
   * Defaults to `300`.
   */
  readonly debounceMs?: number;
  /**
   * Minimum trimmed string length required before requesting a completion
   * when the control value is a string. Defaults to `3`.
   */
  readonly minLength?: number;
  /**
   * How `accept()` writes the accepted suggestion back into `control`.
   * Defaults to `'replace'`.
   */
  readonly applyMode?: AiFieldCompletionApplyMode<T>;
}

/** Signal-first handle returned by `injectAiFieldCompletion()`. */
export interface AiFieldCompletionHandle {
  /** Current streamed or resolved suggestion text, or `undefined` when idle/dismissed. */
  readonly suggestion: Signal<string | undefined>;
  /** True when a non-empty suggestion is ready to accept. */
  readonly hasSuggestion: Signal<boolean>;
  readonly status: Signal<AiResourceStatus>;
  readonly isLoading: Signal<boolean>;
  readonly error: Signal<unknown>;
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly downloadProgress: Signal<number | null>;
  /** Applies the current suggestion to the control and clears the suggestion. Returns `true` if applied. */
  accept(): boolean;
  /** Dismisses the current suggestion and aborts any in-flight completion stream. */
  dismiss(): void;
  /** Explicitly triggers a completion for the current control value (bypassing debounce). */
  trigger(): Promise<string | undefined>;
  /** Explicitly prepares the underlying AI session from a user gesture. */
  prepare(): Promise<void>;
  /** Aborts any pending debounce timer and in-flight completion stream. */
  stop(): void;
  /** Stops active work, clears suggestions/errors, and resets the underlying session. */
  clear(): void;
  /** Disposes timers, control subscriptions, and underlying AI sessions. */
  destroy(): void;
}

/** Structured payload attached to `ValidationErrors` by `createAiAsyncValidator()`. */
export interface AiSemanticValidationError {
  readonly reason: string;
  readonly message: string;
  readonly value: unknown;
}

/** Options for `createAiAsyncValidator()`. */
export interface AiAsyncValidatorOptions<T = unknown> extends LanguageModelOptions {
  /**
   * Natural-language semantic validation criteria evaluated against the control value.
   * Used to construct the prompt when `buildPrompt` is not provided.
   */
  readonly criteria?: string;
  /**
   * Custom prompt builder receiving the current control value and control instance.
   * Return `undefined` to skip validation and treat the value as valid (`null`).
   */
  readonly buildPrompt?: (value: T, control: AbstractControl<T>) => AiPromptInput | undefined;
  /**
   * Debounce delay in milliseconds before invoking the AI provider.
   * Defaults to `400`.
   */
  readonly debounceMs?: number;
  /**
   * Maximum time in milliseconds to wait for an initial async provider availability probe
   * to settle from `'unavailable'` before failing open. Defaults to `2000`.
   */
  readonly availabilityTimeoutMs?: number;
  /**
   * Validation error key placed on the returned `ValidationErrors` object.
   * Defaults to `'aiSemantic'`.
   */
  readonly errorKey?: string;
  /**
   * Fallback error message when the model marks a value invalid without providing a reason.
   * Defaults to `'Value did not meet semantic validation criteria.'`.
   */
  readonly defaultMessage?: string;
  /**
   * When `true` (default), `null`, `undefined`, and whitespace-only strings skip AI validation
   * and immediately resolve to `null`.
   */
  readonly skipEmpty?: boolean;
  /**
   * Optional handler invoked when the AI provider throws a non-abort error.
   * Return a `ValidationErrors` object to surface an error, or `null`/`undefined` to fail open.
   */
  readonly onError?: (
    error: unknown,
    control: AbstractControl<T>,
  ) => ValidationErrors | null | void;
  /**
   * Optional `Injector` when creating the validator outside an Angular injection context.
   */
  readonly injector?: Injector;
}

/**
 * Structural subset of an Angular Signal Forms `FieldContext<T>` accepted by
 * `createAiSignalFormValidator()`.
 */
export interface AiSignalFormValidatorContext<T = unknown> {
  readonly value: Signal<T>;
  readonly state?: {
    readonly disabled?: Signal<boolean>;
  };
  readonly fieldTree?: unknown;
  readonly field?: unknown;
  readonly pathKeys?: Signal<readonly string[]>;
}

/**
 * Target accepted by an `AiSignalFormAsyncValidatorFn`: a Signal Form field tree,
 * a Signal Forms `FieldContext`-compatible object, or a plain `Signal<T>`.
 */
export type AiSignalFormValidatorTarget<T = unknown> =
  | AiSignalFormField<T>
  | AiSignalFormValidatorContext<T>
  | Signal<T>;

/** Parameters passed to the `Resource` created by `AiSignalFormAsyncValidatorSchemaOptions.factory`. */
export interface AiSignalFormAsyncValidatorParams<T = unknown> {
  readonly value: T;
  readonly context: AiSignalFormValidatorContext<T>;
}

/**
 * Structural `AsyncValidatorOptions`-compatible object accepted by Angular 21 and 22
 * Signal Forms `validateAsync(path, opts)` without statically importing `@angular/forms/signals`.
 */
export interface AiSignalFormAsyncValidatorSchemaOptions<T = unknown> {
  readonly params: (
    ctx: AiSignalFormValidatorContext<T>,
  ) => AiSignalFormAsyncValidatorParams<T> | undefined;
  readonly factory: (
    params: Signal<AiSignalFormAsyncValidatorParams<T> | undefined>,
  ) => ResourceRef<AiSignalFormValidationError | null | undefined>;
  readonly onSuccess: (
    result: AiSignalFormValidationError | null,
    ctx: AiSignalFormValidatorContext<T>,
  ) => AiSignalFormValidationError | null;
  readonly onError: (
    error: unknown,
    ctx: AiSignalFormValidatorContext<T>,
  ) => AiSignalFormValidationError | null;
}

/**
 * Debounced, abortable semantic async validator for Angular Signal Forms.
 * Callable directly as an async runner, and exposes `asSchemaValidator()` for direct
 * registration inside Angular 21 and 22 Signal Form schemas via `validateAsync()`.
 */
export type AiSignalFormAsyncValidatorFn<T = unknown> = ((
  target: AiSignalFormValidatorTarget<T>,
) => Promise<AiSignalFormValidationError | null>) & {
  /**
   * Returns a structural `validateAsync(path, opts)` options object for registering this
   * AI semantic validator directly inside Angular 21 and 22 Signal Form schemas.
   */
  readonly asSchemaValidator: () => AiSignalFormAsyncValidatorSchemaOptions<T>;
};

/** Options for `createAiSignalFormValidator()`. */
export interface AiSignalFormAsyncValidatorOptions<T = unknown> extends LanguageModelOptions {
  /**
   * Natural-language semantic validation criteria evaluated against the field value.
   * Used to construct the prompt when `buildPrompt` is not provided.
   */
  readonly criteria?: string;
  /**
   * Custom prompt builder receiving the current field value and target.
   * Return `undefined` to skip validation and treat the value as valid (`null`).
   */
  readonly buildPrompt?: (
    value: T,
    target: AiSignalFormValidatorTarget<T>,
  ) => AiPromptInput | undefined;
  /**
   * Debounce delay in milliseconds before invoking the AI provider.
   * Defaults to `400`.
   */
  readonly debounceMs?: number;
  /**
   * Maximum time in milliseconds to wait for an initial async provider availability probe
   * to settle from `'unavailable'` before failing open. Defaults to `2000`.
   */
  readonly availabilityTimeoutMs?: number;
  /**
   * Validation error `kind` placed on the returned `AiSignalFormValidationError`.
   * Defaults to `'aiSemantic'`.
   */
  readonly errorKey?: string;
  /**
   * Fallback error message when the model marks a value invalid without providing a reason.
   * Defaults to `'Value did not meet semantic validation criteria.'`.
   */
  readonly defaultMessage?: string;
  /**
   * When `true` (default), `null`, `undefined`, and whitespace-only strings skip AI validation
   * and immediately resolve to `null`.
   */
  readonly skipEmpty?: boolean;
  /**
   * Optional handler invoked when the AI provider throws a non-abort error.
   * Return an `AiSignalFormValidationError` to surface an error, or `null`/`undefined` to fail open.
   */
  readonly onError?: (
    error: unknown,
    target: AiSignalFormValidatorTarget<T>,
  ) => AiSignalFormValidationError | null | void;
  /**
   * Optional `Injector` when creating the validator outside an Angular injection context.
   */
  readonly injector?: Injector;
}
