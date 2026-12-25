import { Component, EventEmitter, type Type, type Provider } from '@angular/core';

export interface MockOptions {
  selector: string;
  inputs?: string[];
  outputs?: string[];
  models?: string[];
  providers?: Provider[];
  originalComponent?: Type<any>;
}

/**
 * Creates a simple dummy standalone component for the given options.
 * This approach requires explicit declaration of selector, inputs, and outputs.
 *
 * For components implementing `ControlValueAccessor`, use `MockControlValueAccessorComponent`
 * from `@angular-helpers/testing/forms`.
 *
 * @param options Configuration for the mock component.
 * @returns A standalone dummy component class typed as T.
 */
export function MockComponent<T>(options: MockOptions): Type<T> {
  const mergedInputs = [...(options.inputs || [])];
  const mergedOutputs = [...(options.outputs || [])];
  const providers = [...(options.providers || [])];

  if (options.models) {
    options.models.forEach((model) => {
      mergedInputs.push(model);
      mergedOutputs.push(`${model}Change`);
    });
  }

  class DummyComponent {
    constructor() {
      mergedOutputs.forEach((output) => {
        (this as any)[output] = new EventEmitter<any>();
      });
    }
  }

  const decorator = Component({
    selector: options.selector,
    template: '<ng-content />',
    inputs: mergedInputs,
    outputs: mergedOutputs,
    providers: providers,
  });

  return decorator(DummyComponent) as unknown as Type<T>;
}
