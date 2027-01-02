import angularEslint from '@angular-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import nxEslintPlugin from '@nx/eslint-plugin';
import { configs, processInlineTemplates } from 'angular-eslint';

const RESTRICTED_RXJS_OPERATORS_IMPORT = {
  name: 'rxjs/operators',
  message: "Import pipeable operators directly from 'rxjs' instead of 'rxjs/operators'.",
};

const MODULE_BOUNDARY_OPTIONS = {
  enforceBuildableLibDependency: true,
  allow: [],
  depConstraints: [
    {
      sourceTag: 'type:app',
      onlyDependOnLibsWithTags: ['type:lib'],
    },
    {
      sourceTag: 'type:e2e',
      onlyDependOnLibsWithTags: ['type:lib'],
    },
    {
      sourceTag: 'type:lib',
      onlyDependOnLibsWithTags: ['type:lib'],
    },
    {
      sourceTag: 'scope:ai',
      onlyDependOnLibsWithTags: ['scope:ai'],
    },
    {
      sourceTag: 'scope:core',
      onlyDependOnLibsWithTags: ['scope:core'],
    },
    {
      sourceTag: 'scope:testing',
      onlyDependOnLibsWithTags: ['scope:testing', 'scope:core'],
    },
    {
      sourceTag: 'scope:schematics',
      onlyDependOnLibsWithTags: ['scope:schematics'],
    },
    {
      sourceTag: 'scope:yjs',
      onlyDependOnLibsWithTags: ['scope:yjs'],
    },
    {
      sourceTag: 'scope:openlayers',
      onlyDependOnLibsWithTags: ['scope:openlayers', 'scope:testing'],
    },
    {
      sourceTag: 'scope:browser-web-apis',
      onlyDependOnLibsWithTags: ['scope:browser-web-apis', 'scope:core', 'scope:testing'],
    },
    {
      sourceTag: 'scope:security',
      onlyDependOnLibsWithTags: ['scope:security', 'scope:core'],
    },
    {
      sourceTag: 'scope:storage',
      onlyDependOnLibsWithTags: ['scope:storage', 'scope:core'],
    },
    {
      sourceTag: 'scope:worker-http',
      onlyDependOnLibsWithTags: ['scope:worker-http', 'scope:core'],
    },
  ],
};

export default [
  {
    ignores: ['**/coverage/**', '**/dist/**', '**/node_modules/**'],
  },
  {
    plugins: {
      '@nx': nxEslintPlugin,
    },
  },
  {
    files: ['**/*.ts', '**/*.mts', '**/*.tsx', '**/*.js', '**/*.jsx', '**/*.mjs', '**/*.cjs'],
    languageOptions: {
      parser: tsparser,
    },
    rules: {
      '@nx/enforce-module-boundaries': ['error', MODULE_BOUNDARY_OPTIONS],
      'no-restricted-imports': [
        'error',
        {
          paths: [RESTRICTED_RXJS_OPERATORS_IMPORT],
        },
      ],
    },
  },
  {
    files: [
      '**/vitest.setup.ts',
      '**/vitest.config.ts',
      '**/vitest.*.config.mts',
      '**/test-setup.ts',
    ],
    rules: {
      '@nx/enforce-module-boundaries': 'off',
    },
  },
  {
    files: ['libs/*/schematics/**/*.ts'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          ...MODULE_BOUNDARY_OPTIONS,
          allow: [
            '../../../../scripts/schematics/ng-add-utils',
            '../../../../scripts/schematics/migration-utils',
            '../../../../../scripts/schematics/migration-utils',
          ],
        },
      ],
    },
  },
  {
    files: ['libs/schematics/scripts/rename-to-cjs.mjs'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          ...MODULE_BOUNDARY_OPTIONS,
          allow: ['../../../scripts/lib/schematics-require-validator.mjs'],
        },
      ],
    },
  },
  {
    files: ['**/*.ts'],
    processor: processInlineTemplates,
    languageOptions: {
      parser: tsparser,
    },
    plugins: {
      '@angular-eslint': angularEslint,
    },
  },
  {
    files: ['libs/openlayers/**/*.ts'],
    languageOptions: {
      parser: tsparser,
    },
    plugins: {
      '@angular-eslint': angularEslint,
    },
    rules: {
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'ol', style: 'kebab-case' },
      ],
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'ol', style: 'camelCase' },
      ],
    },
  },
  {
    files: ['apps/web/**/*.ts'],
    languageOptions: {
      parser: tsparser,
    },
    plugins: {
      '@angular-eslint': angularEslint,
    },
    rules: {
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'app', style: 'kebab-case' },
      ],
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'app', style: 'camelCase' },
      ],
    },
  },
  {
    files: ['apps/web/src/app/**/*.ts', 'libs/**/*.ts'],
    ignores: ['**/*.spec.ts', '**/*.test.ts', '**/*.bench.ts'],
    languageOptions: {
      parser: tsparser,
    },
    plugins: {
      '@angular-eslint': angularEslint,
    },
    rules: {
      '@angular-eslint/prefer-on-push-component-change-detection': 'error',
    },
  },
  {
    files: ['libs/**/*.ts'],
    ignores: ['**/*.spec.ts', '**/*.test.ts', '**/*.bench.ts'],
    languageOptions: {
      parser: tsparser,
    },
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'Decorator[expression.callee.name="Component"] > CallExpression > ObjectExpression:not(:has(> Property[key.name="changeDetection"]))',
          message:
            'Publishable library components must explicitly declare `changeDetection: ChangeDetectionStrategy.OnPush` so Angular 20 and 21 consumers do not fall back to eager change detection.',
        },
        {
          selector:
            'Decorator[expression.callee.name="Component"] > CallExpression > ObjectExpression > Property[key.name="changeDetection"]:not([value.type="MemberExpression"][value.computed=false][value.object.name="ChangeDetectionStrategy"][value.property.name="OnPush"])',
          message:
            'Publishable library components must set `changeDetection: ChangeDetectionStrategy.OnPush`.',
        },
      ],
    },
  },
  {
    files: ['**/*.spec.ts', '**/*.test.ts'],
    languageOptions: {
      parser: tsparser,
    },
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'CallExpression[callee.type="MemberExpression"][callee.computed=false][callee.object.name="TestBed"][callee.property.name="flushEffects"]',
          message: 'Use `TestBed.tick()` instead of the deprecated `TestBed.flushEffects()`.',
        },
      ],
    },
  },
  {
    files: [
      'libs/*/src/worker/**/*.ts',
      'libs/*/src/workers/**/*.ts',
      'libs/*/worker/src/**/*.ts',
      'libs/*/*/src/worker/**/*.ts',
      'libs/*/*/src/workers/**/*.ts',
      'apps/web/src/workers/**/*.ts',
      '**/*.worker.ts',
    ],
    languageOptions: {
      parser: tsparser,
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@angular/core',
              message:
                'Web Workers must not import @angular/core to avoid dragging Angular compiler or lifecycle code into isolated background threads. Use pure TypeScript abstractions or interfaces.',
              allowTypeImports: true,
            },
            {
              name: '@angular/common',
              message: 'Web Workers must not import @angular/common.',
              allowTypeImports: true,
            },
            {
              name: '@angular/platform-browser',
              message: 'Web Workers must not import @angular/platform-browser.',
            },
            {
              name: '@angular/router',
              message: 'Web Workers must not import @angular/router.',
            },
            {
              name: '@angular/ssr',
              message: 'Web Workers must not import @angular/ssr.',
            },
            RESTRICTED_RXJS_OPERATORS_IMPORT,
          ],
          patterns: [
            {
              group: [
                '**/components/**',
                '**/directives/**',
                '**/services/*.service',
                '**/services/local-transport',
                '**/services/entity-store',
              ],
              message:
                'Web Workers must not import UI components, directives, or Angular services since they carry heavy main-thread dependencies.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['libs/ai/adk/src/**/*.ts', 'libs/ai/providers/src/**/*.ts'],
    ignores: ['**/*.spec.ts', '**/*.test.ts', '**/*.test-utils.ts'],
    languageOptions: {
      parser: tsparser,
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@angular-helpers/ai',
              message:
                'Node-compatible AI entry points must not import runtime values from @angular-helpers/ai (which pulls in @angular/common). Move shared pure TypeScript helpers to @angular-helpers/ai/utils or use `import type`.',
              allowTypeImports: true,
            },
            {
              name: '@angular/core',
              message:
                'Node-compatible AI entry points must not import runtime values from @angular/core. Use pure TypeScript abstractions or `import type`.',
              allowTypeImports: true,
            },
            {
              name: '@angular/common',
              message:
                'Node-compatible AI entry points must not import runtime values from @angular/common.',
              allowTypeImports: true,
            },
            {
              name: '@angular/platform-browser',
              message: 'Node-compatible AI entry points must not import @angular/platform-browser.',
            },
            {
              name: '@angular/router',
              message: 'Node-compatible AI entry points must not import @angular/router.',
            },
            {
              name: '@angular/ssr',
              message: 'Node-compatible AI entry points must not import @angular/ssr.',
            },
            RESTRICTED_RXJS_OPERATORS_IMPORT,
          ],
        },
      ],
    },
  },
  {
    files: ['libs/ai/utils/src/**/*.ts'],
    ignores: ['**/*.spec.ts', '**/*.test.ts', '**/*.test-utils.ts'],
    languageOptions: {
      parser: tsparser,
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@angular-helpers/ai',
              message:
                '@angular-helpers/ai/utils is a leaf pure TypeScript entry point and must not import from @angular-helpers/ai (even type imports) to preserve an acyclic ng-packagr entry-point graph.',
            },
            {
              name: '@angular/core',
              message:
                '@angular-helpers/ai/utils must not import runtime values from @angular/core.',
              allowTypeImports: true,
            },
            {
              name: '@angular/common',
              message:
                '@angular-helpers/ai/utils must not import runtime values from @angular/common.',
              allowTypeImports: true,
            },
            {
              name: '@angular/platform-browser',
              message: '@angular-helpers/ai/utils must not import @angular/platform-browser.',
            },
            {
              name: '@angular/router',
              message: '@angular-helpers/ai/utils must not import @angular/router.',
            },
            {
              name: '@angular/ssr',
              message: '@angular-helpers/ai/utils must not import @angular/ssr.',
            },
            RESTRICTED_RXJS_OPERATORS_IMPORT,
          ],
        },
      ],
    },
  },
  ...configs.templateRecommended.map((cfg) => ({
    ...cfg,
    files: ['**/*.html'],
  })),
  ...configs.templateAccessibility.map((cfg) => ({
    ...cfg,
    files: ['**/*.html'],
  })),
];
