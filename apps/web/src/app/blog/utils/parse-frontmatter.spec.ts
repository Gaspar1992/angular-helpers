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

  it('parses folded block scalars (> and >-) with paragraph breaks and colons', () => {
    const raw = [
      '---',
      'title: Folded Scalar Demo',
      'excerpt: >-',
      '  First line with a colon: v0.3.0: Overlays',
      '  and a URL https://gaspar1992.github.io/angular-helpers.',
      '',
      '  Second paragraph continues',
      '  on the next indented line.',
      'summary: >',
      '  Clipped folded scalar',
      '  with trailing newline.',
      'package: openlayers',
      '---',
      'Body',
    ].join('\n');

    const result = parseYamlFrontmatter(raw);
    expect(result.hasFrontmatter).toBe(true);
    expect(result.fields).toEqual({
      title: 'Folded Scalar Demo',
      excerpt:
        'First line with a colon: v0.3.0: Overlays and a URL https://gaspar1992.github.io/angular-helpers.\nSecond paragraph continues on the next indented line.',
      summary: 'Clipped folded scalar with trailing newline.\n',
      package: 'openlayers',
    });
    expect(result.fields['v0.3.0']).toBeUndefined();
    expect(result.fields['https']).toBeUndefined();
  });

  it('parses literal block scalars (| and |-) preserving line breaks and blank lines', () => {
    const raw = [
      '---',
      'notes: |-',
      '  Line one: key-like text',
      '  Line two',
      '',
      '  Line four',
      'clipped: |',
      '  Alpha',
      '  Beta',
      '---',
    ].join('\n');

    const result = parseYamlFrontmatter(raw);
    expect(result.fields).toEqual({
      notes: 'Line one: key-like text\nLine two\n\nLine four',
      clipped: 'Alpha\nBeta\n',
    });
    expect(result.fields['Line one']).toBeUndefined();
  });

  it('handles CRLF line endings in folded and literal block scalars', () => {
    const raw = [
      '---',
      'excerpt: >-',
      '  First line under CRLF',
      '  continues cleanly here.',
      'notes: |-',
      '  Line A',
      '  Line B',
      '---',
      '',
      'Body',
    ].join('\r\n');

    expect(parseYamlFrontmatter(raw)).toEqual({
      hasFrontmatter: true,
      fields: {
        excerpt: 'First line under CRLF continues cleanly here.',
        notes: 'Line A\nLine B',
      },
      tags: undefined,
      body: '\r\nBody',
    });
  });

  it('resolves empty block scalars to an empty string without swallowing subsequent keys', () => {
    const raw = [
      '---',
      'excerpt: >-',
      'title: Next Field',
      'notes: |-',
      'summary: >',
      'literal: |',
      '---',
    ].join('\n');

    expect(parseYamlFrontmatter(raw).fields).toEqual({
      excerpt: '',
      title: 'Next Field',
      notes: '',
      summary: '',
      literal: '',
    });
  });

  it('parses openlayers-overlays.md frontmatter folded excerpt without leaving >-', () => {
    const raw = [
      '---',
      "title: 'openlayers v0.3.0: Overlays — Popups, Tooltips, and Dynamic Angular Components on the Map'",
      "publishedAt: '2026-04-27'",
      'tags:',
      '  - openlayers',
      '  - angular',
      '  - maps',
      '  - overlays',
      '  - popups',
      '  - tooltips',
      '  - createcomponent',
      '  - signals',
      'excerpt: >-',
      '  The overlays entry point grows up. v0.3.0 ships <ol-popup> with content projection, [olTooltip] for hover labels, and a real OlPopupService that supports three content modes — string, HTMLElement, and dynamic Angular components via createComponent + hostElement. Selecting a feature, popping a card, and binding live signals to it now works out of the box, both declaratively and programmatically.',
      '---',
      '',
      '# openlayers v0.3.0 — Overlays',
    ].join('\n');

    const parsed = parseYamlFrontmatter(raw);
    expect(parsed.fields['excerpt']).toBe(
      'The overlays entry point grows up. v0.3.0 ships <ol-popup> with content projection, [olTooltip] for hover labels, and a real OlPopupService that supports three content modes — string, HTMLElement, and dynamic Angular components via createComponent + hostElement. Selecting a feature, popping a card, and binding live signals to it now works out of the box, both declaratively and programmatically.',
    );
    expect(parsed.fields['excerpt']).not.toMatch(/^[>|]/);
  });

  it('parses worker-http-hardening.md multiline folded excerpt without leaving >-', () => {
    const raw = [
      '---',
      "title: 'worker-http v0.7.0: hardening — cancellation that actually cancels, real timeouts, and a latent AES bug'",
      "publishedAt: '2026-04-21'",
      'tags:',
      '  - worker-http',
      '  - bugfix',
      '  - web-workers',
      '  - webcrypto',
      '  - angular',
      'excerpt: >-',
      '  A full audit of @angular-helpers/worker-http turned up three bugs hiding in',
      "  plain sight — cancellation that didn't cancel, a requestTimeout option that",
      '  did nothing, and an AES-CBC/CTR path that threw on every call. Here is what',
      '  we found, why it happened, and the plumbing fix that makes the package honest.',
      '---',
      '',
      'We shipped `@angular-helpers/worker-http`.',
    ].join('\n');

    const parsed = parseYamlFrontmatter(raw);
    expect(parsed.fields['excerpt']).toBe(
      "A full audit of @angular-helpers/worker-http turned up three bugs hiding in plain sight — cancellation that didn't cancel, a requestTimeout option that did nothing, and an AES-CBC/CTR path that threw on every call. Here is what we found, why it happened, and the plumbing fix that makes the package honest.",
    );
    expect(parsed.fields['excerpt']).not.toMatch(/^[>|]/);
  });
});
