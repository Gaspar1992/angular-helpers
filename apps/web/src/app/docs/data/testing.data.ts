import type { ServiceDoc } from '../models/doc-meta.model';

export const TESTING_SERVICES: ServiceDoc[] = [
  {
    id: 'render',
    name: 'render',
    symbolKind: 'function',
    description:
      'Lightweight, intuitive component and template rendering utility for modern Angular unit tests. Supports standalone components, standalone template strings (`render(template, options)`), signals, inputs, outputs, `@defer` block controls, and custom providers without verbose TestBed boilerplate.',
    scope: 'provided',
    importPath: '@angular-helpers/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment (Vitest / Jest / Playwright)',
    category: 'testing',
    notes: [
      'Automatically mounts standalone components into a managed test host, or compiles a standalone template string via render(template, options) for testing directives, pipes, and host bindings.',
      'Supports setting input signals directly and intercepting output events.',
      'Supports componentProviders, importOverrides (for swapping standalone child imports with MockComponent), and childComponentOverrides across both direct and dynamic host template rendering paths.',
      'Supports Angular @defer block testing via deferBlockBehavior (Manual or Playthrough), initial deferBlockStates, and result.renderDeferBlock(state, deferBlockIndex?).',
      'Includes bound query helpers (getBy*, queryBy*, getAllBy*, queryAllBy*, findBy*, findAllBy*) across Text, Role, LabelText, TestId (queryByTestId), PlaceholderText, DisplayValue, AltText, and Title, with Matcher functions, MatcherOptions/SelectorMatcherOptions, strict single-element assertions, within(container) for scoped queries, and screen for lazy document.body queries.',
      'Supports global query configuration via configure() and getConfig() (testIdAttribute, defaultIgnore, getElementError) and customizable text normalization via getDefaultNormalizer().',
      'Exposes debug(element?, maxLength?) and prettyDOM() for formatted DOM inspection, and appends container snapshots to failing getBy*/getAllBy* errors.',
      'Includes a pre-bound user helper (and standalone createUserEvent() / userEventOptions) for realistic click, dblClick, tripleClick, pointer, type, clear, selectOptions, deselectOptions, keyboard, tab, hover, unhover, and upload interactions.',
      'Pairs with exported waitFor() and waitForElementToBeRemoved() helpers for async signal and DOM assertions in Zoneless Angular (Angular 20–22).',
    ],
    methods: [
      {
        name: 'render',
        signature:
          'render<T>(componentType: Type<T>, options?: { imports?: (Type<unknown> | readonly unknown[])[]; providers?: (Provider | EnvironmentProviders)[]; componentProviders?: Provider[]; childComponentOverrides?: ComponentOverride[]; importOverrides?: ImportOverride | ImportOverride[]; inputs?: ComponentInputs<T>; outputs?: ComponentOutputs<T>; hostProperties?: Record<string, unknown>; detectInitialChanges?: boolean; template?: string; deferBlockBehavior?: DeferBlockBehavior; deferBlockStates?: DeferBlockState | DeferBlockState[]; userEventOptions?: UserEventOptions }): Promise<RenderResult<T>>',
        description:
          'Renders a standalone Angular component with RenderOptions (inputs, outputs, providers, overrides, host template, @defer controls, and userEventOptions).',
        returns: 'Promise<RenderResult<T>>',
      },
      {
        name: 'render (template)',
        signature:
          'render<T = Record<string, unknown>>(template: string, options?: { imports?: (Type<unknown> | readonly unknown[])[]; providers?: (Provider | EnvironmentProviders)[]; childComponentOverrides?: ComponentOverride[]; hostProperties?: Partial<T>; detectInitialChanges?: boolean; deferBlockBehavior?: DeferBlockBehavior; deferBlockStates?: DeferBlockState | DeferBlockState[]; userEventOptions?: UserEventOptions }): Promise<RenderResult<T>>',
        description:
          'Renders a standalone template string inside a dynamically generated host component with RenderTemplateOptions (ideal for testing directives, pipes, and @defer blocks).',
        returns: 'Promise<RenderResult<T>>',
      },
      {
        name: 'renderDeferBlock',
        signature:
          'renderDeferBlock(state: DeferBlockState, deferBlockIndex?: number): Promise<void>',
        description:
          'Transitions the @defer block at deferBlockIndex (default 0) to the requested DeferBlockState, triggers change detection, and awaits stability.',
        returns: 'Promise<void>',
      },
      {
        name: 'screen',
        signature: 'screen: Screen',
        description:
          'Global query object bound lazily to document.body exposing all BoundQueries helpers (getBy*, queryBy*, getAllBy*, queryAllBy*, findBy*, findAllBy*) plus debug(element?, maxLength?) for portaled overlays.',
        returns: 'Screen',
      },
      {
        name: 'within',
        signature: 'within(container: Element): BoundQueries',
        description:
          'Returns all semantic queries (getBy*, queryBy*, getAllBy*, queryAllBy*, findBy*, findAllBy*) scoped strictly to container.',
        returns: 'BoundQueries',
      },
      {
        name: 'configure',
        signature: 'configure(newConfig: TestingConfigUpdate): void',
        description:
          'Updates global testing query configuration (testIdAttribute, defaultIgnore, getElementError) using either a partial config object or an updater function.',
        returns: 'void',
      },
      {
        name: 'getConfig',
        signature: 'getConfig(): TestingConfig',
        description: 'Returns a copy of the active global testing query configuration.',
        returns: 'TestingConfig',
      },
      {
        name: 'getDefaultNormalizer',
        signature: 'getDefaultNormalizer(options?: NormalizerOptions): NormalizerFn',
        description:
          'Creates the default text normalizer function used by query matchers, with configurable whitespace trimming and collapsing.',
        returns: 'NormalizerFn',
      },
      {
        name: 'prettyDOM',
        signature: 'prettyDOM(element?: Element | Document | null, maxLength?: number): string',
        description:
          'Formats a DOM element or document as a readable, indented HTML tree truncated to maxLength characters (default 7000).',
        returns: 'string',
      },
      {
        name: 'createUserEvent',
        signature: 'createUserEvent(fixture?: ComponentFixture<unknown>): UserEvent',
        description:
          'Creates a native user-interaction helper that dispatches realistic focus, pointer, keyboard, input, and change events, skips disabled controls, and runs change detection.',
        returns: 'UserEvent',
      },
      {
        name: 'waitFor',
        signature:
          'waitFor<T>(callback: () => T | Promise<T>, options?: WaitForOptions): Promise<T>',
        description:
          'Polls an assertion or query callback while triggering TestBed.tick() on each cycle until it succeeds or times out.',
        returns: 'Promise<T>',
      },
      {
        name: 'waitForElementToBeRemoved',
        signature:
          'waitForElementToBeRemoved<T>(callback: (() => T) | T, options?: WaitForOptions): Promise<void>',
        description:
          'Waits until a previously present element (or query callback result) is removed from the DOM.',
        returns: 'Promise<void>',
      },
    ],
    example: `import type { Type } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState } from '@angular/core/testing';
import { expect, it } from 'vitest';
import { render, waitFor } from '@angular-helpers/testing';

// Component under test (e.g. imported from './user-card.component')
declare const UserCardComponent: Type<unknown>;

it('renders a template string and controls @defer blocks', async () => {
  const { getByText, renderDeferBlock } = await render(
    '<app-user-card [name]="userName" />',
    {
      imports: [UserCardComponent],
      hostProperties: { userName: 'Alice' },
      deferBlockBehavior: DeferBlockBehavior.Manual,
      deferBlockStates: DeferBlockState.Placeholder,
    },
  );

  expect(getByText('Alice')).toBeDefined();
  expect(getByText('Loading details...')).toBeDefined();

  await renderDeferBlock(DeferBlockState.Complete);
  await waitFor(() => expect(getByText('Details loaded')).toBeDefined());
});`,
  },
  {
    id: 'mock-service',
    name: 'provideMockService',
    symbolKind: 'function',
    description:
      'Creates auto-spied mocks for Angular services and providers. Replaces all methods with runner-agnostic spies (Vitest, Jest, Jasmine, or custom spyFactory) while preserving type signatures.',
    scope: 'provided',
    importPath: '@angular-helpers/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    category: 'testing',
    notes: [
      'Inspects service prototype and stubs all methods using vi.fn(), jest.fn(), jasmine.createSpy(), a custom spyFactory, or a plain fallback spy.',
      'Provides the mock directly into TestBed or render() configuration.',
      'Preserves TypeScript types for full autocomplete on mock methods.',
    ],
    methods: [],
    example: `import { Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { provideMockService } from '@angular-helpers/testing';

@Injectable({ providedIn: 'root' })
class AnalyticsService {
  trackEvent(_name: string): void {}
}

TestBed.configureTestingModule({
  providers: [provideMockService(AnalyticsService, { trackEvent: vi.fn() })],
});`,
  },
  {
    id: 'mock-component',
    name: 'MockComponent',
    symbolKind: 'function',
    description:
      'Creates lightweight stub components matching real component selectors and input/output contracts for shallow unit testing.',
    scope: 'provided',
    importPath: '@angular-helpers/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment',
    category: 'testing',
    notes: [
      'Prevents deep component rendering hierarchies from executing in unit tests.',
      'Captures input values for easy assertions.',
      'Renders <ng-content> slots seamlessly.',
      'For ControlValueAccessor stubs, import MockControlValueAccessorComponent from @angular-helpers/testing/forms.',
    ],
    methods: [],
    example: `import { TestBed } from '@angular/core/testing';
import { MockComponent } from '@angular-helpers/testing';

// In test imports:
TestBed.configureTestingModule({
  imports: [MockComponent({ selector: 'app-heavy-chart', inputs: ['data'] })],
});`,
  },
  {
    id: 'mock-pipe',
    name: 'MockPipe',
    symbolKind: 'function',
    description:
      'Creates a stub pipe that returns input value directly or custom transforms for test isolation.',
    scope: 'provided',
    importPath: '@angular-helpers/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment',
    category: 'testing',
    notes: [
      'Isolates component templates from expensive pipe logic (e.g. date formatting, translations).',
    ],
    methods: [],
    example: `import { TestBed } from '@angular/core/testing';
import { MockPipe } from '@angular-helpers/testing';

TestBed.configureTestingModule({
  imports: [MockPipe({ name: 'translate', transformFn: (val: string) => val })],
});`,
  },
  {
    id: 'render-with-router',
    name: 'renderWithRouter',
    symbolKind: 'function',
    description:
      'Renders a standalone Angular component with real routing configured via provideRouter() and provideLocationMocks(), initial route navigation, and a change-detecting navigate() helper.',
    scope: 'provided',
    importPath: '@angular-helpers/testing/router',
    requiresSecureContext: false,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    category: 'testing',
    notes: [
      'Isolated in @angular-helpers/testing/router so @angular/router remains an optional peer dependency of @angular-helpers/testing.',
      'Wires modern standalone provideRouter() and provideLocationMocks() instead of deprecated RouterTestingModule.',
      'Supports navigating by URL string, Router command array, or anchor element with href, automatically running detectChanges() and whenStable().',
      'Works in both zoneless and Zone.js test environments across Angular 20–22.',
    ],
    methods: [],
    example: `import type { Type } from '@angular/core';
import type { Routes } from '@angular/router';
import { expect, it } from 'vitest';
import { renderWithRouter } from '@angular-helpers/testing/router';

// Shell component and routes under test (e.g. imported from './app-shell.component' and './app.routes')
declare const AppShellComponent: Type<unknown>;
declare const routes: Routes;

it('renders initial route and transitions via navigate()', async () => {
  const { getByText, navigate, router, location } = await renderWithRouter(AppShellComponent, {
    routes,
    initialRoute: '/home',
  });

  expect(getByText('Home')).toBeTruthy();

  await navigate(['/users', 42]);
  expect(router.url).toBe('/users/42');
  expect(location.path()).toBe('/users/42');
});`,
  },
  {
    id: 'mock-router',
    name: 'provideMockRouter',
    symbolKind: 'function',
    description:
      'Provides a mock Angular Router with runner-agnostic spy-backed navigation methods (navigate, navigateByUrl) and observable URL events.',
    scope: 'provided',
    importPath: '@angular-helpers/testing/router',
    requiresSecureContext: false,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    category: 'testing',
    notes: [
      'Eliminates the need for provideRouter([]) and RouterTestingModule in unit tests.',
      'Exposes router.navigate as a runner-agnostic spy (Vitest, Jest, Jasmine, or custom spyFactory) for straightforward assertion.',
    ],
    methods: [],
    example: `import { TestBed } from '@angular/core/testing';
import { provideMockRouter } from '@angular-helpers/testing/router';

TestBed.configureTestingModule({
  providers: [provideMockRouter()],
});`,
  },
  {
    id: 'mock-activated-route',
    name: 'provideMockActivatedRoute',
    symbolKind: 'function',
    description:
      'Provides a mock ActivatedRoute with configurable params, queryParams, and data streams/signals.',
    scope: 'provided',
    importPath: '@angular-helpers/testing/router',
    requiresSecureContext: false,
    browserSupport: 'Test environment',
    category: 'testing',
    notes: [
      'Supports updating params dynamically during test execution.',
      'Provides both Observable and Signal forms of route state.',
    ],
    methods: [
      {
        name: 'setParams',
        signature: 'setParams(params: Record<string, any>): void',
        description: 'Updates route params and emits the new params snapshot.',
        returns: 'void',
      },
      {
        name: 'setQueryParams',
        signature: 'setQueryParams(queryParams: Record<string, any>): void',
        description: 'Updates query params and emits the new queryParams snapshot.',
        returns: 'void',
      },
      {
        name: 'setData',
        signature: 'setData(data: Record<string, any>): void',
        description: 'Updates static route data and emits the new data object.',
        returns: 'void',
      },
      {
        name: 'setFragment',
        signature: 'setFragment(fragment: string): void',
        description: 'Updates the route URL fragment and emits the new value.',
        returns: 'void',
      },
    ],
    example: `import { TestBed } from '@angular/core/testing';
import { provideMockActivatedRoute } from '@angular-helpers/testing/router';

TestBed.configureTestingModule({
  providers: [
    provideMockActivatedRoute({
      params: { id: '42' },
      queryParams: { tab: 'details' },
    }),
  ],
});`,
  },
  {
    id: 'mock-http',
    name: 'provideMockHttp',
    symbolKind: 'function',
    description:
      'In-memory HTTP backend and MockHttpController for testing HttpClient requests with fluent expectations and responses.',
    scope: 'provided',
    importPath: '@angular-helpers/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment',
    category: 'testing',
    notes: [
      'Modern, standalone alternative to HttpTestingController.',
      'Supports matching by URL, method, and headers.',
      'Works seamlessly with WorkerHttpClient and standard HttpClient.',
    ],
    methods: [],
    example: `import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { mockHttpRoute } from '@angular-helpers/testing';

TestBed.configureTestingModule({
  providers: [provideHttpClient(), provideHttpClientTesting()],
});
const httpCtrl = TestBed.inject(HttpTestingController);
mockHttpRoute(httpCtrl, '/api/items', [{ id: 1 }]);`,
  },
  {
    id: 'signal-testing',
    name: 'flushEffects',
    symbolKind: 'function',
    description:
      'Forces immediate synchronous evaluation of Angular effect() queues in test environments.',
    scope: 'provided',
    importPath: '@angular-helpers/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment',
    category: 'testing',
    notes: [
      'Essential for verifying side effects triggered by signal updates without arbitrary setTimeout/async delays.',
      'Operates synchronously within the active test execution frame.',
    ],
    methods: [],
    example: `import { signal, effect } from '@angular/core';
import { expect } from 'vitest';
import { flushEffects } from '@angular-helpers/testing';

const count = signal(0);
let double = 0;
effect(() => { double = count() * 2; });

count.set(5);
flushEffects();
expect(double).toBe(10);`,
  },
  {
    id: 'environment-mocks',
    name: 'setupHeadlessBrowserMocks',
    symbolKind: 'function',
    description:
      'Installs comprehensive, deterministic headless browser mocks (ResizeObserver, IntersectionObserver, BroadcastChannel, WebCrypto, Canvas2D) into globalThis.',
    scope: 'provided',
    importPath: '@angular-helpers/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment (Node.js / jsdom / happy-dom)',
    category: 'testing',
    notes: [
      'Solves jsdom missing Web APIs globally across all unit tests.',
      'Safe to call in beforeEach or test-setup.ts — idempotent.',
      'Mocks include complete spy interfaces for observer triggering.',
    ],
    methods: [],
    example: `import { setupHeadlessBrowserMocks } from '@angular-helpers/testing';

// In vitest.setup.ts or individual spec:
setupHeadlessBrowserMocks();`,
  },
];
