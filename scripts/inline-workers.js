import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const srcPath = path.join(
  import.meta.dirname,
  '../libs/security/regex/src/workers/regex.worker.ts',
);
const destPath = path.join(
  import.meta.dirname,
  '../libs/security/regex/src/workers/regex.worker.inline.ts',
);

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
  const fileContent = `export const REGEX_WORKER_INLINE = ${JSON.stringify(workerContent)};\n`;
  fs.writeFileSync(destPath, fileContent, 'utf8');
  console.log('✅ Successfully compiled and inlined regex.worker.ts');
} catch (error) {
  console.error('❌ Failed to compile and inline regex.worker.ts:', error);
  process.exit(1);
}
