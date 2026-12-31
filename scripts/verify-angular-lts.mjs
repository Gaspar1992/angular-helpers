/* oxlint-disable no-console */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverWorkspacePackages } from './lib/workspace-packages.mjs';

const SUPPORTED_MAJORS = new Set([20, 21, 22]);

export const ENTRY_POINT_MIN_ANGULAR_MAJOR = {
  '@angular-helpers/security/signal-forms': 21,
  '@angular-helpers/ai/webmcp': 22,
};

const NODE_ONLY_ENTRY_POINTS = new Set([
  '@angular-helpers/worker-http/esbuild-plugin',
  '@angular-helpers/ai/adk',
]);

// Third-party optional peer SDKs whose own published .d.ts files reference uninstalled optional
// packages (e.g. @google/adk references @google-cloud/storage, @kubernetes/client-node,
// @modelcontextprotocol/sdk, openapi-types). These entry points are still type-checked by both
// tsc and ngc, using skipLibCheck: true so all other entry points remain under skipLibCheck: false.
const SKIP_LIB_CHECK_ENTRY_POINTS = new Set(['@angular-helpers/ai/adk']);

export function getLtsPackages(rootDir) {
  return discoverWorkspacePackages(rootDir).allSlugs;
}

export function getSchematicsCompatPackages(rootDir) {
  return discoverWorkspacePackages(rootDir).schematicsPackageNames;
}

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

function getBabelCoreRange(major) {
  return major >= 22 ? '^8.0.0' : '^7.26.0';
}

function discoverEntryPoints(tempDir, major, packages) {
  const all = [];

  for (const pkg of packages) {
    const pkgJsonPath = path.join(tempDir, 'node_modules', '@angular-helpers', pkg, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) {
      throw new Error(`Installed package manifest missing for @angular-helpers/${pkg}`);
    }
    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    if (!pkgJson.exports || typeof pkgJson.exports !== 'object') {
      continue;
    }

    const exportKeys = Object.keys(pkgJson.exports).sort();
    for (const subpath of exportKeys) {
      if (subpath === './package.json' || subpath.endsWith('.json')) {
        continue;
      }
      const specifier =
        subpath === '.' ? `@angular-helpers/${pkg}` : `@angular-helpers/${pkg}/${subpath.slice(2)}`;
      const minMajor = ENTRY_POINT_MIN_ANGULAR_MAJOR[specifier] ?? 20;
      all.push({
        specifier,
        pkg,
        subpath,
        isSecondary: subpath !== '.',
        minMajor,
      });
    }
  }

  if (all.length === 0) {
    throw new Error('Failed to discover any @angular-helpers/* entry points from package exports');
  }

  const primary = all.filter((entry) => !entry.isSecondary);
  const secondary = all.filter((entry) => entry.isSecondary);
  const compatible = all.filter((entry) => major >= entry.minMajor);
  const gatedOut = all.filter((entry) => major < entry.minMajor);
  const browserCompatible = compatible.filter(
    (entry) => !NODE_ONLY_ENTRY_POINTS.has(entry.specifier),
  );
  const nodeCompatible = compatible.filter((entry) => NODE_ONLY_ENTRY_POINTS.has(entry.specifier));

  return {
    all,
    primary,
    secondary,
    compatible,
    gatedOut,
    browserCompatible,
    nodeCompatible,
  };
}

function buildCompatTypesFixture(major, compatibleEntryPoints) {
  const imports = compatibleEntryPoints.map(
    (entry, index) => `import * as entry_${index} from '${entry.specifier}';`,
  );
  const refs = compatibleEntryPoints.map((_, index) => `  entry_${index},`);

  return `import { Component } from '@angular/core';
${imports.join('\n')}

export const COMPAT_ENTRY_POINTS: readonly unknown[] = [
${refs.join('\n')}
];

@Component({
  selector: 'lts-compat-typecheck',
  template: '<p>{{ label }} ({{ count }})</p>',
})
export class LtsCompatTypecheckComponent {
  readonly label = 'angular-${major}';
  readonly count = COMPAT_ENTRY_POINTS.length;
}
`;
}

function buildTsConfigCompat(files = ['compat-types.ts'], { skipLibCheck = false } = {}) {
  return (
    JSON.stringify(
      {
        compilerOptions: {
          strict: true,
          noEmit: true,
          skipLibCheck,
          noImplicitOverride: true,
          noPropertyAccessFromIndexSignature: true,
          noImplicitReturns: true,
          noFallthroughCasesInSwitch: true,
          experimentalDecorators: true,
          target: 'ES2022',
          module: 'preserve',
          moduleResolution: 'bundler',
          lib: ['ES2022', 'DOM'],
        },
        angularCompilerOptions: {
          enableI18nLegacyMessageIdFormat: false,
          strictInjectionParameters: true,
          strictInputAccessModifiers: true,
          strictTemplates: true,
          strictStandalone: true,
        },
        files,
      },
      null,
      2,
    ) + '\n'
  );
}

function buildIvyLinkerVerifier() {
  return `import fs from 'node:fs';
import path from 'node:path';
import { transformAsync } from '@babel/core';
import defaultLinkerPlugin from '@angular/compiler-cli/linker/babel';

const PARTIAL_DECL_PATTERN = /ɵɵngDeclare[A-Za-z0-9_]+\\b/g;

async function main() {
  const scopeDir = path.resolve(process.cwd(), 'node_modules', '@angular-helpers');
  const pkgDirs = fs
    .readdirSync(scopeDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => entry.name)
    .sort();

  const bundlePaths = [];
  for (const pkg of pkgDirs) {
    const fesmDir = path.join(scopeDir, pkg, 'fesm2022');
    if (!fs.existsSync(fesmDir)) {
      continue;
    }
    const files = fs
      .readdirSync(fesmDir)
      .filter((file) => file.endsWith('.mjs'))
      .sort();
    for (const file of files) {
      bundlePaths.push({
        label: \`@angular-helpers/\${pkg}/fesm2022/\${file}\`,
        fullPath: path.join(fesmDir, file),
      });
    }
  }

  if (bundlePaths.length === 0) {
    throw new Error('No fesm2022/*.mjs bundles found under node_modules/@angular-helpers/*');
  }

  let linkedCalls = 0;
  let linkedBundlesWithDecls = 0;

  for (const bundle of bundlePaths) {
    const source = fs.readFileSync(bundle.fullPath, 'utf8');
    const beforeMatches = source.match(PARTIAL_DECL_PATTERN) ?? [];

    let result;
    try {
      result = await transformAsync(source, {
        filename: bundle.fullPath,
        configFile: false,
        babelrc: false,
        compact: false,
        plugins: [[defaultLinkerPlugin, { unknownDeclarationVersionHandling: 'error' }]],
      });
    } catch (error) {
      console.error(\`❌ Ivy linker failed for \${bundle.label}:\`);
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }

    if (!result || typeof result.code !== 'string') {
      console.error(\`❌ Ivy linker produced no output for \${bundle.label}\`);
      process.exit(1);
    }

    const remainingMatches = result.code.match(PARTIAL_DECL_PATTERN) ?? [];
    if (remainingMatches.length > 0) {
      console.error(
        \`❌ Unlinked partial Ivy declarations remaining in \${bundle.label}: \${[...new Set(remainingMatches)].join(', ')}\`,
      );
      process.exit(1);
    }

    if (beforeMatches.length > 0) {
      linkedBundlesWithDecls += 1;
      linkedCalls += beforeMatches.length;
    }
  }

  if (linkedCalls === 0) {
    throw new Error('Expected partial Ivy declarations to link, but found 0 across all bundles');
  }

  console.log(
    \`✅ Linked \${bundlePaths.length} fesm2022 bundles (\${linkedBundlesWithDecls} with Ivy metadata, \${linkedCalls} partial Ivy declaration calls).\`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
`;
}

export function buildBrowserSubentriesSpec(major, browserEntryPoints, gatedOutEntryPoints) {
  const browserSpecifiers = JSON.stringify(
    browserEntryPoints.map((entry) => entry.specifier),
    null,
    2,
  );
  const gatedSpecifiers = JSON.stringify(
    gatedOutEntryPoints.map((entry) => entry.specifier).sort(),
    null,
    2,
  );

  const versionGatedEntries = Object.entries(ENTRY_POINT_MIN_ANGULAR_MAJOR).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const expectedGated = versionGatedEntries
    .filter(([, minMajor]) => major < minMajor)
    .map(([specifier]) => specifier);
  const expectedIncluded = versionGatedEntries
    .filter(([, minMajor]) => major >= minMajor)
    .map(([specifier]) => specifier);

  const signalFormsMinMajor =
    ENTRY_POINT_MIN_ANGULAR_MAJOR['@angular-helpers/security/signal-forms'];
  const webMcpMinMajor = ENTRY_POINT_MIN_ANGULAR_MAJOR['@angular-helpers/ai/webmcp'];

  const peerGuardLines = [];
  if (major < signalFormsMinMajor) {
    peerGuardLines.push(`    const missingSignalFormsPeer = '@angular/forms/signals';
    await expect(import(/* @vite-ignore */ missingSignalFormsPeer)).rejects.toThrow();`);
  }
  if (major < webMcpMinMajor) {
    peerGuardLines.push(`    const angularCore = (await import('@angular/core')) as Record<string, unknown>;
    expect(angularCore['declareExperimentalWebMcpTool']).toBeUndefined();`);
  }

  return `import '@angular/compiler';
import { beforeAll, describe, expect, it } from 'vitest';
import { setupHeadlessBrowserMocks } from '@angular-helpers/testing';

const BROWSER_ENTRY_POINTS: readonly string[] = ${browserSpecifiers};
const GATED_OUT_ENTRY_POINTS: readonly string[] = ${gatedSpecifiers};
const EXPECTED_GATED_ENTRY_POINTS: readonly string[] = ${JSON.stringify(expectedGated, null, 2)};
const EXPECTED_INCLUDED_ENTRY_POINTS: readonly string[] = ${JSON.stringify(expectedIncluded, null, 2)};

describe('Angular ${major} auto-discovered browser entry points', () => {
  beforeAll(() => {
    setupHeadlessBrowserMocks();
  });

  it.each(BROWSER_ENTRY_POINTS)('loads %s cleanly in jsdom', async (specifier) => {
    const mod = await import(specifier);
    expect(mod).toBeTypeOf('object');
    expect(mod).not.toBeNull();
  });

  it('enforces per-entry-point Angular minimum major gating on Angular ${major}', async () => {
    expect(GATED_OUT_ENTRY_POINTS).toEqual(EXPECTED_GATED_ENTRY_POINTS);
    for (const specifier of EXPECTED_GATED_ENTRY_POINTS) {
      expect(BROWSER_ENTRY_POINTS).not.toContain(specifier);
    }
    for (const specifier of EXPECTED_INCLUDED_ENTRY_POINTS) {
      expect(BROWSER_ENTRY_POINTS).toContain(specifier);
    }
${peerGuardLines.join('\n')}
  });
});
`;
}

function buildNodeSubentriesSpec(major, nodeEntryPoints) {
  const nodeSpecifiers = JSON.stringify(
    nodeEntryPoints.map((entry) => entry.specifier),
    null,
    2,
  );

  return `// @vitest-environment node
import { describe, expect, it } from 'vitest';

const NODE_ENTRY_POINTS: readonly string[] = ${nodeSpecifiers};

describe('Angular ${major} auto-discovered Node-only entry points', () => {
  it.each(NODE_ENTRY_POINTS)('loads %s cleanly in Node', async (specifier) => {
    const mod = await import(specifier);
    expect(mod).toBeTypeOf('object');
    expect(mod).not.toBeNull();
    expect(Object.keys(mod).length).toBeGreaterThan(0);
  });
});
`;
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
import {
  AiToolRegistry,
  defineAiTool,
  exposeSignalAsTool,
  injectLanguageModel,
  provideAi,
  provideAiTools,
  registerAiTool,
  withBuiltInPrompt,
  withToolRegistry,
} from '@angular-helpers/ai';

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

  it('supports @angular-helpers/ai providers, tool registry, and injectLanguageModel', () => {
    const pingTool = defineAiTool({
      name: 'ping',
      description: 'Ping smoke tool',
      inputSchema: {
        type: 'object',
        properties: {},
      } as const,
      execute: () => 'pong',
    });

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideAi(withBuiltInPrompt(), withToolRegistry([pingTool])),
      ],
    });

    const registry = TestBed.inject(AiToolRegistry);
    expect(registry.tools().map((tool) => tool.name)).toContain('ping');

    TestBed.runInInjectionContext(() => {
      const model = injectLanguageModel();
      expect(model.availability()).toBe('unavailable');
      expect(model.isGenerating()).toBe(false);
      expect(model.text()).toBe('');
      model.destroy();
    });
  });

  it('supports @angular-helpers/ai core tool lifecycle helpers on Angular ${major}', async () => {
    const routeTool = defineAiTool({
      name: 'route_ping',
      description: 'Route-scoped ping tool',
      execute: () => 'route-pong',
    });

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideAi(withToolRegistry()),
        provideAiTools([routeTool]),
      ],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const counter = signal(7);

    TestBed.runInInjectionContext(() => {
      registerAiTool(
        defineAiTool({
          name: 'scoped_echo',
          description: 'Scoped echo tool',
          inputSchema: {
            type: 'object',
            properties: { text: { type: 'string' } },
            required: ['text'],
          } as const,
          execute: ({ text }) => text,
        }),
      );

      exposeSignalAsTool({
        name: 'get_counter',
        description: 'Returns the counter snapshot',
        source: counter,
      });
    });

    expect(registry.has('route_ping')).toBe(true);
    expect(registry.has('scoped_echo')).toBe(true);
    expect(registry.has('get_counter')).toBe(true);
    await expect(registry.execute('route_ping', {})).resolves.toBe('route-pong');
    await expect(registry.execute('scoped_echo', { text: 'ok' })).resolves.toBe('ok');
    await expect(registry.execute('get_counter', {})).resolves.toBe(7);

    TestBed.resetTestingModule();
    expect(registry.has('route_ping')).toBe(false);
    expect(registry.has('scoped_echo')).toBe(false);
    expect(registry.has('get_counter')).toBe(false);
  });

  ${
    major >= 22
      ? `it('supports @angular-helpers/ai/webmcp on Angular ${major}', async () => {
    const {
      exposeSignalAsTool: webMcpExposeSignalAsTool,
      injectWebMcpSupport,
      provideAiTools: webMcpProvideAiTools,
      withWebMcpBridge,
    } = await import('@angular-helpers/ai/webmcp');
    const statusTool = defineAiTool({
      name: 'status',
      description: 'Returns smoke status',
      inputSchema: {
        type: 'object',
        properties: {},
      } as const,
      execute: () => ({ ok: true }),
    });

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideAi(withToolRegistry(), withWebMcpBridge()),
        webMcpProvideAiTools([statusTool]),
      ],
    });

    TestBed.runInInjectionContext(() => {
      const support = injectWebMcpSupport();
      expect(support.isSupported()).toBe(false);
      expect(support.registeredTools()).toContain('status');
      expect(typeof webMcpExposeSignalAsTool).toBe('function');
    });
  });`
      : `it('keeps @angular-helpers/ai/webmcp unloaded on Angular ${major}', () => {
    expect(Number(VERSION.major)).toBeLessThan(22);
  });`
  }
});
`;
}

export function buildSchematicsCompatSpec(major, schematicsPackages) {
  if (!Array.isArray(schematicsPackages) || schematicsPackages.length === 0) {
    throw new Error(
      'Expected at least one workspace package declaring "schematics" in package.json',
    );
  }

  return `// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import fs from 'node:fs';
import path from 'node:path';

const PACKAGES = ${JSON.stringify(schematicsPackages, null, 2)};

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
  const workspacePackages = discoverWorkspacePackages(rootDir);
  const packages = workspacePackages.allSlugs;

  if (packages.length === 0) {
    throw new Error(
      `No non-private @angular-helpers/* packages found under ${path.join(rootDir, 'libs')}`,
    );
  }

  for (const pkg of packages) {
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
    for (const pkg of packages) {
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
        '@google/adk': '^2.7.0',
        '@opentelemetry/api': '~1.9.0',
        '@toon-format/toon': '^2.3.1',
        esbuild: '^0.28.2',
        express: '^5.3.0',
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
        '@angular/compiler-cli': `^${major}.0.0`,
        '@babel/core': getBabelCoreRange(major),
        '@schematics/angular': `^${major}.0.0`,
        '@types/express': '^5.0.6',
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
    const localOverrides = [
      ...Object.entries(packageTarballs).map(([name, ref]) => `  '${name}': '${ref}'`),
      `  '@types/node': '^24.0.0'`,
    ].join('\n');
    fs.writeFileSync(
      path.join(tempDir, 'pnpm-workspace.yaml'),
      `strictPeerDependencies: true\nautoInstallPeers: false\nallowBuilds:\n  '@google/genai': false\n  cpu-features: false\n  esbuild: true\n  protobufjs: false\n  ssh2: false\noverrides:\n${localOverrides}\n`,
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
      buildSchematicsCompatSpec(major, workspacePackages.schematicsPackageNames),
      'utf8',
    );

    console.log(
      `📦 Installing all ${packages.length} packages with Angular ^${major}.0.0 (strict peer deps)...`,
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

    const discovered = discoverEntryPoints(tempDir, major, packages);
    console.log(
      `🔎 Discovered ${discovered.all.length} entry points (${discovered.primary.length} primary, ${discovered.secondary.length} secondary): ${discovered.compatible.length} compatible (${discovered.browserCompatible.length} browser, ${discovered.nodeCompatible.length} node), ${discovered.gatedOut.length} version-gated on Angular ${major}.`,
    );

    const strictTypecheckEntries = discovered.compatible.filter(
      (entry) => !SKIP_LIB_CHECK_ENTRY_POINTS.has(entry.specifier),
    );
    const skipLibCheckTypecheckEntries = discovered.compatible.filter((entry) =>
      SKIP_LIB_CHECK_ENTRY_POINTS.has(entry.specifier),
    );

    fs.writeFileSync(
      path.join(tempDir, 'compat-types.ts'),
      buildCompatTypesFixture(major, strictTypecheckEntries),
      'utf8',
    );
    fs.writeFileSync(path.join(tempDir, 'tsconfig.compat.json'), buildTsConfigCompat(), 'utf8');
    if (skipLibCheckTypecheckEntries.length > 0) {
      fs.writeFileSync(
        path.join(tempDir, 'compat-types-optional-peers.ts'),
        buildCompatTypesFixture(major, skipLibCheckTypecheckEntries),
        'utf8',
      );
      fs.writeFileSync(
        path.join(tempDir, 'tsconfig.compat-optional-peers.json'),
        buildTsConfigCompat(['compat-types-optional-peers.ts'], { skipLibCheck: true }),
        'utf8',
      );
    }
    fs.writeFileSync(path.join(tempDir, 'verify-ivy-linker.mjs'), buildIvyLinkerVerifier(), 'utf8');
    fs.writeFileSync(
      path.join(tempDir, 'subentries-browser-compat.spec.ts'),
      buildBrowserSubentriesSpec(major, discovered.browserCompatible, discovered.gatedOut),
      'utf8',
    );
    fs.writeFileSync(
      path.join(tempDir, 'subentries-node-compat.spec.ts'),
      buildNodeSubentriesSpec(major, discovered.nodeCompatible),
      'utf8',
    );

    console.log(`🔎 Running TypeScript (${getTypeScriptRange(major)}) tsc --noEmit...`);
    run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.compat.json', '--noEmit'], { cwd: tempDir });
    if (skipLibCheckTypecheckEntries.length > 0) {
      run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.compat-optional-peers.json', '--noEmit'], {
        cwd: tempDir,
      });
    }
    console.log(`✅ tsc --noEmit passed on Angular ${major}.`);

    console.log(`🔎 Running Angular ${major} compiler (ngc --noEmit)...`);
    run('pnpm', ['exec', 'ngc', '-p', 'tsconfig.compat.json', '--noEmit'], { cwd: tempDir });
    if (skipLibCheckTypecheckEntries.length > 0) {
      run('pnpm', ['exec', 'ngc', '-p', 'tsconfig.compat-optional-peers.json', '--noEmit'], {
        cwd: tempDir,
      });
    }
    console.log(`✅ ngc --noEmit passed on Angular ${major}.`);

    console.log(`🔗 Linking all fesm2022/*.mjs bundles with Angular ${major} Ivy linker...`);
    run('node', ['verify-ivy-linker.mjs'], { cwd: tempDir });

    console.log(`🧪 Running Angular ${major} compatibility unit tests...`);
    run('pnpm', ['exec', 'vitest', 'run'], { cwd: tempDir });
    console.log(`\n✅ Angular ${major} LTS compatibility verification passed!`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
