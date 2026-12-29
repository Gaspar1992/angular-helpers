import type { Routes } from '@angular/router';
import { docsDetailTitleResolver, serviceDetailResolver } from './services/service-detail.resolver';
import { overviewResolver } from './services/overview.resolver';

export const DOCS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./layout/docs-layout.component').then((m) => m.DocsLayoutComponent),
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./pages/docs-landing/docs-landing.component').then((m) => m.DocsLandingComponent),
        title: 'Documentation — Angular Helpers',
      },
      {
        path: 'getting-started',
        loadComponent: () =>
          import('./pages/getting-started/getting-started.component').then(
            (m) => m.GettingStartedComponent,
          ),
        title: 'Getting Started — Angular Helpers',
      },
      {
        path: 'api',
        loadComponent: () =>
          import('./pages/api-explorer/api-explorer.component').then((m) => m.ApiExplorerComponent),
        title: 'API Explorer — Angular Helpers',
      },
      {
        path: 'core',
        loadComponent: () =>
          import('./feature/unified-overview/unified-overview.component').then(
            (m) => m.UnifiedOverviewComponent,
          ),
        resolve: { config: overviewResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: '@angular-helpers/core — Angular Helpers',
      },
      {
        path: 'core/:entry',
        loadComponent: () =>
          import('./feature/unified-service-detail/unified-service-detail.component').then(
            (m) => m.UnifiedServiceDetailComponent,
          ),
        resolve: { config: serviceDetailResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: docsDetailTitleResolver,
      },
      {
        path: 'browser-web-apis',
        loadComponent: () =>
          import('./feature/unified-overview/unified-overview.component').then(
            (m) => m.UnifiedOverviewComponent,
          ),
        resolve: { config: overviewResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: '@angular-helpers/browser-web-apis — Angular Helpers',
      },
      {
        path: 'browser-web-apis/:service',
        loadComponent: () =>
          import('./feature/unified-service-detail/unified-service-detail.component').then(
            (m) => m.UnifiedServiceDetailComponent,
          ),
        resolve: { config: serviceDetailResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: docsDetailTitleResolver,
      },
      {
        path: 'security',
        loadComponent: () =>
          import('./feature/unified-overview/unified-overview.component').then(
            (m) => m.UnifiedOverviewComponent,
          ),
        resolve: { config: overviewResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: '@angular-helpers/security — Angular Helpers',
      },
      {
        path: 'security/:service',
        loadComponent: () =>
          import('./feature/unified-service-detail/unified-service-detail.component').then(
            (m) => m.UnifiedServiceDetailComponent,
          ),
        resolve: { config: serviceDetailResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: docsDetailTitleResolver,
      },
      {
        path: 'worker-http',
        loadComponent: () =>
          import('./feature/unified-overview/unified-overview.component').then(
            (m) => m.UnifiedOverviewComponent,
          ),
        resolve: { config: overviewResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: '@angular-helpers/worker-http — Angular Helpers',
      },
      {
        path: 'worker-http/:entry',
        loadComponent: () =>
          import('./feature/unified-service-detail/unified-service-detail.component').then(
            (m) => m.UnifiedServiceDetailComponent,
          ),
        resolve: { config: serviceDetailResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: docsDetailTitleResolver,
      },
      {
        path: 'storage',
        loadComponent: () =>
          import('./feature/unified-overview/unified-overview.component').then(
            (m) => m.UnifiedOverviewComponent,
          ),
        resolve: { config: overviewResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: '@angular-helpers/storage — Angular Helpers',
      },
      {
        path: 'storage/:service',
        loadComponent: () =>
          import('./feature/unified-service-detail/unified-service-detail.component').then(
            (m) => m.UnifiedServiceDetailComponent,
          ),
        resolve: { config: serviceDetailResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: docsDetailTitleResolver,
      },
      {
        path: 'openlayers',
        loadComponent: () =>
          import('./feature/unified-overview/unified-overview.component').then(
            (m) => m.UnifiedOverviewComponent,
          ),
        resolve: { config: overviewResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: '@angular-helpers/openlayers — Angular Helpers',
      },
      {
        path: 'openlayers/:component',
        loadComponent: () =>
          import('./feature/unified-service-detail/unified-service-detail.component').then(
            (m) => m.UnifiedServiceDetailComponent,
          ),
        resolve: { config: serviceDetailResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: docsDetailTitleResolver,
      },
      {
        path: 'yjs',
        loadComponent: () =>
          import('./feature/unified-overview/unified-overview.component').then(
            (m) => m.UnifiedOverviewComponent,
          ),
        resolve: { config: overviewResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: '@angular-helpers/yjs — Angular Helpers',
      },
      {
        path: 'yjs/:service',
        loadComponent: () =>
          import('./feature/unified-service-detail/unified-service-detail.component').then(
            (m) => m.UnifiedServiceDetailComponent,
          ),
        resolve: { config: serviceDetailResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: docsDetailTitleResolver,
      },
      {
        path: 'ai',
        loadComponent: () =>
          import('./feature/unified-overview/unified-overview.component').then(
            (m) => m.UnifiedOverviewComponent,
          ),
        resolve: { config: overviewResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: '@angular-helpers/ai — Angular Helpers',
      },
      {
        path: 'ai/:entry',
        loadComponent: () =>
          import('./feature/unified-service-detail/unified-service-detail.component').then(
            (m) => m.UnifiedServiceDetailComponent,
          ),
        resolve: { config: serviceDetailResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: docsDetailTitleResolver,
      },
      {
        path: 'testing',
        loadComponent: () =>
          import('./feature/unified-overview/unified-overview.component').then(
            (m) => m.UnifiedOverviewComponent,
          ),
        resolve: { config: overviewResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: '@angular-helpers/testing — Angular Helpers',
      },
      {
        path: 'testing/:service',
        loadComponent: () =>
          import('./feature/unified-service-detail/unified-service-detail.component').then(
            (m) => m.UnifiedServiceDetailComponent,
          ),
        resolve: { config: serviceDetailResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: docsDetailTitleResolver,
      },
      {
        path: 'schematics',
        loadComponent: () =>
          import('./feature/unified-overview/unified-overview.component').then(
            (m) => m.UnifiedOverviewComponent,
          ),
        resolve: { config: overviewResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: '@angular-helpers/schematics — Angular Helpers',
      },
      {
        path: 'schematics/:entry',
        loadComponent: () =>
          import('./feature/unified-service-detail/unified-service-detail.component').then(
            (m) => m.UnifiedServiceDetailComponent,
          ),
        resolve: { config: serviceDetailResolver },
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: docsDetailTitleResolver,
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
