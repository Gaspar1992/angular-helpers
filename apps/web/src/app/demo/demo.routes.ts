import type { Routes } from '@angular/router';
import { provideAiDemo } from './ai/ai-demo-fallback.provider';
import { formatDemoDocumentTitle } from './config/demo.config';
import { demoSeoResolver } from './services/demo-seo.resolver';

export const DEMO_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./demo-layout/demo-layout.component').then((m) => m.DemoLayoutComponent),
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./demo-home/demo-home.component').then((m) => m.DemoHomeComponent),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo'),
      },
      {
        path: 'browser-apis',
        loadChildren: () =>
          import('./browser-apis/browser-apis.routes').then((m) => m.BROWSER_APIS_ROUTES),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/browser-apis'),
      },
      {
        path: 'browser-web-apis',
        redirectTo: 'browser-apis',
        pathMatch: 'full',
      },
      {
        path: 'security',
        loadChildren: () =>
          import('./security/security.routes').then((m) => m.SECURITY_DEMO_ROUTES),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/security'),
      },
      {
        path: 'security-utilities',
        loadChildren: () =>
          import('./security/security.routes').then((m) => m.SECURITY_UTILITIES_ROUTES),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/security-utilities'),
      },
      {
        path: 'security-signal-forms',
        loadChildren: () =>
          import('./security/security.routes').then((m) => m.SECURITY_SIGNAL_FORMS_ROUTES),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/security-signal-forms'),
      },
      {
        path: 'worker-http',
        loadComponent: () =>
          import('./worker-http/worker-http-demo.component').then((m) => m.WorkerHttpDemoComponent),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/worker-http'),
      },
      {
        path: 'worker-http-benchmark',
        loadComponent: () =>
          import('./worker-http-benchmark/worker-http-benchmark.component').then(
            (m) => m.WorkerHttpBenchmarkComponent,
          ),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/worker-http-benchmark'),
      },
      {
        path: 'openlayers',
        loadChildren: () =>
          import('./openlayers/openlayers.routes').then((m) => m.OPENLAYERS_DEMO_ROUTES),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/openlayers'),
      },
      {
        path: 'library-services',
        loadChildren: () =>
          import('./security/security.routes').then((m) => m.LIBRARY_SERVICES_ROUTES),
        title: 'QA System Harness — Demo',
      },
      {
        path: 'storage',
        loadComponent: () =>
          import('./storage/storage-demo.component').then((m) => m.StorageDemoComponent),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/storage'),
      },
      {
        path: 'yjs',
        loadComponent: () => import('./yjs/yjs-demo.component').then((m) => m.YjsDemoComponent),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/yjs'),
      },
      {
        path: 'ai',
        providers: [provideAiDemo()],
        loadComponent: () => import('./ai/ai-demo.component').then((m) => m.AiDemoComponent),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/ai'),
      },
      {
        path: 'core',
        loadComponent: () => import('./core/core-demo.component').then((m) => m.CoreDemoComponent),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/core'),
      },
      {
        path: 'testing',
        loadComponent: () =>
          import('./testing/testing-demo.component').then((m) => m.TestingDemoComponent),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/testing'),
      },
      {
        path: 'schematics',
        loadComponent: () =>
          import('./schematics/schematics-demo.component').then((m) => m.SchematicsDemoComponent),
        resolve: { seo: demoSeoResolver },
        title: formatDemoDocumentTitle('/demo/schematics'),
      },
      {
        path: '**',
        loadComponent: () =>
          import('../shared/components/not-found/not-found.component').then(
            (m) => m.NotFoundComponent,
          ),
        title: 'Not Found — Angular Helpers',
        data: { scoped: true },
      },
    ],
  },
];
