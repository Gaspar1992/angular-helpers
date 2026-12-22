import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUBLIC_DEMO_METADATA, formatDemoDocumentTitle } from './config/demo.config';

const BASE_URL = 'https://gaspar1992.github.io/angular-helpers';
const DIST_BROWSER_DIR = resolve(process.cwd(), 'dist/angular-helpers/browser');

interface ExtractedSeoTags {
  title: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogUrl: string | null;
  ogImage: string | null;
  twitterTitle: string | null;
  twitterDescription: string | null;
  canonical: string | null;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractMetaContent(
  html: string,
  attrName: 'property' | 'name',
  attrValue: string,
): string | null {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `<meta[^>]*\\b${attrName}="${escaped}"[^>]*\\bcontent="([^"]*)"[^>]*>|<meta[^>]*\\bcontent="([^"]*)"[^>]*\\b${attrName}="${escaped}"[^>]*>`,
    'i',
  );
  const match = pattern.exec(html);
  const raw = match?.[1] ?? match?.[2] ?? null;
  return raw !== null ? decodeHtmlEntities(raw) : null;
}

function extractSeoTags(html: string): ExtractedSeoTags {
  const titleMatch = /<title>([^<]*)<\/title>/i.exec(html);
  const canonicalMatch =
    /<link[^>]*\brel="canonical"[^>]*\bhref="([^"]*)"[^>]*>|<link[^>]*\bhref="([^"]*)"[^>]*\brel="canonical"[^>]*>/i.exec(
      html,
    );

  return {
    title: titleMatch ? decodeHtmlEntities(titleMatch[1]) : null,
    ogTitle: extractMetaContent(html, 'property', 'og:title'),
    ogDescription: extractMetaContent(html, 'property', 'og:description'),
    ogUrl: extractMetaContent(html, 'property', 'og:url'),
    ogImage: extractMetaContent(html, 'property', 'og:image'),
    twitterTitle: extractMetaContent(html, 'name', 'twitter:title'),
    twitterDescription: extractMetaContent(html, 'name', 'twitter:description'),
    canonical: canonicalMatch ? decodeHtmlEntities(canonicalMatch[1] ?? canonicalMatch[2]) : null,
  };
}

describe('prerendered demo HTML verification', () => {
  it('extracts and decodes title, Open Graph, Twitter, and canonical tags from HTML', () => {
    const sampleHtml = `<!doctype html><html><head>
      <title>Storage &amp; Entity Management — Demo — Angular Helpers</title>
      <meta property="og:title" content="Storage &amp; Entity Management — Demo — Angular Helpers" />
      <meta property="og:description" content="Reactive storage demo" />
      <meta property="og:url" content="${BASE_URL}/demo/storage" />
      <meta property="og:image" content="${BASE_URL}/icon.png" />
      <meta name="twitter:title" content="Storage &amp; Entity Management — Demo — Angular Helpers" />
      <meta name="twitter:description" content="Reactive storage demo" />
      <link rel="canonical" href="${BASE_URL}/demo/storage" />
    </head></html>`;

    expect(extractSeoTags(sampleHtml)).toEqual({
      title: 'Storage & Entity Management — Demo — Angular Helpers',
      ogTitle: 'Storage & Entity Management — Demo — Angular Helpers',
      ogDescription: 'Reactive storage demo',
      ogUrl: `${BASE_URL}/demo/storage`,
      ogImage: `${BASE_URL}/icon.png`,
      twitterTitle: 'Storage & Entity Management — Demo — Angular Helpers',
      twitterDescription: 'Reactive storage demo',
      canonical: `${BASE_URL}/demo/storage`,
    });
  });

  const hasBuiltDemoOutput = existsSync(resolve(DIST_BROWSER_DIR, 'demo/index.html'));

  it.skipIf(!hasBuiltDemoOutput)(
    'emits static index.html with route-specific SEO tags for all 10 public demo routes and excludes demo/library-services',
    () => {
      expect(existsSync(resolve(DIST_BROWSER_DIR, 'demo/library-services/index.html'))).toBe(false);

      for (const entry of PUBLIC_DEMO_METADATA) {
        const relPath = entry.path.replace(/^\//, '');
        const htmlPath = resolve(DIST_BROWSER_DIR, relPath, 'index.html');
        expect(existsSync(htmlPath), `Missing prerendered HTML at ${htmlPath}`).toBe(true);

        const html = readFileSync(htmlPath, 'utf8');
        const tags = extractSeoTags(html);
        const expectedTitle = formatDemoDocumentTitle(entry.path);
        const expectedUrl = `${BASE_URL}${entry.path}`;
        const expectedImage = `${BASE_URL}${entry.image}`;

        expect(tags.title).toBe(expectedTitle);
        expect(tags.ogTitle).toBe(expectedTitle);
        expect(tags.ogDescription).toBe(entry.description);
        expect(tags.ogUrl).toBe(expectedUrl);
        expect(tags.ogImage).toBe(expectedImage);
        expect(tags.twitterTitle).toBe(expectedTitle);
        expect(tags.twitterDescription).toBe(entry.description);
        expect(tags.canonical).toBe(expectedUrl);
      }
    },
  );
});
