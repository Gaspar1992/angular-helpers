import { Component, provideZonelessChangeDetection } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PRETTY_DOM_MAX_LENGTH, prettyDOM, render } from './public-api';

describe('prettyDOM and RenderResult.debug()', () => {
  it('formats nested elements, attributes, void tags, comments, and text cleanly', () => {
    const container = document.createElement('section');
    container.setAttribute('data-testid', 'card');
    container.innerHTML =
      '<!-- Header --><h2>Hello   World</h2><input type="text" disabled placeholder="Say &quot;hi&quot;" /><span class="empty"></span><!---->';

    const output = prettyDOM(container);

    expect(output).toContain('<section data-testid="card">');
    expect(output).toContain('<!-- Header -->');
    expect(output).toContain('<h2>Hello World</h2>');
    expect(output).toContain('<input type="text" disabled placeholder="Say &quot;hi&quot;" />');
    expect(output).toContain('<span class="empty" />');
    expect(output).not.toContain('<!---->');
    expect(output).toContain('</section>');
  });

  it('defaults to document.body when called with no arguments and handles Document input', () => {
    document.body.innerHTML = '<main><p>Body Content</p></main>';
    expect(prettyDOM()).toContain('<p>Body Content</p>');
    expect(prettyDOM(null)).toContain('<p>Body Content</p>');
    expect(prettyDOM(document)).toContain('<p>Body Content</p>');
    document.body.innerHTML = '';
  });

  it('truncates output when exceeding maxLength and returns empty string for non-positive maxLength', () => {
    const container = document.createElement('div');
    container.textContent = 'A'.repeat(200);

    expect(DEFAULT_PRETTY_DOM_MAX_LENGTH).toBe(7000);
    expect(prettyDOM(container, 0)).toBe('');
    expect(prettyDOM(container, -5)).toBe('');

    const truncated = prettyDOM(container, 25);
    expect(truncated.endsWith('...')).toBe(true);
    expect(truncated.length).toBe(28);
  });

  it('stops traversing nodes once maxLength is exceeded and matches full-tree truncation identically', () => {
    const container = document.createElement('div');
    container.setAttribute('data-testid', 'large-root');

    const rows: HTMLElement[] = [];
    for (let i = 0; i < 2000; i++) {
      const row = document.createElement('div');
      row.setAttribute('data-index', String(i));
      const span = document.createElement('span');
      span.textContent = `Row item ${i}`;
      row.appendChild(span);
      container.appendChild(row);
      rows.push(row);
    }

    const lateNode = rows[1500];
    const tagNameDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'tagName');
    expect(tagNameDescriptor?.get).toBeDefined();

    let lateNodeVisited = 0;
    Object.defineProperty(lateNode, 'tagName', {
      configurable: true,
      get() {
        lateNodeVisited++;
        return tagNameDescriptor!.get!.call(this);
      },
    });

    try {
      const truncated = prettyDOM(container, 500);
      expect(truncated.endsWith('...')).toBe(true);
      expect(truncated.length).toBe(503);
      expect(lateNodeVisited).toBe(0);

      // Verify exact byte-for-byte parity with full-tree formatting + slice
      const full = prettyDOM(container, Number.POSITIVE_INFINITY);
      expect(lateNodeVisited).toBeGreaterThan(0);
      expect(truncated).toBe(`${full.slice(0, 500)}...`);

      // Verify very small maxLength stops before traversing children
      lateNodeVisited = 0;
      const tiny = prettyDOM(container, 10);
      expect(tiny).toBe(`${full.slice(0, 10)}...`);
      expect(tiny.length).toBe(13);
      expect(lateNodeVisited).toBe(0);
    } finally {
      delete (lateNode as { tagName?: string }).tagName;
    }
  });

  it('preserves exact formatting and truncation boundaries for inline, multiline, comment, and empty elements', () => {
    const container = document.createElement('article');
    container.innerHTML =
      '<!-- Leading\nComment --><span class="ws">   <!---->  </span><p>Single</p><div><!-- Inline Comment --></div>';
    const multiText = document.createElement('div');
    multiText.appendChild(document.createTextNode('First'));
    multiText.appendChild(document.createTextNode('Second'));
    container.appendChild(multiText);

    const full = prettyDOM(container, Number.POSITIVE_INFINITY);
    expect(full).toContain('<span class="ws" />');
    expect(full).toContain('<p>Single</p>');
    expect(full).toContain('<div><!-- Inline Comment --></div>');
    expect(full).toContain('<div>\n    First\n    Second\n  </div>');

    // Exact boundary: maxLength === full.length does not truncate
    expect(prettyDOM(container, full.length)).toBe(full);
    // One character short: truncates with "..."
    expect(prettyDOM(container, full.length - 1)).toBe(`${full.slice(0, full.length - 1)}...`);
    // Mid-tree truncation
    expect(prettyDOM(container, 60)).toBe(`${full.slice(0, 60)}...`);
  });

  it('logs formatted component DOM, specific element, or array of elements via result.debug()', async () => {
    @Component({
      selector: 'ah-debug-host',
      template: `
        <header data-testid="hdr">Top</header>
        <main data-testid="body"><button type="button">Action</button></main>
      `,
    })
    class DebugHostComponent {}

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const { debug, getByTestId } = await render(DebugHostComponent, {
        providers: [provideZonelessChangeDetection()],
      });

      debug();
      expect(logSpy).toHaveBeenLastCalledWith(
        expect.stringContaining('<header data-testid="hdr">Top</header>'),
      );
      expect(logSpy).toHaveBeenLastCalledWith(
        expect.stringContaining('<button type="button">Action</button>'),
      );

      const bodyEl = getByTestId('body');
      debug(bodyEl, 30);
      expect(logSpy).toHaveBeenLastCalledWith(expect.stringMatching(/\.\.\.$/));

      debug([getByTestId('hdr'), bodyEl]);
      expect(logSpy).toHaveBeenLastCalledWith(
        expect.stringContaining(
          '<header data-testid="hdr">Top</header>\n\n<main data-testid="body">',
        ),
      );
    } finally {
      logSpy.mockRestore();
    }
  });
});
