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
