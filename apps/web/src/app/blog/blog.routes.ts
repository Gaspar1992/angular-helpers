import { inject } from '@angular/core';
import type { CanActivateFn, ResolveFn, Routes } from '@angular/router';
import { LocaleService } from '../core/services/locale.service';
import { BLOG_POSTS } from './config/posts.data';

export const blogLocaleMetadataGuard: CanActivateFn = () => {
  inject(LocaleService).registerBlogLocaleMetadata(BLOG_POSTS);
  return true;
};

export const blogPostTitleResolver: ResolveFn<string> = (route) => {
  const slug = route.paramMap.get('slug');
  const post = BLOG_POSTS.find((entry) => entry.slug === slug);
  return post ? `${post.title} — Angular Helpers` : 'Article not found — Angular Helpers';
};

export const BLOG_ROUTES: Routes = [
  {
    path: '',
    canActivate: [blogLocaleMetadataGuard],
    loadComponent: () => import('./blog.component').then((m) => m.BlogComponent),
    title: 'Blog — Angular Helpers',
  },
  {
    path: ':slug',
    canActivate: [blogLocaleMetadataGuard],
    loadChildren: () =>
      import('./feature/blog-post/blog-post.routes').then((m) => m.BLOG_POST_ROUTES),
    runGuardsAndResolvers: 'always',
    title: blogPostTitleResolver,
  },
];

export const ES_BLOG_ROUTES: Routes = [
  {
    path: '',
    canActivate: [blogLocaleMetadataGuard],
    loadComponent: () => import('./blog.component').then((m) => m.BlogComponent),
    data: { defaultLang: 'es' },
    title: 'Blog — Artículos Técnicos e Ingeniería — Angular Helpers',
  },
];
