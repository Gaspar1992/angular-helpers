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
