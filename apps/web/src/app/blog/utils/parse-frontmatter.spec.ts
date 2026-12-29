import { describe, expect, it } from 'vitest';
import { parseYamlFrontmatter } from './parse-frontmatter';

describe('parseYamlFrontmatter', () => {
  it('returns empty fields and original body when frontmatter is missing', () => {
    const raw = '# Heading\n\nBody content without frontmatter.\n';

    expect(parseYamlFrontmatter(raw)).toEqual({
      hasFrontmatter: false,
      fields: {},
      tags: undefined,
      body: raw,
    });
  });

  it('accepts closing delimiter at end of file with LF and CRLF line endings', () => {
    const lfRaw = ['---', 'title: EOF Frontmatter', 'tags: [angular, core]', '---'].join('\n');
    const crlfRaw = ['---', 'title: "EOF CRLF"', 'tags: [angular, signals]', '---'].join('\r\n');

    expect(parseYamlFrontmatter(lfRaw)).toEqual({
      hasFrontmatter: true,
      fields: { title: 'EOF Frontmatter' },
      tags: ['angular', 'core'],
      body: '',
    });

    expect(parseYamlFrontmatter(crlfRaw)).toEqual({
      hasFrontmatter: true,
      fields: { title: 'EOF CRLF' },
      tags: ['angular', 'signals'],
      body: '',
    });
  });

  it('handles CRLF line endings with body content', () => {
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

    expect(parseYamlFrontmatter(raw)).toEqual({
      hasFrontmatter: true,
      fields: {
        package: 'yjs',
        spotlightImage: 'core-rxjs-interop',
      },
      tags: ['yjs', 'signals'],
      body: '\r\nBody',
    });
  });

  it('parses multiline bracketed tag arrays with mixed quotes and trailing commas', () => {
    const raw = [
      '---',
      'title: Multiline bracket tags',
      'tags:',
      '  [',
      "    ' angular ',",
      '    "signals",',
      '    core,',
      '  ]',
      '---',
      '',
      'Content',
    ].join('\n');

    expect(parseYamlFrontmatter(raw)).toEqual({
      hasFrontmatter: true,
      fields: { title: 'Multiline bracket tags' },
      tags: ['angular', 'signals', 'core'],
      body: '\nContent',
    });
  });

  it('parses YAML dash-list tags with single, double, or no quotes', () => {
    const raw = [
      '---',
      'title: YAML list tags',
      'tags:',
      '  - angular',
      "  - ' browser-web-apis '  ",
      '  - "zoneless"',
      '---',
      '',
      'Content',
    ].join('\n');

    expect(parseYamlFrontmatter(raw)).toEqual({
      hasFrontmatter: true,
      fields: { title: 'YAML list tags' },
      tags: ['angular', 'browser-web-apis', 'zoneless'],
      body: '\nContent',
    });
  });

  it('parses inline bracketed tags and inline comma-separated tags without brackets', () => {
    const bracketed = [
      '---',
      `tags: ['angular', " worker-http ", performance]`,
      '---',
      'Body',
    ].join('\n');
    const unbracketed = ['---', 'tags: angular, storage, indexeddb', '---'].join('\n');

    expect(parseYamlFrontmatter(bracketed).tags).toEqual(['angular', 'worker-http', 'performance']);
    expect(parseYamlFrontmatter(unbracketed).tags).toEqual(['angular', 'storage', 'indexeddb']);
  });

  it('normalizes quote stripping and whitespace trimming for scalar values', () => {
    const raw = [
      '---',
      "title: '  Angular: Signals & Helpers  '",
      'package: " @angular-helpers/security "',
      'spotlightImage:   core-router   ',
      '---',
    ].join('\n');

    expect(parseYamlFrontmatter(raw)).toEqual({
      hasFrontmatter: true,
      fields: {
        title: 'Angular: Signals & Helpers',
        package: '@angular-helpers/security',
        spotlightImage: 'core-router',
      },
      tags: undefined,
      body: '',
    });
  });

  it('returns an empty tag array when tags is declared empty', () => {
    const inlineEmpty = ['---', 'tags: []', '---'].join('\n');
    const blockEmpty = ['---', 'tags:', 'title: Empty Block Tags', '---'].join('\n');

    expect(parseYamlFrontmatter(inlineEmpty).tags).toEqual([]);
    expect(parseYamlFrontmatter(blockEmpty)).toEqual({
      hasFrontmatter: true,
      fields: { title: 'Empty Block Tags' },
      tags: [],
      body: '',
    });
  });
});
