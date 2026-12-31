import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  discoverPackageShards,
  extractExportedArrayVarName,
  partitionServicesByShard,
  resolveShardForEntry,
} from './lib/docs-meta-shards.ts';

describe('generate-docs-meta shard discovery and routing', () => {
  it('discovers sharded package directories and returns empty for single-file packages', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-meta-shards-'));
    try {
      // Single-file package (no sibling directory)
      const securityBarrel = path.join(tmpDir, 'security.data.ts');
      fs.writeFileSync(securityBarrel, 'export const SECURITY_SERVICES: ServiceDoc[] = [];\n');
      assert.deepEqual(discoverPackageShards(securityBarrel), []);

      // Sharded package
      const coreBarrel = path.join(tmpDir, 'core.data.ts');
      fs.writeFileSync(coreBarrel, 'export const CORE_SERVICES: ServiceDoc[] = [];\n');
      const coreDir = path.join(tmpDir, 'core');
      fs.mkdirSync(coreDir);
      fs.writeFileSync(
        path.join(coreDir, 'state.data.ts'),
        'export const CORE_STATE_SERVICES: ServiceDoc[] = [];\n',
      );
      fs.writeFileSync(
        path.join(coreDir, 'root.data.ts'),
        'export const CORE_ROOT_SERVICES: ServiceDoc[] = [];\n',
      );
      // Non-.data.ts files should be ignored
      fs.writeFileSync(path.join(coreDir, 'README.md'), '# ignore\n');

      const shards = discoverPackageShards(coreBarrel);
      assert.deepEqual(
        shards.map((s) => ({ shardId: s.shardId, varName: s.varName })),
        [
          { shardId: 'root', varName: 'CORE_ROOT_SERVICES' },
          { shardId: 'state', varName: 'CORE_STATE_SERVICES' },
        ],
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('discovers the real workspace shards for ai, core, and browser-web-apis while leaving single-file packages unsharded', () => {
    const dataRoot = path.resolve(import.meta.dirname, '../apps/web/src/app/docs/data');

    assert.deepEqual(
      discoverPackageShards(path.join(dataRoot, 'ai.data.ts')).map((s) => s.shardId),
      ['adk', 'forms', 'providers', 'root', 'tasks', 'testing', 'webmcp'],
    );
    assert.deepEqual(
      discoverPackageShards(path.join(dataRoot, 'core.data.ts')).map((s) => s.shardId),
      ['forms', 'root', 'router', 'rxjs-interop', 'state'],
    );
    assert.deepEqual(
      discoverPackageShards(path.join(dataRoot, 'browser-web-apis.data.ts')).map((s) => s.shardId),
      ['media-device', 'network', 'observer', 'security', 'storage-io', 'system', 'worker-compute'],
    );
    assert.deepEqual(discoverPackageShards(path.join(dataRoot, 'openlayers.data.ts')), []);
    assert.deepEqual(discoverPackageShards(path.join(dataRoot, 'security.data.ts')), []);
  });

  it('routes entry-point-sharded packages by secondary entry point and preserves existing shard membership', () => {
    const coreShards = ['forms', 'root', 'router', 'rxjs-interop', 'state'];
    const existing = new Map([['legacy-pinned', 'state']]);

    // Existing membership wins even if importPath points elsewhere
    assert.equal(
      resolveShardForEntry(
        'core',
        { id: 'legacy-pinned', importPath: '@angular-helpers/core' },
        coreShards,
        existing,
      ),
      'state',
    );

    // New entries route by entry point
    assert.equal(
      resolveShardForEntry(
        'core',
        { id: 'new-root', importPath: '@angular-helpers/core' },
        coreShards,
      ),
      'root',
    );
    assert.equal(
      resolveShardForEntry(
        'core',
        { id: 'new-form', importPath: '@angular-helpers/core/forms' },
        coreShards,
      ),
      'forms',
    );
    assert.equal(
      resolveShardForEntry(
        'core',
        { id: 'new-rx', importPath: '@angular-helpers/core/rxjs-interop' },
        coreShards,
      ),
      'rxjs-interop',
    );
    // Unknown secondary entry point falls back to root
    assert.equal(
      resolveShardForEntry(
        'core',
        { id: 'new-utils', importPath: '@angular-helpers/core/utils' },
        coreShards,
      ),
      'root',
    );
  });

  it('routes category-sharded browser-web-apis entries by category and throws when unroutable', () => {
    const bwaShards = [
      'media-device',
      'network',
      'observer',
      'security',
      'storage-io',
      'system',
      'worker-compute',
    ];

    assert.equal(
      resolveShardForEntry(
        'browser-web-apis',
        {
          id: 'new-observer',
          importPath: '@angular-helpers/browser-web-apis',
          category: 'observer',
        },
        bwaShards,
      ),
      'observer',
    );
    assert.equal(
      resolveShardForEntry(
        'browser-web-apis',
        {
          id: 'new-storage',
          importPath: '@angular-helpers/browser-web-apis',
          category: 'storage-io',
        },
        bwaShards,
      ),
      'storage-io',
    );

    assert.throws(
      () =>
        resolveShardForEntry(
          'browser-web-apis',
          { id: 'uncategorized', importPath: '@angular-helpers/browser-web-apis' },
          bwaShards,
        ),
      /Could not route "uncategorized"/,
    );
  });

  it('partitions merged services while preserving per-shard ordering and appending new entries', () => {
    const shards = [
      { shardId: 'root', filePath: '/tmp/root.data.ts', varName: 'AI_ROOT_SERVICES' },
      { shardId: 'tasks', filePath: '/tmp/tasks.data.ts', varName: 'AI_TASKS_SERVICES' },
    ];
    const existingByShard = new Map([
      [
        'root',
        [
          { id: 'a', importPath: '@angular-helpers/ai' },
          { id: 'b', importPath: '@angular-helpers/ai' },
        ],
      ],
      ['tasks', [{ id: 't1', importPath: '@angular-helpers/ai/tasks' }]],
    ]);
    const merged = [
      { id: 'b', importPath: '@angular-helpers/ai' },
      { id: 'a', importPath: '@angular-helpers/ai' },
      { id: 't1', importPath: '@angular-helpers/ai/tasks' },
      { id: 't2', importPath: '@angular-helpers/ai/tasks' },
    ];

    const partitioned = partitionServicesByShard('ai', shards, existingByShard, merged);
    assert.deepEqual(
      partitioned.get('root')?.map((s) => s.id),
      ['a', 'b'],
    );
    assert.deepEqual(
      partitioned.get('tasks')?.map((s) => s.id),
      ['t1', 't2'],
    );
  });

  it('extracts exported array variable names or throws on invalid shard files', () => {
    assert.equal(
      extractExportedArrayVarName(
        'export const AI_ADK_SERVICES: ServiceDoc[] = [\n];\n',
        'adk.data.ts',
      ),
      'AI_ADK_SERVICES',
    );
    assert.throws(
      () => extractExportedArrayVarName('export const FOO = {};\n', 'bad.data.ts'),
      /Could not find exported ServiceDoc\[\] declaration/,
    );
  });
});
