import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  discoverDocumentedLlmPackages,
  generateLlmsFullTxt,
  generateLlmsTxt,
} from './generate-llms-txt.mjs';
import { PUBLISHED_PACKAGES } from './lib/published-packages.mjs';
import {
  extractLlmsDocsRoutes,
  verifyBlogDescriptions,
  verifyLlmsLinks,
  verifySitemapParity,
} from './verify-prerender-seo.mjs';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'angular-helpers-seo-test-'));
}

function writeHtml(rootDir, routePath) {
  const target =
    routePath === '/'
      ? path.join(rootDir, 'index.html')
      : path.join(rootDir, ...routePath.replace(/^\//, '').split('/'), 'index.html');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, '<html></html>', 'utf8');
}

describe('published catalog & prerender SEO parity checks', () => {
  it('discoverDocumentedLlmPackages emits all 10 published packages including libs/ai', () => {
    const packages = discoverDocumentedLlmPackages();
    assert.deepEqual(
      packages.map((p) => p.id),
      [...PUBLISHED_PACKAGES],
    );
    assert.equal(packages.length, 10);
    assert.equal(
      packages.some((p) => p.id === 'ai' && p.name === '@angular-helpers/ai'),
      true,
    );

    const llmsTxt = generateLlmsTxt();
    const llmsFullTxt = generateLlmsFullTxt();
    assert.equal(llmsTxt.includes('/docs/ai'), true);
    assert.equal(llmsTxt.includes('@angular-helpers/ai'), true);
    assert.equal(llmsFullTxt.includes('/docs/ai'), true);
    assert.equal(llmsFullTxt.includes('@angular-helpers/ai'), true);
  });

  it('verifySitemapParity passes when all expected prerendered routes match and fails on omitted or non-indexable routes', () => {
    const tmpDir = makeTempDir();
    try {
      const expectedRoutes = ['/', '/docs', '/docs/getting-started', '/docs/api'];
      for (const route of expectedRoutes) {
        writeHtml(tmpDir, route);
      }

      const validSitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://gaspar1992.github.io/angular-helpers/</loc></url>
  <url><loc>https://gaspar1992.github.io/angular-helpers/docs</loc></url>
  <url><loc>https://gaspar1992.github.io/angular-helpers/docs/getting-started</loc></url>
  <url><loc>https://gaspar1992.github.io/angular-helpers/docs/api</loc></url>
</urlset>`;

      assert.deepEqual(
        verifySitemapParity({
          sitemapXml: validSitemap,
          expectedRoutes,
          distBrowserDir: tmpDir,
        }),
        [],
      );

      // Omitting /docs/api must fail
      const missingApiSitemap = validSitemap.replace(
        '  <url><loc>https://gaspar1992.github.io/angular-helpers/docs/api</loc></url>\n',
        '',
      );
      const missingErrors = verifySitemapParity({
        sitemapXml: missingApiSitemap,
        expectedRoutes,
        distBrowserDir: tmpDir,
      });
      assert.equal(missingErrors.length, 1);
      assert.match(missingErrors[0], /missing expected prerendered route "\/docs\/api"/);

      // Including /404 must fail
      const with404Sitemap = validSitemap.replace(
        '</urlset>',
        '  <url><loc>https://gaspar1992.github.io/angular-helpers/404</loc></url>\n</urlset>',
      );
      const nonIndexableErrors = verifySitemapParity({
        sitemapXml: with404Sitemap,
        expectedRoutes,
        distBrowserDir: tmpDir,
      });
      assert.equal(nonIndexableErrors.length, 1);
      assert.match(nonIndexableErrors[0], /non-indexable route "\/404"/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('verifyLlmsLinks passes for prerendered published docs links and fails if a 404 /docs/ai link is added', () => {
    const tmpDir = makeTempDir();
    try {
      writeHtml(tmpDir, '/docs/core');
      writeHtml(tmpDir, '/docs/browser-web-apis');

      const validLlms = [
        '- [Core (`@angular-helpers/core`)](https://gaspar1992.github.io/angular-helpers/docs/core)',
        '- [Browser Web APIs (`@angular-helpers/browser-web-apis`)](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis)',
      ].join('\n');

      assert.deepEqual(verifyLlmsLinks({ llmsContent: validLlms, distBrowserDir: tmpDir }), []);

      const brokenLlms = `${validLlms}\n- [AI (\`@angular-helpers/ai\`)](https://gaspar1992.github.io/angular-helpers/docs/ai)`;
      const linkErrors = verifyLlmsLinks({ llmsContent: brokenLlms, distBrowserDir: tmpDir });
      assert.equal(linkErrors.length >= 1, true);
      assert.equal(
        linkErrors.some((err) => err.includes('/docs/ai') && err.includes('no prerendered page')),
        true,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('extractLlmsDocsRoutes matches exact baseUrl hostnames and ignores lookalike hosts', () => {
    const content = [
      'https://gaspar1992.github.io/angular-helpers/docs/core',
      'https://gaspar1992Xgithub.io/angular-helpers/docs/spoofed',
      'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/inject-key-stroke/',
    ].join('\n');

    assert.deepEqual(extractLlmsDocsRoutes(content), [
      '/docs/browser-web-apis/inject-key-stroke',
      '/docs/core',
    ]);
  });

  it('verifyBlogDescriptions passes for valid matching descriptions including apostrophes and HTML entities', () => {
    const description =
      "A full audit of @angular-helpers/worker-http — <ol-popup> & cancellation that didn't cancel.";
    const encoded = description.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const html = `<!doctype html><html><head>
      <meta name="description" content="${encoded}">
      <meta property="og:description" content="${encoded}">
      <meta name="twitter:description" content="${encoded}">
    </head></html>`;

    assert.deepEqual(
      verifyBlogDescriptions('/blog/worker-http-hardening', html, { description }),
      [],
    );
  });

  it('verifyBlogDescriptions fails when descriptions contain YAML block scalar indicators, are missing/short, or mismatch', () => {
    const yamlIndicatorHtml = `<!doctype html><html><head>
      <meta name="description" content="&gt;-">
      <meta property="og:description" content="&gt;-">
      <meta name="twitter:description" content="&gt;-">
    </head></html>`;
    const indicatorErrors = verifyBlogDescriptions('/blog/openlayers-overlays', yamlIndicatorHtml, {
      description: '>-',
    });
    assert.equal(indicatorErrors.length, 4);
    assert.equal(
      indicatorErrors.every((err) => err.includes('raw YAML block scalar indicator ">-"')),
      true,
    );

    const mismatchedHtml = `<!doctype html><html><head>
      <meta name="description" content="A valid blog description that is long enough to pass.">
      <meta property="og:description" content="A different OG description that does not match meta.">
      <meta name="twitter:description" content="Short">
    </head></html>`;
    const mismatchErrors = verifyBlogDescriptions('/blog/sample', mismatchedHtml, {
      description: 'Different JSON-LD description that does not match.',
    });
    assert.equal(
      mismatchErrors.some((err) => err.includes('twitter:description is too short')),
      true,
    );
    assert.equal(
      mismatchErrors.some(
        (err) => err.includes('og:description') && err.includes('does not match'),
      ),
      true,
    );
    assert.equal(
      mismatchErrors.some(
        (err) => err.includes('BlogPosting JSON-LD description') && err.includes('does not match'),
      ),
      true,
    );
  });
});
