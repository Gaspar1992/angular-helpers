import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const srcPath = path.join(__dirname, '../libs/security/regex/src/workers/regex.worker.ts');
const destPath = path.join(__dirname, '../libs/security/regex/src/workers/regex.worker.inline.ts');

const PRINT_WIDTH = 100;

function toSingleQuotedStringLiteral(value) {
  const escaped = JSON.stringify(value)
    .slice(1, -1)
    .replace(/\\(.)|'/g, (match, char) => {
      if (match === "'") return "\\'";
      if (char === '"') return '"';
      return match;
    });
  return `'${escaped}'`;
}

try {
  // Compile the worker TypeScript source directly using esbuild (no prior build needed)
  const result = await build({
    entryPoints: [srcPath],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2024',
    platform: 'browser',
  });

  const workerContent = result.outputFiles[0].text;
  const literal = toSingleQuotedStringLiteral(workerContent);
  const singleLine = `export const REGEX_WORKER_INLINE = ${literal};\n`;
  const fileContent =
    singleLine.length - 1 > PRINT_WIDTH
      ? `export const REGEX_WORKER_INLINE =\n  ${literal};\n`
      : singleLine;

  const existingContent = fs.existsSync(destPath) ? fs.readFileSync(destPath, 'utf8') : null;
  if (existingContent !== fileContent) {
    fs.writeFileSync(destPath, fileContent, 'utf8');
    console.log('✅ Successfully compiled and inlined regex.worker.ts');
  } else {
    console.log('✅ regex.worker.inline.ts is already up to date');
  }
} catch (error) {
  console.error('❌ Failed to compile and inline regex.worker.ts:', error);
  process.exit(1);
}
