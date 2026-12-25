import type { Provider } from '@angular/core';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { createMockSpy, type SpyFactory } from '@angular-helpers/testing';

/**
 * Configuration options for `provideMockRouter`.
 */
export interface MockRouterOptions {
  /**
   * Optional custom spy factory callback used for router navigation spies.
   * Defaults to auto-detecting Vitest (`vi.fn`), Jest (`jest.fn`), Jasmine (`jasmine.createSpy`),
   * or falling back to a plain callable spy.
   */
  spyFactory?: SpyFactory;
}

/**
 * Provides a mock for the Angular Router with runner-agnostic spies pre-configured
 * for the most common navigation methods.
 *
 * @param options Optional spy factory configuration.
 * @returns A Provider object ready to be used in TestBed providers.
 */
export function provideMockRouter(options?: MockRouterOptions): Provider {
  return {
    provide: Router,
    useValue: {
      navigate: createMockSpy(() => Promise.resolve(true), options?.spyFactory, 'Router.navigate'),
      navigateByUrl: createMockSpy(
        () => Promise.resolve(true),
        options?.spyFactory,
        'Router.navigateByUrl',
      ),
      createUrlTree: createMockSpy(() => ({}), options?.spyFactory, 'Router.createUrlTree'),
      serializeUrl: createMockSpy(() => '', options?.spyFactory, 'Router.serializeUrl'),
      events: new Subject<any>(),
      routerState: {
        snapshot: { root: {} },
      },
    },
  };
}
