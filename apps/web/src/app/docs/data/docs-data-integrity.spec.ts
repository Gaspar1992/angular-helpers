import { describe, it, expect } from 'vitest';
import {
  buildStackBlitzPayload,
  isRunnableComponentSnippet,
  validateRunnableComponentSnippet,
} from '../../demo/shared/stackblitz-payload';
import type { ServiceDoc } from '../models/doc-meta.model';
import { resolveDocStackBlitzProviders } from '../utils/stackblitz-providers';

import { BROWSER_WEB_APIS_SERVICES } from './browser-web-apis.data';
import { CORE_SERVICES } from './core.data';
import { OPENLAYERS_SERVICES } from './openlayers.data';
import { SCHEMATICS_SERVICES } from './schematics.data';
import { SECURITY_SERVICES } from './security.data';
import { STORAGE_SERVICES } from './storage.data';
import { TESTING_SERVICES } from './testing.data';
import { WORKER_HTTP_ENTRIES } from './worker-http.data';
import { YJS_SERVICES } from './yjs.data';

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
  { label: 'v22/browser-web-apis', services: BROWSER_WEB_APIS_SERVICES },
  { label: 'v22/core', services: CORE_SERVICES },
  { label: 'v22/openlayers', services: OPENLAYERS_SERVICES },
  { label: 'v22/schematics', services: SCHEMATICS_SERVICES },
  { label: 'v22/security', services: SECURITY_SERVICES },
  { label: 'v22/storage', services: STORAGE_SERVICES },
  { label: 'v22/testing', services: TESTING_SERVICES },
  { label: 'v22/worker-http', services: WORKER_HTTP_ENTRIES },
  { label: 'v22/yjs', services: YJS_SERVICES },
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
      for (const service of services) {
        if (service.scope !== 'provided' || PURE_DOM_SIGNAL_IDS.has(service.id)) {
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
        }
      }
    }

    expect(missingProviders).toEqual([]);
  });
});
