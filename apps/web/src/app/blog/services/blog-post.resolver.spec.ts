import { APP_BASE_HREF, Location } from '@angular/common';
import { TransferState } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DomSanitizer } from '@angular/platform-browser';
import {
  ActivatedRouteSnapshot,
  convertToParamMap,
  type RouterStateSnapshot,
} from '@angular/router';
import { isObservable, of, throwError, firstValueFrom } from 'rxjs';
import { describe, it, expect, vi } from 'vitest';
import {
  blogPostResolver,
  createBlogPostStateKey,
  fetchBlogPost,
  parseFrontmatter,
  sanitizeBlogHtml,
} from './blog-post.resolver';
import { BlogPostCacheService } from './blog-post-cache.service';
import { LocaleService } from '../../core/services/locale.service';
import { SeoService } from '../../core/services/seo.service';

describe('sanitizeBlogHtml', () => {
  it('strips blocked elements like script, iframe, svg, and event handlers', () => {
    const dirty =
      '<p onclick="alert(1)">Hello</p><script>alert(1)</script><iframe src="https://evil.test"></iframe><svg onload="alert(2)"></svg>';
    const clean = sanitizeBlogHtml(dirty);

    expect(clean).toContain('<p>Hello</p>');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('alert(1)');
    expect(clean).not.toContain('<iframe');
    expect(clean).not.toContain('<svg');
    expect(clean).not.toContain('onclick');
  });

  it('neutralizes unsafe javascript: and data:text/html URLs while keeping safe links', () => {
    const html =
      '<a href="javascript:alert(1)">bad</a><a href="https://angular.dev" target="_blank">good</a>';
    const clean = sanitizeBlogHtml(html);

    expect(clean).toContain('href="#"');
    expect(clean).toContain('href="https://angular.dev"');
  });

  it('preserves safe code blocks and structural tags', () => {
    const html =
      '<div class="code-block-wrapper"><pre><code class="hljs language-ts">const x = 1;</code></pre></div>';
    const clean = sanitizeBlogHtml(html);

    expect(clean).toContain('<div class="code-block-wrapper">');
    expect(clean).toContain('<code class="hljs language-ts">const x = 1;</code>');
  });

  it('handles comments, style blocks, self-closing tags, and data:text/html src attributes', () => {
    const html =
      '<!-- secret --><style>body{display:none}</style><unknown>drop</unknown><p>Keep<br/><img src="data:text/html,<script>" alt="x"/></p>';
    const clean = sanitizeBlogHtml(html);

    expect(clean).not.toContain('secret');
    expect(clean).not.toContain('display:none');
    expect(clean).not.toContain('<unknown>');
    expect(clean).toContain('<p>Keep<br><img src="#" alt="x"></p>');
  });

  it('handles unclosed tags, single-quoted attributes, and self-closing blocked tags', () => {
    expect(sanitizeBlogHtml("<p title='hi'>ok</p><script/><div>unclosed")).toBe(
      '<p title="hi">ok</p><div>unclosed',
    );
    expect(sanitizeBlogHtml('text<unclosed')).toBe('text');
  });

  it('fetchBlogPost rejects invalid slugs, handles <!doctype html> 404, and parses frontmatter + code blocks', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const http = {
      get: vi
        .fn()
        .mockReturnValueOnce(of('<!doctype html><html></html>'))
        .mockReturnValueOnce(
          of(
            `---\ntitle: Test Post\npublishedAt: 2026-06-01\ntags: [angular, signals]\nexcerpt: Hello\n---\n\n\`\`\`ts\nconst x = 1;\n\`\`\``,
          ),
        ),
    } as unknown as HttpClient;

    const badSlugRes = await firstValueFrom(fetchBlogPost('bad slug!', http, sanitizer, seo));
    expect(badSlugRes).toEqual({ status: 'not-found', slug: 'bad slug!' });

    const html404Res = await firstValueFrom(fetchBlogPost('missing', http, sanitizer, seo));
    expect(html404Res).toEqual({ status: 'not-found', slug: 'missing' });

    const res = await firstValueFrom(fetchBlogPost('valid-slug', http, sanitizer, seo));
    expect(res.status).toBe('found');
    if (res.status === 'found') {
      expect(res.post.meta.title).toBe('Test Post');
      expect(res.post.meta.tags).toEqual(['angular', 'signals']);
    }
  });

  it('fetchBlogPost distinguishes HTTP 500 and offline errors from HTTP 404 not-found', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const serverError = new HttpErrorResponse({ status: 500, statusText: 'Server Error' });
    const offlineError = new HttpErrorResponse({ status: 0, statusText: 'Unknown Error' });
    const notFoundError = new HttpErrorResponse({ status: 404, statusText: 'Not Found' });

    const http = {
      get: vi
        .fn()
        .mockReturnValueOnce(throwError(() => serverError))
        .mockReturnValueOnce(throwError(() => offlineError))
        .mockReturnValueOnce(throwError(() => notFoundError)),
    } as unknown as HttpClient;

    const res500 = await firstValueFrom(fetchBlogPost('valid-slug', http, sanitizer, seo));
    expect(res500.status).toBe('error');
    if (res500.status === 'error') {
      expect(res500.error).toBe(serverError);
    }

    const resOffline = await firstValueFrom(fetchBlogPost('valid-slug', http, sanitizer, seo));
    expect(resOffline.status).toBe('error');

    const res404 = await firstValueFrom(fetchBlogPost('missing-slug', http, sanitizer, seo));
    expect(res404).toEqual({ status: 'not-found', slug: 'missing-slug' });
  });

  it('fetchBlogPost strips leading H1, parses multiline tags, GFM callouts, TOC and reading time', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const md = `---
title: Modern Angular
date: 2026-07-01
description: Short desc
tags:
  - angular
  - dx
---

# Modern Angular

## Overview

> [!NOTE]
> Important detail here.

| Col A | Col B |
| --- | --- |
| 1 | 2 |
`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    const res = await firstValueFrom(fetchBlogPost('modern-angular', http, sanitizer, seo));
    expect(res.status).toBe('found');
    const post = res.status === 'found' ? res.post : null;
    expect(post?.meta.publishedAt).toBe('2026-07-01');
    expect(post?.meta.excerpt).toBe('Short desc');
    expect(post?.meta.tags).toEqual(['angular', 'dx']);
    expect(post?.readingTimeMinutes).toBe(1);
    expect(post?.toc).toEqual([{ id: 'overview', text: 'Overview', level: 2 }]);

    const htmlStr = String(post?.html ?? '');
    expect(htmlStr).not.toContain('<h1');
    expect(htmlStr).toContain('markdown-callout callout-note');
    expect(htmlStr).toContain(
      '<div class="table-scroll-wrapper" tabindex="0" role="region" aria-label="Data table 1">',
    );
    expect(htmlStr).toContain('heading-anchor');
  });

  it('preserves tabindex="0", role="region", and aria-label on pre and div while stripping invalid tabindex values', () => {
    const html = [
      '<pre tabindex="0" role="region" aria-label="TypeScript code example 1"><code>const a = 1;</code></pre>',
      '<div class="table-scroll-wrapper" tabindex="0" role="region" aria-label="Data table 1"><table></table></div>',
      '<pre tabindex="2" data-evil="1"><code>pos</code></pre>',
      '<div tabindex="-1">neg</div>',
      '<div tabindex="abc">bad</div>',
      '<div tabindex>empty</div>',
      '<p tabindex="0">paragraph</p>',
      '<a href="https://angular.dev" tabindex="0">link</a>',
    ].join('');

    const clean = sanitizeBlogHtml(html);

    expect(clean).toContain(
      '<pre tabindex="0" role="region" aria-label="TypeScript code example 1"><code>const a = 1;</code></pre>',
    );
    expect(clean).toContain(
      '<div class="table-scroll-wrapper" tabindex="0" role="region" aria-label="Data table 1"><table></table></div>',
    );
    expect(clean).toContain('<pre><code>pos</code></pre>');
    expect(clean).toContain('<div>neg</div>');
    expect(clean).toContain('<div>bad</div>');
    expect(clean).toContain('<div>empty</div>');
    expect(clean).toContain('<p>paragraph</p>');
    expect(clean).toContain('<a href="https://angular.dev">link</a>');
    expect(clean).not.toContain('data-evil');
  });

  it('emits unique aria-label values for multiple code blocks and tables per article', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const md = `---
title: Multi Regions
---

\`\`\`ts
const a = 1;
\`\`\`

\`\`\`rust
fn main() {}
\`\`\`

| A | B |
| --- | --- |
| 1 | 2 |

| C | D |
| --- | --- |
| 3 | 4 |
`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    const res = await firstValueFrom(fetchBlogPost('multi-regions', http, sanitizer, seo));
    expect(res.status).toBe('found');
    const htmlStr = res.status === 'found' ? String(res.post.html ?? '') : '';

    expect(htmlStr).toContain(
      '<pre tabindex="0" role="region" aria-label="TypeScript code example 1">',
    );
    expect(htmlStr).toContain('<pre tabindex="0" role="region" aria-label="rust code example 2">');
    expect(htmlStr).toContain(
      '<div class="table-scroll-wrapper" tabindex="0" role="region" aria-label="Data table 1">',
    );
    expect(htmlStr).toContain(
      '<div class="table-scroll-wrapper" tabindex="0" role="region" aria-label="Data table 2">',
    );
  });

  it('passes publishedTime, author, tags, imageAlt, and BlogPosting JSON-LD to SeoService', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const updateSpy = vi.spyOn(seo, 'updateMetadata');
    const md = `---
title: Signal Primitives
publishedAt: 2026-12-21
tags: [core, angular, signals]
excerpt: Practical tour of core signal primitives.
---

Body content.`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    await firstValueFrom(fetchBlogPost('signal-primitives', http, sanitizer, seo));

    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Signal Primitives',
        description: 'Practical tour of core signal primitives.',
        url: '/blog/signal-primitives',
        type: 'article',
        image: '/assets/social/spotlights/core.png',
        imageWidth: '2400',
        imageHeight: '1350',
        publishedTime: '2026-12-21',
        author: 'Gaspar Rodriguez',
        tags: ['core', 'angular', 'signals'],
        imageAlt: 'Signal Primitives — Angular Helpers',
        jsonLd: expect.objectContaining({
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: 'Signal Primitives',
          description: 'Practical tour of core signal primitives.',
          datePublished: '2026-12-21',
          url: 'https://gaspar1992.github.io/angular-helpers/blog/signal-primitives',
          image: 'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/core.png',
          keywords: ['core', 'angular', 'signals'],
        }),
      }),
    );
  });

  it('falls back to /og-card.png in OG and BlogPosting JSON-LD when package is none', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const updateSpy = vi.spyOn(seo, 'updateMetadata');
    const md = `---
title: Release Roundup
publishedAt: 2026-12-22
package: none
tags: [core, release]
excerpt: Ecosystem-wide release notes.
---

Body content.`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    await firstValueFrom(fetchBlogPost('release-roundup', http, sanitizer, seo));

    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Release Roundup',
        url: '/blog/release-roundup',
        type: 'article',
        jsonLd: expect.objectContaining({
          '@type': 'BlogPosting',
          image: 'https://gaspar1992.github.io/angular-helpers/og-card.png',
        }),
      }),
    );
    const callArg = updateSpy.mock.calls.at(-1)?.[0];
    expect(callArg?.image).toBeUndefined();
    expect(callArg?.imageWidth).toBeUndefined();
    expect(callArg?.imageHeight).toBeUndefined();
  });

  it('prefers frontmatter spotlightImage over package spotlight for OG, Twitter, and BlogPosting JSON-LD', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const updateSpy = vi.spyOn(seo, 'updateMetadata');
    const md = `---
title: Signal-First Angular Routing
publishedAt: '2026-12-24'
package: 'core'
spotlightImage: 'core-router'
tags: ['core', 'router', 'signals']
excerpt: Synchronous router signal primitives.
---

Body content.`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    const result = await firstValueFrom(
      fetchBlogPost('core-router-signal-primitives', http, sanitizer, seo),
    );
    expect(result.status).toBe('found');
    if (result.status === 'found') {
      expect(result.post.meta.package).toBe('core');
      expect(result.post.meta.spotlightImage).toBe('core-router');
    }

    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        image: '/assets/social/spotlights/core-router.png',
        imageWidth: '2400',
        imageHeight: '1350',
        imageAlt: 'Signal-First Angular Routing — Angular Helpers',
        jsonLd: expect.objectContaining({
          '@type': 'BlogPosting',
          image:
            'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/core-router.png',
        }),
      }),
    );
  });

  it('falls back to BLOG_POSTS spotlightImage when frontmatter omits it and to package spotlight when invalid', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const updateSpy = vi.spyOn(seo, 'updateMetadata');
    const http = {
      get: vi
        .fn()
        .mockReturnValueOnce(of('# Article Body\n\nSome content.'))
        .mockReturnValueOnce(
          of(`---
title: Invalid Spotlight Override
publishedAt: '2026-12-24'
package: 'openlayers'
spotlightImage: 'does-not-exist'
tags: ['openlayers']
excerpt: Fallback check.
---

Body content.`),
        ),
    } as unknown as HttpClient;

    await firstValueFrom(
      fetchBlogPost('openlayers-webgl-vector-layer-entry-point', http, sanitizer, seo),
    );
    expect(updateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        image: '/assets/social/spotlights/openlayers-webgl.png',
        jsonLd: expect.objectContaining({
          image:
            'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/openlayers-webgl.png',
        }),
      }),
    );

    await firstValueFrom(fetchBlogPost('invalid-spotlight-post', http, sanitizer, seo));
    expect(updateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        image: '/assets/social/spotlights/openlayers.png',
        jsonLd: expect.objectContaining({
          image:
            'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/openlayers.png',
        }),
      }),
    );
  });

  it('resolves core-forms spotlight image for core-forms-reactive-signal-bridges while preserving core package CTA metadata', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const updateSpy = vi.spyOn(seo, 'updateMetadata');
    const md = `---
title: 'Reactive Forms to Angular Signals Without Boilerplate: @angular-helpers/core/forms'
publishedAt: '2026-12-25'
package: 'core'
spotlightImage: 'core-forms'
tags: ['core', 'angular', 'forms', 'reactive-forms', 'signals', 'zoneless']
excerpt: Bridge reactive forms to Angular Signals.
---

Body content.`;
    const http = {
      get: vi
        .fn()
        .mockReturnValueOnce(of(md))
        .mockReturnValueOnce(of('# Article Body\n\nSome content.')),
    } as unknown as HttpClient;

    const result = await firstValueFrom(
      fetchBlogPost('core-forms-reactive-signal-bridges', http, sanitizer, seo),
    );
    expect(result.status).toBe('found');
    if (result.status === 'found') {
      expect(result.post.meta.package).toBe('core');
      expect(result.post.meta.spotlightImage).toBe('core-forms');
    }

    expect(updateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        image: '/assets/social/spotlights/core-forms.png',
        imageWidth: '2400',
        imageHeight: '1350',
        jsonLd: expect.objectContaining({
          '@type': 'BlogPosting',
          image:
            'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/core-forms.png',
        }),
      }),
    );

    const fallbackResult = await firstValueFrom(
      fetchBlogPost('core-forms-reactive-signal-bridges', http, sanitizer, seo),
    );
    expect(fallbackResult.status).toBe('found');
    if (fallbackResult.status === 'found') {
      expect(fallbackResult.post.meta.spotlightImage).toBe('core-forms');
    }

    expect(updateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        image: '/assets/social/spotlights/core-forms.png',
        imageWidth: '2400',
        imageHeight: '1350',
        jsonLd: expect.objectContaining({
          '@type': 'BlogPosting',
          image:
            'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/core-forms.png',
        }),
      }),
    );
  });
});

describe('parseFrontmatter', () => {
  it('trims whitespace before stripping quotes on inline tag arrays', () => {
    const raw = `---
title: 'Worker HTTP Performance'
publishedAt: '2026-06-30'
tags: ['worker-http', 'performance', 'angular']
---

Body content`;

    const { meta } = parseFrontmatter(raw);
    expect(meta.tags).toEqual(['worker-http', 'performance', 'angular']);
    for (const tag of meta.tags ?? []) {
      expect(tag.startsWith("'")).toBe(false);
      expect(tag.endsWith("'")).toBe(false);
      expect(tag.startsWith('"')).toBe(false);
      expect(tag.endsWith('"')).toBe(false);
    }
  });

  it('trims whitespace before stripping single and double quotes on multiline YAML tag arrays', () => {
    const raw = `---
title: Multiline Tags
tags:
  - 'worker-http'  
  - "browser-web-apis"
  -   'storage'  
package: '@angular-helpers/worker-http'
---

Body content`;

    const { meta } = parseFrontmatter(raw);
    expect(meta.tags).toEqual(['worker-http', 'browser-web-apis', 'storage']);
    expect(meta.package).toBe('@angular-helpers/worker-http');
  });

  it('parses multiline bracketed YAML tag arrays', () => {
    const raw = `---
title: Wrapped Tags
tags:
  [
    'release',
    'angular',
    'browser-web-apis',
  ]
package: 'browser-web-apis'
---

Body content`;

    const { meta } = parseFrontmatter(raw);
    expect(meta.tags).toEqual(['release', 'angular', 'browser-web-apis']);
    expect(meta.package).toBe('browser-web-apis');
  });

  it('parses frontmatter ending at EOF with CRLF endings, trimmed quoted scalars, and field aliases', () => {
    const raw = [
      '---',
      "title: '  EOF Article  '",
      'date: " 2026-07-01 "',
      "description: ' Summary text '",
      "package: ' @angular-helpers/security '",
      'tags: [security, angular]',
      '---',
    ].join('\r\n');

    const { meta, body } = parseFrontmatter(raw);
    expect(body).toBe('');
    expect(meta).toEqual({
      title: 'EOF Article',
      publishedAt: '2026-07-01',
      excerpt: 'Summary text',
      package: '@angular-helpers/security',
      tags: ['security', 'angular'],
    });
  });
});

describe('fetchBlogPost BLOG_POSTS fallback merging', () => {
  it('merges BLOG_POSTS metadata as fallback when frontmatter omits tags, publishedAt, excerpt, and title', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const updateMetadataSpy = vi.spyOn(seo, 'updateMetadata');
    const http = {
      get: vi.fn().mockReturnValueOnce(of('# Article Body\n\nSome content.')),
    } as unknown as HttpClient;

    const slug = 'core-signal-primitives-previous-signal-and-worker-pool';
    const result = await firstValueFrom(fetchBlogPost(slug, http, sanitizer, seo));
    expect(result.status).toBe('found');
    const post = result.status === 'found' ? result.post : null;

    expect(post?.meta.title).toBe(
      'Signal Primitives, SSR Platform Guards, and Worker Pools in @angular-helpers/core',
    );
    expect(post?.meta.publishedAt).toBe('2026-12-21');
    expect(post?.meta.tags).toEqual([
      'core',
      'angular',
      'signals',
      'previousSignal',
      'debouncedSignal',
      'web-workers',
      'ssr',
    ]);
    expect(post?.meta.excerpt).toContain('@angular-helpers/core');
    expect(updateMetadataSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        keywords: 'core, angular, signals, previousSignal, debouncedSignal, web-workers, ssr',
        url: `/blog/${slug}`,
      }),
    );
  });

  it('falls back to BLOG_POSTS tags when frontmatter declares an empty tags array', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const http = {
      get: vi.fn().mockReturnValueOnce(
        of(`---
title: Custom Frontmatter Title
tags: []
---

Body content`),
      ),
    } as unknown as HttpClient;

    const slug = 'yjs-collaborative-signals-and-multi-doc-di';
    const result = await firstValueFrom(fetchBlogPost(slug, http, sanitizer, seo));
    expect(result.status).toBe('found');
    const post = result.status === 'found' ? result.post : null;

    expect(post?.meta.title).toBe('Custom Frontmatter Title');
    expect(post?.meta.publishedAt).toBe('2026-12-19');
    expect(post?.meta.tags).toEqual([
      'yjs',
      'crdt',
      'angular',
      'signals',
      'collaboration',
      'offline-first',
    ]);
  });

  it('keeps frontmatter values authoritative over BLOG_POSTS including explicit package opt-out', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const http = {
      get: vi.fn().mockReturnValueOnce(
        of(`---
title: Authoritative Title
publishedAt: '2026-12-23'
tags: ['custom-tag']
excerpt: 'Custom excerpt'
package: 'none'
---

Body content`),
      ),
    } as unknown as HttpClient;

    const slug = 'core-signal-primitives-previous-signal-and-worker-pool';
    const result = await firstValueFrom(fetchBlogPost(slug, http, sanitizer, seo));
    expect(result.status).toBe('found');
    const post = result.status === 'found' ? result.post : null;

    expect(post?.meta.title).toBe('Authoritative Title');
    expect(post?.meta.publishedAt).toBe('2026-12-23');
    expect(post?.meta.tags).toEqual(['custom-tag']);
    expect(post?.meta.excerpt).toBe('Custom excerpt');
    expect(post?.meta.package).toBe('none');
  });
});

describe('fetchBlogPost TransferState and BlogPostCacheService', () => {
  it('writes serializable post data to TransferState on the server and disables HTTP transferCache', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const transferState = TestBed.inject(TransferState);
    const cache = TestBed.inject(BlogPostCacheService);
    cache.clear();

    const md = `---
title: SSR Article
date: 2026-07-10
description: Rendered on server
tags: [angular, ssr]
---

## Server Section

\`\`\`ts
const ssr = true;
\`\`\`
`;
    const httpGet = vi.fn().mockReturnValueOnce(of(md));
    const http = { get: httpGet } as unknown as HttpClient;

    const result = await firstValueFrom(
      fetchBlogPost('ssr-article', http, sanitizer, seo, {
        cache,
        transferState,
        isServer: true,
      }),
    );
    expect(result.status).toBe('found');
    const post = result.status === 'found' ? result.post : null;

    expect(post?.meta.title).toBe('SSR Article');
    expect(httpGet).toHaveBeenCalledWith('content/blog/ssr-article.md', {
      responseType: 'text',
      transferCache: false,
    });

    const key = createBlogPostStateKey('ssr-article');
    expect(transferState.hasKey(key)).toBe(true);
    const serialized = transferState.get(key, null);
    expect(serialized).not.toBeNull();
    expect(serialized?.meta.title).toBe('SSR Article');
    expect(typeof serialized?.html).toBe('string');
    expect(serialized?.html).toContain('hljs language-ts');
    expect(serialized?.readingTimeMinutes).toBe(1);
    expect(serialized?.toc).toEqual([{ id: 'server-section', text: 'Server Section', level: 2 }]);
  });

  it('hydrates from TransferState on the client without HttpClient or markdown parser and caches the result', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const seoSpy = vi.spyOn(seo, 'updateMetadata');
    const transferState = TestBed.inject(TransferState);
    const cache = TestBed.inject(BlogPostCacheService);
    cache.clear();

    const key = createBlogPostStateKey('hydrated-post');
    transferState.set(key, {
      meta: {
        slug: 'hydrated-post',
        title: 'Hydrated Post',
        publishedAt: '2026-07-11',
        tags: ['angular', 'hydration'],
        excerpt: 'From TransferState',
      },
      html: '<h2 id="intro">Intro</h2><p>Fast hydration.</p>',
      readingTimeMinutes: 3,
      toc: [{ id: 'intro', text: 'Intro', level: 2 }],
    });

    const httpGet = vi.fn();
    const http = { get: httpGet } as unknown as HttpClient;
    const loadParser = vi.fn();

    const result = await firstValueFrom(
      fetchBlogPost('hydrated-post', http, sanitizer, seo, {
        cache,
        transferState,
        isServer: false,
        loadParser,
      }),
    );
    expect(result.status).toBe('found');
    const post = result.status === 'found' ? result.post : null;

    expect(post?.meta.title).toBe('Hydrated Post');
    expect(post?.readingTimeMinutes).toBe(3);
    expect(post?.toc).toEqual([{ id: 'intro', text: 'Intro', level: 2 }]);
    expect(String(post?.html)).toContain('Fast hydration.');
    expect(httpGet).not.toHaveBeenCalled();
    expect(loadParser).not.toHaveBeenCalled();
    expect(transferState.hasKey(key)).toBe(false);
    expect(cache.has('hydrated-post')).toBe(true);
    expect(seoSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Hydrated Post',
        description: 'From TransferState',
        keywords: 'angular, hydration',
        url: '/blog/hydrated-post',
        type: 'article',
      }),
    );
  });

  it('serves repeat visits from BlogPostCacheService without re-fetching or re-parsing', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const seoSpy = vi.spyOn(seo, 'updateMetadata');
    const cache = TestBed.inject(BlogPostCacheService);
    cache.clear();

    const md = `---
title: Cached Post
date: 2026-07-12
description: Parsed once
tags: [angular, performance]
---

## Cached Heading

Hello world.
`;
    const httpGet = vi.fn().mockReturnValue(of(md));
    const http = { get: httpGet } as unknown as HttpClient;
    const loadParser = vi.fn(() => import('./blog-markdown-parser'));

    const first = await firstValueFrom(
      fetchBlogPost('cached-post', http, sanitizer, seo, { cache, loadParser }),
    );
    const second = await firstValueFrom(
      fetchBlogPost('cached-post', http, sanitizer, seo, { cache, loadParser }),
    );

    expect(first.status).toBe('found');
    expect(second.status).toBe('found');
    expect(second.status === 'found' && first.status === 'found' && second.post).toBe(
      first.status === 'found' ? first.post : null,
    );
    expect(httpGet).toHaveBeenCalledTimes(1);
    expect(loadParser).toHaveBeenCalledTimes(1);
    expect(seoSpy).toHaveBeenCalledTimes(2);
  });

  it('strips inline and malformed HTML tags from heading plainText and slugs without leaving tag fragments', async () => {
    const { renderMarkedWithEnhancements } = await import('./blog-markdown-parser');
    const { toc } = renderMarkedWithEnhancements(
      [
        '## Using `Signal<T>` & **RxJS**',
        '### <a title=">">Quoted</a> heading',
        '### Nested <span data-x="<script">Safe</span> Title',
      ].join('\n\n'),
    );

    expect(toc).toEqual([
      { id: 'using-signalt-rxjs', text: 'Using Signal<T> & RxJS', level: 2 },
      { id: 'quoted-heading', text: 'Quoted heading', level: 3 },
      { id: 'nested-safe-title', text: 'Nested Safe Title', level: 3 },
    ]);
    for (const item of toc) {
      expect(item.text).not.toMatch(/<\/?(?:a|span|script)\b/i);
      expect(item.id).not.toContain('<');
    }
  });

  it('deduplicates repeated heading IDs across rendered headings, anchor links, and TOC entries', async () => {
    const { renderMarkedWithEnhancements } = await import('./blog-markdown-parser');
    const { html, toc } = renderMarkedWithEnhancements(
      [
        '## Bug 1',
        '### Symptom',
        '### Root cause',
        '### The fix',
        '## Bug 2',
        '### Symptom',
        '### Root cause',
        '### The fix',
        '## Bug 3',
        '### Symptom',
        '### Root cause',
        '### The fix',
      ].join('\n\n'),
      'worker-http-hardening',
    );

    expect(toc).toEqual([
      { id: 'bug-1', text: 'Bug 1', level: 2 },
      { id: 'symptom', text: 'Symptom', level: 3 },
      { id: 'root-cause', text: 'Root cause', level: 3 },
      { id: 'the-fix', text: 'The fix', level: 3 },
      { id: 'bug-2', text: 'Bug 2', level: 2 },
      { id: 'symptom-2', text: 'Symptom', level: 3 },
      { id: 'root-cause-2', text: 'Root cause', level: 3 },
      { id: 'the-fix-2', text: 'The fix', level: 3 },
      { id: 'bug-3', text: 'Bug 3', level: 2 },
      { id: 'symptom-3', text: 'Symptom', level: 3 },
      { id: 'root-cause-3', text: 'Root cause', level: 3 },
      { id: 'the-fix-3', text: 'The fix', level: 3 },
    ]);

    for (const item of toc) {
      expect(html).toContain(`<h${item.level} id="${item.id}">`);
      expect(html).toContain(`href="blog/worker-http-hardening#${item.id}"`);
    }
  });

  it('avoids collisions with explicit numbered headings, deduplicates across heading depths, and falls back to section for empty slugs', async () => {
    const { renderMarkedWithEnhancements } = await import('./blog-markdown-parser');
    const { html, toc } = renderMarkedWithEnhancements(
      [
        '### Symptom',
        '### Symptom 2',
        '### Symptom',
        '#### Overview',
        '## Overview',
        '## ???',
        '### !!!',
      ].join('\n\n'),
    );

    expect(toc).toEqual([
      { id: 'symptom', text: 'Symptom', level: 3 },
      { id: 'symptom-2', text: 'Symptom 2', level: 3 },
      { id: 'symptom-3', text: 'Symptom', level: 3 },
      { id: 'overview-2', text: 'Overview', level: 2 },
      { id: 'section', text: '???', level: 2 },
      { id: 'section-2', text: '!!!', level: 3 },
    ]);

    expect(html).toContain('<h4 id="overview">');
    expect(html).toContain('href="#overview"');
    expect(html).toContain('<h2 id="overview-2">');
    expect(html).toContain('href="#overview-2"');
    expect(html).toContain('<h2 id="section">');
    expect(html).toContain('href="#section"');
    expect(html).toContain('<h3 id="section-2">');
    expect(html).toContain('href="#section-2"');

    const ids = [...html.matchAll(/<h[1-6]\s+id="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('rewrites root-relative markdown links against APP_BASE_HREF while preserving external, protocol-relative, fragment, and already-prefixed links', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: APP_BASE_HREF, useValue: '/angular-helpers/' }],
    });
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const location = TestBed.inject(Location);

    const md = `---
title: Subpath Links
publishedAt: 2026-12-25
tags: [angular]
excerpt: Verifies subpath link rewriting.
---

- [Docs](/docs)
- [Browser APIs](/docs/browser-web-apis)
- [Blog Post](/blog/openlayers-phase2)
- [Demo](/demo/worker-http)
- [Already Prefixed](/angular-helpers/docs)
- [External](https://angular.dev)
- [Email](mailto:test@example.com)
- [Protocol Relative](//example.com/resource)
- [Fragment](#section)
- [Unsafe](javascript:alert(1))
`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    const result = await firstValueFrom(
      fetchBlogPost('subpath-links', http, sanitizer, seo, {
        prepareInternalUrl: (path) => location.prepareExternalUrl(path),
      }),
    );

    expect(result.status).toBe('found');
    const htmlStr = result.status === 'found' ? String(result.post.html) : '';

    expect(htmlStr).toContain('href="/angular-helpers/docs"');
    expect(htmlStr).toContain('href="/angular-helpers/docs/browser-web-apis"');
    expect(htmlStr).toContain('href="/angular-helpers/blog/openlayers-phase2"');
    expect(htmlStr).toContain('href="/angular-helpers/demo/worker-http"');
    expect(htmlStr).not.toContain('/angular-helpers/angular-helpers/');
    expect(htmlStr).toContain('href="https://angular.dev"');
    expect(htmlStr).toContain('href="mailto:test@example.com"');
    expect(htmlStr).toContain('href="//example.com/resource"');
    expect(htmlStr).toContain('href="#section"');
    expect(htmlStr).not.toContain('javascript:');
  });

  it('blogPostResolver injects Location.prepareExternalUrl to rewrite internal links under subpath deployments', async () => {
    const md = `---
title: Resolver Base Href
publishedAt: 2026-12-25
tags: [angular]
excerpt: Resolver integration check.
---

Read the [documentation](/docs) and [previous post](/blog/openlayers-phase2).
`;
    const httpMock = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: APP_BASE_HREF, useValue: '/angular-helpers/' },
        { provide: HttpClient, useValue: httpMock },
      ],
    });

    const route = {
      paramMap: convertToParamMap({ slug: 'resolver-base-href' }),
    } as unknown as ActivatedRouteSnapshot;
    const state = {} as RouterStateSnapshot;

    const resolved$ = TestBed.runInInjectionContext(() => blogPostResolver(route, state));
    const result = isObservable(resolved$) ? await firstValueFrom(resolved$) : await resolved$;

    expect(result.status).toBe('found');
    const htmlStr = result.status === 'found' ? String(result.post.html) : '';
    expect(htmlStr).toContain('href="/angular-helpers/docs"');
    expect(htmlStr).toContain('href="/angular-helpers/blog/openlayers-phase2"');
  });

  it('sets locale es_ES and BlogPosting inLanguage es for Spanish posts and defaults to en_US/en', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const updateSpy = vi.spyOn(seo, 'updateMetadata');

    const esMd = `---
title: Guía de Signals en Angular
publishedAt: 2026-12-25
lang: es
tags: [core, signals]
excerpt: Resumen en español.
---

# Guía de Signals en Angular

Contenido técnico en español.
`;
    const enMd = `---
title: English Signals Guide
publishedAt: 2026-12-25
tags: [core, signals]
excerpt: English summary.
---

# English Signals Guide

English content.
`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(esMd)).mockReturnValueOnce(of(enMd)),
    } as unknown as HttpClient;

    const esRes = await firstValueFrom(fetchBlogPost('guia-signals-es', http, sanitizer, seo));
    expect(esRes.status).toBe('found');
    if (esRes.status === 'found') {
      expect(esRes.post.meta.lang).toBe('es');
    }
    expect(updateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        locale: 'es_ES',
        jsonLd: expect.objectContaining({
          '@type': 'BlogPosting',
          inLanguage: 'es',
        }),
      }),
    );

    const enRes = await firstValueFrom(
      fetchBlogPost('english-signals-guide', http, sanitizer, seo),
    );
    expect(enRes.status).toBe('found');
    expect(updateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        locale: 'en_US',
        jsonLd: expect.objectContaining({
          '@type': 'BlogPosting',
          inLanguage: 'en',
        }),
      }),
    );
  });

  it('passes reciprocal en, es, and x-default hreflang alternates for paired posts and omits them for unpaired posts', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const updateSpy = vi.spyOn(seo, 'updateMetadata');

    const esMd = `---
title: Reactive Forms con Angular Signals
publishedAt: 2026-12-25
lang: es
tags: [core, forms]
package: core
excerpt: Resumen en español.
---

\`\`\`ts
const x = 1;
\`\`\`
`;
    const enMd = `---
title: Reactive Forms to Angular Signals
publishedAt: 2026-12-25
tags: [core, forms]
package: core
spotlightImage: core-forms
excerpt: English summary.
---

Body content.
`;
    const unpairedMd = `---
title: Unpaired English Post
publishedAt: 2026-12-20
tags: [core, signals]
excerpt: English only.
---

Body content.
`;
    const http = {
      get: vi
        .fn()
        .mockReturnValueOnce(of(esMd))
        .mockReturnValueOnce(of(enMd))
        .mockReturnValueOnce(of(unpairedMd)),
    } as unknown as HttpClient;

    const esRes = await firstValueFrom(
      fetchBlogPost('core-forms-reactive-signal-bridges-es', http, sanitizer, seo),
    );
    expect(esRes.status).toBe('found');
    if (esRes.status === 'found') {
      expect(esRes.post.meta.alternateSlug).toBe('core-forms-reactive-signal-bridges');
      expect(esRes.post.meta.spotlightImage).toBe('core-forms');
      expect(String(esRes.post.html)).toContain(
        '<button type="button" class="copy-btn">Copiar</button>',
      );
    }
    expect(updateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        locale: 'es_ES',
        image: '/assets/social/spotlights/core-forms.png',
        alternates: [
          { hreflang: 'en', url: '/blog/core-forms-reactive-signal-bridges' },
          { hreflang: 'es', url: '/blog/core-forms-reactive-signal-bridges-es' },
          { hreflang: 'x-default', url: '/blog/core-forms-reactive-signal-bridges' },
        ],
      }),
    );

    const enRes = await firstValueFrom(
      fetchBlogPost('core-forms-reactive-signal-bridges', http, sanitizer, seo),
    );
    expect(enRes.status).toBe('found');
    if (enRes.status === 'found') {
      expect(enRes.post.meta.alternateSlug).toBe('core-forms-reactive-signal-bridges-es');
    }
    expect(updateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        locale: 'en_US',
        alternates: [
          { hreflang: 'en', url: '/blog/core-forms-reactive-signal-bridges' },
          { hreflang: 'es', url: '/blog/core-forms-reactive-signal-bridges-es' },
          { hreflang: 'x-default', url: '/blog/core-forms-reactive-signal-bridges' },
        ],
      }),
    );

    await firstValueFrom(fetchBlogPost('unpaired-english-only-post', http, sanitizer, seo));
    const lastCall = updateSpy.mock.calls.at(-1)?.[0];
    expect(lastCall?.alternates).toBeUndefined();
    expect(document.head.querySelectorAll('link[rel="alternate"][hreflang]')).toHaveLength(0);
  });

  it('parses linenums and highlight fence metadata and preserves line wrappers through sanitizeBlogHtml', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const md = `---
title: Code Metadata Post
---

\`\`\`ts linenums {2-3}
const a = 1;
const b = 2;
const c = 3;
\`\`\`

\`\`\`typescript highlight="1"
const solo = true;
\`\`\`
`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    const res = await firstValueFrom(fetchBlogPost('code-metadata-post', http, sanitizer, seo));
    expect(res.status).toBe('found');
    const htmlStr = res.status === 'found' ? String(res.post.html ?? '') : '';

    const container = document.createElement('div');
    container.innerHTML = htmlStr;
    const codeBlocks = container.querySelectorAll('pre > code');
    expect(codeBlocks).toHaveLength(2);

    const firstLines = codeBlocks[0].querySelectorAll('.code-line');
    expect(codeBlocks[0].classList.contains('language-ts')).toBe(true);
    expect(codeBlocks[0].classList.contains('has-line-formatting')).toBe(true);
    expect(firstLines).toHaveLength(3);
    expect(firstLines[0].tagName).toBe('SPAN');
    expect(firstLines[0].classList.contains('code-line-highlighted')).toBe(false);
    expect(firstLines[0].querySelector('.sr-only')).toBeNull();
    expect(firstLines[1].tagName).toBe('MARK');
    expect(firstLines[1].classList.contains('code-line-highlighted')).toBe(true);
    expect(firstLines[1].querySelector('.sr-only')?.textContent).toBe('Highlighted line: ');
    expect(firstLines[2].tagName).toBe('MARK');
    expect(firstLines[2].classList.contains('code-line-highlighted')).toBe(true);
    const firstGutter = firstLines[0].querySelector('.code-line-number');
    expect(firstGutter?.textContent).toBe('1');
    expect(firstGutter?.getAttribute('role')).toBe('presentation');
    expect(firstGutter?.getAttribute('aria-hidden')).toBe('true');

    const secondLines = codeBlocks[1].querySelectorAll('.code-line');
    expect(codeBlocks[1].classList.contains('language-typescript')).toBe(true);
    expect(secondLines).toHaveLength(1);
    expect(secondLines[0].tagName).toBe('MARK');
    expect(secondLines[0].classList.contains('code-line-highlighted')).toBe(true);
    expect(secondLines[0].querySelector('.sr-only')?.textContent).toBe('Highlighted line: ');
    expect(codeBlocks[1].querySelectorAll('.code-line-number')).toHaveLength(0);
  });

  it('passes Spanish highlight label to formatCodeLines for lang: es posts and preserves semantic mark', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const md = `---
title: Código Destacado
lang: es
---

\`\`\`ts linenums {2}
const a = 1;
const b = 2;
\`\`\`
`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    const res = await firstValueFrom(fetchBlogPost('codigo-destacado-es', http, sanitizer, seo));
    expect(res.status).toBe('found');
    const htmlStr = res.status === 'found' ? String(res.post.html ?? '') : '';

    const container = document.createElement('div');
    container.innerHTML = htmlStr;
    const lines = container.querySelectorAll('pre > code .code-line');
    expect(lines).toHaveLength(2);
    expect(lines[0].tagName).toBe('SPAN');
    expect(lines[1].tagName).toBe('MARK');
    expect(lines[1].classList.contains('code-line-highlighted')).toBe(true);
    expect(lines[1].querySelector('.sr-only')?.textContent).toBe('Línea destacada: ');
    expect(lines[1].querySelector('.code-line-content')?.textContent).toBe('const b = 2;');
  });

  it('renders h2 and h3 headings with inline code and .heading-anchor as direct inline children without extra wrappers', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const md = `---
title: Inline Code Headings
---

## Breaking Changes in \`@angular-helpers/core\` Migration Guide

### 1. \`@angular-helpers/security@22.12.0\`: Pure Feature-Based \`provideSecurity\`
`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    const res = await firstValueFrom(fetchBlogPost('inline-code-headings', http, sanitizer, seo));
    expect(res.status).toBe('found');
    const post = res.status === 'found' ? res.post : null;

    expect(post?.toc).toEqual([
      {
        id: 'breaking-changes-in-angular-helperscore-migration-guide',
        text: 'Breaking Changes in @angular-helpers/core Migration Guide',
        level: 2,
      },
      {
        id: '1-angular-helperssecurity22120-pure-feature-based-providesecurity',
        text: '1. @angular-helpers/security@22.12.0: Pure Feature-Based provideSecurity',
        level: 3,
      },
    ]);

    const container = document.createElement('div');
    container.innerHTML = String(post?.html ?? '');

    const h2 = container.querySelector('h2')!;
    expect(h2.id).toBe('breaking-changes-in-angular-helperscore-migration-guide');
    expect(Array.from(h2.children).map((el) => el.tagName)).toEqual(['CODE', 'A']);
    expect(h2.querySelector('code')?.textContent).toBe('@angular-helpers/core');
    const h2Anchor = h2.querySelector<HTMLAnchorElement>('a.heading-anchor')!;
    expect(h2Anchor.getAttribute('href')).toBe(
      'blog/inline-code-headings#breaking-changes-in-angular-helperscore-migration-guide',
    );
    expect(h2Anchor.getAttribute('aria-label')).toBe(
      'Link to Breaking Changes in @angular-helpers/core Migration Guide',
    );

    const h3 = container.querySelector('h3')!;
    expect(h3.id).toBe('1-angular-helperssecurity22120-pure-feature-based-providesecurity');
    expect(Array.from(h3.children).map((el) => el.tagName)).toEqual(['CODE', 'CODE', 'A']);
    expect(Array.from(h3.querySelectorAll('code')).map((el) => el.textContent)).toEqual([
      '@angular-helpers/security@22.12.0',
      'provideSecurity',
    ]);
    const h3Anchor = h3.querySelector<HTMLAnchorElement>('a.heading-anchor')!;
    expect(h3Anchor.getAttribute('href')).toBe(
      'blog/inline-code-headings#1-angular-helperssecurity22120-pure-feature-based-providesecurity',
    );
    expect(h3Anchor.getAttribute('aria-label')).toBe(
      'Link to 1. @angular-helpers/security@22.12.0: Pure Feature-Based provideSecurity',
    );
  });

  it('blogPostResolver registers BLOG_POSTS locale metadata with LocaleService', async () => {
    TestBed.resetTestingModule();
    const httpMock = {
      get: vi
        .fn()
        .mockReturnValueOnce(
          of(
            `---\ntitle: Test Bilingual\npublishedAt: 2026-06-01\ntags: [angular]\nexcerpt: Hello\nlang: es\nalternateSlug: core-forms-reactive-signal-bridges\n---\n\nBody`,
          ),
        ),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: httpMock },
        { provide: APP_BASE_HREF, useValue: '/' },
      ],
    });

    const locale = TestBed.inject(LocaleService);
    const registerSpy = vi.spyOn(locale, 'registerBlogLocaleMetadata');
    const route = {
      paramMap: convertToParamMap({ slug: 'core-forms-reactive-signal-bridges-es' }),
    } as ActivatedRouteSnapshot;

    const result$ = TestBed.runInInjectionContext(() =>
      blogPostResolver(route, {} as RouterStateSnapshot),
    );
    expect(isObservable(result$)).toBe(true);
    if (isObservable(result$)) {
      const resolution = await firstValueFrom(result$);
      expect(resolution.status).toBe('found');
    }
    expect(registerSpy).toHaveBeenCalled();
  });
});
