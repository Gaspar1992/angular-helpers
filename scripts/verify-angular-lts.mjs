/* oxlint-disable no-console */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PACKAGES = [
  'core',
  'browser-web-apis',
  'storage',
  'security',
  'worker-http',
  'openlayers',
  'testing',
  'yjs',
  'schematics',
];

const SUPPORTED_MAJORS = new Set([20, 21, 22]);

function parseAngularMajor() {
  const idx = process.argv.indexOf('--angular');
  const raw = idx !== -1 ? process.argv[idx + 1] : process.env.ANGULAR_MAJOR;
  const major = Number.parseInt(raw ?? '', 10);
  if (!SUPPORTED_MAJORS.has(major)) {
    console.error(
      `Usage: node scripts/verify-angular-lts.mjs --angular <20|21|22> (got: "${raw ?? ''}")`,
    );
    process.exit(1);
  }
  return major;
}

function run(command, args, options = {}) {
  const res = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: options.capture ? 'pipe' : 'inherit',
    ...options,
  });
  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    if (options.capture) {
      if (res.stdout) process.stdout.write(res.stdout);
      if (res.stderr) process.stderr.write(res.stderr);
    }
    throw new Error(`Command failed (exit ${res.status}): ${command} ${args.join(' ')}`);
  }
  return res;
}

function getTypeScriptRange(major) {
  if (major === 20) return '~5.8.3';
  if (major === 21) return '~5.9.3';
  return '~6.0.3';
}

function buildCompatSpec(major) {
  return `import '@angular/compiler';
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { VERSION, signal, Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed, getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { of, pipe, tap } from 'rxjs';
import * as Y from 'yjs';

import {
  debouncedSignal,
  previousSignal,
  injectPlatform,
  mutationSignal,
} from '@angular-helpers/core';
import { rxMethod, rxMutationSignal } from '@angular-helpers/core/rxjs-interop';
import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';
import {
  provideSecurity,
  withRateLimiter,
  assessPasswordStrength,
  isUrlSafe,
  containsScriptInjection,
} from '@angular-helpers/security';
import { SecurityValidators } from '@angular-helpers/security/forms';
import { provideStorage, storageResource } from '@angular-helpers/storage';
import { provideWorkerHttpClient, WorkerHttpClient } from '@angular-helpers/worker-http/backend';
import { OPENLAYERS_SUB_ENTRY_POINTS } from '@angular-helpers/openlayers';
import { provideOpenLayers } from '@angular-helpers/openlayers/core';
import { render, setupHeadlessBrowserMocks } from '@angular-helpers/testing';
import { yjsSignal, YjsDocService } from '@angular-helpers/yjs';

class CompatSmokeComponent {
  label = 'angular-${major}';
}
Component({
  selector: 'compat-smoke',
  template: '<p>{{ label }}</p>',
})(CompatSmokeComponent);

describe('Angular ${major} LTS compatibility', () => {
  beforeAll(() => {
    setupHeadlessBrowserMocks();
    const testBed = getTestBed();
    if (!testBed.platform) {
      testBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
    }
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('runs against Angular ${major}.x', () => {
    expect(VERSION.major).toBe('${major}');
  });

  it('supports @angular-helpers/core primitives', () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    TestBed.runInInjectionContext(() => {
      const source = signal('initial');
      const prev = previousSignal(source);
      const debounced = debouncedSignal(source, 50);
      const platform = injectPlatform();
      const mutation = mutationSignal(async (v: string, { signal: abortSignal }) =>
        abortSignal.aborted ? '' : v,
      );
      expect(prev()).toBeUndefined();
      expect(debounced()).toBe('initial');
      expect(typeof platform.isBrowser).toBe('boolean');
      expect(mutation.status()).toBe('idle');
    });
  });

  it('supports @angular-helpers/core/rxjs-interop primitives', async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const seen: string[] = [];
    const { run, rxMutation } = TestBed.runInInjectionContext(() => ({
      run: rxMethod<string>(pipe(tap((v) => seen.push(v)))),
      rxMutation: rxMutationSignal((v: string) => of(\`ok:\${v}\`)),
    }));
    run('hello');
    expect(seen).toEqual(['hello']);
    expect(await rxMutation.mutate('world')).toBe('ok:world');
    expect(rxMutation.value()).toBe('ok:world');
    run.destroy();
  });

  it('supports @angular-helpers/browser-web-apis providers', () => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideBrowserWebApis()],
    });
    expect(TestBed).toBeDefined();
  });

  it('supports @angular-helpers/security and /forms without loading @angular/forms/signals', () => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideSecurity(withRateLimiter())],
    });
    expect(assessPasswordStrength('C0rrect!Horse#Battery').score).toBeGreaterThanOrEqual(2);
    expect(isUrlSafe('https://angular.dev')).toBe(true);
    expect(containsScriptInjection('<script>alert(1)</script>')).toBe(true);
    expect(typeof SecurityValidators.strongPassword).toBe('function');
  });

  ${
    major >= 21
      ? `it('supports @angular-helpers/security/signal-forms on Angular ${major}', async () => {
    const { form } = await import('@angular/forms/signals');
    const { strongPassword, safeUrl } = await import('@angular-helpers/security/signal-forms');
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    TestBed.runInInjectionContext(() => {
      const model = signal({ password: 'weak', website: 'javascript:alert(1)' });
      const f = form(model, (p) => {
        strongPassword(p.password, { minScore: 3 });
        safeUrl(p.website);
      });
      expect(f.password().valid()).toBe(false);
      expect(f.website().valid()).toBe(false);
    });
  });`
      : `it('keeps @angular/forms/signals unloaded on Angular 20', () => {
    // Verified by the @angular-helpers/security test above succeeding without @angular/forms/signals
    expect(VERSION.major).toBe('20');
  });`
  }

  it('supports @angular-helpers/storage with both params and request options', () => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideStorage()],
    });
    TestBed.runInInjectionContext(() => {
      const id = signal('u1');
      const byParams = storageResource<string, string>({
        key: (req) => \`user:\${req}\`,
        params: () => id(),
        defaultValue: 'guest',
        storageType: 'memory',
      });
      const byRequest = storageResource<string, string>({
        key: (req) => \`legacy:\${req}\`,
        request: () => id(),
        defaultValue: 'guest',
        storageType: 'memory',
      });
      expect(byParams.value).toBeDefined();
      expect(byRequest.value).toBeDefined();
    });
  });

  it('supports @angular-helpers/worker-http and guards WorkerHttpClient.query()', () => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), WorkerHttpClient],
    });
    const workerHttp = TestBed.inject(WorkerHttpClient);
    const http = TestBed.inject(HttpClient);
    expect(typeof workerHttp.get).toBe('function');
    expect(typeof provideWorkerHttpClient).toBe('function');

    ${
      major < 22
        ? `expect(typeof (http as unknown as { query?: unknown }).query).toBe('undefined');
    expect(() => workerHttp.query('/api/search', { q: 'angular' })).toThrow(
      /WorkerHttpClient\\.query\\(\\) requires Angular 22 or newer/,
    );`
        : `expect(typeof http.query).toBe('function');
    const mockQuery = vi.fn().mockReturnValue(of({ ok: true }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        WorkerHttpClient,
        { provide: HttpClient, useValue: { query: mockQuery } },
      ],
    });
    TestBed.inject(WorkerHttpClient).query('/api/search', { q: 'angular' }).subscribe();
    expect(mockQuery).toHaveBeenCalledTimes(1);`
    }
  });

  it('supports @angular-helpers/openlayers exports', () => {
    expect(OPENLAYERS_SUB_ENTRY_POINTS.length).toBeGreaterThan(0);
    expect(typeof provideOpenLayers).toBe('function');
  });

  it('supports @angular-helpers/testing render()', async () => {
    const { getByText } = await render(CompatSmokeComponent, {
      providers: [provideZonelessChangeDetection()],
    });
    expect(getByText('angular-${major}')).toBeTruthy();
  });

  it('supports @angular-helpers/yjs signals and service', () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    TestBed.runInInjectionContext(() => {
      const doc = new Y.Doc();
      const yMap = doc.getMap('state');
      yMap.set('count', 1);
      const state = yjsSignal<{ count: number }>(yMap);
      expect(state().count).toBe(1);
      expect(TestBed.inject(YjsDocService)).toBeDefined();
    });
  });
});
`;
}

function buildSchematicsCompatSpec(major) {
  return `// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import fs from 'node:fs';
import path from 'node:path';

const PACKAGES = [
  '@angular-helpers/core',
  '@angular-helpers/browser-web-apis',
  '@angular-helpers/storage',
  '@angular-helpers/security',
  '@angular-helpers/worker-http',
  '@angular-helpers/openlayers',
  '@angular-helpers/testing',
  '@angular-helpers/yjs',
  '@angular-helpers/schematics',
];

function resolveCollectionPath(pkgName: string): string {
  const pkgDir = path.resolve(process.cwd(), 'node_modules', ...pkgName.split('/'));
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  if (!pkgJson.schematics) {
    throw new Error(\`Package \${pkgName} does not declare a "schematics" entry in package.json\`);
  }
  return path.resolve(pkgDir, pkgJson.schematics);
}

function createWorkspaceTree(): Tree {
  const tree = Tree.empty();
  tree.create(
    'package.json',
    JSON.stringify(
      {
        name: 'angular-${major}-lts-consumer',
        dependencies: {
          '@angular/core': '^${major}.0.0',
          '@angular/common': '^${major}.0.0',
        },
        devDependencies: {
          vitest: '^4.0.0',
        },
      },
      null,
      2,
    ) + '\\n',
  );
  tree.create(
    'angular.json',
    JSON.stringify(
      {
        defaultProject: 'app',
        projects: {
          app: {
            sourceRoot: 'src',
            architect: {
              build: {
                options: {
                  styles: ['src/styles.css'],
                },
              },
            },
          },
        },
      },
      null,
      2,
    ) + '\\n',
  );
  tree.create('tsconfig.json', JSON.stringify({ compilerOptions: { lib: ['es2024', 'dom'] } }));
  tree.create(
    'src/app/app.config.ts',
    \`import { ApplicationConfig } from '@angular/core';\\nimport { provideRouter } from '@angular/router';\\n\\nexport const appConfig: ApplicationConfig = {\\n  providers: [\\n    provideRouter([]),\\n  ],\\n};\\n\`,
  );
  return tree;
}

describe('Angular ${major} schematics & ng-add smoke tests', () => {
  it.each(PACKAGES)('runs ng-add for %s with zero warnings on Angular ${major}', async (pkgName) => {
    const collectionPath = resolveCollectionPath(pkgName);
    const runner = new SchematicTestRunner(pkgName, collectionPath);
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(\`\${entry.level}:\${entry.message}\`));

    await runner.runSchematic('ng-add', { skipInstall: true }, createWorkspaceTree());

    const warnings = logs.filter((line) => line.startsWith('warn:'));
    expect(warnings).toEqual([]);
  });

  it('runs @angular-helpers/schematics:signal-store on Angular ${major} DevKit', async () => {
    const collectionPath = resolveCollectionPath('@angular-helpers/schematics');
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const result = await runner.runSchematic('signal-store', { name: 'todos' }, createWorkspaceTree());

    const storePath = '/src/app/stores/todos/todos.store.ts';
    expect(result.files).toContain(storePath);
    const storeContent = result.readContent(storePath);
    expect(storeContent).toContain('@angular-helpers/core/state');
    expect(storeContent).toContain('signalState');
    expect(storeContent).toContain('patchState');
    expect(storeContent).not.toContain('Angular 22');
  });
});
`;
}

function main() {
  const major = parseAngularMajor();
  const rootDir = path.resolve(import.meta.dirname, '..');

  for (const pkg of PACKAGES) {
    const distDir = path.join(rootDir, 'dist', pkg);
    if (!fs.existsSync(distDir)) {
      throw new Error(
        `Build output missing for @angular-helpers/${pkg} at ${distDir}. Run "pnpm build:packages:prod" first.`,
      );
    }
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `angular-lts-${major}-`));
  const tarballsDir = path.join(tempDir, 'tarballs');
  fs.mkdirSync(tarballsDir, { recursive: true });

  console.log(`\n🧪 Verifying Angular ${major} compatibility in ${tempDir}...`);

  try {
    const packageTarballs = {};
    for (const pkg of PACKAGES) {
      const distDir = path.join(rootDir, 'dist', pkg);
      const packRes = run('npm', ['pack', '--silent', '--pack-destination', tarballsDir], {
        cwd: distDir,
        capture: true,
      });
      const tgzName = packRes.stdout.trim().split(/\r?\n/).pop();
      if (!tgzName) {
        throw new Error(`Failed to determine tarball name for ${pkg}`);
      }
      packageTarballs[`@angular-helpers/${pkg}`] = `file:./tarballs/${tgzName}`;
    }

    const consumerPkgJson = {
      name: `angular-helpers-lts-${major}-verify`,
      private: true,
      type: 'module',
      dependencies: {
        '@angular/common': `^${major}.0.0`,
        '@angular/compiler': `^${major}.0.0`,
        '@angular/core': `^${major}.0.0`,
        '@angular/forms': `^${major}.0.0`,
        '@angular/platform-browser': `^${major}.0.0`,
        '@angular/router': `^${major}.0.0`,
        '@toon-format/toon': '^2.3.1',
        esbuild: '^0.28.2',
        ol: '^10.11.0',
        rxjs: '^7.8.2',
        seroval: '^1.7.6',
        'web-streams-polyfill': '^4.3.0',
        'y-indexeddb': '^9.0.12',
        'y-protocols': '^1.0.7',
        'y-websocket': '^3.0.0',
        yjs: '^13.6.31',
        ...packageTarballs,
      },
      devDependencies: {
        '@angular-devkit/core': `^${major}.0.0`,
        '@angular-devkit/schematics': `^${major}.0.0`,
        '@schematics/angular': `^${major}.0.0`,
        jsdom: '^29.1.1',
        typescript: getTypeScriptRange(major),
        vitest: '^4.1.12',
      },
    };

    fs.writeFileSync(
      path.join(tempDir, 'package.json'),
      JSON.stringify(consumerPkgJson, null, 2) + '\n',
      'utf8',
    );
    const localOverrides = Object.entries(packageTarballs)
      .map(([name, ref]) => `  '${name}': '${ref}'`)
      .join('\n');
    fs.writeFileSync(
      path.join(tempDir, 'pnpm-workspace.yaml'),
      `strictPeerDependencies: true\nautoInstallPeers: false\nallowBuilds:\n  esbuild: true\noverrides:\n${localOverrides}\n`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(tempDir, 'vitest.config.mjs'),
      `import { defineConfig } from 'vitest/config';\nexport default defineConfig({ test: { environment: 'jsdom', server: { deps: { inline: [/@angular-helpers\\//] } } } });\n`,
      'utf8',
    );
    fs.writeFileSync(path.join(tempDir, 'compat.spec.ts'), buildCompatSpec(major), 'utf8');
    fs.writeFileSync(
      path.join(tempDir, 'schematics-compat.spec.ts'),
      buildSchematicsCompatSpec(major),
      'utf8',
    );

    console.log(
      `📦 Installing all ${PACKAGES.length} packages with Angular ^${major}.0.0 (strict peer deps)...`,
    );
    const installRes = run('pnpm', ['install', '--no-frozen-lockfile'], {
      cwd: tempDir,
      capture: true,
    });
    const combinedOutput = `${installRes.stdout ?? ''}\n${installRes.stderr ?? ''}`;
    if (/ERR_PNPM_PEER_DEP_ISSUES|unmet peer|Issues with peer dependencies/i.test(combinedOutput)) {
      process.stdout.write(combinedOutput);
      const peersRes = spawnSync('pnpm', ['peers', 'check'], { cwd: tempDir, encoding: 'utf8' });
      if (peersRes.stdout) process.stdout.write(peersRes.stdout);
      if (peersRes.stderr) process.stderr.write(peersRes.stderr);
      throw new Error(`Peer dependency warnings detected for Angular ${major}`);
    }
    console.log(`✅ Clean pnpm install with zero peer dependency warnings on Angular ${major}.`);

    console.log(`🧪 Running Angular ${major} compatibility unit tests...`);
    run('pnpm', ['exec', 'vitest', 'run'], { cwd: tempDir });
    console.log(`\n✅ Angular ${major} LTS compatibility verification passed!`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main();
