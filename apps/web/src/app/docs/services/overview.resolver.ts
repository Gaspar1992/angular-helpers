import type { ResolveFn } from '@angular/router';
import { getPackageReleaseChannel } from '../../core/config/release-channel';
import { resolveDocsVersion } from '../services/docs-version.service';
import type { OverviewConfig } from '../feature/unified-overview/unified-overview.component';
import { generateServiceGroups } from './overview.utils';

export async function getOverviewConfig(
  section: string,
  version: 'v21' | 'v22',
): Promise<OverviewConfig> {
  const isV21 = version === 'v21';

  switch (section) {
    case 'core': {
      const { CORE_SERVICES: coreServices } = isV21
        ? await import('../data/v21/core.data')
        : await import('../data/v22/core.data');
      const platformItems = coreServices.filter((s) => s.category === 'platform');
      const signalItems = coreServices.filter((s) => s.category === 'signals');
      const stateItems = coreServices.filter((s) => s.category === 'state');
      const formsItems = coreServices.filter((s) => s.category === 'forms');
      const routerItems = coreServices.filter((s) => s.category === 'router');
      const rxjsInteropItems = coreServices.filter((s) => s.category === 'rxjs-interop');
      const workerItems = coreServices.filter((s) => s.category === 'workers');
      const groups = [
        {
          label: 'Platform & DI',
          icon: '🖥️',
          filterId: 'platform',
          items: platformItems,
        },
        {
          label: 'Signal Primitives',
          icon: '⚡',
          filterId: 'signals',
          items: signalItems,
        },
        {
          label: 'Signal State (@angular-helpers/core/state)',
          icon: '🧠',
          filterId: 'state',
          items: stateItems,
        },
        {
          label: 'Reactive Forms (@angular-helpers/core/forms)',
          icon: '📝',
          filterId: 'forms',
          items: formsItems,
        },
        {
          label: 'Router Signals (@angular-helpers/core/router)',
          icon: '🧭',
          filterId: 'router',
          items: routerItems,
        },
        {
          label: 'RxJS Interop (@angular-helpers/core/rxjs-interop)',
          icon: '🔁',
          filterId: 'rxjs-interop',
          items: rxjsInteropItems,
        },
        {
          label: 'Workers & Transferables',
          icon: '⚙️',
          filterId: 'workers',
          items: workerItems,
        },
      ].filter((group) => group.items.length > 0);
      const entryPointFilters = [
        { id: 'all', label: 'All', count: coreServices.length },
        ...(platformItems.length > 0
          ? [{ id: 'platform', label: 'Platform & DI', count: platformItems.length }]
          : []),
        ...(signalItems.length > 0
          ? [{ id: 'signals', label: 'Signals', count: signalItems.length }]
          : []),
        ...(stateItems.length > 0
          ? [{ id: 'state', label: 'State (/state)', count: stateItems.length }]
          : []),
        ...(formsItems.length > 0
          ? [{ id: 'forms', label: 'Forms (/forms)', count: formsItems.length }]
          : []),
        ...(routerItems.length > 0
          ? [{ id: 'router', label: 'Router (/router)', count: routerItems.length }]
          : []),
        ...(rxjsInteropItems.length > 0
          ? [{ id: 'rxjs-interop', label: 'RxJS (/rxjs-interop)', count: rxjsInteropItems.length }]
          : []),
        ...(workerItems.length > 0
          ? [{ id: 'workers', label: 'Workers', count: workerItems.length }]
          : []),
      ];
      return {
        packageName: 'core',
        npmPackage: '@angular-helpers/core',
        lead: 'Shared primitives used across all Angular Helpers packages — reactive signal operators, lightweight signal state, Reactive Forms and Router signal bridges, optional RxJS interop, platform detection, Transferable helpers, and Worker pooling.',
        entryPointFilters: entryPointFilters.length > 1 ? entryPointFilters : undefined,
        providerExample: `import { debouncedSignal, injectPlatform, injectWorkerPool } from '@angular-helpers/core';
import { signalState, patchState, withStorageSync } from '@angular-helpers/core/state';

// No provider setup required — all utilities are standalone functions.
// pnpm add @angular-helpers/core`,
        serviceGroups: groups,
      };
    }
    case 'browser-web-apis': {
      const { BROWSER_WEB_APIS_SERVICES: browserWebApisServices } = isV21
        ? await import('../data/v21/browser-web-apis.data')
        : await import('../data/v22/browser-web-apis.data');
      return {
        packageName: 'browser-web-apis',
        npmPackage: '@angular-helpers/browser-web-apis',
        lead: 'Angular services for structured, secure, and reactive access to Browser Web APIs.',
        providerExample: `import { provideBrowserWebApis, withCamera, withGeolocation } from '@angular-helpers/browser-web-apis';
  
  bootstrapApplication(AppComponent, {
    providers: [
      provideBrowserWebApis(withCamera(), withGeolocation()),
    ],
  });`,
        serviceGroups: generateServiceGroups(browserWebApisServices),
      };
    }
    case 'security': {
      const { SECURITY_SERVICES: securityServices } = isV21
        ? await import('../data/v21/security.data')
        : await import('../data/v22/security.data');
      return {
        packageName: 'security',
        npmPackage: '@angular-helpers/security',
        lead: 'Security-focused Angular services for validation, crypto, and safe storage.',
        providerExample: `import { provideSecurity, withRegexSecurity, withWebCrypto } from '@angular-helpers/security';
  
  bootstrapApplication(AppComponent, {
    providers: [
      provideSecurity(withRegexSecurity(), withWebCrypto()),
    ],
  });`,
        serviceGroups: [
          {
            label: 'Security Services',
            icon: '🔐',
            items: securityServices,
          },
        ],
      };
    }
    case 'worker-http': {
      const { WORKER_HTTP_ENTRIES: workerHttpEntries } = isV21
        ? await import('../data/v21/worker-http.data')
        : await import('../data/v22/worker-http.data');
      return {
        packageName: 'worker-http',
        npmPackage: '@angular-helpers/worker-http',
        lead: 'HTTP client for Web Workers with interceptors, retry logic, and caching.',
        providerExample: `import { provideWorkerHttpClient } from '@angular-helpers/worker-http/backend';
  
  bootstrapApplication(AppComponent, {
    providers: [
      provideWorkerHttpClient({
        workerUrl: new URL('./workers/http-api.worker', import.meta.url),
      }),
    ],
  });`,
        serviceGroups: [
          {
            label: 'Entry Points',
            icon: '⚙',
            items: workerHttpEntries,
          },
        ],
      };
    }
    case 'storage': {
      const { STORAGE_SERVICES: storageServices } = isV21
        ? await import('../data/v21/storage.data')
        : await import('../data/v22/storage.data');
      return {
        packageName: 'storage',
        npmPackage: '@angular-helpers/storage',
        lead: 'High-performance, client-side, encrypted, and dynamically compressed reactive state and storage utilities.',
        providerExample: `import { STORAGE_TRANSPORT, LocalStorageTransport } from '@angular-helpers/storage';
  
  bootstrapApplication(AppComponent, {
    providers: [
      // Provide the default storage transport
      { provide: STORAGE_TRANSPORT, useClass: LocalStorageTransport }
    ],
  });`,
        serviceGroups: [
          {
            label: 'Core Primitives',
            icon: '💾',
            items: storageServices.filter(
              (s) =>
                s.id.startsWith('inject-') ||
                s.id === 'storage-resource' ||
                s.id === 'offline-sync',
            ),
          },
          {
            label: 'Transports & Protocols',
            icon: '⚙',
            items: storageServices.filter(
              (s) =>
                !s.id.startsWith('inject-') &&
                s.id !== 'storage-resource' &&
                s.id !== 'offline-sync',
            ),
          },
        ],
      };
    }
    case 'openlayers': {
      const { OPENLAYERS_SERVICES: openlayersServices } = isV21
        ? await import('../data/v21/openlayers.data')
        : await import('../data/v22/openlayers.data');
      return {
        packageName: 'openlayers',
        npmPackage: '@angular-helpers/openlayers',
        lead: 'Modern Angular wrapper for OpenLayers with modular architecture and standalone components.',
        providerExample: `import { OlMapComponent, OlTileLayerComponent } from '@angular-helpers/openlayers';
  
  @Component({
    imports: [OlMapComponent, OlTileLayerComponent],
    template: \`
      <ol-map [center]="[0, 0]" [zoom]="2">
        <ol-tile-layer source="osm" />
      </ol-map>
    \`,
  })
  export class MapComponent {}`,
        serviceGroups: generateServiceGroups(openlayersServices),
      };
    }
    case 'yjs': {
      const { YJS_SERVICES: yjsServices } = isV21
        ? await import('../data/v21/yjs.data')
        : await import('../data/v22/yjs.data');
      return {
        packageName: 'yjs',
        npmPackage: '@angular-helpers/yjs',
        lead: 'Bidirectional Angular Signal bindings for Yjs CRDT real-time collaborative state.',
        providerExample: `import { yjsSignal, YjsDocService } from '@angular-helpers/yjs';
  
  const yjs = inject(YjsDocService);
  const yMap = yjs.doc.getMap('doc');
  const title = yjsSignal(yMap, { key: 'title' });`,
        serviceGroups: [
          {
            label: 'Signals & State',
            icon: '🔄',
            items: yjsServices,
          },
        ],
      };
    }
    case 'ai': {
      const { AI_SERVICES: aiServices } = isV21
        ? await import('../data/v21/ai.data')
        : await import('../data/v22/ai.data');
      const promptItems = aiServices.filter((s) => s.category === 'prompt-api');
      const providerItems = aiServices.filter((s) => s.category === 'ai-providers');
      const taskItems = aiServices.filter((s) => s.category === 'ai-tasks');
      const testingItems = aiServices.filter((s) => s.category === 'ai-testing');
      const webmcpItems = aiServices.filter((s) => s.category === 'webmcp');
      const entryPointCount = new Set(aiServices.map((s) => s.importPath)).size;
      const groups = [
        {
          label: 'Prompt API & Routing',
          icon: '✨',
          filterId: 'prompt-api',
          items: promptItems,
        },
        {
          label: 'Providers',
          icon: '🌐',
          filterId: 'ai-providers',
          items: providerItems,
        },
        {
          label: 'Built-in AI Tasks',
          icon: '🧩',
          filterId: 'ai-tasks',
          items: taskItems,
        },
        {
          label: 'Testing',
          icon: '🧪',
          filterId: 'ai-testing',
          items: testingItems,
        },
        {
          label: 'WebMCP Tool Bridging',
          icon: '🔌',
          filterId: 'webmcp',
          badge: 'Angular v22',
          items: webmcpItems,
        },
      ].filter((group) => group.items.length > 0);
      const entryPointFilters = [
        { id: 'all', label: 'All', count: aiServices.length },
        ...(promptItems.length > 0
          ? [{ id: 'prompt-api', label: 'Prompt API', count: promptItems.length }]
          : []),
        ...(providerItems.length > 0
          ? [{ id: 'ai-providers', label: 'Providers', count: providerItems.length }]
          : []),
        ...(taskItems.length > 0
          ? [{ id: 'ai-tasks', label: 'Tasks', count: taskItems.length }]
          : []),
        ...(testingItems.length > 0
          ? [{ id: 'ai-testing', label: 'Testing', count: testingItems.length }]
          : []),
        ...(webmcpItems.length > 0
          ? [{ id: 'webmcp', label: 'WebMCP (v22+)', count: webmcpItems.length }]
          : []),
      ];
      const aiReleaseChannel = getPackageReleaseChannel('ai');
      return {
        packageName: 'ai',
        npmPackage: '@angular-helpers/ai',
        releaseChannel: aiReleaseChannel,
        lead: 'Unified browser-native AI utilities for Angular 20–22: inbound LLM prompting, Built-in AI task primitives with pluggable fallbacks, deterministic testing harnesses, and outbound WebMCP tool bridging.',
        compatibilityChips: [
          ...(aiReleaseChannel === 'next' ? ['Prerelease (@next)'] : []),
          'Angular v20–v22',
          isV21 ? `${entryPointCount} Entry Points (v21)` : `${entryPointCount} Entry Points`,
          'SSR & Zoneless Safe',
        ],
        entryPointFilters: entryPointFilters.length > 1 ? entryPointFilters : undefined,
        providerExample: isV21
          ? `import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';

bootstrapApplication(AppComponent, {
  providers: [
    provideAi(withBuiltInPrompt(), withToolRegistry()),
  ],
});`
          : `import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';
import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';

bootstrapApplication(AppComponent, {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withToolRegistry(),
      withWebMcpBridge(),
    ),
  ],
});`,
        serviceGroups: groups,
      };
    }
    case 'testing': {
      const { TESTING_SERVICES: testingServices } = isV21
        ? await import('../data/v21/testing.data')
        : await import('../data/v22/testing.data');
      return {
        packageName: 'testing',
        npmPackage: '@angular-helpers/testing',
        lead: 'Lightweight testing utilities, headless browser mocks, and spy-backed providers for modern Angular.',
        providerExample: `import { render, provideMockService, setupHeadlessBrowserMocks } from '@angular-helpers/testing';

// Vitest / Jest setup
setupHeadlessBrowserMocks();

const { getByText } = await render(MyComponent, {
  providers: [provideMockService(MyService)],
});`,
        serviceGroups: [
          {
            label: 'Testing Primitives',
            icon: '🧪',
            items: testingServices,
          },
        ],
      };
    }
    case 'schematics': {
      const { SCHEMATICS_SERVICES: schematicsServices } = isV21
        ? await import('../data/v21/schematics.data')
        : await import('../data/v22/schematics.data');
      return {
        packageName: 'schematics',
        npmPackage: '@angular-helpers/schematics',
        lead: 'Angular CLI schematics for ng-add onboarding, typed Browser Web API wrapper services, and zoneless signal stores.',
        providerExample: `ng add @angular-helpers/schematics`,
        providerLanguage: 'bash',
        providerFilename: 'terminal',
        serviceGroups: [
          {
            label: 'Generators',
            icon: '🛠️',
            items: schematicsServices,
          },
        ],
      };
    }
    default:
      return {
        packageName: section,
        npmPackage: `@angular-helpers/${section}`,
        lead: '',
        providerExample: '',
        serviceGroups: [],
      };
  }
}

export const overviewResolver: ResolveFn<OverviewConfig> = (route) => {
  const version = resolveDocsVersion(route.queryParamMap);
  const section = route.url[0]?.path ?? 'browser-web-apis';
  return getOverviewConfig(section, version);
};
