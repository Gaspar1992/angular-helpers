import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_APP_ROOT = path.resolve(import.meta.dirname);

interface DeferBlockAudit {
  readonly line: number;
  readonly header: string;
  readonly isHydration: boolean;
  readonly hasErrorBranch: boolean;
  readonly errorBody: string | null;
  readonly loadingBody: string | null;
}

function skipBalancedBlock(source: string, openBraceIndex: number): number {
  let depth = 0;
  for (let i = openBraceIndex; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function skipOptionalParens(source: string, startIndex: number): { end: number; content: string } {
  let i = startIndex;
  while (i < source.length && /\s/.test(source[i])) {
    i++;
  }
  if (source[i] !== '(') {
    return { end: startIndex, content: '' };
  }
  let depth = 0;
  const contentStart = i + 1;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) {
        return { end: i + 1, content: source.slice(contentStart, i) };
      }
    }
  }
  return { end: startIndex, content: '' };
}

function lineNumberAt(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (source[i] === '\n') {
      line++;
    }
  }
  return line;
}

/**
 * Scans an Angular template string for `@defer` blocks using balanced-brace
 * traversal so nested `@boundary { ... } @error { ... }` blocks inside `@defer`
 * do not falsely satisfy `@defer`-level `@error` requirements.
 */
function auditDeferBlocks(templateSource: string): DeferBlockAudit[] {
  const results: DeferBlockAudit[] = [];
  const deferRegex = /@defer\b/g;
  let match: RegExpExecArray | null;

  while ((match = deferRegex.exec(templateSource)) !== null) {
    const startIndex = match.index;
    const afterKeyword = startIndex + '@defer'.length;
    const parens = skipOptionalParens(templateSource, afterKeyword);

    let cursor = parens.end;
    while (cursor < templateSource.length && /\s/.test(templateSource[cursor])) {
      cursor++;
    }
    if (templateSource[cursor] !== '{') {
      continue;
    }

    const mainClose = skipBalancedBlock(templateSource, cursor);
    if (mainClose === -1) {
      continue;
    }

    const isHydration = /\bhydrate\b/.test(parens.content);
    let hasErrorBranch = false;
    let errorBody: string | null = null;
    let loadingBody: string | null = null;

    let branchCursor = mainClose + 1;
    while (branchCursor < templateSource.length) {
      while (branchCursor < templateSource.length && /\s/.test(templateSource[branchCursor])) {
        branchCursor++;
      }

      const branchMatch = /^@(placeholder|loading|error)\b/.exec(
        templateSource.slice(branchCursor),
      );
      if (!branchMatch) {
        break;
      }

      const branchKind = branchMatch[1];
      const afterBranchKeyword = branchCursor + branchMatch[0].length;
      const branchParens = skipOptionalParens(templateSource, afterBranchKeyword);

      let braceIndex = branchParens.end;
      while (braceIndex < templateSource.length && /\s/.test(templateSource[braceIndex])) {
        braceIndex++;
      }
      if (templateSource[braceIndex] !== '{') {
        break;
      }

      const branchClose = skipBalancedBlock(templateSource, braceIndex);
      if (branchClose === -1) {
        break;
      }

      const body = templateSource.slice(braceIndex + 1, branchClose);
      if (branchKind === 'error') {
        hasErrorBranch = true;
        errorBody = body;
      } else if (branchKind === 'loading') {
        loadingBody = body;
      }

      branchCursor = branchClose + 1;
    }

    results.push({
      line: lineNumberAt(templateSource, startIndex),
      header: `@defer${parens.content ? ` (${parens.content.trim()})` : ''}`,
      isHydration,
      hasErrorBranch,
      errorBody,
      loadingBody,
    });
  }

  return results;
}

function collectTemplateFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTemplateFiles(fullPath, out);
    } else if (entry.isFile()) {
      const rel = path.relative(WEB_APP_ROOT, fullPath).replaceAll('\\', '/');
      if (
        rel.endsWith('.spec.ts') ||
        rel.startsWith('docs/data/') ||
        rel.startsWith('blog/config/')
      ) {
        continue;
      }
      if (rel.endsWith('.html') || rel.endsWith('.ts')) {
        out.push(fullPath);
      }
    }
  }
  return out;
}

function extractTemplates(filePath: string, content: string): string[] {
  if (filePath.endsWith('.html')) {
    return [content];
  }
  // Extract inline template literals in @Component({ ... template: `...` })
  const templates: string[] = [];
  const templatePropRegex = /\btemplate\s*:\s*`([\s\S]*?)`/g;
  let match: RegExpExecArray | null;
  while ((match = templatePropRegex.exec(content)) !== null) {
    templates.push(match[1]);
  }
  return templates;
}

describe('@defer @error template guardrail', () => {
  it('flags a @defer block that only defines an inner @boundary @error without a @defer-level @error', () => {
    const sample = `
      @defer (when isOpen()) {
        @boundary {
          <app-widget />
        } @error (let err) {
          <app-widget-error-fallback [error]="err" />
        }
      } @loading {
        <div role="status" aria-live="polite">Loading…</div>
      }
    `;

    const blocks = auditDeferBlocks(sample);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].isHydration).toBe(false);
    expect(blocks[0].hasErrorBranch).toBe(false);
  });

  it('ignores hydration-only @defer (hydrate ...) blocks', () => {
    const sample = `
      @defer (hydrate on viewport) {
        <section>Hydrated content</section>
      }
    `;

    const blocks = auditDeferBlocks(sample);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].isHydration).toBe(true);
  });

  it('verifies every non-hydration @defer block in apps/web/src/app/ defines an accessible @error branch', () => {
    const files = collectTemplateFiles(WEB_APP_ROOT);
    const missingError: string[] = [];
    const inaccessibleError: string[] = [];
    const inaccessibleLoading: string[] = [];
    let auditedLazyDeferCount = 0;

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, 'utf8');
      if (!content.includes('@defer')) {
        continue;
      }

      const relPath = path.relative(WEB_APP_ROOT, filePath).replaceAll('\\', '/');
      const templates = extractTemplates(filePath, content);

      for (const template of templates) {
        const blocks = auditDeferBlocks(template);
        for (const block of blocks) {
          if (block.isHydration) {
            continue;
          }
          auditedLazyDeferCount++;

          if (!block.hasErrorBranch) {
            missingError.push(`${relPath} (${block.header} at template line ${block.line})`);
            continue;
          }

          const hasAccessibleAlert =
            block.errorBody !== null &&
            (block.errorBody.includes('role="alert"') ||
              block.errorBody.includes('<app-widget-error-fallback'));
          if (!hasAccessibleAlert) {
            inaccessibleError.push(`${relPath} (${block.header} at template line ${block.line})`);
          }

          if (block.loadingBody !== null) {
            const hasAccessibleStatus =
              block.loadingBody.includes('role="status"') &&
              block.loadingBody.includes('aria-live="polite"');
            if (!hasAccessibleStatus) {
              inaccessibleLoading.push(
                `${relPath} (${block.header} at template line ${block.line})`,
              );
            }
          }
        }
      }
    }

    expect(auditedLazyDeferCount).toBeGreaterThanOrEqual(16);
    expect(missingError).toEqual([]);
    expect(inaccessibleError).toEqual([]);
    expect(inaccessibleLoading).toEqual([]);
  });
});
