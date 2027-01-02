import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_SRC_ROOT = resolve(import.meta.dirname, '../..');
const WEB_APP_ROOT = resolve(import.meta.dirname, '..');

const CONTROL_BORDER_TOKENS = [
  '--ah-border-control',
  '--ah-border-control-primary',
  '--ah-border-control-error',
  '--ah-border-control-success',
] as const;

const SURFACE_TOKENS = ['--ah-bg-main', '--ah-bg-surface', '--ah-bg-elevated'] as const;

/**
 * Matches decorative or sub-3:1 low-opacity Tailwind border utilities on enabled interactive controls.
 * Exempts `disabled:` and `aria-disabled:` states per WCAG 2.2 SC 1.4.11 (inactive components).
 */
const FORBIDDEN_INTERACTIVE_BORDER_RE =
  /(?<![-\w:])(?:(?:hover|focus|focus-visible|active|sm|md|lg|xl):)?(?:border-border(?:-subtle)?(?![-\w])|border-(?:base-content|error|primary|success|warning|info|secondary|accent)\/(?:[1-9]|[1-6]\d|70)(?!\d))/g;

const INTERACTIVE_TAG_RE = /<(button|input|select|textarea)\b[^>]*>/gs;

function srgbToLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function hexRelativeLuminance(hexColor: string): number {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hexColor.trim());
  if (!match) {
    throw new Error(
      `Expected explicit 6-digit hex color for deterministic contrast, got "${hexColor}"`,
    );
  }
  const hex = match[1];
  const r = srgbToLinear(parseInt(hex.slice(0, 2), 16) / 255);
  const g = srgbToLinear(parseInt(hex.slice(2, 4), 16) / 255);
  const b = srgbToLinear(parseInt(hex.slice(4, 6), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = hexRelativeLuminance(fgHex);
  const l2 = hexRelativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function parseAhTokensFromBlock(blockCss: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const match of blockCss.matchAll(/(--ah-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

function extractThemeBlock(themeCss: string, selector: string): string {
  const startIndex = themeCss.indexOf(selector);
  expect(startIndex, `Expected selector "${selector}" in theme.css`).toBeGreaterThan(-1);
  const openBrace = themeCss.indexOf('{', startIndex);
  expect(openBrace, `Expected opening brace for "${selector}"`).toBeGreaterThan(-1);
  const closeBrace = themeCss.indexOf('\n}', openBrace);
  expect(closeBrace, `Expected closing brace for "${selector}"`).toBeGreaterThan(openBrace);
  return themeCss.slice(openBrace + 1, closeBrace);
}

function collectTemplateFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTemplateFiles(fullPath, out);
    } else if (
      entry.isFile() &&
      (entry.name.endsWith('.ts') || entry.name.endsWith('.html')) &&
      !entry.name.endsWith('.spec.ts')
    ) {
      out.push(fullPath);
    }
  }
  return out;
}

function findForbiddenInteractiveBorderViolations(
  source: string,
  fileLabel: string,
): Array<{ file: string; line: number; tag: string; tokens: string[] }> {
  const violations: Array<{ file: string; line: number; tag: string; tokens: string[] }> = [];
  for (const match of source.matchAll(INTERACTIVE_TAG_RE)) {
    const tagText = match[0];
    const tagName = match[1];
    const badTokens = [...tagText.matchAll(FORBIDDEN_INTERACTIVE_BORDER_RE)].map((m) => m[0]);
    if (badTokens.length > 0) {
      const line = source.slice(0, match.index).split('\n').length;
      violations.push({
        file: fileLabel,
        line,
        tag: tagName,
        tokens: [...new Set(badTokens)],
      });
    }
  }
  return violations;
}

describe('Semantic control border tokens — WCAG 2.2 SC 1.4.11 guard', () => {
  it('defines explicit hex semantic control border tokens with >= 3.0:1 contrast across base-100, base-200, and elevated in both themes', () => {
    const themeCss = readFileSync(join(WEB_SRC_ROOT, 'styles/theme.css'), 'utf8');

    const themeBlocks = [
      {
        name: 'angular-helpers (dark)',
        tokens: parseAhTokensFromBlock(
          extractThemeBlock(themeCss, ":root,\n[data-theme='angular-helpers']"),
        ),
      },
      {
        name: 'angular-helpers-light (light)',
        tokens: parseAhTokensFromBlock(
          extractThemeBlock(themeCss, "[data-theme='angular-helpers-light']"),
        ),
      },
    ] as const;

    for (const theme of themeBlocks) {
      // Keep decorative border tokens reserved in both themes
      expect(theme.tokens['--ah-border'], `${theme.name}: missing --ah-border`).toBeDefined();
      expect(
        theme.tokens['--ah-border-subtle'],
        `${theme.name}: missing --ah-border-subtle`,
      ).toBeDefined();

      for (const borderToken of CONTROL_BORDER_TOKENS) {
        const borderColor = theme.tokens[borderToken];
        expect(borderColor, `${theme.name}: missing ${borderToken}`).toBeDefined();
        expect(
          borderColor,
          `${theme.name}: ${borderToken} must be an explicit 6-digit hex color`,
        ).toMatch(/^#[0-9a-fA-F]{6}$/);

        for (const surfaceToken of SURFACE_TOKENS) {
          const surfaceColor = theme.tokens[surfaceToken];
          expect(surfaceColor, `${theme.name}: missing ${surfaceToken}`).toBeDefined();
          const ratio = contrastRatio(borderColor, surfaceColor);
          expect(
            ratio,
            `${theme.name}: ${borderToken} (${borderColor}) on ${surfaceToken} (${surfaceColor}) contrast ${ratio.toFixed(2)}:1 must be >= 3.0:1`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it('exposes all semantic control border tokens under @theme inline and preserves focus-visible outlines in styles.css', () => {
    const stylesCss = readFileSync(join(WEB_SRC_ROOT, 'styles.css'), 'utf8');
    const themeInlineMatch = /@theme\s+inline\s*\{([\s\S]*?)\n\}/.exec(stylesCss);
    expect(themeInlineMatch, 'Expected @theme inline block in styles.css').not.toBeNull();

    const themeInlineBlock = themeInlineMatch![1];
    expect(themeInlineBlock).toContain('--color-border-control: var(--ah-border-control);');
    expect(themeInlineBlock).toContain(
      '--color-border-control-primary: var(--ah-border-control-primary);',
    );
    expect(themeInlineBlock).toContain(
      '--color-border-control-error: var(--ah-border-control-error);',
    );
    expect(themeInlineBlock).toContain(
      '--color-border-control-success: var(--ah-border-control-success);',
    );

    // Focus-visible 2px outline remains intact (WCAG 2.2 SC 2.4.7 & G195)
    expect(stylesCss).toContain(
      'outline: var(--ah-focus-ring-width, 2px) solid var(--ah-focus-ring-color, var(--ah-primary));',
    );
  });

  it('uses compliant control border tokens in demo.styles.css and blog-post.component.css', () => {
    const demoCss = readFileSync(join(WEB_APP_ROOT, 'demo/services/demo.styles.css'), 'utf8');
    const dangerBlock = /:is\(\.btn-danger,\s*\.btn-error\)\s*\{[^}]*\}/.exec(demoCss);
    expect(
      dangerBlock,
      'Expected :is(.btn-danger, .btn-error) block in demo.styles.css',
    ).not.toBeNull();
    expect(dangerBlock![0]).toContain('border: 1px solid var(--ah-border-control-error);');
    expect(dangerBlock![0]).not.toContain('25%, transparent');

    const segmentedBlock = /\.segmented\s*\{[^}]*\}/.exec(demoCss);
    expect(segmentedBlock, 'Expected .segmented block in demo.styles.css').not.toBeNull();
    expect(segmentedBlock![0]).toContain('border: 1px solid var(--ah-border-control);');
    expect(segmentedBlock![0]).not.toContain('--ah-border-control-subtle');

    const blogPostCss = readFileSync(
      join(WEB_APP_ROOT, 'blog/feature/blog-post/blog-post.component.css'),
      'utf8',
    );
    const copyBtnBlock = /&\s*\.copy-btn\s*\{[\s\S]*?\n\s*\}/.exec(blogPostCss);
    expect(copyBtnBlock, 'Expected & .copy-btn block in blog-post.component.css').not.toBeNull();
    expect(copyBtnBlock![0]).toContain('border: 1px solid var(--ah-border-control);');
    expect(copyBtnBlock![0]).not.toContain('border: 1px solid var(--color-border);');
  });

  it('blocks decorative or sub-3:1 low-opacity border utilities on enabled interactive controls across shell, docs, blog, and demo templates', () => {
    const files = collectTemplateFiles(WEB_APP_ROOT);
    const allViolations = files.flatMap((filePath) => {
      const rel = relative(WEB_SRC_ROOT, filePath).replaceAll('\\', '/');
      return findForbiddenInteractiveBorderViolations(readFileSync(filePath, 'utf8'), rel);
    });

    expect(
      allViolations,
      allViolations
        .map(
          (v) =>
            `${v.file}:${v.line} <${v.tag}> uses forbidden border token(s): ${v.tokens.join(', ')}`,
        )
        .join('\n'),
    ).toEqual([]);
  });

  it('detects regressions when a button or combobox uses border-border-subtle, border-border, or low-opacity border utilities', () => {
    const badSnippet = `
      <button type="button" class="border border-border-subtle">Topic</button>
      <button type="button" role="combobox" class="border border-border">Select</button>
      <button type="button" class="border border-base-content/15">Preset</button>
      <button type="button" class="border border-error/30">Delete</button>
      <button type="button" class="border border-border-control disabled:border-base-content/20">Safe disabled</button>
    `;

    const violations = findForbiddenInteractiveBorderViolations(badSnippet, 'synthetic.html');
    expect(violations.map((v) => v.tokens)).toEqual([
      ['border-border-subtle'],
      ['border-border'],
      ['border-base-content/15'],
      ['border-error/30'],
    ]);
  });
});
