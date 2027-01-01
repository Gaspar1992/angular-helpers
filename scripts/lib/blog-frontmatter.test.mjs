import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeBlogChannel, parseBlogFrontmatter } from './blog-frontmatter.mjs';

describe('parseBlogFrontmatter', () => {
  it('returns default empty result when frontmatter is missing', () => {
    const result = parseBlogFrontmatter('# Heading\n\nBody content without frontmatter.\n');

    assert.deepEqual(result, {
      hasFrontmatter: false,
      title: undefined,
      tags: [],
      package: undefined,
      spotlightImage: undefined,
      lang: undefined,
      channel: 'stable',
    });
    assert.equal(Object.hasOwn(result, 'title'), true);
    assert.equal(Object.hasOwn(result, 'package'), true);
    assert.equal(Object.hasOwn(result, 'spotlightImage'), true);
  });

  it('parses multiline bracketed tags', () => {
    const raw = [
      '---',
      'title: Multiline bracket tags',
      'tags:',
      '  [',
      "    'angular',",
      '    "signals",',
      '    core',
      '  ]',
      '---',
      '',
      'Content',
    ].join('\n');

    assert.deepEqual(parseBlogFrontmatter(raw), {
      hasFrontmatter: true,
      title: 'Multiline bracket tags',
      tags: ['angular', 'signals', 'core'],
      package: undefined,
      spotlightImage: undefined,
      lang: undefined,
      channel: 'stable',
    });
  });

  it('parses YAML list tags with and without quotes', () => {
    const raw = [
      '---',
      'title: YAML list tags',
      'tags:',
      '  - angular',
      "  - 'browser-web-apis'",
      '  - "zoneless"',
      '---',
      '',
      'Content',
    ].join('\n');

    assert.deepEqual(parseBlogFrontmatter(raw), {
      hasFrontmatter: true,
      title: 'YAML list tags',
      tags: ['angular', 'browser-web-apis', 'zoneless'],
      package: undefined,
      spotlightImage: undefined,
      lang: undefined,
      channel: 'stable',
    });
  });

  it('parses inline bracketed tags', () => {
    const raw = [
      '---',
      'title: Inline tags',
      `tags: ['angular', "worker-http", performance]`,
      '---',
      '',
      'Content',
    ].join('\n');

    assert.deepEqual(parseBlogFrontmatter(raw), {
      hasFrontmatter: true,
      title: 'Inline tags',
      tags: ['angular', 'worker-http', 'performance'],
      package: undefined,
      spotlightImage: undefined,
      lang: undefined,
      channel: 'stable',
    });
  });

  it('parses inline comma-separated tags without brackets', () => {
    const raw = ['---', 'tags: angular, storage, indexeddb', '---'].join('\n');

    assert.deepEqual(parseBlogFrontmatter(raw), {
      hasFrontmatter: true,
      title: undefined,
      tags: ['angular', 'storage', 'indexeddb'],
      package: undefined,
      spotlightImage: undefined,
      lang: undefined,
      channel: 'stable',
    });
  });

  it('strips single and double quotes from package values', () => {
    const singleQuoted = [
      '---',
      "package: ' @angular-helpers/security '",
      'tags: [security]',
      '---',
    ].join('\n');
    const doubleQuoted = ['---', 'package: "storage"', 'tags: [storage]', '---'].join('\n');
    const unquoted = ['---', 'package: none', 'tags: [angular]', '---'].join('\n');

    assert.equal(parseBlogFrontmatter(singleQuoted).package, '@angular-helpers/security');
    assert.equal(parseBlogFrontmatter(doubleQuoted).package, 'storage');
    assert.equal(parseBlogFrontmatter(unquoted).package, 'none');
  });

  it('parses optional spotlightImage values with single, double, or no quotes', () => {
    const singleQuoted = [
      '---',
      "package: 'core'",
      "spotlightImage: ' core-router '",
      'tags: [core, router]',
      '---',
    ].join('\n');
    const doubleQuoted = [
      '---',
      'package: "openlayers"',
      'spotlightImage: "openlayers-webgl"',
      'tags: [openlayers, webgl]',
      '---',
    ].join('\n');
    const unquoted = [
      '---',
      'package: schematics',
      'spotlightImage: schematics-lts-migrations',
      'tags: [schematics]',
      '---',
    ].join('\n');

    assert.equal(parseBlogFrontmatter(singleQuoted).spotlightImage, 'core-router');
    assert.equal(parseBlogFrontmatter(doubleQuoted).spotlightImage, 'openlayers-webgl');
    assert.equal(parseBlogFrontmatter(unquoted).spotlightImage, 'schematics-lts-migrations');
  });

  it('parses channel and lang values and defaults omitted/unknown channel to stable', () => {
    const nextPost = ['---', "channel: 'next'", "lang: 'en'", 'tags: [core]', '---'].join('\n');
    const experimentalEsPost = [
      '---',
      'channel: "experimental"',
      'lang: "es"',
      'tags: [ai]',
      '---',
    ].join('\n');
    const unknownChannel = ['---', 'channel: canary', 'tags: [core]', '---'].join('\n');

    assert.equal(parseBlogFrontmatter(nextPost).channel, 'next');
    assert.equal(parseBlogFrontmatter(nextPost).lang, 'en');
    assert.equal(parseBlogFrontmatter(experimentalEsPost).channel, 'experimental');
    assert.equal(parseBlogFrontmatter(experimentalEsPost).lang, 'es');
    assert.equal(parseBlogFrontmatter(unknownChannel).channel, 'stable');
    assert.equal(normalizeBlogChannel(undefined), 'stable');
    assert.equal(normalizeBlogChannel('NEXT'), 'next');
    assert.equal(normalizeBlogChannel('experimental'), 'experimental');
  });

  it('handles CRLF line endings', () => {
    const raw = [
      '---',
      'package: "yjs"',
      'spotlightImage: "core-rxjs-interop"',
      'tags:',
      '  - yjs',
      '  - signals',
      '---',
      '',
      'Body',
    ].join('\r\n');

    assert.deepEqual(parseBlogFrontmatter(raw), {
      hasFrontmatter: true,
      title: undefined,
      tags: ['yjs', 'signals'],
      package: 'yjs',
      spotlightImage: 'core-rxjs-interop',
      lang: undefined,
      channel: 'stable',
    });
  });
});
