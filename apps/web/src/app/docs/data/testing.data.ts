import type { ServiceDoc } from '../models/doc-meta.model';

export const TESTING_SERVICES: ServiceDoc[] = [
  {
    id: 'render',
    name: 'render',
    symbolKind: 'function',
    description:
      'Lightweight, intuitive component rendering utility for modern Angular unit tests. Supports signals, inputs, outputs, template projections, and custom providers without verbose TestBed boilerplate.',
    scope: 'provided',
    importPath: '@angular-helpers/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment (Vitest / Jest / Playwright)',
    category: 'testing',
    notes: [
      'Automatically mounts standalone components into a managed test host.',
      'Supports setting input signals directly and intercepting output events.',
      'Supports componentProviders, importOverrides (for swapping standalone child imports with MockComponent), and childComponentOverrides across both direct and dynamic host template rendering paths.',
      'Includes bound query helpers (getBy*, queryBy*, getAllBy*, queryAllBy*, findBy*, findAllBy*) across Text, Role, LabelText, TestId (queryByTestId), and PlaceholderText, plus within(container) for scoped queries and screen for lazy document.body queries.',
      'Exposes debug(element?, maxLength?) and prettyDOM() for formatted DOM inspection, and appends container snapshots to failing getBy*/getAllBy* errors.',
      'Includes a pre-bound user helper (and standalone createUserEvent()) for realistic click, dblClick, tripleClick, pointer, type, clear, selectOptions, deselectOptions, keyboard, tab, hover, unhover, and upload interactions.',
      'Pairs with exported waitFor() and waitForElementToBeRemoved() helpers for async signal and DOM assertions in Zoneless Angular (Angular 22+).',
    ],
    methods: [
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
    example: `import { render, waitFor, waitForElementToBeRemoved } from '@angular-helpers/testing';
import { UserCardComponent } from './user-card.component';

it('renders user name, handles element events, and awaits async updates', async () => {
  const { getByText, getByRole, queryByTestId, findByText, click } = await render(
    UserCardComponent,
    {
      inputs: { name: 'Alice', role: 'Admin' },
    },
  );

  expect(getByText('Alice')).toBeDefined();
  expect(queryByTestId('error-banner')).toBeNull();

  click(getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(queryByTestId('status')).toBeTruthy());
  expect(await findByText('Up to date')).toBeDefined();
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
    example: `import { TestBed } from '@angular/core/testing';
import { provideMockService } from '@angular-helpers/testing';
import { AnalyticsService } from './analytics.service';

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
    example: `import { MockComponent } from '@angular-helpers/testing';
import { HeavyChartComponent } from './heavy-chart.component';

// In test imports:
TestBed.configureTestingModule({
  imports: [MockComponent(HeavyChartComponent)],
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
    example: `import { MockPipe } from '@angular-helpers/testing';
import { TranslatePipe } from './translate.pipe';

TestBed.configureTestingModule({
  imports: [MockPipe(TranslatePipe, (val) => val)],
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
    example: `import { renderWithRouter } from '@angular-helpers/testing/router';
import { AppShellComponent } from './app-shell.component';
import { routes } from './app.routes';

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
    methods: [],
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
    example: `import { TestBed } from '@angular/core/testing';
import { provideMockHttp, MockHttpController } from '@angular-helpers/testing';

TestBed.configureTestingModule({
  providers: [provideMockHttp()],
});
const httpCtrl = TestBed.inject(MockHttpController);
httpCtrl.expectOne('/api/items').flush([{ id: 1 }]);`,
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
