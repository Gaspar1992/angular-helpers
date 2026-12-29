import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  buildStackBlitzPayload,
  isRunnableComponentSnippet,
  validateRunnableComponentSnippet,
} from '../../demo/shared/stackblitz-payload';
import type { ServiceDoc } from '../models/doc-meta.model';
import { resolveDocStackBlitzProviders } from '../utils/stackblitz-providers';
import { PACKAGES } from '../../core/config/packages.data';
import { DISCOVERED_PACKAGES } from '../../core/config/packages-registry.generated';
import { DOCS_ROUTES } from '../docs.routes';
import { DOCS_NAV_LIBRARIES } from '../config/docs-nav.data';
import { PACKAGE_COMPATIBILITY_MATRIX } from '../config/getting-started.data';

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

  it('v21/ai excludes v22-only @angular-helpers/ai/webmcp entries', () => {
    expect(AI_SERVICES.some((s) => s.importPath === '@angular-helpers/ai/webmcp')).toBe(true);
    expect(V21_AI_SERVICES.some((s) => s.importPath === '@angular-helpers/ai/webmcp')).toBe(false);
    expect(V21_AI_SERVICES.some((s) => s.id === 'inject-language-model')).toBe(true);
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
});
