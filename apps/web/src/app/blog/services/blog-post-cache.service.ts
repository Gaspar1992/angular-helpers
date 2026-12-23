import { Injectable } from '@angular/core';
import type { BlogPostData } from './blog-post.resolver';

@Injectable({ providedIn: 'root' })
export class BlogPostCacheService {
  private readonly cache = new Map<string, BlogPostData>();

  get(slug: string): BlogPostData | undefined {
    return this.cache.get(slug);
  }

  set(slug: string, post: BlogPostData): void {
    this.cache.set(slug, post);
  }

  has(slug: string): boolean {
    return this.cache.has(slug);
  }

  clear(): void {
    this.cache.clear();
  }
}
