import { marked, type Token } from 'marked';
import hljs from 'highlight.js/lib/core';
import typescript from 'highlight.js/lib/languages/typescript';
import javascript from 'highlight.js/lib/languages/javascript';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';
import type { BlogTocItem } from './blog-post.resolver';
import {
  formatCodeLines,
  parseCodeFenceInfo,
  parseHighlightLines,
} from '../../shared/components/code-block/code-line-formatter';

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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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

function formatCodeRegionLabel(language: string, index: number, lang: 'en' | 'es' = 'en'): string {
  const label = CODE_LANGUAGE_LABELS[language.toLowerCase()] ?? language;
  return lang === 'es' ? `Ejemplo de código ${label} ${index}` : `${label} code example ${index}`;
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

function createUniqueHeadingId(baseSlug: string, usedIds: Set<string>): string {
  const normalizedBase = baseSlug || 'section';
  let candidate = normalizedBase;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${normalizedBase}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

const CALLOUT_LABELS: Record<string, { label: string; icon: string }> = {
  NOTE: { label: 'Note', icon: 'ℹ️' },
  TIP: { label: 'Tip', icon: '💡' },
  IMPORTANT: { label: 'Important', icon: '📌' },
  WARNING: { label: 'Warning', icon: '⚠️' },
  CAUTION: { label: 'Caution', icon: '🚨' },
};

function getNormalizedBasePrefix(prepareInternalUrl?: (path: string) => string): string {
  if (!prepareInternalUrl) return '';
  const trimmed = prepareInternalUrl('/').replace(/\/+$/, '');
  return trimmed === '' || trimmed === '/' ? '' : trimmed;
}

function hasBasePrefix(href: string, basePrefix: string): boolean {
  if (!basePrefix || !href.startsWith(basePrefix)) return false;
  if (href.length === basePrefix.length) return true;
  const nextChar = href[basePrefix.length];
  return nextChar === '/' || nextChar === '?' || nextChar === '#';
}

export function renderMarkedWithEnhancements(
  markdown: string,
  slug?: string,
  prepareInternalUrl?: (path: string) => string,
  postLang: 'en' | 'es' = 'en',
): {
  html: string;
  toc: BlogTocItem[];
} {
  const toc: BlogTocItem[] = [];
  const usedHeadingIds = new Set<string>();
  const localRenderer = new marked.Renderer();
  const basePrefix = getNormalizedBasePrefix(prepareInternalUrl);
  let codeBlockCount = 0;
  let tableCount = 0;
  const isSpanish = postLang === 'es';
  const copyLabel = isSpanish ? 'Copiar' : 'Copy';

  localRenderer.link = function (token) {
    const href = token.href;
    if (
      prepareInternalUrl &&
      typeof href === 'string' &&
      href.startsWith('/') &&
      !href.startsWith('//') &&
      !hasBasePrefix(href, basePrefix)
    ) {
      return marked.Renderer.prototype.link.call(this, {
        ...token,
        href: prepareInternalUrl(href),
      });
    }
    return marked.Renderer.prototype.link.call(this, token);
  };

  localRenderer.code = ({ text, lang }: { text: string; lang?: string }) => {
    const { language, showLineNumbers, highlightLines } = parseCodeFenceInfo(lang);
    const highlighted = hljs.getLanguage(language)
      ? hljs.highlight(text, { language }).value
      : escapeHtml(text);
    const hasLineFormatting = showLineNumbers || parseHighlightLines(highlightLines).size > 0;
    const highlightLabel = isSpanish ? 'Línea destacada: ' : 'Highlighted line: ';
    const formattedCode = formatCodeLines(highlighted, {
      showLineNumbers,
      highlightLines,
      highlightLabel,
    });
    const codeClass = hasLineFormatting
      ? `hljs language-${language} has-line-formatting`
      : `hljs language-${language}`;
    const displayLang = language === 'plaintext' ? 'text' : language;
    codeBlockCount += 1;
    const regionLabel = escapeHtml(formatCodeRegionLabel(language, codeBlockCount, postLang));

    return `<div class="code-block-wrapper">
  <div class="code-header">
    <span class="lang-badge">${displayLang}</span>
    <button type="button" class="copy-btn">${copyLabel}</button>
  </div>
  <pre tabindex="0" role="region" aria-label="${regionLabel}"><code class="${codeClass}">${formattedCode}</code></pre>
</div>`;
  };
  localRenderer.heading = function ({ tokens, depth }) {
    const htmlContent = this.parser.parseInline(tokens);
    const plainText = extractPlainTextFromTokens(tokens).trim();
    const baseId = slugifyHeading(plainText) || 'section';
    const id = createUniqueHeadingId(baseId, usedHeadingIds);
    if (depth === 2 || depth === 3) {
      toc.push({ id, text: plainText, level: depth });
    }
    const anchorHref = slug ? `blog/${encodeURIComponent(slug)}#${id}` : `#${id}`;
    const anchorAriaPrefix = isSpanish ? 'Enlace a' : 'Link to';
    return `<h${depth} id="${escapeHtml(id)}">${htmlContent}<a class="heading-anchor" href="${escapeHtml(anchorHref)}" aria-label="${anchorAriaPrefix} ${escapeHtml(plainText)}">#</a></h${depth}>\n`;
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
    const tableLabel = isSpanish ? `Tabla de datos ${tableCount}` : `Data table ${tableCount}`;
    return `<div class="table-scroll-wrapper" tabindex="0" role="region" aria-label="${tableLabel}">${tableHtml}</div>\n`;
  };

  const html = marked.parse(markdown, { async: false, renderer: localRenderer }) as string;
  return { html, toc };
}
