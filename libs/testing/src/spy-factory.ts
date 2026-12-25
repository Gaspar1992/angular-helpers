/**
 * Callback signature for creating a custom spy function.
 * Compatible with `vi.fn`, `jest.fn`, or any custom wrapper around `jasmine.createSpy`.
 */
export type SpyFactory = (implementation?: (...args: any[]) => any) => (...args: any[]) => any;

/**
 * Minimal callable spy returned when no global test runner (`vi`, `jest`, `jasmine`)
 * is detected and no custom `spyFactory` is provided.
 */
export interface FallbackSpy {
  (...args: any[]): any;
  calls: any[][];
  mock: {
    calls: any[][];
  };
}

interface GlobalTestRunners {
  vi?: {
    fn?: (implementation?: (...args: any[]) => any) => (...args: any[]) => any;
  };
  jest?: {
    fn?: (implementation?: (...args: any[]) => any) => (...args: any[]) => any;
  };
  jasmine?: {
    createSpy?: (name?: string) => ((...args: any[]) => any) & {
      and?: {
        callFake?: (implementation: (...args: any[]) => any) => unknown;
      };
    };
  };
}

/**
 * Creates a runner-agnostic spy function without statically importing any test runner.
 *
 * Resolution order:
 * 1. Custom `spyFactory` callback, when provided.
 * 2. Vitest (`globalThis.vi?.fn`).
 * 3. Jest (`globalThis.jest?.fn`).
 * 4. Jasmine (`globalThis.jasmine?.createSpy`).
 * 5. Plain callable fallback spy that records invocations on `.calls` and `.mock.calls`.
 *
 * @param implementation Optional default implementation for the spy.
 * @param spyFactory Optional custom spy factory callback.
 * @param name Optional spy name (forwarded to `jasmine.createSpy`).
 * @returns A callable spy function.
 */
export function createMockSpy(
  implementation?: (...args: any[]) => any,
  spyFactory?: SpyFactory,
  name?: string,
): (...args: any[]) => any {
  if (typeof spyFactory === 'function') {
    return implementation ? spyFactory(implementation) : spyFactory();
  }

  const globals = globalThis as unknown as GlobalTestRunners;

  if (typeof globals.vi?.fn === 'function') {
    return implementation ? globals.vi.fn(implementation) : globals.vi.fn();
  }

  if (typeof globals.jest?.fn === 'function') {
    return implementation ? globals.jest.fn(implementation) : globals.jest.fn();
  }

  if (typeof globals.jasmine?.createSpy === 'function') {
    const spy = globals.jasmine.createSpy(name);
    if (implementation && typeof spy?.and?.callFake === 'function') {
      spy.and.callFake(implementation);
    }
    return spy;
  }

  const calls: any[][] = [];
  const fallback = ((...args: any[]) => {
    calls.push(args);
    return implementation ? implementation(...args) : undefined;
  }) as FallbackSpy;
  fallback.calls = calls;
  fallback.mock = { calls };
  return fallback;
}
