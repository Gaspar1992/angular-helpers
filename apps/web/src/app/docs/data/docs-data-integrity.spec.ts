import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { describe, it, expect } from 'vitest';
import {
  buildStackBlitzPayload,
  isRunnableComponentSnippet,
  validateRunnableComponentSnippet,
} from '../../demo/shared/stackblitz-payload';
import type { ServiceDoc } from '../models/doc-meta.model';
import { resolveDocStackBlitzProviders } from '../utils/stackblitz-providers';
import { PACKAGES, TOTAL_SERVICE_COUNT } from '../../core/config/packages.data';
import { GENERATED_METADATA } from '../../core/config/packages.generated';
import { DISCOVERED_PACKAGES } from '../../core/config/packages-registry.generated';
import { ES_PACKAGES } from '../../es/es-packages.data';
import { DOCS_ROUTES } from '../docs.routes';
import { DOCS_NAV_LIBRARIES, getNavLibrariesForVersion } from '../config/docs-nav.data';
import { AngularVersion } from '../models/angular-version.model';
import { PACKAGE_COMPATIBILITY_MATRIX } from '../config/getting-started.data';
import {
  DOCS_SOURCE_MAP,
  type DocsSourceEntry,
  type DocsSourceLocation,
} from './docs-source-map.generated';

import { AI_SERVICES } from './ai.data';
import { BROWSER_WEB_APIS_SERVICES } from './browser-web-apis.data';
import { CORE_SERVICES } from './core.data';
import { OPENLAYERS_SERVICES } from './openlayers.data';
import { SCHEMATICS_SERVICES } from './schematics.data';
import { SECURITY_SERVICES } from './security.data';
import { STORAGE_SERVICES } from './storage.data';
import { TESTING_SERVICES } from './testing.data';
import { WORKER_HTTP_ENTRIES } from './worker-http.data';
import { YJS_SERVICES } from './yjs.data';

import { AI_SERVICES as V21_AI_SERVICES } from './v21/ai.data';
import { BROWSER_WEB_APIS_SERVICES as V21_BROWSER_WEB_APIS_SERVICES } from './v21/browser-web-apis.data';
import { CORE_SERVICES as V21_CORE_SERVICES } from './v21/core.data';
import { OPENLAYERS_SERVICES as V21_OPENLAYERS_SERVICES } from './v21/openlayers.data';
import { SCHEMATICS_SERVICES as V21_SCHEMATICS_SERVICES } from './v21/schematics.data';
import { SECURITY_SERVICES as V21_SECURITY_SERVICES } from './v21/security.data';
import { STORAGE_SERVICES as V21_STORAGE_SERVICES } from './v21/storage.data';
import { TESTING_SERVICES as V21_TESTING_SERVICES } from './v21/testing.data';
import { WORKER_HTTP_ENTRIES as V21_WORKER_HTTP_ENTRIES } from './v21/worker-http.data';
import { YJS_SERVICES as V21_YJS_SERVICES } from './v21/yjs.data';

const PLACEHOLDER_METHOD_REGEX = /^Public method \w+\.$/;

const DOC_DATASETS: { label: string; services: ServiceDoc[] }[] = [
  { label: 'v22/ai', services: AI_SERVICES },
  { label: 'v22/browser-web-apis', services: BROWSER_WEB_APIS_SERVICES },
  { label: 'v22/core', services: CORE_SERVICES },
  { label: 'v22/openlayers', services: OPENLAYERS_SERVICES },
  { label: 'v22/schematics', services: SCHEMATICS_SERVICES },
  { label: 'v22/security', services: SECURITY_SERVICES },
  { label: 'v22/storage', services: STORAGE_SERVICES },
  { label: 'v22/testing', services: TESTING_SERVICES },
  { label: 'v22/worker-http', services: WORKER_HTTP_ENTRIES },
  { label: 'v22/yjs', services: YJS_SERVICES },
  { label: 'v21/ai', services: V21_AI_SERVICES },
  { label: 'v21/browser-web-apis', services: V21_BROWSER_WEB_APIS_SERVICES },
  { label: 'v21/core', services: V21_CORE_SERVICES },
  { label: 'v21/openlayers', services: V21_OPENLAYERS_SERVICES },
  { label: 'v21/schematics', services: V21_SCHEMATICS_SERVICES },
  { label: 'v21/security', services: V21_SECURITY_SERVICES },
  { label: 'v21/storage', services: V21_STORAGE_SERVICES },
  { label: 'v21/testing', services: V21_TESTING_SERVICES },
  { label: 'v21/worker-http', services: V21_WORKER_HTTP_ENTRIES },
  { label: 'v21/yjs', services: V21_YJS_SERVICES },
];

function getRepoRoot(): string {
  return path.resolve(import.meta.dirname, '../../../../../..');
}

function discoverPublishableLibIds(): { id: string; npmName: string }[] {
  const libsDir = path.join(getRepoRoot(), 'libs');
  const results: { id: string; npmName: string }[] = [];

  for (const entry of fs.readdirSync(libsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pkgPath = path.join(libsDir, entry.name, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      name?: string;
      private?: boolean;
    };
    if (pkg.private === true || typeof pkg.name !== 'string') continue;
    results.push({ id: entry.name, npmName: pkg.name });
  }

  return results.sort((a, b) => a.id.localeCompare(b.id));
}

describe('Docs data integrity', () => {
  it.each(DOC_DATASETS)(
    '$label should have no placeholder method descriptions',
    ({ label, services }) => {
      const offenders: string[] = [];

      for (const service of services) {
        for (const method of service.methods) {
          const desc = method.description?.trim() ?? '';
          if (!desc || PLACEHOLDER_METHOD_REGEX.test(desc)) {
            offenders.push(`${label} :: ${service.name}.${method.name} -> "${method.description}"`);
          }
        }
      }

      expect(offenders).toEqual([]);
    },
  );

  it.each(DOC_DATASETS)(
    '$label should have structurally valid StackBlitz snippets for every @Component example',
    ({ label, services }) => {
      const offenders: string[] = [];

      for (const service of services) {
        const variants = [
          { kind: 'example', code: service.example },
          ...(service.fnVersion
            ? [{ kind: 'fnVersion.example', code: service.fnVersion.example }]
            : []),
        ];

        for (const variant of variants) {
          if (!/@Component\s*\(/.test(variant.code)) {
            continue;
          }
          const validation = validateRunnableComponentSnippet(variant.code);
          if (!validation.valid) {
            offenders.push(
              `${label} :: ${service.id} (${variant.kind}) -> ${validation.issues.join(', ')}`,
            );
          }
        }
      }

      expect(offenders).toEqual([]);
    },
  );

  it('keeps schematics and testing datasets non-StackBlitz-enabled', () => {
    const nonBrowserDatasets = [
      { label: 'v22/schematics', services: SCHEMATICS_SERVICES },
      { label: 'v22/testing', services: TESTING_SERVICES },
      { label: 'v21/schematics', services: V21_SCHEMATICS_SERVICES },
      { label: 'v21/testing', services: V21_TESTING_SERVICES },
    ];

    const unexpected: string[] = [];
    for (const { label, services } of nonBrowserDatasets) {
      for (const service of services) {
        if (isRunnableComponentSnippet(service.example)) {
          unexpected.push(`${label} :: ${service.id}`);
        }
        if (service.fnVersion && isRunnableComponentSnippet(service.fnVersion.example)) {
          unexpected.push(`${label} :: ${service.id}:fn`);
        }
      }
    }

    expect(unexpected).toEqual([]);
  });

  it('injects required local or bootstrapApplication providers for every v22 provided-scope service requiring DI', () => {
    const PURE_DOM_SIGNAL_IDS = new Set([
      'inject-active-element',
      'inject-click-outside',
      'inject-element-bounding',
      'inject-event-listener',
      'inject-window-size',
      'inject-media-query',
      'inject-mouse-position',
      'inject-window-scroll',
      'inject-scroll',
      'inject-infinite-scroll',
      'inject-document-title',
    ]);

    const diProviderDatasets = [
      { label: 'v22/ai', services: AI_SERVICES },
      { label: 'v22/browser-web-apis', services: BROWSER_WEB_APIS_SERVICES },
      { label: 'v22/openlayers', services: OPENLAYERS_SERVICES },
      { label: 'v22/security', services: SECURITY_SERVICES },
      { label: 'v22/storage', services: STORAGE_SERVICES },
      { label: 'v22/worker-http', services: WORKER_HTTP_ENTRIES },
      { label: 'v22/yjs', services: YJS_SERVICES },
      {
        label: 'v22/core-router',
        services: CORE_SERVICES.filter((s) => s.importPath === '@angular-helpers/core/router'),
      },
    ];

    const missingProviders: string[] = [];

    for (const { label, services } of diProviderDatasets) {
      const isAiDataset = label === 'v22/ai';
      for (const service of services) {
        const requiresDi = isAiDataset
          ? service.scope === 'provided' ||
            service.scope === 'injection-context' ||
            service.scope === 'root'
          : service.scope === 'provided';
        if (!requiresDi || PURE_DOM_SIGNAL_IDS.has(service.id)) {
          continue;
        }
        const variants = [
          { variant: 'service' as const, code: service.example },
          ...(service.fnVersion
            ? [{ variant: 'fn' as const, code: service.fnVersion.example }]
            : []),
        ];
        for (const { variant, code } of variants) {
          if (!isRunnableComponentSnippet(code)) {
            continue;
          }
          const providers = resolveDocStackBlitzProviders(service, variant, code);
          const payload = buildStackBlitzPayload({
            title: service.name,
            packageName: service.importPath,
            tsCode: code,
            htmlCode: '',
            ...(providers.length > 0 ? { providers } : {}),
          });
          const hasLocal = /(?:^|[\s,{])providers\s*:\s*\[/.test(
            payload.files['src/app/app.component.ts'],
          );
          const hasBootstrap = payload.files['src/main.ts'].includes('providers: [');
          if (!hasLocal && !hasBootstrap) {
            missingProviders.push(`${label} :: ${service.id} (${variant})`);
          }
          if (isAiDataset) {
            const hasProvideAi =
              payload.files['src/main.ts'].includes('provideAi(') ||
              payload.files['src/app/app.component.ts'].includes('provideAi(');
            if (!hasProvideAi) {
              missingProviders.push(`${label} :: ${service.id} (${variant}) [missing provideAi]`);
            }
            if (!payload.files['src/app/ai-demo-fallback.provider.ts']) {
              missingProviders.push(
                `${label} :: ${service.id} (${variant}) [missing ai-demo-fallback.provider.ts]`,
              );
            }
            if (
              service.importPath === '@angular-helpers/ai/webmcp' &&
              !payload.files['src/main.ts'].includes('withWebMcpBridge()')
            ) {
              missingProviders.push(
                `${label} :: ${service.id} (${variant}) [missing withWebMcpBridge]`,
              );
            }
          }
        }
      }
    }

    expect(missingProviders).toEqual([]);
  });

  it('v21/ai excludes v22-only @angular-helpers/ai/webmcp entries while keeping providers and testing', () => {
    expect(AI_SERVICES.some((s) => s.importPath === '@angular-helpers/ai/webmcp')).toBe(true);
    expect(V21_AI_SERVICES.some((s) => s.importPath === '@angular-helpers/ai/webmcp')).toBe(false);
    expect(V21_AI_SERVICES.some((s) => s.importPath === '@angular-helpers/ai/providers')).toBe(
      true,
    );
    expect(V21_AI_SERVICES.some((s) => s.importPath === '@angular-helpers/ai/testing')).toBe(true);
    expect(V21_AI_SERVICES.some((s) => s.id === 'inject-language-model')).toBe(true);
    expect(V21_AI_SERVICES.some((s) => s.id === 'with-provider')).toBe(true);
    expect(V21_AI_SERVICES.some((s) => s.id === 'with-routing-policy')).toBe(true);
  });

  it('keeps @angular-helpers/ai/testing examples non-StackBlitz-runnable', () => {
    const aiTestingDocs = AI_SERVICES.filter((s) => s.importPath === '@angular-helpers/ai/testing');
    expect(aiTestingDocs.length).toBeGreaterThan(0);
    for (const doc of aiTestingDocs) {
      expect(
        isRunnableComponentSnippet(doc.example),
        `ai/${doc.id} should not be StackBlitz-runnable`,
      ).toBe(false);
    }
  });

  it('v22/ai defines ssrSupport, related links, and multi-file guides without leaking webmcp guides into v21', () => {
    for (const service of AI_SERVICES) {
      expect(service.ssrSupport, `Missing ssrSupport on ai/${service.id}`).toBeDefined();
      expect(
        service.related?.length ?? 0,
        `Missing related slugs on ai/${service.id}`,
      ).toBeGreaterThan(0);
    }

    const multiFileGuides = AI_SERVICES.flatMap((service) => service.guides ?? []).filter(
      (guide) => (guide.files?.length ?? 0) >= 2,
    );
    expect(multiFileGuides.length).toBeGreaterThanOrEqual(10);

    const requiredGuideIds = [
      'with-fallback-provider',
      'builtin-ai-providers',
      'with-provider',
      'with-routing-policy',
      'inject-ai-agent',
      'ai-resource',
      'with-task-prompt-fallback',
    ];
    for (const id of requiredGuideIds) {
      const entry = AI_SERVICES.find((service) => service.id === id);
      expect(entry, `Missing AI service doc "${id}"`).toBeDefined();
      const entryMultiFileGuides = (entry?.guides ?? []).filter(
        (guide) => (guide.files?.length ?? 0) >= 2,
      );
      expect(
        entryMultiFileGuides.length,
        `Expected ai/${id} to include at least one multi-file guide with >= 2 files`,
      ).toBeGreaterThanOrEqual(1);
    }

    const v21GuideContents = V21_AI_SERVICES.flatMap((service) => service.guides ?? []).flatMap(
      (guide) => guide.files?.map((f) => f.content) ?? [],
    );
    expect(v21GuideContents.some((content) => content.includes('@angular-helpers/ai/webmcp'))).toBe(
      false,
    );
  });

  describe('AI docs snippet TypeScript compilation', () => {
    let cachedCompilerOptions: ts.CompilerOptions | undefined;
    let cachedBaseHost: ts.CompilerHost | undefined;
    const cachedSourceFiles = new Map<string, ts.SourceFile | undefined>();
    let previousProgram: ts.Program | undefined;

    function getCompilerContext(): {
      compilerOptions: ts.CompilerOptions;
      baseHost: ts.CompilerHost;
    } {
      if (cachedCompilerOptions && cachedBaseHost) {
        return { compilerOptions: cachedCompilerOptions, baseHost: cachedBaseHost };
      }
      const repoRoot = getRepoRoot();
      const tsconfigPath = path.join(repoRoot, 'tsconfig.json');
      const configFile = ts.readConfigFile(tsconfigPath, (filePath) =>
        fs.readFileSync(filePath, 'utf8'),
      );
      if (configFile.error) {
        throw new Error(ts.flattenDiagnosticMessageText(configFile.error.messageText, '\n'));
      }

      const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, repoRoot);
      cachedCompilerOptions = {
        ...parsed.options,
        strict: true,
        noUnusedLocals: true,
        noUnusedParameters: true,
        noEmit: true,
        skipLibCheck: true,
      };
      cachedBaseHost = ts.createCompilerHost(cachedCompilerOptions);

      return { compilerOptions: cachedCompilerOptions, baseHost: cachedBaseHost };
    }

    function typecheckSnippets(snippets: ReadonlyArray<{ id: string; code: string }>): string[] {
      const repoRoot = getRepoRoot();
      const { compilerOptions, baseHost } = getCompilerContext();

      const virtualDir = path.join(repoRoot, 'apps/web/src/app/docs/data/__virtual_ai_snippets__');
      const virtualFiles = new Map<string, { id: string; code: string }>();
      const virtualDirs = new Set<string>([path.resolve(virtualDir)]);
      for (const snippet of snippets) {
        const fileName = snippet.id.endsWith('.ts')
          ? path.join(virtualDir, snippet.id)
          : path.join(virtualDir, `${snippet.id}.ts`);
        const resolvedFile = path.resolve(fileName);
        virtualFiles.set(resolvedFile, snippet);
        let dir = path.dirname(resolvedFile);
        while (dir.startsWith(path.resolve(virtualDir)) && !virtualDirs.has(dir)) {
          virtualDirs.add(dir);
          dir = path.dirname(dir);
        }
      }

      const host: ts.CompilerHost = {
        ...baseHost,
        directoryExists: (dirName) =>
          virtualDirs.has(path.resolve(dirName)) || (baseHost.directoryExists?.(dirName) ?? false),
        fileExists: (fileName) =>
          virtualFiles.has(path.resolve(fileName)) || baseHost.fileExists(fileName),
        readFile: (fileName) =>
          virtualFiles.get(path.resolve(fileName))?.code ?? baseHost.readFile(fileName),
        getSourceFile: (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
          const resolved = path.resolve(fileName);
          const virtual = virtualFiles.get(resolved);
          if (virtual) {
            return ts.createSourceFile(fileName, virtual.code, languageVersion, true);
          }
          if (!shouldCreateNewSourceFile && cachedSourceFiles.has(resolved)) {
            return cachedSourceFiles.get(resolved);
          }
          const sourceFile = baseHost.getSourceFile(
            fileName,
            languageVersion,
            onError,
            shouldCreateNewSourceFile,
          );
          cachedSourceFiles.set(resolved, sourceFile);
          return sourceFile;
        },
      };

      const program = ts.createProgram(
        [...virtualFiles.keys()],
        compilerOptions,
        host,
        previousProgram,
      );
      previousProgram = program;
      const diagnostics: string[] = [];

      for (const [fileName, snippet] of virtualFiles) {
        const sourceFile = program.getSourceFile(fileName);
        if (!sourceFile) {
          diagnostics.push(`${snippet.id}: failed to load virtual source file`);
          continue;
        }
        for (const diag of ts.getPreEmitDiagnostics(program, sourceFile)) {
          const message = ts.flattenDiagnosticMessageText(diag.messageText, '\n');
          const location =
            diag.file && diag.start !== undefined
              ? (() => {
                  const { line, character } = diag.file.getLineAndCharacterOfPosition(diag.start);
                  return `:${line + 1}:${character + 1}`;
                })()
              : '';
          diagnostics.push(`${snippet.id}${location} TS${diag.code}: ${message}`);
        }
      }

      return diagnostics;
    }

    it('compiles every TypeScript snippet in AI_SERVICES under strict: true', () => {
      const snippets = AI_SERVICES.map((service) => ({
        id: service.id,
        code: service.example,
      }));
      expect(typecheckSnippets(snippets)).toEqual([]);
    }, 30_000);

    it('compiles every TypeScript guide file in AI_SERVICES under strict: true', () => {
      const guideFiles = AI_SERVICES.flatMap((service) =>
        (service.guides ?? []).flatMap((guide, guideIndex) =>
          (guide.files ?? [])
            .filter((file) => file.name.endsWith('.ts'))
            .map((file) => ({
              id: `${service.id}/guide-${guideIndex}/${file.name}`,
              code: file.content,
            })),
        ),
      );
      expect(guideFiles.length).toBeGreaterThanOrEqual(20);
      expect(typecheckSnippets(guideFiles)).toEqual([]);
    }, 30_000);

    it('catches injected strict TypeScript errors in AI snippets', () => {
      const brokenSnippet = `import { inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { withFallbackProvider, type AiProvider } from '@angular-helpers/ai';

function brokenProvider(): AiProvider {
  const http = inject(HttpClient);
  return {
    kind: 'fallback',
    availability: async () => 'available',
    createSession: async () => ({
      prompt: async (input) => (await fetch('/api/ai', { method: 'POST', body: input })).text(),
      async *promptStreaming(input) {
        yield await input.toString();
      },
      promptStructured: async <T>(input: string) => JSON.parse(input) as T,
      destroy: () => undefined,
    }),
  };
}

export const feature = withFallbackProvider(brokenProvider);`;

      const errors = typecheckSnippets([{ id: 'broken-fallback', code: brokenSnippet }]);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.includes('TS6133'))).toBe(true);
      expect(errors.some((e) => e.includes('TS2322'))).toBe(true);
    }, 30_000);
  });
});

describe('Publishable package docs parity', () => {
  const publishableLibs = discoverPublishableLibIds();

  it('discovers all publishable libraries in packages-registry.generated.ts', () => {
    const registryIds = new Set(DISCOVERED_PACKAGES.map((p) => p.id));
    for (const { id } of publishableLibs) {
      expect(registryIds.has(id)).toBe(true);
    }
    expect(DISCOVERED_PACKAGES.length).toBe(publishableLibs.length);

    const aiEntry = DISCOVERED_PACKAGES.find((p) => p.id === 'ai');
    const coreEntry = DISCOVERED_PACKAGES.find((p) => p.id === 'core');
    expect(aiEntry?.releaseChannel).toBe('next');
    expect(coreEntry?.releaseChannel).toBe('latest');
  });

  it('registers a docs route, nav entry, catalog card, compatibility row, and README row for every publishable library', () => {
    const childRoutes = DOCS_ROUTES[0]?.children ?? [];
    const routePaths = new Set(childRoutes.map((r) => r.path));
    const navIds = new Set(DOCS_NAV_LIBRARIES.map((lib) => lib.id));
    const catalogIds = new Set(PACKAGES.map((pkg) => pkg.name));
    const compatIds = new Set(PACKAGE_COMPATIBILITY_MATRIX.map((row) => row.id));
    const readmeEn = fs.readFileSync(path.join(getRepoRoot(), 'README.md'), 'utf8');
    const readmeEs = fs.readFileSync(path.join(getRepoRoot(), 'README.es.md'), 'utf8');

    for (const { id, npmName } of publishableLibs) {
      expect(routePaths.has(id), `Missing docs route for "${id}"`).toBe(true);
      expect(navIds.has(id), `Missing DOCS_NAV_LIBRARIES entry for "${id}"`).toBe(true);
      expect(catalogIds.has(id), `Missing PACKAGES catalog entry for "${id}"`).toBe(true);
      expect(compatIds.has(id), `Missing PACKAGE_COMPATIBILITY_MATRIX row for "${id}"`).toBe(true);
      expect(readmeEn.includes(`\`${npmName}\``), `Missing "${npmName}" in README.md`).toBe(true);
      expect(readmeEs.includes(`\`${npmName}\``), `Missing "${npmName}" in README.es.md`).toBe(
        true,
      );
    }
  });

  it('keeps PACKAGES serviceCount and TOTAL_SERVICE_COUNT aligned with v22 docs datasets and GENERATED_METADATA', () => {
    const v22Counts: Record<string, number> = {
      core: CORE_SERVICES.length,
      'browser-web-apis': BROWSER_WEB_APIS_SERVICES.length,
      security: SECURITY_SERVICES.length,
      'worker-http': WORKER_HTTP_ENTRIES.length,
      storage: STORAGE_SERVICES.length,
      openlayers: OPENLAYERS_SERVICES.length,
      yjs: YJS_SERVICES.length,
      ai: AI_SERVICES.length,
      testing: TESTING_SERVICES.length,
      schematics: SCHEMATICS_SERVICES.length,
    };

    expect(PACKAGES.length).toBe(Object.keys(v22Counts).length);

    for (const pkg of PACKAGES) {
      const expected = v22Counts[pkg.name];
      expect(expected, `Unexpected package "${pkg.name}" in PACKAGES`).toBeDefined();
      expect(
        pkg.serviceCount,
        `PACKAGES["${pkg.name}"].serviceCount should match v22 docs dataset length`,
      ).toBe(expected);
      expect(
        GENERATED_METADATA.documentedApiCounts[
          pkg.name as keyof typeof GENERATED_METADATA.documentedApiCounts
        ],
        `GENERATED_METADATA.documentedApiCounts["${pkg.name}"] should match v22 docs dataset length`,
      ).toBe(expected);
    }

    const expectedTotal = Object.values(v22Counts).reduce((sum, count) => sum + count, 0);
    expect(TOTAL_SERVICE_COUNT).toBe(expectedTotal);
  });

  it('describes @angular-helpers/testing accurately in English and Spanish catalogs without worker or RPC claims', () => {
    const enTesting = PACKAGES.find((pkg) => pkg.name === 'testing');
    const esTesting = ES_PACKAGES.find((pkg) => pkg.name === 'testing');

    expect(enTesting).toBeDefined();
    expect(esTesting).toBeDefined();

    const enCopy = [
      enTesting?.tagline ?? '',
      enTesting?.description ?? '',
      ...(enTesting?.highlights ?? []),
    ].join(' ');
    const esCopy = [esTesting?.description ?? '', ...(esTesting?.highlights ?? [])].join(' ');

    for (const [locale, copy] of [
      ['EN', enCopy],
      ['ES', esCopy],
    ] as const) {
      expect(copy, `${locale} testing card must not claim worker or RPC mocks`).not.toMatch(
        /worker\s*pool|web\s*workers|\brpc\b/i,
      );
      expect(copy, `${locale} testing card must highlight render()`).toContain('render()');
      expect(copy, `${locale} testing card must highlight MockComponent`).toContain(
        'MockComponent',
      );
      expect(copy, `${locale} testing card must highlight provideMockHttp`).toContain(
        'provideMockHttp',
      );
      expect(copy, `${locale} testing card must highlight mockWebCrypto`).toContain(
        'mockWebCrypto',
      );
      expect(copy, `${locale} testing card must highlight createMockStorage`).toContain(
        'createMockStorage',
      );
    }
  });

  it('matches domain secondary entry point prose counts with table rows in README.md and README.es.md', () => {
    const checkReadmeSecondaryEntryPoints = (
      filename: string,
      heading: string,
      prosePattern: RegExp,
    ): void => {
      const content = fs.readFileSync(path.join(getRepoRoot(), filename), 'utf8');
      const headingIndex = content.indexOf(heading);
      expect(headingIndex, `Missing "${heading}" heading in ${filename}`).toBeGreaterThan(-1);

      const sectionSlice = content.slice(headingIndex);
      const sectionEnd = sectionSlice.indexOf('\n---');
      const section = sectionEnd === -1 ? sectionSlice : sectionSlice.slice(0, sectionEnd);

      const match = prosePattern.exec(section);
      expect(match, `Could not find secondary entry point count in ${filename}`).not.toBeNull();
      const declaredCount = Number(match?.[1]);

      const tableRows = section
        .split(/\r?\n/)
        .filter((line) => /^\|\s*\[`@angular-helpers\/[^`]+`\]/.test(line.trim()));

      expect(
        declaredCount,
        `${filename} prose claims ${declaredCount} secondary entry points, but table lists ${tableRows.length}`,
      ).toBe(tableRows.length);
      expect(tableRows.length).toBeGreaterThanOrEqual(16);
    };

    checkReadmeSecondaryEntryPoints(
      'README.md',
      '### Domain Secondary Entry Points',
      /expose\s+(\d+)\s+domain-focused secondary entry points/i,
    );
    checkReadmeSecondaryEntryPoints(
      'README.es.md',
      '### Puntos de entrada secundarios por dominio',
      /exponen\s+(\d+)\s+puntos de entrada secundarios/i,
    );
  });
});

function validateSourceMapEntries(
  sourceMap: Readonly<Record<string, DocsSourceEntry>>,
  repoRoot: string,
): string[] {
  const issues: string[] = [];
  const lineCountCache = new Map<string, number>();

  const checkLocation = (label: string, loc: DocsSourceLocation): void => {
    const absPath = path.join(repoRoot, loc.sourcePath);
    if (!fs.existsSync(absPath)) {
      issues.push(`${label}: missing file "${loc.sourcePath}"`);
      return;
    }

    let lineCount = lineCountCache.get(absPath);
    if (lineCount === undefined) {
      lineCount = fs.readFileSync(absPath, 'utf8').split(/\r?\n/).length;
      lineCountCache.set(absPath, lineCount);
    }

    if (
      !Number.isInteger(loc.startLine) ||
      !Number.isInteger(loc.endLine) ||
      loc.startLine < 1 ||
      loc.endLine < loc.startLine ||
      loc.endLine > lineCount
    ) {
      issues.push(
        `${label}: invalid line range L${loc.startLine}-L${loc.endLine} for "${loc.sourcePath}" (file has ${lineCount} lines)`,
      );
    }
  };

  for (const [route, entry] of Object.entries(sourceMap)) {
    checkLocation(route, entry);
    if (entry.fnSource) {
      checkLocation(`${route} [fnSource]`, entry.fnSource);
    }
  }

  return issues;
}

describe('Generated docs source map integrity', () => {
  const repoRoot = getRepoRoot();
  const v22Datasets: readonly { packageId: string; services: readonly ServiceDoc[] }[] = [
    { packageId: 'core', services: CORE_SERVICES },
    { packageId: 'browser-web-apis', services: BROWSER_WEB_APIS_SERVICES },
    { packageId: 'security', services: SECURITY_SERVICES },
    { packageId: 'worker-http', services: WORKER_HTTP_ENTRIES },
    { packageId: 'storage', services: STORAGE_SERVICES },
    { packageId: 'openlayers', services: OPENLAYERS_SERVICES },
    { packageId: 'yjs', services: YJS_SERVICES },
    { packageId: 'ai', services: AI_SERVICES },
    { packageId: 'testing', services: TESTING_SERVICES },
    { packageId: 'schematics', services: SCHEMATICS_SERVICES },
  ];

  it('maps every v22 API route across all 10 packages to an existing file with valid line bounds', () => {
    const missingRoutes: string[] = [];
    for (const { packageId, services } of v22Datasets) {
      for (const service of services) {
        const route = `/docs/${packageId}/${service.id}`;
        if (!(route in DOCS_SOURCE_MAP)) {
          missingRoutes.push(route);
        }
      }
    }

    expect(missingRoutes).toEqual([]);
    expect(validateSourceMapEntries(DOCS_SOURCE_MAP, repoRoot)).toEqual([]);
  });

  it('detects missing files and out-of-bounds line ranges in source map entries', () => {
    const sampleRoute = '/docs/core/debounced-signal';
    const validEntry = DOCS_SOURCE_MAP[sampleRoute];
    expect(validEntry).toBeDefined();

    const invalidIssues = validateSourceMapEntries(
      {
        '/docs/core/missing-file': {
          sourcePath: 'libs/core/src/fns/does-not-exist.ts',
          startLine: 1,
          endLine: 10,
        },
        '/docs/core/out-of-bounds': {
          sourcePath: validEntry.sourcePath,
          startLine: 1,
          endLine: 999_999,
        },
        '/docs/core/inverted-range': {
          sourcePath: validEntry.sourcePath,
          startLine: 20,
          endLine: 5,
        },
      },
      repoRoot,
    );

    expect(invalidIssues.some((msg) => msg.includes('missing file'))).toBe(true);
    expect(invalidIssues.some((msg) => msg.includes('out-of-bounds'))).toBe(true);
    expect(invalidIssues.some((msg) => msg.includes('inverted-range'))).toBe(true);
    expect(invalidIssues.length).toBe(3);
  });
});

describe('Angular v21 navigation and dataset parity', () => {
  const v21DatasetsByLibrary: Readonly<Record<string, readonly ServiceDoc[]>> = {
    core: V21_CORE_SERVICES,
    'browser-web-apis': V21_BROWSER_WEB_APIS_SERVICES,
    security: V21_SECURITY_SERVICES,
    'worker-http': V21_WORKER_HTTP_ENTRIES,
    storage: V21_STORAGE_SERVICES,
    openlayers: V21_OPENLAYERS_SERVICES,
    yjs: V21_YJS_SERVICES,
    ai: V21_AI_SERVICES,
    testing: V21_TESTING_SERVICES,
    schematics: V21_SCHEMATICS_SERVICES,
  };

  const v22DatasetsByLibrary: Readonly<Record<string, readonly ServiceDoc[]>> = {
    core: CORE_SERVICES,
    'browser-web-apis': BROWSER_WEB_APIS_SERVICES,
    security: SECURITY_SERVICES,
    'worker-http': WORKER_HTTP_ENTRIES,
    storage: STORAGE_SERVICES,
    openlayers: OPENLAYERS_SERVICES,
    yjs: YJS_SERVICES,
    ai: AI_SERVICES,
    testing: TESTING_SERVICES,
    schematics: SCHEMATICS_SERVICES,
  };

  it('matches every v21 dataset ID bi-directionally with getNavLibrariesForVersion(AngularVersion.v21)', () => {
    const v21NavLibraries = getNavLibrariesForVersion(AngularVersion.v21);
    const mismatches: string[] = [];

    for (const lib of v21NavLibraries) {
      const navIds = lib.sections
        .flatMap((section) => section.items)
        .map((item) => item.route.replace(`/docs/${lib.id}/`, ''));
      const dataIds = (v21DatasetsByLibrary[lib.id] ?? []).map((doc) => doc.id);

      const navIdSet = new Set(navIds);
      const dataIdSet = new Set(dataIds);

      for (const id of dataIds) {
        if (!navIdSet.has(id)) {
          mismatches.push(`${lib.id}: dataset entry "${id}" is excluded from v21 nav`);
        }
      }
      for (const id of navIds) {
        if (!dataIdSet.has(id)) {
          mismatches.push(`${lib.id}: v21 nav item "${id}" is missing from v21 dataset`);
        }
      }
    }

    expect(mismatches).toEqual([]);
  });

  it('ensures every v21 hasFn item with a v22 fnVersion defines fnVersion in v21 data and no non-hasFn v21 item defines fnVersion', () => {
    const v21NavLibraries = getNavLibrariesForVersion(AngularVersion.v21);
    const mismatches: string[] = [];

    for (const lib of v21NavLibraries) {
      const v21ById = new Map((v21DatasetsByLibrary[lib.id] ?? []).map((doc) => [doc.id, doc]));
      const v22ById = new Map((v22DatasetsByLibrary[lib.id] ?? []).map((doc) => [doc.id, doc]));

      for (const section of lib.sections) {
        for (const item of section.items) {
          const id = item.route.replace(`/docs/${lib.id}/`, '');
          const v21Doc = v21ById.get(id);
          const v22Doc = v22ById.get(id);

          if (!v21Doc) {
            continue;
          }

          if (item.hasFn && (v22Doc?.fnVersion || v21Doc.symbolKind === 'service')) {
            if (!v21Doc.fnVersion) {
              mismatches.push(
                `${lib.id}/${id}: marked hasFn in v21 nav but missing fnVersion in v21 data`,
              );
            }
          }

          if (!item.hasFn && v21Doc.fnVersion) {
            mismatches.push(
              `${lib.id}/${id}: defines fnVersion "${v21Doc.fnVersion.name}" in v21 data but hasFn is false in v21 nav`,
            );
          }
        }
      }
    }

    expect(mismatches).toEqual([]);
  });
});
