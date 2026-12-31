import type { ServiceDoc } from '../models/doc-meta.model';

export const SCHEMATICS_SERVICES: ServiceDoc[] = [
  {
    id: 'ng-add',
    name: 'ng-add',
    symbolKind: 'schematic',
    description:
      'Angular CLI ng-add schematic that installs @angular-helpers/browser-web-apis, idempotently wires provideBrowserWebApis() into app.config.ts, verifies Angular 20–22 peer dependencies, and prints next-step generator commands.',
    scope: 'provided',
    importPath: '@angular-helpers/schematics',
    requiresSecureContext: false,
    browserSupport: 'Angular CLI 20+ (Angular 20–22, Node.js >= 24.15.0)',
    notes: [
      'Idempotent: running ng add multiple times will not duplicate provideBrowserWebApis() or imports in app.config.ts.',
      'Adds @angular-helpers/browser-web-apis to package.json dependencies and schedules package installation.',
      'Handles custom project sourceRoot in angular.json and warns gracefully if app.config.ts is absent.',
    ],
    methods: [
      {
        name: 'project',
        signature: '--project=<project-name>',
        description: 'Optional Angular project name from angular.json to configure.',
        returns: 'Rule',
      },
      {
        name: 'skipInstall',
        signature: '--skip-install',
        description: 'Skip scheduling the automatic package manager install task.',
        returns: 'Rule',
      },
    ],
    example: `# Install and configure @angular-helpers/browser-web-apis in one step
ng add @angular-helpers/schematics

# Target a specific project without running package installation
ng add @angular-helpers/schematics --project=admin --skip-install`,
  },
  {
    id: 'api-service',
    name: 'api-service',
    symbolKind: 'schematic',
    description:
      'Generates a typed standalone Angular 20–22 Browser Web API wrapper service using inject(), signals, SSR-safe platform checks, and a matching unit test spec file.',
    scope: 'provided',
    importPath: '@angular-helpers/schematics',
    requiresSecureContext: false,
    browserSupport: 'Angular CLI 20+ (Angular 20–22, Node.js >= 24.15.0)',
    notes: [
      'Alias: api (ng g @angular-helpers/schematics:api <name>).',
      'Supports presets wrapping @angular-helpers/browser-web-apis primitives: geolocation, clipboard, battery, notifications, fullscreen, wake-lock, web-share, or custom.',
      'Prevents accidental overwrites if the target service file already exists.',
    ],
    methods: [
      {
        name: 'name',
        signature: '<name>',
        description: 'Required service name (e.g. user-location).',
        returns: 'Rule',
      },
      {
        name: 'api',
        signature:
          '--api=<custom|geolocation|clipboard|battery|notifications|fullscreen|wake-lock|web-share>',
        description:
          'Browser Web API preset to wrap from @angular-helpers/browser-web-apis (default: custom).',
        returns: 'Rule',
      },
      {
        name: 'path',
        signature: '--path=<directory>',
        description: 'Custom output directory (defaults to <sourceRoot>/app/services).',
        returns: 'Rule',
      },
      {
        name: 'project',
        signature: '--project=<project-name>',
        description: 'Optional Angular project name from angular.json.',
        returns: 'Rule',
      },
      {
        name: 'flat',
        signature: '--flat',
        description: 'Create files directly in the target path without a subdirectory.',
        returns: 'Rule',
      },
      {
        name: 'skipTests',
        signature: '--skip-tests',
        description: 'Skip generating the .spec.ts unit test file.',
        returns: 'Rule',
      },
    ],
    example: `# Generate a custom SSR-safe Browser API service
ng generate @angular-helpers/schematics:api-service device-info

# Generate a Geolocation wrapper using injectGeolocation()
ng generate @angular-helpers/schematics:api-service user-location --api=geolocation`,
  },
  {
    id: 'signal-store',
    name: 'signal-store',
    symbolKind: 'schematic',
    description:
      'Generates a zoneless Angular 20–22 signal-based store backed by @angular-helpers/core/state (signalState() and patchState()) with typed entity and state interfaces, read-only signals, computed() selectors, immutable state updaters, and matching unit tests.',
    scope: 'provided',
    importPath: '@angular-helpers/schematics',
    requiresSecureContext: false,
    browserSupport: 'Angular CLI 20+ (Angular 20–22, Node.js >= 24.15.0)',
    notes: [
      'Alias: store (ng g @angular-helpers/schematics:store <name>).',
      'Uses signalState() and patchState() from @angular-helpers/core/state with derived computed() selectors (count, isEmpty, hasError, selectedItem).',
      'Automatically adds @angular-helpers/core to package.json if not already declared and keeps state transitions immutable with zero NgZone dependency.',
    ],
    methods: [
      {
        name: 'name',
        signature: '<name>',
        description: 'Required store name (e.g. todos, shopping-cart).',
        returns: 'Rule',
      },
      {
        name: 'entity',
        signature: '--entity=<TypeName>',
        description:
          'Optional TypeScript interface name for store items (defaults to <ClassifiedName>Item).',
        returns: 'Rule',
      },
      {
        name: 'path',
        signature: '--path=<directory>',
        description: 'Custom output directory (defaults to <sourceRoot>/app/stores).',
        returns: 'Rule',
      },
      {
        name: 'project',
        signature: '--project=<project-name>',
        description: 'Optional Angular project name from angular.json.',
        returns: 'Rule',
      },
      {
        name: 'flat',
        signature: '--flat',
        description: 'Create files directly in the target path without a subdirectory.',
        returns: 'Rule',
      },
      {
        name: 'skipTests',
        signature: '--skip-tests',
        description: 'Skip generating the .spec.ts unit test file.',
        returns: 'Rule',
      },
    ],
    example: `# Generate a zoneless signal store with default entity interface
ng generate @angular-helpers/schematics:signal-store todos

# Generate a signal store with a custom entity type
ng generate @angular-helpers/schematics:signal-store shopping-cart --entity=CartLine`,
  },
];
