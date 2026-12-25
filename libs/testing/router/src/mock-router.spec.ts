import { afterEach, describe, expect, it } from 'vitest';
import { Router } from '@angular/router';
import { provideMockRouter } from './mock-router';

describe('provideMockRouter', () => {
  const originalVi = (globalThis as any).vi;
  const originalJest = (globalThis as any).jest;
  const originalJasmine = (globalThis as any).jasmine;

  afterEach(() => {
    (globalThis as any).vi = originalVi;
    (globalThis as any).jest = originalJest;
    (globalThis as any).jasmine = originalJasmine;
  });

  it('should return a Provider with mocked Router methods under Vitest', async () => {
    const provider: any = provideMockRouter();
    expect(provider.provide).toBe(Router);
    expect(provider.useValue.navigate).toBeDefined();
    expect(provider.useValue.navigate.mock).toBeDefined();
    expect(provider.useValue.navigateByUrl).toBeDefined();

    await expect(provider.useValue.navigate(['/home'])).resolves.toBe(true);
    await expect(provider.useValue.navigateByUrl('/home')).resolves.toBe(true);
    expect(provider.useValue.createUrlTree()).toEqual({});
    expect(provider.useValue.serializeUrl()).toBe('');
    expect(provider.useValue.navigate).toHaveBeenCalledWith(['/home']);
  });

  it('should create working spies with globalThis.jest.fn when Vitest is absent', async () => {
    const jestCalls: any[][] = [];
    const jestFn = (impl?: (...args: any[]) => any) => {
      const spy: any = (...args: any[]) => {
        jestCalls.push(args);
        return impl ? impl(...args) : undefined;
      };
      spy._isMockFunction = true;
      return spy;
    };

    (globalThis as any).vi = undefined;
    (globalThis as any).jest = { fn: jestFn };
    (globalThis as any).jasmine = undefined;

    const provider: any = provideMockRouter();
    expect(provider.useValue.navigate._isMockFunction).toBe(true);
    await expect(provider.useValue.navigate(['/jest'])).resolves.toBe(true);
    expect(jestCalls).toEqual([[['/jest']]]);
  });

  it('should create working spies with globalThis.jasmine.createSpy when Vitest and Jest are absent', async () => {
    const spyNames: (string | undefined)[] = [];
    const createSpy = (name?: string) => {
      spyNames.push(name);
      let fake: ((...args: any[]) => any) | undefined;
      const spy: any = (...args: any[]) => (fake ? fake(...args) : undefined);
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

    const provider: any = provideMockRouter();
    expect(spyNames).toEqual([
      'Router.navigate',
      'Router.navigateByUrl',
      'Router.createUrlTree',
      'Router.serializeUrl',
    ]);
    await expect(provider.useValue.navigate(['/jasmine'])).resolves.toBe(true);
    await expect(provider.useValue.navigateByUrl('/jasmine')).resolves.toBe(true);
    expect(provider.useValue.createUrlTree()).toEqual({});
    expect(provider.useValue.serializeUrl()).toBe('');
  });

  it('should support a custom spyFactory callback', async () => {
    const calls: any[][] = [];
    const provider: any = provideMockRouter({
      spyFactory:
        (impl) =>
        (...args: any[]) => {
          calls.push(args);
          return impl ? impl(...args) : undefined;
        },
    });

    await expect(provider.useValue.navigate(['/custom'])).resolves.toBe(true);
    expect(calls).toEqual([[['/custom']]]);
  });

  it('should fall back to plain callable spies when no global runner is installed', async () => {
    (globalThis as any).vi = undefined;
    (globalThis as any).jest = undefined;
    (globalThis as any).jasmine = undefined;

    const provider: any = provideMockRouter();
    await expect(provider.useValue.navigate(['/fallback'])).resolves.toBe(true);
    await expect(provider.useValue.navigateByUrl('/fallback')).resolves.toBe(true);
    expect(provider.useValue.createUrlTree()).toEqual({});
    expect(provider.useValue.serializeUrl()).toBe('');
    expect(provider.useValue.navigate.calls).toEqual([[['/fallback']]]);
  });
});
