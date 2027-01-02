// @vitest-environment node
import { Tree } from '@angular-devkit/schematics';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { API_PRESETS } from '../src/api-service/index.js';
import type { BrowserApiPreset } from '../src/api-service/schema.js';

interface GeneratedFilePreview {
  readonly path: string;
  readonly language: string;
  readonly content: string;
}

interface PreviewRendererModule {
  renderNgAddPreview: (options?: {
    skipBrowserWebApis?: boolean;
  }) => readonly GeneratedFilePreview[];
  renderApiServicePreview: (options: {
    name: string;
    api?: BrowserApiPreset;
    path?: string;
    flat?: boolean;
    skipTests?: boolean;
  }) => readonly GeneratedFilePreview[];
  renderSignalStorePreview: (options: {
    name: string;
    entity?: string;
    path?: string;
    flat?: boolean;
    skipTests?: boolean;
  }) => readonly GeneratedFilePreview[];
}

interface PreviewBundleModule {
  SCHEMATICS_PREVIEW_BUNDLE: {
    readonly managedVersions: Readonly<Record<string, string>>;
    readonly apiPresetOrder: readonly BrowserApiPreset[];
    readonly apiPresets: Readonly<
      Record<
        BrowserApiPreset,
        {
          readonly injectFn: string | null;
          readonly importPath: string | null;
          readonly refPropName: string;
          readonly description: string;
        }
      >
    >;
  };
}

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const collectionPath = path.join(repoRoot, 'dist/schematics/collection.json');

function createWorkspaceTree(): Tree {
  const tree = Tree.empty();
  tree.create(
    'package.json',
    JSON.stringify(
      {
        name: 'parity-test-app',
        dependencies: {
          '@angular/core': '^22.0.0',
          '@angular/common': '^22.0.0',
        },
      },
      null,
      2,
    ) + '\n',
  );
  tree.create(
    'angular.json',
    JSON.stringify(
      {
        version: 1,
        projects: {
          app: {
            root: '',
            sourceRoot: 'src',
            projectType: 'application',
            architect: {
              build: {
                builder: '@angular/build:application',
                options: {
                  browser: 'src/main.ts',
                },
              },
            },
          },
        },
      },
      null,
      2,
    ) + '\n',
  );
  tree.create(
    'src/main.ts',
    `import { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\n\nbootstrapApplication(App, appConfig);\n`,
  );
  tree.create(
    'src/app/app.config.ts',
    `import { ApplicationConfig } from '@angular/core';\n\nexport const appConfig: ApplicationConfig = {\n  providers: [],\n};\n`,
  );
  return tree;
}

describe('schematics playground preview parity with SchematicTestRunner', () => {
  let renderer: PreviewRendererModule;
  let bundleModule: PreviewBundleModule;

  beforeAll(async () => {
    const rendererUrl = pathToFileURL(
      path.join(repoRoot, 'apps/web/src/app/demo/schematics/schematics-preview-renderer.ts'),
    ).href;
    const bundleUrl = pathToFileURL(
      path.join(repoRoot, 'apps/web/src/app/demo/schematics/schematics-preview.generated.ts'),
    ).href;

    renderer = (await import(rendererUrl)) as PreviewRendererModule;
    bundleModule = (await import(bundleUrl)) as PreviewBundleModule;
  });

  it('keeps generated API_PRESETS metadata in exact sync with libs/schematics/src/api-service/index.ts', () => {
    expect(bundleModule.SCHEMATICS_PREVIEW_BUNDLE.apiPresets).toEqual(API_PRESETS);
  });

  describe('api-service parity across all 8 presets and flag combinations', () => {
    const allPresets = Object.keys(API_PRESETS) as BrowserApiPreset[];
    const optionCombinations: ReadonlyArray<{
      label: string;
      name: string;
      path?: string;
      flat: boolean;
      skipTests: boolean;
    }> = [
      { label: 'default options', name: 'location-tracker', flat: false, skipTests: false },
      {
        label: 'camelCase name + flat + custom path',
        name: 'myDeviceSensor',
        path: 'src/app/browser-apis',
        flat: true,
        skipTests: false,
      },
      {
        label: 'skipTests enabled',
        name: 'quick-helper',
        path: 'src/app/services',
        flat: false,
        skipTests: true,
      },
    ];

    for (const preset of allPresets) {
      for (const combo of optionCombinations) {
        it(`matches SchematicTestRunner byte for byte for preset="${preset}" (${combo.label})`, async () => {
          const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
          const tree = createWorkspaceTree();
          const initialPkg = tree.readText('package.json');

          const result = await runner.runSchematic(
            'api-service',
            {
              name: combo.name,
              api: preset,
              path: combo.path,
              flat: combo.flat,
              skipTests: combo.skipTests,
            },
            tree,
          );

          const previewFiles = renderer.renderApiServicePreview({
            name: combo.name,
            api: preset,
            path: combo.path,
            flat: combo.flat,
            skipTests: combo.skipTests,
          });

          const codePreviews = previewFiles.filter((f) => f.language === 'typescript');
          const pkgPreview = previewFiles.find((f) => f.path === 'package.json (dependency)');

          const expectedCount = combo.skipTests ? 1 : 2;
          expect(codePreviews).toHaveLength(expectedCount);

          for (const file of codePreviews) {
            expect(result.exists(file.path)).toBe(true);
            expect(file.content).toBe(result.readContent(file.path));
          }

          const specPath = codePreviews[0].path.replace(/\.service\.ts$/, '.service.spec.ts');
          expect(result.exists(specPath)).toBe(!combo.skipTests);

          if (API_PRESETS[preset].injectFn) {
            expect(pkgPreview).toBeDefined();
            const parsedPreview = JSON.parse(pkgPreview!.content) as {
              dependencies: Record<string, string>;
            };
            const parsedRealPkg = JSON.parse(result.readContent('package.json')) as {
              dependencies: Record<string, string>;
            };
            expect(parsedPreview.dependencies['@angular-helpers/browser-web-apis']).toBe(
              parsedRealPkg.dependencies['@angular-helpers/browser-web-apis'],
            );
          } else {
            expect(pkgPreview).toBeUndefined();
            expect(result.readContent('package.json')).toBe(initialPkg);
          }
        });
      }
    }
  });

  describe('signal-store parity across option combinations', () => {
    const combinations: ReadonlyArray<{
      label: string;
      name: string;
      entity?: string;
      path?: string;
      flat: boolean;
      skipTests: boolean;
    }> = [
      { label: 'default entity', name: 'tasks', flat: false, skipTests: false },
      {
        label: 'explicit entity + flat + custom path',
        name: 'cartItems',
        entity: 'CartProduct',
        path: 'src/app/state',
        flat: true,
        skipTests: false,
      },
      {
        label: 'dasherized entity + skipTests',
        name: 'user-preferences',
        entity: 'preference-entry',
        path: 'src/app/stores',
        flat: false,
        skipTests: true,
      },
    ];

    for (const combo of combinations) {
      it(`matches SchematicTestRunner byte for byte (${combo.label})`, async () => {
        const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
        const tree = createWorkspaceTree();

        const result = await runner.runSchematic(
          'signal-store',
          {
            name: combo.name,
            entity: combo.entity,
            path: combo.path,
            flat: combo.flat,
            skipTests: combo.skipTests,
          },
          tree,
        );

        const previewFiles = renderer.renderSignalStorePreview({
          name: combo.name,
          entity: combo.entity,
          path: combo.path,
          flat: combo.flat,
          skipTests: combo.skipTests,
        });

        const codePreviews = previewFiles.filter((f) => f.language === 'typescript');
        const pkgPreview = previewFiles.find((f) => f.path === 'package.json (dependency)');

        expect(codePreviews).toHaveLength(combo.skipTests ? 1 : 2);
        for (const file of codePreviews) {
          expect(result.exists(file.path)).toBe(true);
          expect(file.content).toBe(result.readContent(file.path));
        }

        const specPath = codePreviews[0].path.replace(/\.store\.ts$/, '.store.spec.ts');
        expect(result.exists(specPath)).toBe(!combo.skipTests);

        expect(pkgPreview).toBeDefined();
        const parsedPreview = JSON.parse(pkgPreview!.content) as {
          dependencies: Record<string, string>;
        };
        const parsedRealPkg = JSON.parse(result.readContent('package.json')) as {
          dependencies: Record<string, string>;
        };
        expect(parsedPreview.dependencies['@angular-helpers/core']).toBe(
          parsedRealPkg.dependencies['@angular-helpers/core'],
        );
      });
    }
  });

  describe('ng-add parity across skipBrowserWebApis flag', () => {
    it('matches SchematicTestRunner when skipBrowserWebApis is false', async () => {
      const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
      const tree = createWorkspaceTree();

      const result = await runner.runSchematic(
        'ng-add',
        { skipInstall: true, skipBrowserWebApis: false },
        tree,
      );

      const previewFiles = renderer.renderNgAddPreview({ skipBrowserWebApis: false });
      expect(previewFiles.map((f) => f.path)).toEqual([
        'src/app/app.config.ts',
        'package.json (dependency)',
      ]);

      const realAppConfig = result.readContent('src/app/app.config.ts');
      expect(realAppConfig).toContain(
        "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
      );
      expect(realAppConfig).toContain('provideBrowserWebApis()');
      expect(previewFiles[0].content).toContain(
        "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
      );
      expect(previewFiles[0].content).toContain('provideBrowserWebApis()');

      const parsedPreview = JSON.parse(previewFiles[1].content) as {
        dependencies: Record<string, string>;
      };
      const parsedRealPkg = JSON.parse(result.readContent('package.json')) as {
        dependencies: Record<string, string>;
      };
      expect(parsedPreview.dependencies['@angular-helpers/browser-web-apis']).toBe(
        parsedRealPkg.dependencies['@angular-helpers/browser-web-apis'],
      );
    });

    it('matches SchematicTestRunner empty-change behavior when skipBrowserWebApis is true', async () => {
      const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
      const tree = createWorkspaceTree();
      const initialPkg = tree.readText('package.json');
      const initialAppConfig = tree.readText('src/app/app.config.ts');

      const result = await runner.runSchematic(
        'ng-add',
        { skipInstall: true, skipBrowserWebApis: true },
        tree,
      );

      expect(result.readContent('package.json')).toBe(initialPkg);
      expect(result.readContent('src/app/app.config.ts')).toBe(initialAppConfig);

      const previewFiles = renderer.renderNgAddPreview({ skipBrowserWebApis: true });
      expect(previewFiles).toEqual([]);
    });
  });
});
