import { inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { type ResolveFn, ActivatedRouteSnapshot } from '@angular/router';
import { catchError, map, of, type Observable } from 'rxjs';
import { marked, type Token } from 'marked';
import hljs from 'highlight.js/lib/core';
import typescript from 'highlight.js/lib/languages/typescript';
import javascript from 'highlight.js/lib/languages/javascript';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';

hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('ts', typescript);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('js', javascript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('html', xml);
hljs.registerLanguage('css', css);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('sh', bash);
hljs.registerLanguage('json', json);
hljs.configure({ ignoreUnescapedHTML: true });
import type { BlogPost } from '../models/blog-post.model';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { SeoService } from '../../core/services/seo.service';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
};

/**
 * Pure, deterministic, SSR-safe HTML entity decoder for rendered Markdown text.
 */
export function decodeHtmlEntities(text: string): string {
  return text.replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi,
    (match, dec?: string, hex?: string, named?: string) => {
      if (dec !== undefined) {
        const codePoint = Number.parseInt(dec, 10);
        return codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
      }
      if (hex !== undefined) {
        const codePoint = Number.parseInt(hex, 16);
        return codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
      }
      if (named !== undefined) {
        return NAMED_HTML_ENTITIES[named.toLowerCase()] ?? match;
      }
      return match;
    },
  );
}

const CODE_LANGUAGE_LABELS: Record<string, string> = {
  typescript: 'TypeScript',
  ts: 'TypeScript',
  javascript: 'JavaScript',
  js: 'JavaScript',
  xml: 'XML',
  html: 'HTML',
  css: 'CSS',
  bash: 'Bash',
  sh: 'Shell',
  json: 'JSON',
  plaintext: 'Code',
};

function formatCodeRegionLabel(language: string, index: number): string {
  const label = CODE_LANGUAGE_LABELS[language.toLowerCase()] ?? language;
  return `${label} code example ${index}`;
}

function extractPlainTextFromTokens(tokens: readonly Token[]): string {
  let result = '';
  for (const token of tokens) {
    if (token.type === 'html') {
      continue;
    }
    if (token.type === 'br') {
      result += ' ';
      continue;
    }
    if (token.type === 'codespan' || token.type === 'escape') {
      result += token.text;
      continue;
    }
    if ('tokens' in token && Array.isArray(token.tokens) && token.tokens.length > 0) {
      result += extractPlainTextFromTokens(token.tokens);
      continue;
    }
    if ('text' in token && typeof token.text === 'string') {
      result += decodeHtmlEntities(token.text);
    }
  }
  return result;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

export interface BlogTocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

const CALLOUT_LABELS: Record<string, { label: string; icon: string }> = {
  NOTE: { label: 'Note', icon: 'ℹ️' },
  TIP: { label: 'Tip', icon: '💡' },
  IMPORTANT: { label: 'Important', icon: '📌' },
  WARNING: { label: 'Warning', icon: '⚠️' },
  CAUTION: { label: 'Caution', icon: '🚨' },
};

function renderMarkedWithEnhancements(
  markdown: string,
  slug?: string,
): {
  html: string;
  toc: BlogTocItem[];
} {
  const toc: BlogTocItem[] = [];
  const localRenderer = new marked.Renderer();
  let codeBlockCount = 0;
  let tableCount = 0;

  localRenderer.code = ({ text, lang }: { text: string; lang?: string }) => {
    const rawLang = (lang || 'plaintext').trim();
    const language = /^[a-z0-9_-]+$/i.test(rawLang) ? rawLang : 'plaintext';
    const highlighted = hljs.getLanguage(language)
      ? hljs.highlight(text, { language }).value
      : escapeHtml(text);
    const displayLang = language === 'plaintext' ? 'text' : language;
    codeBlockCount += 1;
    const regionLabel = escapeHtml(formatCodeRegionLabel(language, codeBlockCount));

    return `<div class="code-block-wrapper">
  <div class="code-header">
    <span class="lang-badge">${displayLang}</span>
    <button type="button" class="copy-btn">Copy</button>
  </div>
  <pre tabindex="0" role="region" aria-label="${regionLabel}"><code class="hljs language-${language}">${highlighted}</code></pre>
</div>`;
  };
  localRenderer.heading = function ({ tokens, depth }) {
    const htmlContent = this.parser.parseInline(tokens);
    const plainText = extractPlainTextFromTokens(tokens).trim();
    const id = slugifyHeading(plainText);
    if (depth === 2 || depth === 3) {
      toc.push({ id, text: plainText, level: depth });
    }
    const anchorHref = slug ? `blog/${encodeURIComponent(slug)}#${id}` : `#${id}`;
    return `<h${depth} id="${escapeHtml(id)}">${htmlContent}<a class="heading-anchor" href="${escapeHtml(anchorHref)}" aria-label="Link to ${escapeHtml(plainText)}">#</a></h${depth}>\n`;
  };

  localRenderer.blockquote = function ({ tokens }) {
    const inner = this.parser.parse(tokens);
    const calloutMatch = inner.match(
      /^<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:<br\s*\/?>|\n)?/i,
    );
    if (calloutMatch) {
      const kind = calloutMatch[1].toUpperCase();
      const meta = CALLOUT_LABELS[kind] ?? { label: kind, icon: 'ℹ️' };
      const cleaned = inner.replace(calloutMatch[0], '<p>');
      return `<div class="markdown-callout callout-${kind.toLowerCase()}" role="note">
  <div class="callout-title"><span>${meta.icon}</span><span>${meta.label}</span></div>
  ${cleaned}
</div>\n`;
    }
    return `<blockquote>\n${inner}</blockquote>\n`;
  };

  localRenderer.table = function (token) {
    const tableHtml = marked.Renderer.prototype.table.call(this, token);
    tableCount += 1;
    return `<div class="table-scroll-wrapper" tabindex="0" role="region" aria-label="Data table ${tableCount}">${tableHtml}</div>\n`;
  };

  const html = marked.parse(markdown, { async: false, renderer: localRenderer }) as string;
  return { html, toc };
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

      const rawAttrVal = match[2] ?? match[3] ?? match[4] ?? '';
      const attrVal = decodeHtmlEntities(rawAttrVal);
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

export function fetchBlogPost(
  slug: string,
  http: HttpClient,
  sanitizer: DomSanitizer,
  seo: SeoService,
): Observable<BlogPostData | null> {
  if (!slug || !/^[a-z0-9-]+$/i.test(slug)) return of(null);

  // Use relative path to work with subdirectory deployments (GitHub Pages)
  return http.get(`content/blog/${slug}.md`, { responseType: 'text' }).pipe(
    map((raw) => {
      if (
        raw.trim().toLowerCase().startsWith('<!doctype html>') ||
        raw.trim().toLowerCase().startsWith('<html')
      ) {
        throw new Error('Not found');
      }

      const { meta, body } = parseFrontmatter(raw);
      const bodyWithoutLeadingH1 = body.replace(/^\s*#\s+[^\r\n]+\r?\n+/, '');
      const wordCount = bodyWithoutLeadingH1.trim().split(/\s+/).filter(Boolean).length;
      const readingTimeMinutes = Math.max(1, Math.ceil(wordCount / 220));
      const { html: rawHtml, toc } = renderMarkedWithEnhancements(bodyWithoutLeadingH1, slug);
      const html = sanitizeBlogHtml(rawHtml);
      const data: BlogPostData = {
        meta: {
          slug,
          title: meta.title ?? slug,
          publishedAt: meta.publishedAt ?? '',
          tags: meta.tags ?? [],
          excerpt: meta.excerpt ?? '',
          ...(meta.package ? { package: meta.package } : {}),
        } satisfies BlogPost,
        html: sanitizer.bypassSecurityTrustHtml(html),
        readingTimeMinutes,
        toc,
      };

      // Update SEO Metadata dynamically
      seo.updateMetadata({
        title: data.meta.title,
        description: data.meta.excerpt,
        keywords: data.meta.tags.join(', '),
        url: `/blog/${slug}`,
        type: 'article',
      });

      return data;
    }),
    catchError(() => of(null)),
  );
}

export const blogPostResolver: ResolveFn<BlogPostData | null> = (route: ActivatedRouteSnapshot) => {
  const slug = route.paramMap.get('slug') ?? '';
  const http = inject(HttpClient);
  const sanitizer = inject(DomSanitizer);
  const seo = inject(SeoService);
  return fetchBlogPost(slug, http, sanitizer, seo);
};
