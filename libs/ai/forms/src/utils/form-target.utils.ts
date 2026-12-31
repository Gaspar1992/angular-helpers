import { AbstractControl, FormArray, FormGroup, type ValidationErrors } from '@angular/forms';
import type { AiSchemaValidationError, AiSchemaValidationIssue } from '@angular-helpers/ai';
import type {
  AiFieldControl,
  AiFormAutofillApplyResult,
  AiFormSchemaControlError,
  AiFormTarget,
  AiSignalFormField,
} from '../forms.types';

/** Runtime guard checking whether a value is an Angular Reactive `AbstractControl`. */
export function isReactiveControl(target: unknown): target is AbstractControl {
  return target instanceof AbstractControl;
}

/** Runtime guard checking whether a value is a Signal Form `FieldTree`-compatible callable. */
export function isSignalFormField<T = unknown>(target: unknown): target is AiSignalFormField<T> {
  if (typeof target !== 'function') {
    return false;
  }
  try {
    const state = (target as () => unknown)();
    return (
      typeof state === 'object' &&
      state !== null &&
      'value' in state &&
      typeof (state as { value?: unknown }).value === 'function' &&
      typeof (state as { value?: { set?: unknown } }).value?.set === 'function' &&
      'dirty' in state &&
      typeof (state as { dirty?: unknown }).dirty === 'function'
    );
  } catch {
    return false;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Safely deep-clones form snapshot values with a recursive fallback for non-cloneable entries. */
export function cloneFormValue<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fall through to recursive clone for non-structuredCloneable values.
    }
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneFormValue(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      result[key] = cloneFormValue(entry);
    }
    return result as T;
  }
  return value;
}

function matchesFieldSelection(path: string, selectedFields: ReadonlySet<string> | null): boolean {
  if (!selectedFields) {
    return true;
  }
  if (selectedFields.has(path)) {
    return true;
  }
  for (const selected of selectedFields) {
    if (path.startsWith(`${selected}.`)) {
      return true;
    }
  }
  return false;
}

function hasSelectedDescendant(path: string, selectedFields: ReadonlySet<string> | null): boolean {
  if (!selectedFields) {
    return true;
  }
  if (matchesFieldSelection(path, selectedFields)) {
    return true;
  }
  for (const selected of selectedFields) {
    if (selected.startsWith(`${path}.`)) {
      return true;
    }
  }
  return false;
}

function walkReactiveControl(
  control: AbstractControl,
  value: unknown,
  pathPrefix: string,
  preserveDirty: boolean,
  selectedFields: ReadonlySet<string> | null,
  applyMutations: boolean,
  appliedFields: string[],
  skippedFields: string[],
): void {
  if (value === undefined) {
    return;
  }

  if (control instanceof FormGroup && isPlainObject(value)) {
    for (const [key, childValue] of Object.entries(value)) {
      if (childValue === undefined) {
        continue;
      }
      const childControl = control.controls[key];
      if (!childControl) {
        continue;
      }
      const childPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      if (!hasSelectedDescendant(childPath, selectedFields)) {
        continue;
      }
      walkReactiveControl(
        childControl,
        childValue,
        childPath,
        preserveDirty,
        selectedFields,
        applyMutations,
        appliedFields,
        skippedFields,
      );
    }
    return;
  }

  if (control instanceof FormArray && Array.isArray(value)) {
    if (control.controls.length > 0) {
      const limit = Math.min(value.length, control.controls.length);
      for (let i = 0; i < limit; i += 1) {
        const itemControl = control.controls[i];
        const itemValue = value[i];
        if (!itemControl || itemValue === undefined) {
          continue;
        }
        const itemPath = pathPrefix ? `${pathPrefix}.${i}` : String(i);
        if (!hasSelectedDescendant(itemPath, selectedFields)) {
          continue;
        }
        walkReactiveControl(
          itemControl,
          itemValue,
          itemPath,
          preserveDirty,
          selectedFields,
          applyMutations,
          appliedFields,
          skippedFields,
        );
      }
      return;
    }
  }

  if (pathPrefix && !matchesFieldSelection(pathPrefix, selectedFields)) {
    return;
  }

  if (preserveDirty && control.dirty) {
    if (pathPrefix) {
      skippedFields.push(pathPrefix);
    }
    return;
  }

  if (applyMutations) {
    control.patchValue(cloneFormValue(value));
  }
  if (pathPrefix) {
    appliedFields.push(pathPrefix);
  }
}

function getSignalChildField(
  field: AiSignalFormField<unknown>,
  key: string,
): AiSignalFormField<unknown> | null {
  const candidate = (field as unknown as Record<string, unknown>)[key];
  return isSignalFormField(candidate) ? candidate : null;
}

function walkSignalFormField(
  field: AiSignalFormField<unknown>,
  value: unknown,
  pathPrefix: string,
  preserveDirty: boolean,
  selectedFields: ReadonlySet<string> | null,
  applyMutations: boolean,
  appliedFields: string[],
  skippedFields: string[],
): void {
  if (value === undefined) {
    return;
  }

  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    let visitedChildField = false;

    for (const [key, childValue] of entries) {
      if (childValue === undefined) {
        continue;
      }
      const childField = getSignalChildField(field, key);
      if (!childField) {
        continue;
      }
      visitedChildField = true;
      const childPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      if (!hasSelectedDescendant(childPath, selectedFields)) {
        continue;
      }
      walkSignalFormField(
        childField,
        childValue,
        childPath,
        preserveDirty,
        selectedFields,
        applyMutations,
        appliedFields,
        skippedFields,
      );
    }

    if (visitedChildField) {
      return;
    }
  }

  if (pathPrefix && !matchesFieldSelection(pathPrefix, selectedFields)) {
    return;
  }

  const state = field();
  if (preserveDirty && state.dirty()) {
    if (pathPrefix) {
      skippedFields.push(pathPrefix);
    }
    return;
  }

  if (applyMutations) {
    if (isPlainObject(value) && isPlainObject(state.value())) {
      state.value.set({
        ...(state.value() as Record<string, unknown>),
        ...cloneFormValue(value),
      });
    } else {
      state.value.set(cloneFormValue(value));
    }
  }

  if (pathPrefix) {
    appliedFields.push(pathPrefix);
  }
}

/** Collects dot-delimited field paths in `partial` that would be skipped because the target field is dirty. */
export function collectSkippedDirtyFields<T>(
  target: AiFormTarget<T>,
  partial: unknown,
  preserveDirty: boolean,
): readonly string[] {
  if (!preserveDirty || partial === undefined) {
    return [];
  }
  const applied: string[] = [];
  const skipped: string[] = [];
  if (isReactiveControl(target)) {
    walkReactiveControl(target, partial, '', true, null, false, applied, skipped);
  } else {
    walkSignalFormField(
      target as AiSignalFormField<unknown>,
      partial,
      '',
      true,
      null,
      false,
      applied,
      skipped,
    );
  }
  return skipped;
}

/** Patches eligible fields from `partial` onto a Reactive `FormGroup` or Signal Form field tree. */
export function patchFormTarget<T>(
  target: AiFormTarget<T>,
  partial: unknown,
  options: {
    readonly preserveDirty: boolean;
    readonly fields?: readonly string[];
  },
): AiFormAutofillApplyResult {
  if (partial === undefined) {
    return { appliedFields: [], skippedFields: [] };
  }

  const selectedFields =
    options.fields && options.fields.length > 0 ? new Set(options.fields) : null;
  const appliedFields: string[] = [];
  const skippedFields: string[] = [];

  if (isReactiveControl(target)) {
    walkReactiveControl(
      target,
      partial,
      '',
      options.preserveDirty,
      selectedFields,
      true,
      appliedFields,
      skippedFields,
    );
  } else {
    walkSignalFormField(
      target as AiSignalFormField<unknown>,
      partial,
      '',
      options.preserveDirty,
      selectedFields,
      true,
      appliedFields,
      skippedFields,
    );
  }

  return { appliedFields, skippedFields };
}

/** Captures a deep-cloned snapshot of the current form value for one-step revert. */
export function readFormSnapshot<T>(target: AiFormTarget<T>): unknown {
  if (isReactiveControl(target)) {
    return cloneFormValue(target.getRawValue());
  }
  return cloneFormValue(target().value());
}

/** Restores a previously captured form snapshot back onto the target form. */
export function restoreFormSnapshot<T>(target: AiFormTarget<T>, snapshot: unknown): void {
  const cloned = cloneFormValue(snapshot);
  if (isReactiveControl(target)) {
    target.patchValue(cloned as Record<string, unknown>);
  } else {
    target().value.set(cloned as T);
  }
}

/** Reads the current value from a single-field control (`AbstractControl`, Signal Form field, or `WritableSignal`). */
export function readFieldControlValue<T>(control: AiFieldControl<T>): T {
  if (isReactiveControl(control)) {
    return control.value as T;
  }
  if (isSignalFormField<T>(control)) {
    return control().value();
  }
  return control();
}

/** Writes a new value into a single-field control (`AbstractControl`, Signal Form field, or `WritableSignal`). */
export function writeFieldControlValue<T>(control: AiFieldControl<T>, value: T): void {
  if (isReactiveControl(control)) {
    control.setValue(value);
    return;
  }
  if (isSignalFormField<T>(control)) {
    control().value.set(value);
    return;
  }
  control.set(value);
}

/**
 * Groups `AiSchemaValidationError.issues` by dot-delimited field path
 * (using `''` for root-level issues without a path).
 */
export function groupAiSchemaIssuesByPath(
  error: AiSchemaValidationError,
): Readonly<Record<string, readonly AiSchemaValidationIssue[]>> {
  const grouped: Record<string, AiSchemaValidationIssue[]> = {};
  for (const issue of error.issues) {
    const key = issue.path && issue.path.length > 0 ? issue.path.map(String).join('.') : '';
    const existing = grouped[key];
    if (existing) {
      existing.push(issue);
    } else {
      grouped[key] = [issue];
    }
  }
  return grouped;
}

/**
 * Maps `AiSchemaValidationError` issues onto matching Angular Reactive Form controls
 * under `errorKey` (default `'aiSchema'`) without clobbering unrelated control errors.
 *
 * Returns the path-indexed issue map and a cleanup function that removes only the
 * attached `errorKey` entries from affected controls.
 */
export function applyAiSchemaErrorsToForm<T>(
  target: AiFormTarget<T>,
  error: AiSchemaValidationError,
  errorKey = 'aiSchema',
): {
  readonly fieldErrors: Readonly<Record<string, readonly AiSchemaValidationIssue[]>>;
  readonly clear: () => void;
} {
  const fieldErrors = groupAiSchemaIssuesByPath(error);
  const affectedControls = new Set<AbstractControl>();

  if (isReactiveControl(target)) {
    for (const [pathKey, issues] of Object.entries(fieldErrors)) {
      const control = pathKey ? (target.get(pathKey) ?? target) : target;
      const existingErrors: ValidationErrors = control.errors ? { ...control.errors } : {};
      const payload: AiFormSchemaControlError = {
        message: issues.map((issue) => issue.message).join('; '),
        issues,
      };
      existingErrors[errorKey] = payload;
      control.setErrors(existingErrors);
      affectedControls.add(control);
    }
  }

  const clear = (): void => {
    for (const control of affectedControls) {
      const currentErrors = control.errors;
      if (!currentErrors || !(errorKey in currentErrors)) {
        continue;
      }
      const nextErrors: ValidationErrors = { ...currentErrors };
      delete nextErrors[errorKey];
      control.setErrors(Object.keys(nextErrors).length > 0 ? nextErrors : null);
    }
    affectedControls.clear();
  };

  return { fieldErrors, clear };
}
