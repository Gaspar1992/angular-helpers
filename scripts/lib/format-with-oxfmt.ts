import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const DEFAULT_ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');

/**
 * Formats a file with oxfmt, preferring the local `node_modules/.bin/oxfmt`
 * binary and falling back to `pnpm exec oxfmt` when unavailable.
 */
export function formatWithOxfmt(filePath: string, rootDir: string = DEFAULT_ROOT_DIR): void {
  const localOxfmt = path.join(rootDir, 'node_modules', '.bin', 'oxfmt');
  if (fs.existsSync(localOxfmt)) {
    execFileSync(localOxfmt, [filePath], { cwd: rootDir, stdio: 'inherit' });
  } else {
    execFileSync('pnpm', ['exec', 'oxfmt', filePath], { cwd: rootDir, stdio: 'inherit' });
  }
}

/**
 * Formats in-memory file content with oxfmt using `--stdin-filepath` without
 * touching disk.
 */
export function formatContentWithOxfmt(
  content: string,
  filePath: string,
  rootDir: string = DEFAULT_ROOT_DIR,
): string {
  const localOxfmt = path.join(rootDir, 'node_modules', '.bin', 'oxfmt');
  const args = [`--stdin-filepath=${filePath}`];
  if (fs.existsSync(localOxfmt)) {
    return execFileSync(localOxfmt, args, {
      cwd: rootDir,
      input: content,
      encoding: 'utf8',
    });
  }
  return execFileSync('pnpm', ['exec', 'oxfmt', ...args], {
    cwd: rootDir,
    input: content,
    encoding: 'utf8',
  });
}

/**
 * Formats `rawContent` with oxfmt and writes `filePath` only when the file does
 * not exist or its formatted contents changed. Returns `true` if written.
 */
export function writeFileIfChangedFormatted(
  filePath: string,
  rawContent: string,
  rootDir: string = DEFAULT_ROOT_DIR,
): boolean {
  const formatted = formatContentWithOxfmt(rawContent, filePath, rootDir);
  if (fs.existsSync(filePath)) {
    const existing = fs.readFileSync(filePath, 'utf8');
    if (existing === formatted) {
      return false;
    }
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, formatted, 'utf8');
  return true;
}
