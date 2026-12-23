import type { ResolveFn, Routes } from '@angular/router';
import { BLOG_POSTS } from './config/posts.data';
import { blogPostResolver } from './services/blog-post.resolver';

export const blogPostTitleResolver: ResolveFn<string> = (route) => {
  const slug = route.paramMap.get('slug');
  const post = BLOG_POSTS.find((entry) => entry.slug === slug);
  return post ? `${post.title} — Angular Helpers` : 'Article not found — Angular Helpers';
};

export const BLOG_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./blog.component').then((m) => m.BlogComponent),
    title: 'Blog — Angular Helpers',
  },
  {
    path: ':slug',
    loadComponent: () =>
      import('./feature/blog-post/blog-post.component').then((m) => m.BlogPostComponent),
    resolve: { post: blogPostResolver },
    runGuardsAndResolvers: 'always',
    title: blogPostTitleResolver,
  },
];
