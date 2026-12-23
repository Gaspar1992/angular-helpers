import { marked } from 'marked';
import hljs from 'highlight.js/lib/core';
import typescript from 'highlight.js/lib/languages/typescript';
import javascript from 'highlight.js/lib/languages/javascript';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';
import type { BlogTocItem } from './blog-post.resolver';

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

function formatCodeRegionLabel(language: string, index: number): string {
  const label = CODE_LANGUAGE_LABELS[language.toLowerCase()] ?? language;
  return `${label} code example ${index}`;
}

function stripHtmlTags(input: string): string {
  let result = '';
  let i = 0;

  while (i < input.length) {
    const lt = input.indexOf('<', i);
    if (lt === -1) {
      result += input.slice(i);
      break;
    }

    if (lt > i) {
      result += input.slice(i, lt);
    }

    let quote: '"' | "'" | null = null;
    let gt = -1;
    for (let idx = lt + 1; idx < input.length; idx++) {
      const ch = input[idx];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        gt = idx;
        break;
      }
    }

    if (gt === -1) {
      break;
    }
    i = gt + 1;
  }

  return result;
}

function slugifyHeading(text: string): string {
  return stripHtmlTags(text)
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

const CALLOUT_LABELS: Record<string, { label: string; icon: string }> = {
  NOTE: { label: 'Note', icon: 'ℹ️' },
  TIP: { label: 'Tip', icon: '💡' },
  IMPORTANT: { label: 'Important', icon: '📌' },
  WARNING: { label: 'Warning', icon: '⚠️' },
  CAUTION: { label: 'Caution', icon: '🚨' },
};

export function renderMarkedWithEnhancements(markdown: string): {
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
    const plainText = stripHtmlTags(htmlContent).trim();
    const id = slugifyHeading(plainText);
    if (depth === 2 || depth === 3) {
      toc.push({ id, text: plainText, level: depth });
    }
    return `<h${depth} id="${escapeHtml(id)}">${htmlContent}<a class="heading-anchor" href="#${escapeHtml(id)}" aria-label="Link to ${escapeHtml(plainText)}">#</a></h${depth}>\n`;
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
