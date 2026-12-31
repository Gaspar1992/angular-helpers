import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { verifyBlogDescriptions } from './verify-prerender-seo.mjs';

describe('prerender SEO verification', () => {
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
