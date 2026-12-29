import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  provideRouter,
  Router,
  type NavigationExtras,
  type RouterFeatures,
  type Routes,
} from '@angular/router';
import {
  render,
  RenderResult,
  type ComponentInputs,
  type RenderOptions,
} from '@angular-helpers/testing';

/**
 * Navigation target accepted by `RoutedRenderResult.navigate()`.
 * Supports a URL string, an Angular Router command array, or an anchor/child element with an `href`.
 */
export type NavigateTarget = string | readonly unknown[] | Element;

/**
 * Configuration options for `renderWithRouter()`.
 * Extends `RenderOptions<T>` with Angular `Routes`, optional `initialRoute`, and optional `routerFeatures`.
 */
export interface RenderWithRouterOptions<T> extends RenderOptions<T> {
  /** Angular route definitions registered via `provideRouter(routes, ...routerFeatures)`. */
  routes: Routes;
  /** Optional initial URL to navigate to before `renderWithRouter()` resolves. */
  initialRoute?: string;
  /** Optional Angular router features passed to `provideRouter()` (e.g. `withComponentInputBinding()`). */
  routerFeatures?: RouterFeatures[];
}

function isCommandArray(target: NavigateTarget): target is readonly unknown[] {
  return Array.isArray(target);
}

/**
 * Render result returned by `renderWithRouter()`, extending `RenderResult<T>`
 * with live Angular `Router`, `Location`, and a change-detecting `navigate()` helper.
 */
export class RoutedRenderResult<T> extends RenderResult<T> {
  constructor(
    private readonly baseResult: RenderResult<T>,
    public readonly router: Router,
    public readonly location: Location,
  ) {
    super(baseResult.fixture, baseResult.component);
    this.navigate = this.navigate.bind(this);
  }

  override rerender(inputs: ComponentInputs<T>): Promise<void> {
    return this.baseResult.rerender(inputs);
  }

  /**
   * Navigates the Angular Router by URL string, command array, or clickable anchor element
   * (or descendant of an anchor with an `href` attribute), then runs change detection and awaits fixture stability.
   *
   * @param target URL string, Router command array, or DOM element with an `href`.
   * @param extras Optional Angular `NavigationExtras`.
   * @returns Whether navigation succeeded.
   */
  async navigate(target: NavigateTarget, extras?: NavigationExtras): Promise<boolean> {
    let navigated: boolean;

    if (typeof target === 'string') {
      navigated = await this.router.navigateByUrl(target, extras);
    } else if (isCommandArray(target)) {
      navigated = await this.router.navigate([...target], extras);
    } else {
      const href = target.getAttribute('href') ?? target.closest('a[href]')?.getAttribute('href');
      if (href === null || href === undefined) {
        throw new Error(
          'Cannot navigate using the provided element: no href attribute found on the element or its closest anchor ancestor.',
        );
      }
      navigated = await this.router.navigateByUrl(href, extras);
    }

    this.fixture.detectChanges();
    await this.fixture.whenStable();
    return navigated;
  }
}

/**
 * Renders a standalone Angular component with real Angular routing configured via
 * `provideRouter()` and `provideLocationMocks()`.
 *
 * Works in both zoneless and Zone.js test environments across Angular 20–22.
 *
 * @param componentType The standalone shell or routed component to render.
 * @param options Route definitions, optional `initialRoute`, and any `RenderOptions<T>` fields.
 * @returns A `RoutedRenderResult<T>` exposing `navigate()`, `router`, `location`, and all `RenderResult<T>` helpers.
 */
export async function renderWithRouter<T>(
  componentType: Type<T>,
  options: RenderWithRouterOptions<T>,
): Promise<RoutedRenderResult<T>> {
  const { routes, initialRoute, routerFeatures = [], providers = [], ...restOptions } = options;

  const baseResult = await render(componentType, {
    ...restOptions,
    providers: [provideRouter(routes, ...routerFeatures), provideLocationMocks(), ...providers],
  });

  const router = TestBed.inject(Router);
  const location = TestBed.inject(Location);

  const routedResult = new RoutedRenderResult(baseResult, router, location);

  if (initialRoute !== undefined) {
    await routedResult.navigate(initialRoute);
  }

  return routedResult;
}
