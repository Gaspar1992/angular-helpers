/* oxlint-disable no-console */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const workersDir = path.join(rootDir, 'apps', 'web', 'public', 'assets', 'workers');
const MAX_SEARCH_WORKER_BYTES = 1_000_000;
const FORBIDDEN_ANGULAR_PATTERNS = [
  {
    label: 'static import from @angular/*',
    pattern: /(?:import|export)\s+[^'"]*from\s+['"]@angular\//,
  },
  {
    label: 'dynamic import from @angular/*',
    pattern: /\bimport\s*\(\s*['"]@angular\//,
  },
  {
    label: 'Angular runtime symbol (ɵɵdefineInjectable / ɵɵngDeclareInjectable / NG_PROV_DEF)',
    pattern: /\b(?:ɵɵdefineInjectable|ɵɵdefineComponent|ɵɵngDeclareInjectable|NG_PROV_DEF)\b/,
  },
];

const errors = [];

function fail(message) {
  errors.push(message);
}

if (!fs.existsSync(workersDir)) {
  console.error(
    `Worker build output not found at ${workersDir}. Run "pnpm nx run web:build-workers" first.`,
  );
  process.exit(1);
}

const jsFiles = fs
  .readdirSync(workersDir)
  .filter((file) => file.endsWith('.js'))
  .sort();

if (jsFiles.length === 0) {
  fail(`No emitted .js worker files found in ${workersDir}.`);
}

for (const file of jsFiles) {
  const filePath = path.join(workersDir, file);
  try {
    execFileSync(process.execPath, ['--check', filePath], {
      cwd: rootDir,
      stdio: 'pipe',
    });
  } catch (error) {
    const stderr = error?.stderr?.toString('utf8').trim() || error?.message || String(error);
    fail(`ESM syntax check failed for ${file}:\n${stderr}`);
  }
}

const searchWorkerPath = path.join(workersDir, 'search.worker.js');
if (!fs.existsSync(searchWorkerPath)) {
  fail(`Expected search worker bundle at ${searchWorkerPath}.`);
} else {
  const source = fs.readFileSync(searchWorkerPath, 'utf8');
  const sizeBytes = Buffer.byteLength(source, 'utf8');

  if (sizeBytes >= MAX_SEARCH_WORKER_BYTES) {
    fail(
      `search.worker.js is ${(sizeBytes / 1000).toFixed(2)} kB, which exceeds the ${(MAX_SEARCH_WORKER_BYTES / 1000).toFixed(0)} kB guardrail.`,
    );
  }

  for (const { label, pattern } of FORBIDDEN_ANGULAR_PATTERNS) {
    if (pattern.test(source)) {
      fail(`search.worker.js contains forbidden Angular runtime artifact: ${label}.`);
    }
  }

  const probeScript = `
    import { pathToFileURL } from 'node:url';

    const workerPath = process.argv[1];
    const listeners = new Map();
    const responses = [];

    globalThis.self = {
      addEventListener(type, listener) {
        const list = listeners.get(type) ?? [];
        list.push(listener);
        listeners.set(type, list);
      },
      postMessage(payload) {
        responses.push(payload);
      },
    };

    await import(pathToFileURL(workerPath).href);

    const messageListeners = listeners.get('message') ?? [];
    if (messageListeners.length === 0) {
      throw new Error('search.worker.js did not register a message event listener on self.');
    }

    const requestId = 'verify-search-worker-1';
    for (const listener of messageListeners) {
      listener({
        data: {
          id: requestId,
          type: 'search',
          data: { q: 'WorkerPool', limit: 5 },
        },
      });
    }

    const reply = responses.find((msg) => msg && msg.id === requestId && msg.type === 'search-result');
    if (!reply) {
      throw new Error('search.worker.js did not post a search-result response.');
    }
    const payload = reply.data;
    if (
      !payload ||
      !Array.isArray(payload.results) ||
      payload.results.length === 0 ||
      typeof payload.unfilteredCount !== 'number' ||
      payload.unfilteredCount < payload.results.length
    ) {
      throw new Error('search.worker.js returned empty or invalid search results for "WorkerPool".');
    }

    console.log(
      JSON.stringify({
        count: payload.results.length,
        unfilteredCount: payload.unfilteredCount,
        topTitle: payload.results[0]?.title ?? null,
      }),
    );
  `;

  try {
    const stdout = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', probeScript, searchWorkerPath],
      {
        cwd: rootDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    ).trim();
    const summary = JSON.parse(stdout);
    console.log(
      `Worker verification: checked ${jsFiles.length} ESM file(s); search.worker.js = ${(sizeBytes / 1000).toFixed(2)} kB; query "WorkerPool" returned ${summary.count} result(s) (top: ${summary.topTitle}).`,
    );
  } catch (error) {
    const stderr = error?.stderr?.toString('utf8').trim() || error?.message || String(error);
    fail(`search.worker.js runtime search check failed:\n${stderr}`);
  }
}

if (errors.length > 0) {
  console.error(`\nWorker verification failed with ${errors.length} error(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Worker verification passed.');
