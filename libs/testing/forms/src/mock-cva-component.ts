import { Component, EventEmitter, forwardRef, type Provider, type Type } from '@angular/core';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';
import type { MockOptions } from '@angular-helpers/testing';

/**
 * Configuration options for `MockControlValueAccessorComponent`.
 */
export type MockFormComponentOptions = MockOptions;

/**
 * Creates a standalone dummy component pre-configured with `NG_VALUE_ACCESSOR`
 * and no-op `ControlValueAccessor` methods for testing Angular Reactive or Template-driven forms.
 *
 * Isolated under `@angular-helpers/testing/forms` so projects without `@angular/forms`
 * can import `@angular-helpers/testing` without pulling in `@angular/forms` at runtime.
 *
 * @param options Configuration for the mock component.
 * @returns A standalone dummy component class typed as T implementing `ControlValueAccessor`.
 */
export function MockControlValueAccessorComponent<T>(options: MockFormComponentOptions): Type<T> {
  const mergedInputs = [...(options.inputs || [])];
  const mergedOutputs = [...(options.outputs || [])];
  const providers: Provider[] = [...(options.providers || [])];

  if (options.models) {
    options.models.forEach((model) => {
      mergedInputs.push(model);
      mergedOutputs.push(`${model}Change`);
    });
  }

  class DummyControlValueAccessorComponent implements ControlValueAccessor {
    constructor() {
      mergedOutputs.forEach((output) => {
        (this as any)[output] = new EventEmitter<any>();
      });
    }

    writeValue(_obj: any): void {}
    registerOnChange(_fn: any): void {}
    registerOnTouched(_fn: any): void {}
    setDisabledState(_isDisabled: boolean): void {}
  }

  providers.push({
    provide: NG_VALUE_ACCESSOR,
    useExisting: forwardRef(() => DummyControlValueAccessorComponent),
    multi: true,
  });

  const decorator = Component({
    selector: options.selector,
    template: '<ng-content />',
    inputs: mergedInputs,
    outputs: mergedOutputs,
    providers,
  });

  return decorator(DummyControlValueAccessorComponent) as unknown as Type<T>;
}
