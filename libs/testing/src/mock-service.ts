import type { Provider, Type } from '@angular/core';
import { createMockSpy, type SpyFactory } from './spy-factory';

/**
 * Configuration options for `provideMockService`.
 */
export interface MockServiceOptions {
  /**
   * Optional custom spy factory callback used to stub prototype methods.
   * Defaults to auto-detecting Vitest (`vi.fn`), Jest (`jest.fn`), Jasmine (`jasmine.createSpy`),
   * or falling back to a plain callable spy.
   */
  spyFactory?: SpyFactory;
}

/**
 * Provides a mock for an Angular service.
 * Automatically spies on all methods defined on the service's prototype using the active test
 * runner (`vi.fn`, `jest.fn`, `jasmine.createSpy`), an optional custom `spyFactory`, or a
 * plain callable fallback spy.
 *
 * @param type The service class to mock.
 * @param mockOverrides Optional overrides for the mock instance.
 * @param options Optional spy factory configuration.
 * @returns An Angular Provider object.
 */
export function provideMockService<T>(
  type: Type<T>,
  mockOverrides?: Partial<T>,
  options?: MockServiceOptions,
): Provider {
  const mock: any = { ...mockOverrides };

  let currentProto = type.prototype;
  while (currentProto && currentProto !== Object.prototype) {
    Object.getOwnPropertyNames(currentProto).forEach((prop) => {
      if (prop === 'constructor' || mock[prop]) return;
      const descriptor = Object.getOwnPropertyDescriptor(currentProto, prop);
      if (descriptor && typeof descriptor.value === 'function') {
        mock[prop] = createMockSpy(undefined, options?.spyFactory, `${type.name}.${prop}`);
      }
    });
    currentProto = Object.getPrototypeOf(currentProto);
  }

  return {
    provide: type,
    useValue: mock,
  };
}
