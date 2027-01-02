import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

interface TemplateViolation {
  readonly file: string;
  readonly line: number;
  readonly rule: 'scrollable-region-required' | 'no-roleless-div-aria-label';
  readonly snippet: string;
}

/**
 * Narrow, audited exemptions for pre-existing structural or interactive scroll containers
 * whose children are focusable controls/links or which wrap an inner `[appScrollableRegion]`.
 * New scrollable containers must adopt `[appScrollableRegion]` instead of adding to this list.
 */
const ALLOWED_NON_DIRECTIVE_SCROLL_CONTAINERS: Readonly<Record<string, readonly RegExp[]>> = {
  'docs/layout/docs-layout.component.ts': [/data-testid="docs-scroll-container"/],
  'shared/components/toc/docs-toc.component.ts': [/\[style\.max-height\]="desktopMaxHeight/],
  'shared/components/search-modal/search-modal.component.ts': [
    /class="fixed inset-0 z-\[200\]/,
    /data-testid="search-results-container"/,
  ],
  'demo/ai/widgets/ai-structured-json-widget.component.ts': [
    /data-testid="ai-structured-json-card"/,
  ],
  'demo/storage/storage-demo.component.html': [/max-h-\[380px\]/],
  'demo/yjs/widgets/yjs-awareness-widget.component.ts': [/space-y-2 max-h-60 overflow-y-auto/],
};

const SEMANTIC_SCROLL_EXEMPT_TAGS = new Set(['nav', 'aside']);
const SEMANTIC_SCROLL_EXEMPT_ROLES = /\brole\s*=\s*["'](?:dialog|listbox|group)["']/;

function extractTemplates(
  filePath: string,
  source: string,
): Array<{ text: string; baseLine: number }> {
  if (filePath.endsWith('.html')) {
    return [{ text: source, baseLine: 1 }];
  }

  const templates: Array<{ text: string; baseLine: number }> = [];
  const templateRegex = /template\s*:\s*`([\s\S]*?)`/g;
  let match: RegExpExecArray | null;
  while ((match = templateRegex.exec(source)) !== null) {
    const baseLine = source.slice(0, match.index).split('\n').length;
    templates.push({ text: match[1], baseLine });
  }
  return templates;
}

function auditTemplateSource(
  relPath: string,
  source: string,
  matchedAllowlistKeys?: Set<string>,
): TemplateViolation[] {
  const violations: TemplateViolation[] = [];
  const templates = extractTemplates(relPath, source);
  const fileAllowlist = ALLOWED_NON_DIRECTIVE_SCROLL_CONTAINERS[relPath] ?? [];

  for (const { text, baseLine } of templates) {
    const tagRegex = /<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g;
    let tagMatch: RegExpExecArray | null;

    while ((tagMatch = tagRegex.exec(text)) !== null) {
      const tag = tagMatch[1].toLowerCase();
      const attrs = tagMatch[2];
      const line = baseLine + text.slice(0, tagMatch.index).split('\n').length - 1;
      const compactSnippet = `<${tag} ${attrs.replace(/\s+/g, ' ').trim().slice(0, 120)}>`;

      // Guardrail 1: Scrollable containers using overflow-y-auto or overflow-x-auto must use appScrollableRegion
      if (/\boverflow-[xy]-auto\b/.test(attrs) && !/\bappScrollableRegion\b/.test(attrs)) {
        const isHorizontalStrip = /\bappHorizontalScroll\b/.test(attrs);
        const isSemanticExempt =
          SEMANTIC_SCROLL_EXEMPT_TAGS.has(tag) || SEMANTIC_SCROLL_EXEMPT_ROLES.test(attrs);

        let isAllowlisted = false;
        for (let i = 0; i < fileAllowlist.length; i++) {
          if (fileAllowlist[i].test(attrs)) {
            isAllowlisted = true;
            matchedAllowlistKeys?.add(`${relPath}#${i}`);
            break;
          }
        }

        if (!isHorizontalStrip && !isSemanticExempt && !isAllowlisted) {
          violations.push({
            file: relPath,
            line,
            rule: 'scrollable-region-required',
            snippet: compactSnippet,
          });
        }
      }

      // Guardrail 2: Generic <div> elements must never set aria-label without an explicit role
      if (
        tag === 'div' &&
        /(?:\[attr\.)?aria-label\b/.test(attrs) &&
        !/(?:\[attr\.)?role\b/.test(attrs)
      ) {
        violations.push({
          file: relPath,
          line,
          rule: 'no-roleless-div-aria-label',
          snippet: compactSnippet,
        });
      }
    }
  }

  return violations;
}

function collectAppTemplateFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectAppTemplateFiles(fullPath, out);
    } else if (
      (entry.name.endsWith('.ts') || entry.name.endsWith('.html')) &&
      !entry.name.endsWith('.spec.ts') &&
      !entry.name.endsWith('.test.ts')
    ) {
      out.push(fullPath);
    }
  }
  return out;
}

describe('ScrollableRegionDirective template regression audit', () => {
  it('flags scrollable containers omitting appScrollableRegion and roleless div elements with aria-label', () => {
    const badTemplate = `
      <div class="max-h-96 overflow-y-auto" aria-label="Transcript">Log</div>
      <pre class="max-h-40 overflow-x-auto">Output</pre>
      <div [attr.aria-label]="label()">Named generic container</div>
    `;
    const violations = auditTemplateSource('synthetic/bad.component.html', badTemplate);

    expect(violations.map((v) => v.rule)).toEqual([
      'scrollable-region-required',
      'no-roleless-div-aria-label',
      'scrollable-region-required',
      'no-roleless-div-aria-label',
    ]);
  });

  it('passes compliant scrollable regions and role-bearing labeled divs', () => {
    const goodTemplate = `
      <div class="max-h-96 overflow-y-auto" [appScrollableRegion]="'Transcript'">Log</div>
      <pre class="max-h-40 overflow-x-auto" [appScrollableRegion]="'Output'">Output</pre>
      <div role="group" aria-label="Chat threads">Threads</div>
      <div [attr.role]="isDialog() ? 'dialog' : null" [attr.aria-label]="label()">Modal</div>
    `;
    const violations = auditTemplateSource('synthetic/good.component.html', goodTemplate);

    expect(violations).toEqual([]);
  });

  it('enforces appScrollableRegion and forbids roleless div[aria-label] across all apps/web templates', () => {
    const appRoot = path.resolve(process.cwd(), 'apps/web/src/app');
    const files = collectAppTemplateFiles(appRoot);
    expect(files.length).toBeGreaterThan(0);

    const matchedAllowlistKeys = new Set<string>();
    const violations: TemplateViolation[] = [];

    for (const file of files) {
      const relPath = path.relative(appRoot, file).split(path.sep).join('/');
      const source = fs.readFileSync(file, 'utf8');
      violations.push(...auditTemplateSource(relPath, source, matchedAllowlistKeys));
    }

    expect(
      violations,
      violations.map((v) => `${v.file}:${v.line} [${v.rule}] ${v.snippet}`).join('\n'),
    ).toEqual([]);

    // Ensure every allowlist entry still matches an actual element (no stale exemptions)
    const expectedAllowlistKeys = Object.entries(ALLOWED_NON_DIRECTIVE_SCROLL_CONTAINERS).flatMap(
      ([file, patterns]) => patterns.map((_, idx) => `${file}#${idx}`),
    );
    for (const key of expectedAllowlistKeys) {
      expect(matchedAllowlistKeys.has(key), `Stale allowlist entry: ${key}`).toBe(true);
    }
  });
});
