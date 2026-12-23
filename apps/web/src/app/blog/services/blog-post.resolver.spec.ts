import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { DomSanitizer } from '@angular/platform-browser';
import { of, firstValueFrom } from 'rxjs';
import { describe, it, expect, vi } from 'vitest';
import {
  decodeHtmlEntities,
  fetchBlogPost,
  parseFrontmatter,
  sanitizeBlogHtml,
} from './blog-post.resolver';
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

    expect(await firstValueFrom(fetchBlogPost('bad slug!', http, sanitizer, seo))).toBeNull();
    expect(await firstValueFrom(fetchBlogPost('missing', http, sanitizer, seo))).toBeNull();

    const post = await firstValueFrom(fetchBlogPost('valid-slug', http, sanitizer, seo));
    expect(post?.meta.title).toBe('Test Post');
    expect(post?.meta.tags).toEqual(['angular', 'signals']);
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

    const post = await firstValueFrom(fetchBlogPost('modern-angular', http, sanitizer, seo));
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

    const post = await firstValueFrom(fetchBlogPost('multi-regions', http, sanitizer, seo));
    const htmlStr = String(post?.html ?? '');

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

  it('decodes HTML entities in TOC text, produces clean heading slugs, single-escaped aria-label, and route-qualified heading anchors', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const slug = 'angular-helpers-22-4-to-22-12-tree-shaking-di-and-breaking-cleanup';
    const md = `---
title: Release Wave
publishedAt: 2026-12-22
---

# Release Wave

## Breaking Changes & Migration Guide

### What's New in \`provideSecurity\` & "DI"
`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    const post = await firstValueFrom(fetchBlogPost(slug, http, sanitizer, seo));
    expect(post?.toc).toEqual([
      {
        id: 'breaking-changes-migration-guide',
        text: 'Breaking Changes & Migration Guide',
        level: 2,
      },
      {
        id: 'whats-new-in-providesecurity-di',
        text: 'What\'s New in provideSecurity & "DI"',
        level: 3,
      },
    ]);

    const htmlStr = String(post?.html ?? '');
    expect(htmlStr).not.toContain('-amp-');
    expect(htmlStr).not.toContain('&amp;amp;');
    expect(htmlStr).toContain('id="breaking-changes-migration-guide"');
    expect(htmlStr).toContain(
      `<a class="heading-anchor" href="blog/${slug}#breaking-changes-migration-guide" aria-label="Link to Breaking Changes &amp; Migration Guide">#</a>`,
    );
    expect(htmlStr).toContain(
      `<a class="heading-anchor" href="blog/${slug}#whats-new-in-providesecurity-di" aria-label="Link to What&#39;s New in provideSecurity &amp; &quot;DI&quot;">#</a>`,
    );
  });

  it('extracts plain text from heading tokens without regex tag stripping and sanitizes embedded HTML', async () => {
    TestBed.configureTestingModule({});
    const sanitizer = TestBed.inject(DomSanitizer);
    const seo = TestBed.inject(SeoService);
    const slug = 'token-heading-test';
    const md = `---
title: Token Heading Test
publishedAt: 2026-12-23
---

## Using **Bold**, *Italic*, [Links](https://angular.dev), and <span>Inline</span>

### Crafted <scr<script>ipt>alert(1)</script> Heading
`;
    const http = {
      get: vi.fn().mockReturnValueOnce(of(md)),
    } as unknown as HttpClient;

    const post = await firstValueFrom(fetchBlogPost(slug, http, sanitizer, seo));
    expect(post?.toc?.[0]).toEqual({
      id: 'using-bold-italic-links-and-inline',
      text: 'Using Bold, Italic, Links, and Inline',
      level: 2,
    });

    const htmlStr = String(post?.html ?? '');
    expect(htmlStr).not.toContain('<script');
    expect(htmlStr).toContain('id="using-bold-italic-links-and-inline"');
    expect(htmlStr).toContain('aria-label="Link to Using Bold, Italic, Links, and Inline"');
  });
});

describe('decodeHtmlEntities', () => {
  it('decodes named, decimal, and hex entities in a single pass without double-decoding', () => {
    expect(decodeHtmlEntities('Breaking Changes &amp; Migration Guide')).toBe(
      'Breaking Changes & Migration Guide',
    );
    expect(decodeHtmlEntities('A &lt; B &gt; C &quot;D&quot; &#39;E&#39; &#x27;F&#x27;')).toBe(
      "A < B > C \"D\" 'E' 'F'",
    );
    expect(decodeHtmlEntities('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');
    expect(decodeHtmlEntities('&unknown; &#99999999;')).toBe('&unknown; &#99999999;');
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
});
