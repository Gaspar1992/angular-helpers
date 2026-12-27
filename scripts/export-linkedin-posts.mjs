#!/usr/bin/env node
/**
 * Deterministic Bilingual LinkedIn Plain-Text Exporter
 *
 * Reads versioned Markdown drafts under `docs/social/linkedin/<package>/<release>/{en,es}.md`,
 * strips YAML frontmatter and raw Markdown syntax (fenced code blocks, inline backticks,
 * bold/italic markers), replaces fenced code blocks with a concise localized reference
 * to the attached spotlight PNG code card, and writes copy-ready `.txt` files with
 * normalized LF line endings.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const LINKEDIN_MAX_POST_LENGTH = 3000;
export const DEFAULT_LINKEDIN_INPUT_DIR = 'docs/social/linkedin';
export const DEFAULT_LINKEDIN_OUTPUT_DIR = 'dist/social/linkedin';

export const SPOTLIGHT_CARD_REFERENCE_BY_LANG = Object.freeze({
  en: 'See the attached spotlight card for the full code snippet.',
  es: 'Consulta la tarjeta visual adjunta para ver el fragmento de código completo.',
});

const CODE_CARD_PLACEHOLDER = '__LINKEDIN_SPOTLIGHT_CODE_CARD__';
const FENCED_CODE_BLOCK_REGEX = /```[^\n]*\n[\s\S]*?```/g;
const CONSECUTIVE_PLACEHOLDER_REGEX = new RegExp(`(?:${CODE_CARD_PLACEHOLDER}\\s*){2,}`, 'g');
const INLINE_CODE_REGEX = /`([^`\n]+)`/g;
const BOLD_REGEX = /\*\*([^*\n]+?)\*\*/g;
const ITALIC_REGEX = /(^|[\s([{"'—–])\*([^*\s\n](?:[^*\n]*?[^*\s\n])?)\*(?=[\s.,;:!?)\]}"'—–]|$)/gm;
const MARKDOWN_LINK_REGEX = /\[[^\]\n]+\]\([^)\n]+\)/;

/**
 * Strips an optional leading YAML frontmatter block (`---\n...\n---`) from a draft.
 */
export function stripFrontmatter(content) {
  const normalized = String(content ?? '').replace(/\r\n?/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return normalized;
  }
  return match[2] ?? '';
}

/**
 * Deterministically transforms a Markdown LinkedIn draft body into copy-ready plain text.
 *
 * - Normalizes line endings to LF (`\n`).
 * - Replaces fenced code blocks (collapsing adjacent fenced blocks) with a concise
 *   localized reference to the attached spotlight PNG code card.
 * - Strips bold (`**text**`) and italic (`*text*`) markers while keeping inner text
 *   and preserving package wildcards such as `@angular-helpers/*` and URL parameters.
 * - Strips inline backtick delimiters while keeping the inner identifier text.
 * - Preserves UTM-tagged URLs, bullet items, numbered lists, paragraph spacing,
 *   and trailing hashtags.
 * - Collapses extra blank lines and trims trailing whitespace per line.
 */
export function transformMarkdownToLinkedInText(markdownBody, { lang = 'en' } = {}) {
  const spotlightReference =
    SPOTLIGHT_CARD_REFERENCE_BY_LANG[lang] ?? SPOTLIGHT_CARD_REFERENCE_BY_LANG.en;

  let text = String(markdownBody ?? '').replace(/\r\n?/g, '\n');

  // Replace fenced code blocks with a placeholder and collapse consecutive blocks
  // so multi-snippet drafts emit a single clean spotlight card reference.
  text = text.replace(FENCED_CODE_BLOCK_REGEX, `\n${CODE_CARD_PLACEHOLDER}\n`);
  text = text.replace(CONSECUTIVE_PLACEHOLDER_REGEX, `${CODE_CARD_PLACEHOLDER}\n\n`);

  // Protect inline code spans before stripping bold/italic markers so wildcards
  // like `@angular-helpers/*` or `with*()` inside backticks are never altered.
  const inlineCodeTokens = [];
  text = text.replace(INLINE_CODE_REGEX, (_, inner) => {
    const token = `@@LINKEDIN_INLINE_CODE_${inlineCodeTokens.length}@@`;
    inlineCodeTokens.push(inner);
    return token;
  });

  // Strip bold and italic markers while preserving inner text.
  text = text.replace(BOLD_REGEX, '$1');
  text = text.replace(ITALIC_REGEX, '$1$2');

  // Restore inline code contents without backtick delimiters.
  text = text.replace(/@@LINKEDIN_INLINE_CODE_(\d+)@@/g, (_, idx) => inlineCodeTokens[Number(idx)]);

  // Replace spotlight code card placeholders with the localized note.
  text = text.replaceAll(CODE_CARD_PLACEHOLDER, spotlightReference);

  // Trim trailing horizontal whitespace, collapse 3+ newlines to a single blank line,
  // and trim outer whitespace for clean LinkedIn feed rendering.
  text = text
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}

/**
 * Detects leftover raw Markdown tokens in an exported LinkedIn plain-text body.
 */
export function findRawMarkdownLeaks(plainText) {
  const text = String(plainText ?? '');
  const leaks = [];

  if (text.includes('```')) {
    leaks.push('triple backtick code fence (```)');
  }
  if (text.includes('`')) {
    leaks.push('unstripped inline backtick (`)');
  }
  if (text.includes('**')) {
    leaks.push('bold Markdown marker (**)');
  }
  if (MARKDOWN_LINK_REGEX.test(text)) {
    leaks.push('Markdown link syntax ([label](url))');
  }

  return leaks;
}

/**
 * Exports all bilingual LinkedIn drafts under `rootDir` into deterministic plain-text
 * `.txt` files under `outDir`, preserving the `<package>/<release>/{en,es}.txt` layout.
 */
export function exportLinkedInPosts({
  rootDir = path.resolve(DEFAULT_LINKEDIN_INPUT_DIR),
  outDir = path.resolve(DEFAULT_LINKEDIN_OUTPUT_DIR),
  targetPackage = 'all',
} = {}) {
  const errors = [];
  const exportedFiles = [];

  if (!fs.existsSync(rootDir)) {
    errors.push(`Content bank directory not found: ${rootDir}`);
    return { valid: false, errors, exportedFiles, count: 0 };
  }

  const pkgEntries = fs
    .readdirSync(rootDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  const filteredPkgEntries =
    targetPackage === 'all'
      ? pkgEntries
      : pkgEntries.filter((entry) => entry.name === targetPackage);

  if (targetPackage !== 'all' && filteredPkgEntries.length === 0) {
    errors.push(`Target package "${targetPackage}" directory not found under ${rootDir}`);
    return { valid: false, errors, exportedFiles, count: 0 };
  }

  for (const pkgEntry of filteredPkgEntries) {
    const pkgName = pkgEntry.name;
    const pkgDir = path.join(rootDir, pkgName);
    const releaseEntries = fs
      .readdirSync(pkgDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const relEntry of releaseEntries) {
      const releaseName = relEntry.name;
      const releaseDir = path.join(pkgDir, releaseName);

      for (const lang of ['en', 'es']) {
        const srcPath = path.join(releaseDir, `${lang}.md`);
        if (!fs.existsSync(srcPath)) {
          continue;
        }

        const raw = fs.readFileSync(srcPath, 'utf8');
        const body = stripFrontmatter(raw);
        const plainText = transformMarkdownToLinkedInText(body, { lang });

        const targetDir = path.join(outDir, pkgName, releaseName);
        fs.mkdirSync(targetDir, { recursive: true });

        const outPath = path.join(targetDir, `${lang}.txt`);
        fs.writeFileSync(outPath, `${plainText}\n`, 'utf8');

        exportedFiles.push({
          package: pkgName,
          release: releaseName,
          lang,
          sourcePath: srcPath,
          outputPath: outPath,
          length: plainText.length,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    exportedFiles,
    count: exportedFiles.length,
  };
}

function parseCliArgs(argv) {
  const args = {
    rootDir: path.resolve(DEFAULT_LINKEDIN_INPUT_DIR),
    outDir: path.resolve(DEFAULT_LINKEDIN_OUTPUT_DIR),
    targetPackage: 'all',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      continue;
    }
    if (token === '--dir' && argv[i + 1]) {
      args.rootDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (token === '--out-dir' && argv[i + 1]) {
      args.outDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (token === '--package' && argv[i + 1]) {
      args.targetPackage = argv[i + 1];
      i += 1;
    }
  }

  return args;
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const options = parseCliArgs(process.argv.slice(2));
  const result = exportLinkedInPosts(options);

  if (!result.valid) {
    console.error(`❌ LinkedIn plain-text export failed with ${result.errors.length} error(s):\n`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `✅ Exported ${result.count} LinkedIn plain-text post(s) to ${path.relative(process.cwd(), options.outDir) || options.outDir}.`,
  );
  process.exit(0);
}
