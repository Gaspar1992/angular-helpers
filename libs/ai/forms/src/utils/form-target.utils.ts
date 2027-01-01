import type { WritableSignal } from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  type ValidationErrors,
} from '@angular/forms';
import type { AiSchemaValidationError, AiSchemaValidationIssue } from '@angular-helpers/ai';
import type {
  AiFieldControl,
  AiFormArrayItemFactory,
  AiFormAutofillApplyResult,
  AiFormSchemaControlError,
  AiFormTarget,
  AiSignalFormField,
  AiSignalFormValidationError,
} from '../forms.types';

const REACTIVE_SNAPSHOT_BRAND = Symbol('AiReactiveFormSnapshot');

interface AiReactiveFormSnapshot {
  readonly [REACTIVE_SNAPSHOT_BRAND]: true;
  readonly value: unknown;
  readonly arrayLengths: Readonly<Record<string, number>>;
  readonly arrayTemplates: Readonly<Record<string, readonly AbstractControl[]>>;
}

function isReactiveFormSnapshot(value: unknown): value is AiReactiveFormSnapshot {
  return (
    typeof value === 'object' &&
    value !== null &&
    REACTIVE_SNAPSHOT_BRAND in value &&
    (value as { [REACTIVE_SNAPSHOT_BRAND]?: unknown })[REACTIVE_SNAPSHOT_BRAND] === true
  );
}

function resolveArrayItemFactory(
  path: string,
  factories?: Readonly<Record<string, AiFormArrayItemFactory>>,
): AiFormArrayItemFactory | undefined {
  if (!factories || !path) {
    return undefined;
  }
  const exact = factories[path];
  if (exact) {
    return exact;
  }
  const wildcardPath = path
    .split('.')
    .map((segment) => (/^\d+$/.test(segment) ? '*' : segment))
    .join('.');
  return wildcardPath !== path ? factories[wildcardPath] : undefined;
}

function cloneControlStructure(control: AbstractControl): AbstractControl {
  if (control instanceof FormGroup) {
    const clonedControls: Record<string, AbstractControl> = {};
    for (const [key, child] of Object.entries(control.controls)) {
      clonedControls[key] = cloneControlStructure(child);
    }
    return new FormGroup(clonedControls, {
      validators: control.validator,
      asyncValidators: control.asyncValidator,
    });
  }
  if (control instanceof FormArray) {
    return new FormArray(
      control.controls.map((child) => cloneControlStructure(child)),
      {
        validators: control.validator,
        asyncValidators: control.asyncValidator,
      },
    );
  }
  return new FormControl(cloneFormValue(control.getRawValue()), {
    validators: control.validator,
    asyncValidators: control.asyncValidator,
  });
}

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
  return proto === Object.prototype || proto === null || Object.getPrototypeOf(proto) === null;
}

/** Safely deep-clones form snapshot values with a recursive fallback for non-cloneable entries. */
export function cloneFormValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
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

function areFormValuesEqual(
  a: unknown,
  b: unknown,
  seenA?: Set<object>,
  seenB?: Set<object>,
): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }

  const aIsArray = Array.isArray(a);
  const bIsArray = Array.isArray(b);
  if (aIsArray || bIsArray) {
    if (!aIsArray || !bIsArray || a.length !== b.length) {
      return false;
    }
    if (seenA?.has(a) || seenB?.has(b)) {
      return false;
    }
    const nextSeenA = seenA ?? new Set<object>();
    const nextSeenB = seenB ?? new Set<object>();
    nextSeenA.add(a);
    nextSeenB.add(b);
    try {
      for (let i = 0; i < a.length; i += 1) {
        if (!areFormValuesEqual(a[i], b[i], nextSeenA, nextSeenB)) {
          return false;
        }
      }
      return true;
    } finally {
      nextSeenA.delete(a);
      nextSeenB.delete(b);
    }
  }

  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) {
      return false;
    }
    if (seenA?.has(a) || seenB?.has(b)) {
      return false;
    }
    const nextSeenA = seenA ?? new Set<object>();
    const nextSeenB = seenB ?? new Set<object>();
    nextSeenA.add(a);
    nextSeenB.add(b);
    try {
      for (const key of keysA) {
        if (
          !Object.prototype.hasOwnProperty.call(b, key) ||
          !areFormValuesEqual(a[key], b[key], nextSeenA, nextSeenB)
        ) {
          return false;
        }
      }
      return true;
    } finally {
      nextSeenA.delete(a);
      nextSeenB.delete(b);
    }
  }

  // Non-plain objects fall back to Object.is (already known to be false here).
  return false;
}

function isPlainObjectMergeNoop(
  current: Record<string, unknown>,
  incoming: Record<string, unknown>,
): boolean {
  for (const key of Object.keys(incoming)) {
    if (
      !Object.prototype.hasOwnProperty.call(current, key) ||
      !areFormValuesEqual(current[key], incoming[key])
    ) {
      return false;
    }
  }
  return true;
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
  arrayItemFactories?: Readonly<Record<string, AiFormArrayItemFactory>>,
  affectedAncestors?: AbstractControl[],
): boolean {
  if (value === undefined) {
    return false;
  }

  if (control instanceof FormGroup && isPlainObject(value)) {
    let mutated = false;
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
      if (
        walkReactiveControl(
          childControl,
          childValue,
          childPath,
          preserveDirty,
          selectedFields,
          applyMutations,
          appliedFields,
          skippedFields,
          arrayItemFactories,
          affectedAncestors,
        )
      ) {
        mutated = true;
      }
    }
    if (mutated && affectedAncestors) {
      affectedAncestors.push(control);
    }
    return mutated;
  }

  if (control instanceof FormArray && Array.isArray(value)) {
    let mutated = false;
    const factory = resolveArrayItemFactory(pathPrefix, arrayItemFactories);
    const existingLength = control.controls.length;
    const limit = factory ? value.length : Math.min(value.length, existingLength);

    for (let i = 0; i < limit; i += 1) {
      const itemValue = value[i];
      if (itemValue === undefined) {
        continue;
      }
      const itemPath = pathPrefix ? `${pathPrefix}.${i}` : String(i);
      if (!hasSelectedDescendant(itemPath, selectedFields)) {
        continue;
      }

      let itemControl: AbstractControl | undefined = control.controls[i];
      if (!itemControl) {
        if (!factory) {
          continue;
        }
        if (!applyMutations) {
          // New controls that do not exist yet cannot be dirty.
          continue;
        }
        itemControl = factory(itemValue, i);
        control.push(itemControl, { emitEvent: false });
        mutated = true;
      }

      if (
        walkReactiveControl(
          itemControl,
          itemValue,
          itemPath,
          preserveDirty,
          selectedFields,
          applyMutations,
          appliedFields,
          skippedFields,
          arrayItemFactories,
          affectedAncestors,
        )
      ) {
        mutated = true;
      }
    }

    if (
      existingLength > value.length &&
      (!selectedFields || (pathPrefix ? matchesFieldSelection(pathPrefix, selectedFields) : true))
    ) {
      const extraDirtyPaths: string[] = [];
      const removableIndices: number[] = [];

      for (let i = value.length; i < existingLength; i += 1) {
        const extraControl = control.controls[i];
        if (!extraControl) {
          continue;
        }
        const itemPath = pathPrefix ? `${pathPrefix}.${i}` : String(i);
        if (preserveDirty && extraControl.dirty) {
          extraDirtyPaths.push(itemPath);
        } else {
          removableIndices.push(i);
        }
      }

      for (const dirtyPath of extraDirtyPaths) {
        skippedFields.push(dirtyPath);
      }

      if (applyMutations && removableIndices.length > 0) {
        for (let idx = removableIndices.length - 1; idx >= 0; idx -= 1) {
          const removeIndex = removableIndices[idx];
          control.removeAt(removeIndex, { emitEvent: false });
        }
        mutated = true;
        for (const removeIndex of removableIndices) {
          const itemPath = pathPrefix ? `${pathPrefix}.${removeIndex}` : String(removeIndex);
          appliedFields.push(itemPath);
        }
      }
    }

    if (mutated && affectedAncestors) {
      affectedAncestors.push(control);
    }
    return mutated;
  }

  if (pathPrefix && !matchesFieldSelection(pathPrefix, selectedFields)) {
    return false;
  }

  if (preserveDirty && control.dirty) {
    if (pathPrefix) {
      skippedFields.push(pathPrefix);
    }
    return false;
  }

  let mutated = false;
  if (applyMutations && !areFormValuesEqual(control.value, value)) {
    control.patchValue(cloneFormValue(value), { onlySelf: true, emitEvent: true });
    mutated = true;
  }
  if (pathPrefix) {
    appliedFields.push(pathPrefix);
  }
  return mutated;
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

  if (Array.isArray(value)) {
    const state = field();
    const currentVal = state.value();
    const arrayLengthProp = (field as unknown as { length?: unknown }).length;
    const existingCount = Math.max(
      Array.isArray(currentVal) ? currentVal.length : 0,
      typeof arrayLengthProp === 'number' ? arrayLengthProp : 0,
    );

    let hasIndexedChild = false;
    const probeLimit = Math.max(existingCount, value.length);
    for (let i = 0; i < probeLimit; i += 1) {
      if (getSignalChildField(field, String(i))) {
        hasIndexedChild = true;
        break;
      }
    }

    if (hasIndexedChild) {
      const overlap = Math.min(value.length, existingCount);
      for (let i = 0; i < overlap; i += 1) {
        const itemValue = value[i];
        if (itemValue === undefined) {
          continue;
        }
        const itemPath = pathPrefix ? `${pathPrefix}.${i}` : String(i);
        if (!hasSelectedDescendant(itemPath, selectedFields)) {
          continue;
        }
        const childField = getSignalChildField(field, String(i));
        if (!childField) {
          continue;
        }
        walkSignalFormField(
          childField,
          itemValue,
          itemPath,
          preserveDirty,
          selectedFields,
          applyMutations,
          appliedFields,
          skippedFields,
        );
      }

      if (value.length > existingCount) {
        const appendedItems: unknown[] = [];
        const appendedPaths: string[] = [];
        for (let i = existingCount; i < value.length; i += 1) {
          const itemValue = value[i];
          if (itemValue === undefined) {
            continue;
          }
          const itemPath = pathPrefix ? `${pathPrefix}.${i}` : String(i);
          if (!hasSelectedDescendant(itemPath, selectedFields)) {
            continue;
          }
          appendedItems.push(cloneFormValue(itemValue));
          appendedPaths.push(itemPath);
        }

        if (appendedItems.length > 0) {
          if (applyMutations) {
            const latestVal = state.value();
            const baseArray = Array.isArray(latestVal) ? [...latestVal] : [];
            state.value.set([...baseArray, ...appendedItems]);
          }
          for (const appendedPath of appendedPaths) {
            appliedFields.push(appendedPath);
          }
        }
      } else if (
        existingCount > value.length &&
        (!selectedFields || (pathPrefix ? matchesFieldSelection(pathPrefix, selectedFields) : true))
      ) {
        const latestVal = state.value();
        const currentArr = Array.isArray(latestVal) ? [...latestVal] : [];
        const keptExtra: unknown[] = [];
        let removedAny = false;

        for (let i = value.length; i < existingCount; i += 1) {
          const itemPath = pathPrefix ? `${pathPrefix}.${i}` : String(i);
          const childField = getSignalChildField(field, String(i));
          if (preserveDirty && childField && childField().dirty()) {
            skippedFields.push(itemPath);
            if (i < currentArr.length) {
              keptExtra.push(currentArr[i]);
            }
          } else {
            removedAny = true;
            if (applyMutations) {
              appliedFields.push(itemPath);
            }
          }
        }

        if (applyMutations && removedAny && Array.isArray(latestVal)) {
          state.value.set([...currentArr.slice(0, value.length), ...keptExtra]);
        }
      }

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
    const currentValue = state.value();
    if (isPlainObject(value) && isPlainObject(currentValue)) {
      if (!isPlainObjectMergeNoop(currentValue, value)) {
        state.value.set({
          ...currentValue,
          ...cloneFormValue(value),
        });
      }
    } else if (!areFormValuesEqual(currentValue, value)) {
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
    readonly arrayItemFactories?: Readonly<Record<string, AiFormArrayItemFactory>>;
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
    const affectedAncestors: AbstractControl[] = [];
    walkReactiveControl(
      target,
      partial,
      '',
      options.preserveDirty,
      selectedFields,
      true,
      appliedFields,
      skippedFields,
      options.arrayItemFactories,
      affectedAncestors,
    );
    for (const ancestor of affectedAncestors) {
      ancestor.updateValueAndValidity({ onlySelf: true, emitEvent: true });
    }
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

function collectReactiveArrayMetadata(
  control: AbstractControl,
  pathPrefix: string,
  arrayLengths: Record<string, number>,
  arrayTemplates: Record<string, readonly AbstractControl[]>,
): void {
  if (control instanceof FormGroup) {
    for (const [key, child] of Object.entries(control.controls)) {
      const childPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      collectReactiveArrayMetadata(child, childPath, arrayLengths, arrayTemplates);
    }
    return;
  }

  if (control instanceof FormArray) {
    arrayLengths[pathPrefix] = control.controls.length;
    arrayTemplates[pathPrefix] = control.controls.map((child) => cloneControlStructure(child));
    for (let i = 0; i < control.controls.length; i += 1) {
      const itemPath = pathPrefix ? `${pathPrefix}.${i}` : String(i);
      collectReactiveArrayMetadata(control.controls[i], itemPath, arrayLengths, arrayTemplates);
    }
  }
}

function resizeReactiveFormArrays(
  control: AbstractControl,
  value: unknown,
  pathPrefix: string,
  arrayLengths: Readonly<Record<string, number>> | undefined,
  arrayTemplates: Readonly<Record<string, readonly AbstractControl[]>> | undefined,
  arrayItemFactories?: Readonly<Record<string, AiFormArrayItemFactory>>,
): void {
  if (control instanceof FormGroup) {
    const recordValue =
      typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
    for (const [key, child] of Object.entries(control.controls)) {
      const childPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      resizeReactiveFormArrays(
        child,
        recordValue?.[key],
        childPath,
        arrayLengths,
        arrayTemplates,
        arrayItemFactories,
      );
    }
    return;
  }

  if (control instanceof FormArray) {
    const recordedLength = arrayLengths?.[pathPrefix];
    const targetLength =
      recordedLength !== undefined
        ? recordedLength
        : Array.isArray(value)
          ? value.length
          : control.controls.length;

    while (control.controls.length > targetLength) {
      control.removeAt(control.controls.length - 1, { emitEvent: false });
    }

    const factory = resolveArrayItemFactory(pathPrefix, arrayItemFactories);
    const templates = arrayTemplates?.[pathPrefix];

    while (control.controls.length < targetLength) {
      const index = control.controls.length;
      const itemValue = Array.isArray(value) ? value[index] : undefined;
      const exactTemplate = templates?.[index];
      let nextControl: AbstractControl;

      if (exactTemplate) {
        nextControl = cloneControlStructure(exactTemplate);
      } else if (factory) {
        nextControl = factory(itemValue, index);
      } else if (templates && templates.length > 0) {
        nextControl = cloneControlStructure(templates[0]);
      } else if (control.controls.length > 0) {
        nextControl = cloneControlStructure(control.controls[0]);
      } else {
        nextControl = new FormControl(itemValue ?? null);
      }

      control.push(nextControl, { emitEvent: false });
    }

    if (Array.isArray(value)) {
      for (let i = 0; i < control.controls.length; i += 1) {
        const itemPath = pathPrefix ? `${pathPrefix}.${i}` : String(i);
        resizeReactiveFormArrays(
          control.controls[i],
          value[i],
          itemPath,
          arrayLengths,
          arrayTemplates,
          arrayItemFactories,
        );
      }
    }
  }
}

/** Captures a deep-cloned snapshot of the current form value (and `FormArray` lengths/templates) for one-step revert. */
export function readFormSnapshot<T>(target: AiFormTarget<T>): unknown {
  if (isReactiveControl(target)) {
    const arrayLengths: Record<string, number> = {};
    const arrayTemplates: Record<string, readonly AbstractControl[]> = {};
    collectReactiveArrayMetadata(target, '', arrayLengths, arrayTemplates);
    const snapshot: AiReactiveFormSnapshot = {
      [REACTIVE_SNAPSHOT_BRAND]: true,
      value: cloneFormValue(target.getRawValue()),
      arrayLengths,
      arrayTemplates,
    };
    return snapshot;
  }
  return cloneFormValue(target().value());
}

/** Restores a previously captured form snapshot back onto the target form, resizing `FormArray` controls when needed. */
export function restoreFormSnapshot<T>(
  target: AiFormTarget<T>,
  snapshot: unknown,
  arrayItemFactories?: Readonly<Record<string, AiFormArrayItemFactory>>,
): void {
  if (isReactiveControl(target)) {
    if (isReactiveFormSnapshot(snapshot)) {
      const clonedValue = cloneFormValue(snapshot.value);
      resizeReactiveFormArrays(
        target,
        clonedValue,
        '',
        snapshot.arrayLengths,
        snapshot.arrayTemplates,
        arrayItemFactories,
      );
      target.patchValue(clonedValue as Record<string, unknown>);
      return;
    }

    const cloned = cloneFormValue(snapshot);
    resizeReactiveFormArrays(target, cloned, '', undefined, undefined, arrayItemFactories);
    target.patchValue(cloned as Record<string, unknown>);
    return;
  }

  const cloned = cloneFormValue(snapshot);
  target().value.set(cloned as T);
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

function resolveSignalFormField(
  root: AiSignalFormField<unknown>,
  pathKey: string,
): AiSignalFormField<unknown> {
  if (!pathKey) {
    return root;
  }
  let current: AiSignalFormField<unknown> = root;
  for (const segment of pathKey.split('.')) {
    const next = getSignalChildField(current, segment);
    if (!next) {
      return root;
    }
    current = next;
  }
  return current;
}

function isWritableErrorsSignal(
  errors: unknown,
): errors is WritableSignal<readonly AiSignalFormValidationError[]> {
  return typeof errors === 'function' && typeof (errors as { set?: unknown }).set === 'function';
}

/**
 * Maps `AiSchemaValidationError` issues onto matching Angular Reactive Form controls
 * or structurally typed Signal Form fields under `errorKey` (default `'aiSchema'`)
 * without clobbering unrelated control/field errors.
 *
 * Returns the path-indexed issue map and a cleanup function that removes only the
 * attached `errorKey` entries from affected controls/fields.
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
  const affectedSignalFields = new Set<AiSignalFormField<unknown>>();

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
  } else if (isSignalFormField(target)) {
    const rootField = target as AiSignalFormField<unknown>;
    for (const [pathKey, issues] of Object.entries(fieldErrors)) {
      const field = resolveSignalFormField(rootField, pathKey);
      const state = field();
      const payload: AiSignalFormValidationError = {
        kind: errorKey,
        message: issues.map((issue) => issue.message).join('; '),
        issues,
      };
      const existing = typeof state.errors === 'function' ? state.errors() : [];
      const nextErrors = [...existing.filter((entry) => entry.kind !== errorKey), payload];

      if (typeof state.setErrors === 'function') {
        state.setErrors(nextErrors);
        affectedSignalFields.add(field);
      } else if (isWritableErrorsSignal(state.errors)) {
        state.errors.set(nextErrors);
        affectedSignalFields.add(field);
      }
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

    for (const field of affectedSignalFields) {
      const state = field();
      if (typeof state.clearErrors === 'function') {
        state.clearErrors(errorKey);
      } else if (typeof state.setErrors === 'function') {
        const current = typeof state.errors === 'function' ? state.errors() : [];
        state.setErrors(current.filter((entry) => entry.kind !== errorKey));
      } else if (isWritableErrorsSignal(state.errors)) {
        const current = state.errors();
        state.errors.set(current.filter((entry) => entry.kind !== errorKey));
      }
    }
    affectedSignalFields.clear();
  };

  return { fieldErrors, clear };
}
