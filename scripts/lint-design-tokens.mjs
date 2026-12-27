/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';

const WORKSPACE_ROOT = process.cwd();
const WEB_SRC_ROOT = path.resolve(WORKSPACE_ROOT, 'apps/web/src');
const WEB_APP_ROOT = path.resolve(WORKSPACE_ROOT, 'apps/web/src/app');
const ALLOWED_EXTENSIONS = new Set(['.ts', '.html', '.css']);

/**
 * Narrow, documented exceptions:
 * - apps/web/src/styles/theme.css: explicit canonical token definitions.
 * - apps/web/src/styles.css (syntax-highlighting block): highlight.js token colors.
 * - apps/web/src/app/docs/data/: static documentation code example strings.
 * - apps/web/src/app/shared/components/package-icon/package-icon.component.ts: brand SVG artwork.
 * - *.spec.ts: unit tests (which may reference forbidden class names in negative assertions).
 */
const HEX_TOKEN_DEF_FILES = new Set(['apps/web/src/styles/theme.css']);
const DOCS_DATA_PREFIX = 'apps/web/src/app/docs/data/';
const SVG_BRAND_ICON_FILES = new Set([
  'apps/web/src/app/shared/components/package-icon/package-icon.component.ts',
]);

const DEPRECATED_PREFIX_RE = /--c-[a-z0-9-]+/g;
const SLATE_SURFACE_RE = /\bbg-slate-\d+(?:\\?\/[\d.[\]]+)?\b/g;
const BG_BLACK_RE = /\bbg-black(?![/\\\w-])/g;
const BG_BLACK_OPACITY_RE = /\bbg-black\\?\/[\d.[\]]+/g;
const CSS_COLOR_WHITE_RE = /(?<![a-zA-Z-])color\s*:\s*white\b/gi;
const TEXT_WHITE_RE = /\btext-white(?:\/[\d.[\]]+)?(?![\w-])/g;
const FROM_WHITE_RE = /\bfrom-white(?:\/\d+)?\b/g;
const DARK_ONLY_PASTEL_TEXT_RE =
  /\btext-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:300|400)(?:\/\d+)?\b/g;
const LOW_OPACITY_BASE_CONTENT_RE = /\b(?:placeholder:)?text-base-content\\?\/(\d+(?:\.\d+)?)\b/g;
const HOVER_BG_WHITE_RE = /\bhover:bg-white\\?\/[\d.[\]]+/g;
const BG_TRANSPARENT_RE = /\bbg-transparent\b/g;
const RAW_TEXT_TRANSPARENT_RE = /\btext-transparent\b/g;
const ALLOW_TEXT_WHITE_MARKER = 'design-token-allow: text-white';
const ALLOW_DECORATIVE_CONTRAST_MARKER = 'design-token-allow: decorative-contrast';
const ALLOW_MODAL_SCRIM_MARKER = 'design-token-allow: modal-scrim';
const CSS_HEX_RE = /(?<!&)#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const TAILWIND_ARBITRARY_HEX_RE =
  /\b[a-z-]+-\[[^\]]*(?<!&)#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const CSS_PROP_HEX_RE =
  /(?<![a-zA-Z-])(?:color|background(?:-color)?|border(?:-(?:top|right|bottom|left|block|inline|color))?|outline(?:-color)?|box-shadow|text-shadow|fill|stroke|stop-color|caret-color|accent-color)\s*:\s*[^;\n'"]*(?<!&)#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const SVG_ATTR_HEX_RE =
  /(?<![a-zA-Z-])(?:fill|stroke|stop-color|color)\s*=\s*["'](?<!&)#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})["']/g;

function toPosixRelative(filePath) {
  return path.relative(WORKSPACE_ROOT, filePath).split(path.sep).join('/');
}

function collectFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(fullPath, out);
    } else if (
      entry.isFile() &&
      ALLOWED_EXTENSIONS.has(path.extname(entry.name)) &&
      !entry.name.endsWith('.spec.ts')
    ) {
      out.push(fullPath);
    }
  }
  return out;
}

function resolveTargetFiles(cliArgs) {
  if (cliArgs.length > 0) {
    return cliArgs
      .map((arg) => path.resolve(WORKSPACE_ROOT, arg))
      .filter((absPath) => {
        if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) return false;
        if (absPath.endsWith('.spec.ts')) return false;
        const ext = path.extname(absPath);
        if (!ALLOWED_EXTENSIONS.has(ext)) return false;
        return absPath.startsWith(WEB_SRC_ROOT + path.sep);
      });
  }

  const files = collectFiles(WEB_APP_ROOT);
  for (const extra of ['apps/web/src/styles.css', 'apps/web/src/styles/theme.css']) {
    const abs = path.resolve(WORKSPACE_ROOT, extra);
    if (fs.existsSync(abs)) {
      files.push(abs);
    }
  }
  return files;
}

function isInSyntaxHighlightingBlock(relPath, lines, lineIndex) {
  if (relPath !== 'apps/web/src/styles.css') return false;
  let inBlock = false;
  for (let i = 0; i <= lineIndex; i++) {
    if (lines[i].includes('SYNTAX HIGHLIGHTING')) {
      inBlock = true;
    } else if (inBlock && lines[i].trimStart().startsWith('.hljs {')) {
      inBlock = false;
    }
  }
  return inBlock;
}

function hasLineAllowMarker(lines, lineIndex, marker) {
  const current = lines[lineIndex] ?? '';
  const prev = lineIndex > 0 ? lines[lineIndex - 1] : '';
  const prev2 = lineIndex > 1 ? lines[lineIndex - 2] : '';
  return current.includes(marker) || prev.includes(marker) || prev2.includes(marker);
}

function lintFile(absPath) {
  const relPath = toPosixRelative(absPath);
  const ext = path.extname(absPath);
  const content = fs.readFileSync(absPath, 'utf8');
  const lines = content.split(/\r?\n/);
  const violations = [];
  const isDocsData = relPath.startsWith(DOCS_DATA_PREFIX);
  const isTokenDef = HEX_TOKEN_DEF_FILES.has(relPath);
  const isSvgBrandIcon = SVG_BRAND_ICON_FILES.has(relPath);
  const isUnderApp = relPath.startsWith('apps/web/src/app/');
  let inOlPopup = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const lineNum = idx + 1;

    // 1. Disallow deprecated --c-* custom properties everywhere in apps/web/src/
    for (const match of line.matchAll(DEPRECATED_PREFIX_RE)) {
      violations.push({
        file: relPath,
        line: lineNum,
        rule: 'no-deprecated-token-prefix',
        message: `Deprecated custom property "${match[0]}" found; use canonical "--ah-*" tokens instead.`,
      });
    }

    if (isDocsData) continue;

    // 2. Disallow off-palette bg-slate-* and bg-black* overrides in apps/web/src/app/
    if (isUnderApp) {
      if (line.includes('<ol-popup')) {
        inOlPopup = true;
      }

      for (const match of line.matchAll(SLATE_SURFACE_RE)) {
        violations.push({
          file: relPath,
          line: lineNum,
          rule: 'no-off-palette-surface',
          message: `Off-palette surface class "${match[0]}" found; use ".demo-card", ".surface-elevated", or semantic "bg-base-*" tokens.`,
        });
      }
      for (const match of line.matchAll(BG_BLACK_RE)) {
        violations.push({
          file: relPath,
          line: lineNum,
          rule: 'no-off-palette-surface',
          message: `Off-palette canvas class "${match[0]}" found; use semantic "bg-base-100" instead.`,
        });
      }
      if (!hasLineAllowMarker(lines, idx, ALLOW_MODAL_SCRIM_MARKER)) {
        for (const match of line.matchAll(BG_BLACK_OPACITY_RE)) {
          violations.push({
            file: relPath,
            line: lineNum,
            rule: 'no-off-palette-surface',
            message: `Off-palette dark surface "${match[0]}" found; use semantic "bg-base-*" tokens (or annotate fixed modal backdrops with "${ALLOW_MODAL_SCRIM_MARKER}").`,
          });
        }
      }

      // 2b. Disallow hardcoded color: white, unthemed text-white, from-white, low-opacity text, hover:bg-white/*, dark-only -300/-400 text utilities, transparent <ol-popup> surfaces, and raw text-transparent gradients
      for (const match of line.matchAll(CSS_COLOR_WHITE_RE)) {
        violations.push({
          file: relPath,
          line: lineNum,
          rule: 'no-hardcoded-white-color',
          message: `Hardcoded "${match[0]}" found; use "var(--ah-text-main)" or a semantic content token instead.`,
        });
      }
      if (!hasLineAllowMarker(lines, idx, ALLOW_TEXT_WHITE_MARKER)) {
        for (const match of line.matchAll(TEXT_WHITE_RE)) {
          violations.push({
            file: relPath,
            line: lineNum,
            rule: 'no-unthemed-white-text',
            message: `Unthemed white text class "${match[0]}" found; use semantic "text-text-main", "text-text-secondary", or "text-*-content" tokens.`,
          });
        }
      }
      if (!hasLineAllowMarker(lines, idx, ALLOW_DECORATIVE_CONTRAST_MARKER)) {
        for (const match of line.matchAll(LOW_OPACITY_BASE_CONTENT_RE)) {
          if (Number(match[1]) < 60) {
            violations.push({
              file: relPath,
              line: lineNum,
              rule: 'no-low-contrast-text',
              message: `Low-opacity text class "${match[0]}" (< 60%) fails WCAG AA contrast; use semantic "text-text-muted" or "placeholder:text-text-muted" (or annotate purely decorative aria-hidden elements with "${ALLOW_DECORATIVE_CONTRAST_MARKER}").`,
            });
          }
        }
      }
      for (const match of line.matchAll(FROM_WHITE_RE)) {
        violations.push({
          file: relPath,
          line: lineNum,
          rule: 'no-unthemed-white-gradient',
          message: `Unthemed white gradient stop "${match[0]}" found; use shared ".text-gradient-display" or ".text-gradient-stat" utilities instead.`,
        });
      }
      for (const match of line.matchAll(RAW_TEXT_TRANSPARENT_RE)) {
        violations.push({
          file: relPath,
          line: lineNum,
          rule: 'no-raw-gradient-text',
          message: `Raw "${match[0]}" gradient text found without forced-colors fallback; use shared ".text-gradient-display" or ".text-gradient-stat" utilities instead.`,
        });
      }
      for (const match of line.matchAll(DARK_ONLY_PASTEL_TEXT_RE)) {
        violations.push({
          file: relPath,
          line: lineNum,
          rule: 'no-dark-only-pastel-text',
          message: `Dark-only pastel text utility "${match[0]}" found; use semantic "text-info", "text-success", "text-warning", "text-error", or "text-secondary" tokens.`,
        });
      }
      for (const match of line.matchAll(HOVER_BG_WHITE_RE)) {
        violations.push({
          file: relPath,
          line: lineNum,
          rule: 'no-white-hover-overlay',
          message: `Hardcoded white hover overlay "${match[0]}" found; use theme-aware "hover:bg-base-content/5" or "hover:bg-base-content/10".`,
        });
      }
      if (inOlPopup) {
        for (const match of line.matchAll(BG_TRANSPARENT_RE)) {
          violations.push({
            file: relPath,
            line: lineNum,
            rule: 'no-transparent-popup-surface',
            message: `Transparent popup surface "${match[0]}" inside <ol-popup> found; use ".surface-elevated" or an opaque semantic "bg-base-*" surface.`,
          });
        }
      }
      if (line.includes('</ol-popup>')) {
        inOlPopup = false;
      }
    }

    // 3. Disallow hardcoded hex color literals outside explicit token definitions & syntax highlighting
    if (isTokenDef || isSvgBrandIcon || isInSyntaxHighlightingBlock(relPath, lines, idx)) {
      continue;
    }

    if (ext === '.css') {
      for (const match of line.matchAll(CSS_HEX_RE)) {
        violations.push({
          file: relPath,
          line: lineNum,
          rule: 'no-hardcoded-hex',
          message: `Hardcoded hex color "${match[0]}" found; use canonical "--ah-*" design tokens.`,
        });
      }
    } else if (isUnderApp) {
      const seen = new Set();
      for (const re of [TAILWIND_ARBITRARY_HEX_RE, CSS_PROP_HEX_RE, SVG_ATTR_HEX_RE]) {
        for (const match of line.matchAll(re)) {
          const key = `${match.index}:${match[0]}`;
          if (seen.has(key)) continue;
          seen.add(key);
          violations.push({
            file: relPath,
            line: lineNum,
            rule: 'no-hardcoded-hex',
            message: `Hardcoded hex color in "${match[0].trim()}" found; use canonical "--ah-*" or semantic Tailwind tokens.`,
          });
        }
      }
    }
  }

  return violations;
}

const cliArgs = process.argv.slice(2);
const targetFiles = resolveTargetFiles(cliArgs);

if (targetFiles.length === 0) {
  console.log('✅ Design token lint skipped (no matching files under apps/web/src/).');
  process.exit(0);
}

const allViolations = [];
for (const file of targetFiles) {
  allViolations.push(...lintFile(file));
}

if (allViolations.length > 0) {
  console.error(`❌ Design token lint failed with ${allViolations.length} violation(s):\n`);
  for (const v of allViolations) {
    console.error(`  ${v.file}:${v.line}: [${v.rule}] ${v.message}`);
  }
  process.exit(1);
}

console.log(`✅ Design token lint passed across ${targetFiles.length} file(s) with 0 violations.`);
