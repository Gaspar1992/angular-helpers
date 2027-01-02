import type { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./home/home.component').then((m) => m.HomeComponent),
    title: 'Angular Helpers',
  },
  {
    path: 'es',
    loadComponent: () => import('./es/es-home.component').then((m) => m.EsHomeComponent),
    title: 'Angular Helpers en Español',
  },
  {
    path: 'es/blog',
    loadChildren: () => import('./blog/blog.routes').then((m) => m.ES_BLOG_ROUTES),
  },
  {
    path: 'demo',
    loadChildren: () => import('./demo/demo.routes').then((m) => m.DEMO_ROUTES),
  },
  {
    path: 'docs',
    loadChildren: () => import('./docs/docs.routes').then((m) => m.DOCS_ROUTES),
  },
  {
    path: 'blog',
    loadChildren: () => import('./blog/blog.routes').then((m) => m.BLOG_ROUTES),
  },
  {
    path: 'studio',
    loadChildren: () => import('./studio/studio.routes').then((m) => m.STUDIO_ROUTES),
  },
  {
    path: '404',
    loadComponent: () =>
      import('./shared/components/not-found/not-found.component').then((m) => m.NotFoundComponent),
    title: 'Not Found — Angular Helpers',
  },
  {
    path: '**',
    loadComponent: () =>
      import('./shared/components/not-found/not-found.component').then((m) => m.NotFoundComponent),
    title: 'Not Found — Angular Helpers',
  },
];
