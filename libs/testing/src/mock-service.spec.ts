import { afterEach, describe, expect, it } from 'vitest';
import { provideMockService } from './mock-service';

class RealService {
  doSomething(arg?: string) {
    return `real:${arg ?? ''}`;
  }
  prop = 123;
}

describe('provideMockService', () => {
  const originalVi = (globalThis as any).vi;
  const originalJest = (globalThis as any).jest;
  const originalJasmine = (globalThis as any).jasmine;

  afterEach(() => {
    (globalThis as any).vi = originalVi;
    (globalThis as any).jest = originalJest;
    (globalThis as any).jasmine = originalJasmine;
  });

  it('should auto-spy on methods using Vitest', () => {
    const provider: any = provideMockService(RealService);
    expect(provider.provide).toBe(RealService);
    expect(provider.useValue.doSomething).toBeDefined();
    expect(provider.useValue.doSomething.mock).toBeDefined();
    expect(provider.useValue.prop).toBeUndefined(); // non-methods are ignored

    provider.useValue.doSomething('hello');
    expect(provider.useValue.doSomething).toHaveBeenCalledWith('hello');
  });

  it('should accept overrides', () => {
    const provider: any = provideMockService(RealService, { prop: 456 });
    expect(provider.useValue.prop).toBe(456);
  });

  it('should use globalThis.jest.fn when Vitest is absent', () => {
    const jestCalls: any[][] = [];
    const jestFn = (impl?: (...args: any[]) => any) => {
      const spy = (...args: any[]) => {
        jestCalls.push(args);
        return impl ? impl(...args) : undefined;
      };
      (spy as any)._isMockFunction = true;
      return spy;
    };

    (globalThis as any).vi = undefined;
    (globalThis as any).jest = { fn: jestFn };
    (globalThis as any).jasmine = undefined;

    const provider: any = provideMockService(RealService);
    expect(provider.useValue.doSomething._isMockFunction).toBe(true);
    provider.useValue.doSomething('jest-arg');
    expect(jestCalls).toEqual([['jest-arg']]);
  });

  it('should use globalThis.jasmine.createSpy when Vitest and Jest are absent', () => {
    const createdNames: (string | undefined)[] = [];
    const jasmineCalls: any[][] = [];
    const createSpy = (name?: string) => {
      createdNames.push(name);
      let fake: ((...args: any[]) => any) | undefined;
      const spy: any = (...args: any[]) => {
        jasmineCalls.push(args);
        return fake ? fake(...args) : undefined;
      };
      spy.and = {
        callFake: (fn: (...args: any[]) => any) => {
          fake = fn;
          return spy;
        },
      };
      return spy;
    };

    (globalThis as any).vi = undefined;
    (globalThis as any).jest = undefined;
    (globalThis as any).jasmine = { createSpy };

    const provider: any = provideMockService(RealService);
    expect(createdNames).toEqual(['RealService.doSomething']);
    provider.useValue.doSomething('jasmine-arg');
    expect(jasmineCalls).toEqual([['jasmine-arg']]);
  });

  it('should support a custom spyFactory callback', () => {
    const customCalls: any[][] = [];
    const provider: any = provideMockService(RealService, undefined, {
      spyFactory: () => {
        const fn = (...args: any[]) => {
          customCalls.push(args);
          return 'custom-result';
        };
        return fn;
      },
    });

    expect(provider.useValue.doSomething('custom-arg')).toBe('custom-result');
    expect(customCalls).toEqual([['custom-arg']]);
  });

  it('should fall back to a plain callable spy when no global runner is installed', () => {
    (globalThis as any).vi = undefined;
    (globalThis as any).jest = undefined;
    (globalThis as any).jasmine = undefined;

    const provider: any = provideMockService(RealService);
    expect(typeof provider.useValue.doSomething).toBe('function');
    expect(provider.useValue.doSomething('fallback-arg')).toBeUndefined();
    expect(provider.useValue.doSomething.calls).toEqual([['fallback-arg']]);
    expect(provider.useValue.doSomething.mock.calls).toEqual([['fallback-arg']]);
  });
});
