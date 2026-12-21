import { describe, it, expect } from 'vitest';
import { serializeElementToMarkdown } from './dom-to-markdown';

describe('serializeElementToMarkdown', () => {
  it('serializes headings, paragraphs, inline code, lists, tables, and fenced code blocks', () => {
    const root = document.createElement('main');
    root.innerHTML = `
      <h1>Documentation</h1>
      <p>Use <code>provideBrowserWebApis()</code> in your app.</p>
      <h2>Compatibility</h2>
      <table>
        <thead>
          <tr><th>Angular</th><th>Node.js</th><th>RxJS</th></tr>
        </thead>
        <tbody>
          <tr><td>v22 (Current)</td><td>&gt;=24.15.0</td><td>^7.0.0 || ^8.0.0</td></tr>
        </tbody>
      </table>
      <ul>
        <li>First item with <code>signals</code></li>
        <li>Second item</li>
      </ul>
      <ol>
        <li>Install package</li>
        <li>Register provider</li>
      </ol>
      <div class="code-block-wrapper">
        <header class="code-header">
          <span class="lang-badge">TypeScript</span>
          <button type="button">Copy</button>
        </header>
        <pre><code class="hljs language-typescript">const x = 1;</code></pre>
      </div>
      <div><code>npm install @angular-helpers/core</code></div>
    `;

    const md = serializeElementToMarkdown(root, { skipTitle: 'Documentation' });

    expect(md).not.toContain('# Documentation');
    expect(md).toContain('Use `provideBrowserWebApis()` in your app.');
    expect(md).toContain('## Compatibility');
    expect(md).toContain('| Angular | Node.js | RxJS |');
    expect(md).toContain('| v22 (Current) | >=24.15.0 | ^7.0.0 \\|\\| ^8.0.0 |');
    expect(md).toContain('- First item with `signals`\n- Second item');
    expect(md).toContain('1. Install package\n2. Register provider');
    expect(md).toContain('```typescript\nconst x = 1;\n```');
    expect(md).toContain('`npm install @angular-helpers/core`');
    expect(md).not.toContain('Copy');
  });

  it('excludes navigation chrome, footers, buttons, tablists, sr-only, and aria-hidden elements', () => {
    const root = document.createElement('main');
    root.innerHTML = `
      <nav aria-label="On this page"><a href="#sec">Jump</a></nav>
      <div role="tablist"><button role="tab">pnpm</button><button role="tab">npm</button></div>
      <span aria-hidden="true">Decorative</span>
      <span class="sr-only">Screen reader only</span>
      <p>Visible content</p>
      <button type="button">Copy MD</button>
      <footer><a href="/prev">Previous</a><a href="/next">Next</a></footer>
    `;

    const md = serializeElementToMarkdown(root);

    expect(md).toBe('Visible content');
  });

  it('handles empty tables, empty code blocks, and non-matching skipTitle gracefully', () => {
    const root = document.createElement('main');
    root.innerHTML = `
      <h1>Overview</h1>
      <table><tbody><tr></tr></tbody></table>
      <pre><code>   </code></pre>
      <ul><li></li></ul>
      <p></p>
      <h3></h3>
    `;

    const md = serializeElementToMarkdown(root, { skipTitle: 'Different Title' });
    expect(md).toBe('# Overview');
  });

  it('escapes backslashes before pipes in table cells to prevent breaking out of cells', () => {
    const root = document.createElement('main');
    root.innerHTML = `
      <table>
        <thead>
          <tr><th>Pattern</th><th>Path</th></tr>
        </thead>
        <tbody>
          <tr><td>a\\|b</td><td>C:\\Users\\dev</td></tr>
        </tbody>
      </table>
    `;

    const md = serializeElementToMarkdown(root);

    expect(md).toContain('| Pattern | Path |');
    expect(md).toContain('| a\\\\\\|b | C:\\\\Users\\\\dev |');
  });
});
