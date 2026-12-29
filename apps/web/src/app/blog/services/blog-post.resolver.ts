import { isPlatformServer, Location } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { inject, makeStateKey, PLATFORM_ID, TransferState } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { type ResolveFn, ActivatedRouteSnapshot } from '@angular/router';
import { catchError, of, switchMap, type Observable } from 'rxjs';
import {
  SeoService,
  getPackageSpotlightImage,
  getSpotlightImageBySlug,
} from '../../core/services/seo.service';
import { BLOG_POSTS } from '../config/posts.data';
import type { BlogPost } from '../models/blog-post.model';
import { resolveRelatedPackage } from '../utils/resolve-related-package';
import { BlogPostCacheService } from './blog-post-cache.service';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface BlogTocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

const ALLOWED_TAGS = new Set([
  'a',
  'abbr',
  'b',
  'blockquote',
  'br',
  'button',
  'code',
  'del',
  'details',
  'div',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'li',
  'ol',
  'p',
  'pre',
  's',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'ul',
]);

const GLOBAL_ALLOWED_ATTRS = new Set(['class', 'id', 'title', 'role', 'aria-label', 'aria-hidden']);
const TAG_ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel']),
  button: new Set(['type']),
  div: new Set(['tabindex']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading']),
  pre: new Set(['tabindex']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan', 'scope']),
};
const BLOCKED_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
]);

function isSafeUrl(value: string): boolean {
  // oxlint-disable-next-line no-control-regex -- strip ASCII control characters to prevent obfuscated javascript: URLs
  const normalized = value.replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase();
  if (!normalized || normalized.startsWith('#') || normalized.startsWith('/')) {
    return true;
  }
  const colonIdx = normalized.indexOf(':');
  const slashIdx = normalized.indexOf('/');
  if (colonIdx === -1 || (slashIdx !== -1 && slashIdx < colonIdx)) {
    return true;
  }
  return (
    normalized.startsWith('https://') ||
    normalized.startsWith('http://') ||
    normalized.startsWith('mailto:') ||
    normalized.startsWith('tel:')
  );
}

function findTagEnd(html: string, start: number): number {
  let quote: '"' | "'" | null = null;
  for (let idx = start; idx < html.length; idx++) {
    const ch = html[idx];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return idx;
    }
  }
  return -1;
}

/**
 * Deterministic, SSR-safe allowlist HTML sanitizer for rendered Markdown blog posts.
 * Drops blocked container elements and strips disallowed tags, event handlers, and unsafe URLs.
 */
export function sanitizeBlogHtml(html: string): string {
  const out: string[] = [];
  let i = 0;
  let skipUntilTag: string | null = null;

  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      if (!skipUntilTag) out.push(html.slice(i));
      break;
    }

    if (lt > i && !skipUntilTag) {
      out.push(html.slice(i, lt));
    }

    const gt = findTagEnd(html, lt + 1);
    if (gt === -1) break;

    const rawTag = html.slice(lt + 1, gt).trim();
    i = gt + 1;

    if (!rawTag || rawTag.startsWith('!')) continue;

    const isClosing = rawTag.startsWith('/');
    const tagBody = isClosing ? rawTag.slice(1).trim() : rawTag;
    const spaceIdx = tagBody.search(/[\s/]/);
    const tagName = (spaceIdx === -1 ? tagBody : tagBody.slice(0, spaceIdx)).toLowerCase();

    if (skipUntilTag) {
      if (isClosing && tagName === skipUntilTag) {
        skipUntilTag = null;
      }
      continue;
    }

    if (!isClosing && BLOCKED_CONTENT_TAGS.has(tagName)) {
      if (!rawTag.endsWith('/')) {
        skipUntilTag = tagName;
      }
      continue;
    }

    if (!ALLOWED_TAGS.has(tagName)) {
      continue;
    }

    if (isClosing) {
      out.push(`</${tagName}>`);
      continue;
    }

    const attrPart = spaceIdx === -1 ? '' : tagBody.slice(spaceIdx).replace(/\/$/, '').trim();
    const safeAttrs: string[] = [];
    const attrRegex =
      /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let match: RegExpExecArray | null;
    while ((match = attrRegex.exec(attrPart)) !== null) {
      const attrName = match[1].toLowerCase();
      if (attrName.startsWith('on')) continue;
      const allowedForTag = TAG_ALLOWED_ATTRS[tagName];
      if (!GLOBAL_ALLOWED_ATTRS.has(attrName) && !allowedForTag?.has(attrName)) continue;

      const attrVal = match[2] ?? match[3] ?? match[4] ?? '';
      if (attrName === 'tabindex') {
        if (attrVal.trim() !== '0') continue;
        safeAttrs.push('tabindex="0"');
      } else if ((attrName === 'href' || attrName === 'src') && !isSafeUrl(attrVal)) {
        safeAttrs.push(`${attrName}="#"`);
      } else {
        safeAttrs.push(`${attrName}="${escapeHtml(attrVal)}"`);
      }
    }

    const attrString = safeAttrs.length > 0 ? ` ${safeAttrs.join(' ')}` : '';
    out.push(`<${tagName}${attrString}>`);
  }

  return out.join('');
}

export interface BlogPostData {
  meta: BlogPost;
  html: SafeHtml | string;
  readingTimeMinutes?: number;
  toc?: BlogTocItem[];
}

export function parseFrontmatter(raw: string): { meta: Partial<BlogPost>; body: string } {
  const match = raw.match(/^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw };

  const yamlBlock = match[1];
  const body = match[2];
  const meta: Partial<BlogPost> = {};
  const lines = yamlBlock.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const rawKey = line.slice(0, colonIdx).trim();
    const rawValue = line.slice(colonIdx + 1).trim();

    if (rawKey === 'tags') {
      if (rawValue === '') {
        const listTags: string[] = [];
        if (idx + 1 < lines.length && /^\s*\[/.test(lines[idx + 1])) {
          const bracketLines: string[] = [];
          while (idx + 1 < lines.length) {
            idx++;
            bracketLines.push(lines[idx].trim());
            if (lines[idx].includes(']')) break;
          }
          const inner = bracketLines.join(' ').replace(/^\[|\]$/g, '');
          meta.tags = inner
            .split(',')
            .map((t) =>
              t
                .trim()
                .replace(/^['"]|['"]$/g, '')
                .trim(),
            )
            .filter(Boolean);
        } else {
          while (idx + 1 < lines.length && /^\s*-\s+/.test(lines[idx + 1])) {
            idx++;
            const tag = lines[idx]
              .replace(/^\s*-\s+/, '')
              .trim()
              .replace(/^['"]|['"]$/g, '')
              .trim();
            if (tag) {
              listTags.push(tag);
            }
          }
          meta.tags = listTags;
        }
      } else {
        const inner = rawValue.replace(/^\[|\]$/g, '');
        meta.tags = inner
          .split(',')
          .map((t) =>
            t
              .trim()
              .replace(/^['"]|['"]$/g, '')
              .trim(),
          )
          .filter(Boolean);
      }
      continue;
    }

    const cleanVal = rawValue.replace(/^['"]|['"]$/g, '');
    if (rawKey === 'date' && !meta.publishedAt) {
      meta.publishedAt = cleanVal;
    } else if (rawKey === 'description' && !meta.excerpt) {
      meta.excerpt = cleanVal;
    } else {
      (meta as Record<string, unknown>)[rawKey] = cleanVal;
    }
  }

  return { meta, body };
}

export interface SerializedBlogPostData {
  meta: BlogPost;
  html: string;
  readingTimeMinutes: number;
  toc: BlogTocItem[];
}

export interface FetchBlogPostOptions {
  cache?: BlogPostCacheService;
  transferState?: TransferState;
  isServer?: boolean;
  loadParser?: () => Promise<typeof import('./blog-markdown-parser')>;
  prepareInternalUrl?: (path: string) => string;
}

export function createBlogPostStateKey(slug: string) {
  return makeStateKey<SerializedBlogPostData>(`blog-post:${slug}`);
}

function updateBlogPostSeo(seo: SeoService, slug: string, meta: BlogPost): void {
  const canonicalUrl = `https://gaspar1992.github.io/angular-helpers/blog/${encodeURIComponent(slug)}`;
  const authorName = 'Gaspar Rodriguez';
  const isSpanish = meta.lang === 'es';
  const relatedPackage = resolveRelatedPackage(meta);
  const imageAlt = `${meta.title} — Angular Helpers`;
  const spotlight =
    getSpotlightImageBySlug(meta.spotlightImage, imageAlt) ??
    getPackageSpotlightImage(relatedPackage?.name, imageAlt);
  const ogImageUrl = `https://gaspar1992.github.io/angular-helpers${spotlight?.image ?? '/og-card.png'}`;
  seo.updateMetadata({
    title: meta.title,
    description: meta.excerpt,
    keywords: meta.tags.join(', '),
    url: `/blog/${slug}`,
    type: 'article',
    locale: isSpanish ? 'es_ES' : 'en_US',
    ...spotlight,
    imageAlt: spotlight?.imageAlt ?? imageAlt,
    publishedTime: meta.publishedAt || undefined,
    author: authorName,
    tags: meta.tags,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: meta.title,
      description: meta.excerpt,
      inLanguage: isSpanish ? 'es' : 'en',
      ...(meta.publishedAt ? { datePublished: meta.publishedAt } : {}),
      url: canonicalUrl,
      mainEntityOfPage: {
        '@type': 'WebPage',
        '@id': canonicalUrl,
      },
      image: ogImageUrl,
      author: {
        '@type': 'Person',
        name: authorName,
        url: 'https://github.com/Gaspar1992',
        sameAs: ['https://github.com/Gaspar1992', 'https://www.linkedin.com/in/grodriguez1992'],
      },
      publisher: {
        '@type': 'Organization',
        name: 'Angular Helpers',
        url: 'https://gaspar1992.github.io/angular-helpers',
      },
      keywords: meta.tags,
    },
  });
}

export type BlogPostResolution =
  | { readonly status: 'found'; readonly post: BlogPostData }
  | { readonly status: 'not-found'; readonly slug: string }
  | { readonly status: 'error'; readonly slug: string; readonly error: unknown };

function isHttpNotFoundError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    (err as { status?: unknown }).status === 404
  );
}

function setBlogNotFoundSeo(seo: SeoService, slug: string): void {
  seo.updateMetadata({
    title: 'Article not found',
    description: 'The blog article you are looking for does not exist or has been moved.',
    url: slug ? `/blog/${slug}` : '/blog',
    robots: 'noindex, nofollow',
  });
}

export function fetchBlogPost(
  slug: string,
  http: HttpClient,
  sanitizer: DomSanitizer,
  seo: SeoService,
  options: FetchBlogPostOptions = {},
): Observable<BlogPostResolution> {
  if (!slug || !/^[a-z0-9-]+$/i.test(slug)) {
    setBlogNotFoundSeo(seo, slug);
    return of({ status: 'not-found', slug });
  }

  const { cache, transferState, isServer = false } = options;
  const loadParser = options.loadParser ?? (() => import('./blog-markdown-parser'));

  const cached = cache?.get(slug);
  if (cached) {
    updateBlogPostSeo(seo, slug, cached.meta);
    return of({ status: 'found', post: cached });
  }

  const stateKey = createBlogPostStateKey(slug);
  if (!isServer && transferState?.hasKey(stateKey)) {
    const transferred = transferState.get(stateKey, null);
    transferState.remove(stateKey);
    if (transferred) {
      const data: BlogPostData = {
        meta: transferred.meta,
        html: sanitizer.bypassSecurityTrustHtml(transferred.html),
        readingTimeMinutes: transferred.readingTimeMinutes,
        toc: transferred.toc,
      };
      cache?.set(slug, data);
      updateBlogPostSeo(seo, slug, data.meta);
      return of({ status: 'found', post: data });
    }
  }

  // Use relative path to work with subdirectory deployments (GitHub Pages)
  return http
    .get(`content/blog/${slug}.md`, {
      responseType: 'text',
      transferCache: false,
    })
    .pipe(
      switchMap(async (raw): Promise<BlogPostResolution> => {
        if (
          raw.trim().toLowerCase().startsWith('<!doctype html>') ||
          raw.trim().toLowerCase().startsWith('<html')
        ) {
          setBlogNotFoundSeo(seo, slug);
          return { status: 'not-found', slug };
        }

        const { meta, body } = parseFrontmatter(raw);
        const bodyWithoutLeadingH1 = body.replace(/^\s*#\s+[^\r\n]+\r?\n+/, '');
        const wordCount = bodyWithoutLeadingH1.trim().split(/\s+/).filter(Boolean).length;
        const readingTimeMinutes = Math.max(1, Math.ceil(wordCount / 220));
        const { renderMarkedWithEnhancements } = await loadParser();
        const { html: rawHtml, toc } = renderMarkedWithEnhancements(
          bodyWithoutLeadingH1,
          slug,
          options.prepareInternalUrl,
        );
        const html = sanitizeBlogHtml(rawHtml);
        const fallback = BLOG_POSTS.find((entry) => entry.slug === slug);
        const resolvedTitle = meta.title?.trim() ? meta.title : (fallback?.title ?? slug);
        const resolvedPublishedAt = meta.publishedAt?.trim()
          ? meta.publishedAt
          : (fallback?.publishedAt ?? '');
        const resolvedTags =
          meta.tags && meta.tags.length > 0 ? meta.tags : [...(fallback?.tags ?? [])];
        const resolvedExcerpt = meta.excerpt?.trim() ? meta.excerpt : (fallback?.excerpt ?? '');
        const resolvedPackage = meta.package?.trim() ? meta.package : fallback?.package;
        const resolvedSpotlightImage = meta.spotlightImage?.trim()
          ? meta.spotlightImage.trim()
          : fallback?.spotlightImage;
        const rawLang =
          typeof meta.lang === 'string' ? meta.lang.trim().toLowerCase() : fallback?.lang;
        const resolvedLang = rawLang === 'es' ? 'es' : rawLang === 'en' ? 'en' : undefined;
        const postMeta: BlogPost = {
          slug,
          title: resolvedTitle,
          publishedAt: resolvedPublishedAt,
          tags: resolvedTags,
          excerpt: resolvedExcerpt,
          ...(resolvedLang ? { lang: resolvedLang } : {}),
          ...(resolvedPackage ? { package: resolvedPackage } : {}),
          ...(resolvedSpotlightImage ? { spotlightImage: resolvedSpotlightImage } : {}),
        };
        const data: BlogPostData = {
          meta: postMeta,
          html: sanitizer.bypassSecurityTrustHtml(html),
          readingTimeMinutes,
          toc,
        };

        if (isServer && transferState) {
          transferState.set(stateKey, {
            meta: postMeta,
            html,
            readingTimeMinutes,
            toc,
          });
        }

        cache?.set(slug, data);
        updateBlogPostSeo(seo, slug, data.meta);

        return { status: 'found', post: data };
      }),
      catchError((error: unknown): Observable<BlogPostResolution> => {
        if (isHttpNotFoundError(error)) {
          setBlogNotFoundSeo(seo, slug);
          return of({ status: 'not-found', slug });
        }
        return of({ status: 'error', slug, error });
      }),
    );
}

export const blogPostResolver: ResolveFn<BlogPostResolution> = (route: ActivatedRouteSnapshot) => {
  const slug = route.paramMap.get('slug') ?? '';
  const http = inject(HttpClient);
  const sanitizer = inject(DomSanitizer);
  const seo = inject(SeoService);
  const cache = inject(BlogPostCacheService);
  const transferState = inject(TransferState);
  const platformId = inject(PLATFORM_ID);
  const location = inject(Location);
  return fetchBlogPost(slug, http, sanitizer, seo, {
    cache,
    transferState,
    isServer: isPlatformServer(platformId),
    prepareInternalUrl: (path) => location.prepareExternalUrl(path),
  });
};
