import { signal, type Signal, type WritableSignal } from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  FormRecord,
  type ValidationErrors,
} from '@angular/forms';
import type { AiSchemaValidationError, AiSchemaValidationIssue } from '@angular-helpers/ai';
import type {
  AiFieldControl,
  AiFormArrayItemFactory,
  AiFormAutofillApplyResult,
  AiFormRecordEntryFactory,
  AiFormSchemaControlError,
  AiFormTarget,
  AiSignalFormErrorBridge,
  AiSignalFormField,
  AiSignalFormFieldValidatorFn,
  AiSignalFormTreeValidationError,
  AiSignalFormTreeValidatorFn,
  AiSignalFormValidationError,
} from '../forms.types';

const REACTIVE_SNAPSHOT_BRAND = Symbol('AiReactiveFormSnapshot');

interface AiReactiveFormSnapshot {
  readonly [REACTIVE_SNAPSHOT_BRAND]: true;
  readonly value: unknown;
  readonly arrayLengths: Readonly<Record<string, number>>;
  readonly arrayTemplates: Readonly<Record<string, readonly AbstractControl[]>>;
  readonly recordTemplates?: Readonly<Record<string, Readonly<Record<string, AbstractControl>>>>;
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

function resolveRecordEntryFactory(
  path: string,
  factories?: Readonly<Record<string, AiFormRecordEntryFactory>>,
): AiFormRecordEntryFactory | undefined {
  if (!factories) {
    return undefined;
  }
  const exact = factories[path];
  if (exact) {
    return exact;
  }
  if (!path) {
    return undefined;
  }
  const wildcardPath = path
    .split('.')
    .map((segment) => (/^\d+$/.test(segment) ? '*' : segment))
    .join('.');
  return wildcardPath !== path ? factories[wildcardPath] : undefined;
}

function cloneControlStructure(control: AbstractControl): AbstractControl {
  if (control instanceof FormRecord) {
    const clonedControls: Record<string, AbstractControl> = {};
    for (const [key, child] of Object.entries(control.controls)) {
      clonedControls[key] = cloneControlStructure(child);
    }
    return new FormRecord(clonedControls, {
      validators: control.validator,
      asyncValidators: control.asyncValidator,
    });
  }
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
  streaming = false,
  recordEntryFactories?: Readonly<Record<string, AiFormRecordEntryFactory>>,
): boolean {
  if (value === undefined) {
    return false;
  }

  if (control instanceof FormGroup && isPlainObject(value)) {
    let mutated = false;
    const isRecord = control instanceof FormRecord;
    const recordFactory = isRecord
      ? resolveRecordEntryFactory(pathPrefix, recordEntryFactories)
      : undefined;

    for (const [key, childValue] of Object.entries(value)) {
      if (childValue === undefined) {
        continue;
      }
      const childPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      if (!hasSelectedDescendant(childPath, selectedFields)) {
        continue;
      }
      let childControl: AbstractControl | undefined = control.controls[key];
      if (!childControl) {
        if (!isRecord) {
          continue;
        }
        if (!applyMutations) {
          // New dynamic controls that do not exist yet cannot be dirty.
          continue;
        }
        childControl = recordFactory
          ? recordFactory(childValue, key)
          : new FormControl(cloneFormValue(childValue));
        control.addControl(key, childControl, { emitEvent: false });
        mutated = true;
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
          streaming,
          recordEntryFactories,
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
          streaming,
          recordEntryFactories,
        )
      ) {
        mutated = true;
      }
    }

    if (
      !streaming &&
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
  streaming = false,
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
        streaming,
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
          streaming,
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
        !streaming &&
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
    readonly recordEntryFactories?: Readonly<Record<string, AiFormRecordEntryFactory>>;
    readonly streaming?: boolean;
  },
): AiFormAutofillApplyResult {
  if (partial === undefined) {
    return { appliedFields: [], skippedFields: [] };
  }

  const selectedFields =
    options.fields && options.fields.length > 0 ? new Set(options.fields) : null;
  const appliedFields: string[] = [];
  const skippedFields: string[] = [];
  const streaming = options.streaming ?? false;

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
      streaming,
      options.recordEntryFactories,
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
      streaming,
    );
  }

  return { appliedFields, skippedFields };
}

function collectReactiveStructureMetadata(
  control: AbstractControl,
  pathPrefix: string,
  arrayLengths: Record<string, number>,
  arrayTemplates: Record<string, readonly AbstractControl[]>,
  recordTemplates: Record<string, Readonly<Record<string, AbstractControl>>>,
): void {
  if (control instanceof FormRecord) {
    const clonedEntries: Record<string, AbstractControl> = {};
    for (const [key, child] of Object.entries(control.controls)) {
      clonedEntries[key] = cloneControlStructure(child);
      const childPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      collectReactiveStructureMetadata(
        child,
        childPath,
        arrayLengths,
        arrayTemplates,
        recordTemplates,
      );
    }
    recordTemplates[pathPrefix] = clonedEntries;
    return;
  }

  if (control instanceof FormGroup) {
    for (const [key, child] of Object.entries(control.controls)) {
      const childPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      collectReactiveStructureMetadata(
        child,
        childPath,
        arrayLengths,
        arrayTemplates,
        recordTemplates,
      );
    }
    return;
  }

  if (control instanceof FormArray) {
    arrayLengths[pathPrefix] = control.controls.length;
    arrayTemplates[pathPrefix] = control.controls.map((child) => cloneControlStructure(child));
    for (let i = 0; i < control.controls.length; i += 1) {
      const itemPath = pathPrefix ? `${pathPrefix}.${i}` : String(i);
      collectReactiveStructureMetadata(
        control.controls[i],
        itemPath,
        arrayLengths,
        arrayTemplates,
        recordTemplates,
      );
    }
  }
}

function restoreReactiveFormStructure(
  control: AbstractControl,
  value: unknown,
  pathPrefix: string,
  arrayLengths: Readonly<Record<string, number>> | undefined,
  arrayTemplates: Readonly<Record<string, readonly AbstractControl[]>> | undefined,
  recordTemplates: Readonly<Record<string, Readonly<Record<string, AbstractControl>>>> | undefined,
  arrayItemFactories?: Readonly<Record<string, AiFormArrayItemFactory>>,
  recordEntryFactories?: Readonly<Record<string, AiFormRecordEntryFactory>>,
): void {
  if (control instanceof FormRecord) {
    const recordValue = isPlainObject(value) ? value : undefined;
    const templates = recordTemplates?.[pathPrefix];
    const targetKeys = templates
      ? new Set(Object.keys(templates))
      : recordValue
        ? new Set(Object.keys(recordValue))
        : null;

    if (targetKeys) {
      for (const existingKey of Object.keys(control.controls)) {
        if (!targetKeys.has(existingKey)) {
          control.removeControl(existingKey, { emitEvent: false });
        }
      }

      const recordFactory = resolveRecordEntryFactory(pathPrefix, recordEntryFactories);
      for (const key of targetKeys) {
        if (!control.controls[key]) {
          const template = templates?.[key];
          const entryValue = recordValue?.[key];
          const nextControl = template
            ? cloneControlStructure(template)
            : recordFactory
              ? recordFactory(entryValue, key)
              : new FormControl(cloneFormValue(entryValue ?? null));
          control.addControl(key, nextControl, { emitEvent: false });
        }
      }
    }

    for (const [key, child] of Object.entries(control.controls)) {
      const childPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      restoreReactiveFormStructure(
        child,
        recordValue?.[key],
        childPath,
        arrayLengths,
        arrayTemplates,
        recordTemplates,
        arrayItemFactories,
        recordEntryFactories,
      );
    }
    return;
  }

  if (control instanceof FormGroup) {
    const recordValue =
      typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
    for (const [key, child] of Object.entries(control.controls)) {
      const childPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      restoreReactiveFormStructure(
        child,
        recordValue?.[key],
        childPath,
        arrayLengths,
        arrayTemplates,
        recordTemplates,
        arrayItemFactories,
        recordEntryFactories,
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
        restoreReactiveFormStructure(
          control.controls[i],
          value[i],
          itemPath,
          arrayLengths,
          arrayTemplates,
          recordTemplates,
          arrayItemFactories,
          recordEntryFactories,
        );
      }
    }
  }
}

/** Captures a deep-cloned snapshot of the current form value (and `FormArray` / `FormRecord` structure) for one-step revert. */
export function readFormSnapshot<T>(target: AiFormTarget<T>): unknown {
  if (isReactiveControl(target)) {
    const arrayLengths: Record<string, number> = {};
    const arrayTemplates: Record<string, readonly AbstractControl[]> = {};
    const recordTemplates: Record<string, Readonly<Record<string, AbstractControl>>> = {};
    collectReactiveStructureMetadata(target, '', arrayLengths, arrayTemplates, recordTemplates);
    const snapshot: AiReactiveFormSnapshot = {
      [REACTIVE_SNAPSHOT_BRAND]: true,
      value: cloneFormValue(target.getRawValue()),
      arrayLengths,
      arrayTemplates,
      recordTemplates,
    };
    return snapshot;
  }
  return cloneFormValue(target().value());
}

/** Restores a previously captured form snapshot back onto the target form, resizing `FormArray` and `FormRecord` controls when needed. */
export function restoreFormSnapshot<T>(
  target: AiFormTarget<T>,
  snapshot: unknown,
  arrayItemFactories?: Readonly<Record<string, AiFormArrayItemFactory>>,
  recordEntryFactories?: Readonly<Record<string, AiFormRecordEntryFactory>>,
): void {
  if (isReactiveControl(target)) {
    if (isReactiveFormSnapshot(snapshot)) {
      const clonedValue = cloneFormValue(snapshot.value);
      restoreReactiveFormStructure(
        target,
        clonedValue,
        '',
        snapshot.arrayLengths,
        snapshot.arrayTemplates,
        snapshot.recordTemplates,
        arrayItemFactories,
        recordEntryFactories,
      );
      target.patchValue(clonedValue as Record<string, unknown>);
      return;
    }

    const cloned = cloneFormValue(snapshot);
    restoreReactiveFormStructure(
      target,
      cloned,
      '',
      undefined,
      undefined,
      undefined,
      arrayItemFactories,
      recordEntryFactories,
    );
    target.patchValue(cloned as Record<string, unknown>);
    return;
  }

  const cloned = cloneFormValue(snapshot);
  target().value.set(cloned as T);
}

/** Returns `true` when a Reactive control or Signal Form field is currently disabled. */
export function isFieldControlDisabled<T>(control: AiFieldControl<T>): boolean {
  if (isReactiveControl(control)) {
    return control.disabled;
  }
  if (isSignalFormField<T>(control)) {
    return control().disabled?.() === true;
  }
  return false;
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

type SignalFormErrorMap = Readonly<Record<string, readonly AiSignalFormValidationError[]>>;

const EMPTY_SIGNAL_FORM_ERRORS: SignalFormErrorMap = Object.freeze({});
const SIGNAL_FORM_ERROR_STORES = new WeakMap<object, WritableSignal<SignalFormErrorMap>>();

function getOrCreateSignalFormErrorStore(rootField: object): WritableSignal<SignalFormErrorMap> {
  let store = SIGNAL_FORM_ERROR_STORES.get(rootField);
  if (!store) {
    store = signal<SignalFormErrorMap>(EMPTY_SIGNAL_FORM_ERRORS);
    SIGNAL_FORM_ERROR_STORES.set(rootField, store);
  }
  return store;
}

function clearStoreErrors(store: WritableSignal<SignalFormErrorMap>, errorKey?: string): void {
  if (errorKey === undefined) {
    store.set(EMPTY_SIGNAL_FORM_ERRORS);
    return;
  }
  store.update((current) => {
    let changed = false;
    const next: Record<string, readonly AiSignalFormValidationError[]> = {};
    for (const [pathKey, list] of Object.entries(current)) {
      const filtered = list.filter((entry) => entry.kind !== errorKey);
      if (filtered.length !== list.length) {
        changed = true;
      }
      if (filtered.length > 0) {
        next[pathKey] = filtered;
      }
    }
    return changed ? next : current;
  });
}

function applySchemaErrorToStore(
  store: WritableSignal<SignalFormErrorMap>,
  error: AiSchemaValidationError,
  errorKey = 'aiSchema',
): {
  readonly fieldErrors: Readonly<Record<string, readonly AiSchemaValidationIssue[]>>;
  readonly clear: () => void;
} {
  const fieldErrors = groupAiSchemaIssuesByPath(error);
  const affectedPaths = Object.keys(fieldErrors);

  store.update((current) => {
    const next: Record<string, readonly AiSignalFormValidationError[]> = { ...current };
    for (const [pathKey, issues] of Object.entries(fieldErrors)) {
      const payload: AiSignalFormValidationError = {
        kind: errorKey,
        message: issues.map((issue) => issue.message).join('; '),
        issues,
      };
      const existing = next[pathKey] ?? [];
      next[pathKey] = [...existing.filter((entry) => entry.kind !== errorKey), payload];
    }
    return next;
  });

  const clear = (): void => {
    if (affectedPaths.length === 0) {
      return;
    }
    store.update((current) => {
      let changed = false;
      const next: Record<string, readonly AiSignalFormValidationError[]> = { ...current };
      for (const pathKey of affectedPaths) {
        const existing = next[pathKey];
        if (!existing) {
          continue;
        }
        const filtered = existing.filter((entry) => entry.kind !== errorKey);
        if (filtered.length !== existing.length) {
          changed = true;
        }
        if (filtered.length > 0) {
          next[pathKey] = filtered;
        } else {
          delete next[pathKey];
        }
      }
      return changed ? next : current;
    });
  };

  return { fieldErrors, clear };
}

function resolveSignalFormChildByPath(root: unknown, pathKey: string): unknown {
  if (!pathKey || (typeof root !== 'object' && typeof root !== 'function') || root === null) {
    return root;
  }
  let current: unknown = root;
  for (const segment of pathKey.split('.')) {
    if ((typeof current !== 'object' && typeof current !== 'function') || current === null) {
      return root;
    }
    const candidate = (current as Record<string, unknown>)[segment];
    if (typeof candidate !== 'function') {
      return root;
    }
    current = candidate;
  }
  return current;
}

/**
 * Creates a structural Angular 21 and 22 Signal Forms schema error bridge that surfaces
 * AI schema validation errors through native `validate()` / `validateTree()` rules into
 * readonly `FieldState.errors()` signals without statically importing `@angular/forms/signals`.
 */
export function createAiSignalFormErrorBridge<T = unknown>(): AiSignalFormErrorBridge<T> {
  const bridgeStore = signal<SignalFormErrorMap>(EMPTY_SIGNAL_FORM_ERRORS);

  const bind = (target: AiSignalFormField<T>): void => {
    const existingStore = SIGNAL_FORM_ERROR_STORES.get(target);
    if (existingStore && existingStore !== bridgeStore) {
      const existingErrors = existingStore();
      if (Object.keys(existingErrors).length > 0) {
        bridgeStore.update((current) => ({ ...existingErrors, ...current }));
      }
    }
    SIGNAL_FORM_ERROR_STORES.set(target, bridgeStore);
  };

  const validateTree: AiSignalFormTreeValidatorFn<T> = <TFieldTree = AiSignalFormField<T>>(ctx: {
    readonly value: Signal<T>;
    readonly fieldTree?: TFieldTree;
    readonly field?: TFieldTree;
    readonly pathKeys?: Signal<readonly string[]>;
  }): readonly AiSignalFormTreeValidationError<TFieldTree>[] => {
    const rootField = ctx.fieldTree ?? ctx.field;
    const bridgeErrors = bridgeStore();
    const targetStore =
      rootField && (typeof rootField === 'object' || typeof rootField === 'function')
        ? getOrCreateSignalFormErrorStore(rootField as object)
        : null;
    const targetErrors =
      targetStore && targetStore !== bridgeStore ? targetStore() : EMPTY_SIGNAL_FORM_ERRORS;

    const mergedPaths = new Set<string>([
      ...Object.keys(targetErrors),
      ...Object.keys(bridgeErrors),
    ]);
    if (mergedPaths.size === 0) {
      return [];
    }

    const useFieldTreeKey = 'fieldTree' in ctx || !('field' in ctx);
    const results: AiSignalFormTreeValidationError<TFieldTree>[] = [];

    for (const pathKey of mergedPaths) {
      const targetList = targetErrors[pathKey] ?? [];
      const bridgeList = bridgeErrors[pathKey] ?? [];
      const combined = targetList.length > 0 ? [...targetList, ...bridgeList] : bridgeList;
      if (combined.length === 0) {
        continue;
      }

      const resolvedTarget = rootField
        ? (resolveSignalFormChildByPath(rootField, pathKey) as TFieldTree)
        : undefined;

      for (const entry of combined) {
        if (resolvedTarget !== undefined) {
          results.push(
            useFieldTreeKey
              ? { ...entry, fieldTree: resolvedTarget }
              : { ...entry, field: resolvedTarget },
          );
        } else {
          results.push(entry);
        }
      }
    }

    return results;
  };

  const validateField = <TField = unknown>(path?: string): AiSignalFormFieldValidatorFn<TField> => {
    return (ctx) => {
      const resolvedPath = path ?? ctx.pathKeys?.().join('.') ?? '';
      return bridgeStore()[resolvedPath] ?? [];
    };
  };

  return {
    errors: bridgeStore.asReadonly(),
    validateTree,
    validateField,
    bind,
    applySchemaError: (error, errorKey = 'aiSchema') =>
      applySchemaErrorToStore(bridgeStore, error, errorKey),
    clear: (errorKey?: string) => clearStoreErrors(bridgeStore, errorKey),
  };
}

/**
 * Maps `AiSchemaValidationError` issues onto matching Angular Reactive Form controls
 * or Signal Form schema error stores under `errorKey` (default `'aiSchema'`)
 * without clobbering unrelated control/field errors.
 *
 * For Signal Forms targets, issues are written to the target's reactive schema error store
 * so errors surface through Angular 21 and 22 readonly `FieldState.errors()` signals when
 * registered via `createAiSignalFormErrorBridge()`.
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
  if (isSignalFormField(target)) {
    const store = getOrCreateSignalFormErrorStore(target);
    return applySchemaErrorToStore(store, error, errorKey);
  }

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
