import type { Routes } from '@angular/router';
import { blogPostResolver } from '../../services/blog-post.resolver';

export const BLOG_POST_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./blog-post.component').then((m) => m.BlogPostComponent),
    resolve: { post: blogPostResolver },
    runGuardsAndResolvers: 'always',
  },
];
