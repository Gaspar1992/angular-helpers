import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseBlogFrontmatter } from './blog-frontmatter.mjs';

describe('parseBlogFrontmatter', () => {
  it('returns default empty result when frontmatter is missing', () => {
    const result = parseBlogFrontmatter('# Heading\n\nBody content without frontmatter.\n');

    assert.deepEqual(result, {
      hasFrontmatter: false,
      tags: [],
      package: undefined,
    });
    assert.equal(Object.hasOwn(result, 'package'), true);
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
      tags: ['angular', 'signals', 'core'],
      package: undefined,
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
      tags: ['angular', 'browser-web-apis', 'zoneless'],
      package: undefined,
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
      tags: ['angular', 'worker-http', 'performance'],
      package: undefined,
    });
  });

  it('parses inline comma-separated tags without brackets', () => {
    const raw = ['---', 'tags: angular, storage, indexeddb', '---'].join('\n');

    assert.deepEqual(parseBlogFrontmatter(raw), {
      hasFrontmatter: true,
      tags: ['angular', 'storage', 'indexeddb'],
      package: undefined,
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

  it('handles CRLF line endings', () => {
    const raw = [
      '---',
      'package: "yjs"',
      'tags:',
      '  - yjs',
      '  - signals',
      '---',
      '',
      'Body',
    ].join('\r\n');

    assert.deepEqual(parseBlogFrontmatter(raw), {
      hasFrontmatter: true,
      tags: ['yjs', 'signals'],
      package: 'yjs',
    });
  });
});
