import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import type { DemoCardConfig } from './demo-card.component';
import { DEMO_REGISTRY } from './demo-registry';
import {
  BASE_ANGULAR_DEPENDENCIES,
  StackBlitzService,
  type StackBlitzDemoOptions,
  type StackBlitzPayload,
} from './stackblitz.service';

interface DemoValidationIssue {
  readonly demoId: string;
  readonly rule: string;
  readonly message: string;
}

interface DemoValidatorModule {
  validateDemoRegistry: (
    demos: readonly DemoCardConfig[],
    options: {
      repoRoot: string;
      baseAngularDependencies: Readonly<Record<string, string>>;
      buildPayload: (options: StackBlitzDemoOptions) => StackBlitzPayload;
    },
  ) => DemoValidationIssue[];
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../../../../../../');

async function loadValidator(): Promise<DemoValidatorModule> {
  const validatorPath = path.resolve(repoRoot, 'scripts/demo-validator.ts');
  return (await import(pathToFileURL(validatorPath).href)) as DemoValidatorModule;
}

describe('DEMO_REGISTRY automated validation', () => {
  let stackBlitz: StackBlitzService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    stackBlitz = TestBed.inject(StackBlitzService);
  });

  it('registers all 60 showcase demos across all nine suites with unique IDs and zero validation issues', async () => {
    expect(DEMO_REGISTRY.length).toBe(60);

    const registeredPackages = new Set(DEMO_REGISTRY.map((d) => d.packageName));
    expect(registeredPackages).toEqual(
      new Set([
        '@angular-helpers/browser-web-apis',
        '@angular-helpers/core',
        '@angular-helpers/openlayers',
        '@angular-helpers/schematics',
        '@angular-helpers/security',
        '@angular-helpers/storage',
        '@angular-helpers/testing',
        '@angular-helpers/worker-http',
        '@angular-helpers/yjs',
      ]),
    );

    const uniqueIds = new Set(DEMO_REGISTRY.map((d) => d.id));
    expect(uniqueIds.size).toBe(DEMO_REGISTRY.length);

    const { validateDemoRegistry } = await loadValidator();
    const issues = validateDemoRegistry(DEMO_REGISTRY, {
      repoRoot,
      baseAngularDependencies: BASE_ANGULAR_DEPENDENCIES,
      buildPayload: (opts) => stackBlitz.buildPayload(opts),
    });

    expect(issues).toEqual([]);
  });

  it('produces valid Angular 22 StackBlitz payloads with providers, peer deps, and worker files', () => {
    const providerDemos = DEMO_REGISTRY.filter((d) => (d.providers?.length ?? 0) > 0);
    expect(providerDemos.length).toBeGreaterThanOrEqual(22);

    for (const demo of DEMO_REGISTRY) {
      const payload = stackBlitz.buildPayload({
        title: demo.title,
        description: demo.description,
        packageName: demo.packageName,
        tsCode: demo.tsCode,
        htmlCode: demo.htmlCode,
        extraDependencies: demo.extraDependencies,
        providers: demo.providers,
        extraFiles: demo.extraFiles,
      });

      expect(payload.dependencies['@angular/core']).toBe('^22.3.3');
      if (demo.providers && demo.providers.length > 0) {
        expect(payload.files['src/main.ts']).toContain('providers:');
      }
      if (demo.extraFiles) {
        for (const filePath of Object.keys(demo.extraFiles)) {
          expect(payload.files[filePath]).toBeDefined();
        }
      }
    }
  });

  it('catches broken sourcePath, invalid package imports, missing pipes, providers, peers, workers, and Angular version drift', async () => {
    const { validateDemoRegistry } = await loadValidator();

    const brokenDemos: DemoCardConfig[] = [
      {
        id: 'broken-source-path',
        title: 'Broken Source',
        packageName: '@angular-helpers/security',
        sourcePath: 'libs/security/src/lib/does-not-exist.ts',
        tsCode: `import { Component } from '@angular/core';
@Component({ selector: 'app-demo', templateUrl: './app.component.html' })
export class AppComponent {}`,
        htmlCode: '<p>ok</p>',
      },
      {
        id: 'broken-import-and-peer',
        title: 'Broken Import',
        packageName: '@angular-helpers/storage',
        sourcePath: 'libs/storage/src/index.ts',
        tsCode: `import { Component } from '@angular/core';
import { WorkerStorageTransport } from '@angular-helpers/storage';
@Component({ selector: 'app-demo', templateUrl: './app.component.html' })
export class AppComponent {}`,
        htmlCode: '<p>ok</p>',
      },
      {
        id: 'broken-pipe-and-provider',
        title: 'Broken Pipe & Provider',
        packageName: '@angular-helpers/security',
        sourcePath: 'libs/security/src/services/secure-storage.service.ts',
        tsCode: `import { Component, inject } from '@angular/core';
import { SecureStorageService } from '@angular-helpers/security';
@Component({ selector: 'app-demo', templateUrl: './app.component.html' })
export class AppComponent {
  private readonly storage = inject(SecureStorageService);
  readonly data = { ok: true };
}`,
        htmlCode: '<pre>{{ data | json }}</pre>',
      },
      {
        id: 'broken-component-and-worker',
        title: 'Broken Component & Worker',
        packageName: '@angular-helpers/worker-http',
        sourcePath: 'libs/worker-http/backend/src/index.ts',
        extraDependencies: {
          seroval: '^1.7.6',
          '@toon-format/toon': '^2.3.1',
          'web-streams-polyfill': '^4.3.0',
        },
        tsCode: `export const appConfig = { url: '/workers/missing.worker.js' };`,
        htmlCode: '<p>ok</p>',
      },
    ];

    const issues = validateDemoRegistry(brokenDemos, {
      repoRoot,
      baseAngularDependencies: { ...BASE_ANGULAR_DEPENDENCIES, '@angular/core': '^20.0.0' },
      buildPayload: (opts) => stackBlitz.buildPayload(opts),
    });

    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ demoId: 'stackblitz-config', rule: 'angular-version' }),
        expect.objectContaining({ demoId: 'broken-source-path', rule: 'source-path' }),
        expect.objectContaining({ demoId: 'broken-import-and-peer', rule: 'package-import' }),
        expect.objectContaining({ demoId: 'broken-import-and-peer', rule: 'peer-dependency' }),
        expect.objectContaining({ demoId: 'broken-pipe-and-provider', rule: 'template-pipe' }),
        expect.objectContaining({ demoId: 'broken-pipe-and-provider', rule: 'di-provider' }),
        expect.objectContaining({ demoId: 'broken-component-and-worker', rule: 'component-class' }),
        expect.objectContaining({ demoId: 'broken-component-and-worker', rule: 'worker-file' }),
      ]),
    );
  });
});
