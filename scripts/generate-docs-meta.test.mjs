import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  discoverPackageShards,
  extractExportedArrayVarName,
  partitionServicesIntoShards,
  resolveShardKeyForService,
} from './lib/docs-meta-shards.ts';

describe('docs-meta-shards', () => {
  it('extracts exported array variable names from typed and untyped declarations', () => {
    assert.equal(
      extractExportedArrayVarName('export const AI_ROOT_SERVICES: ServiceDoc[] = [\n];'),
      'AI_ROOT_SERVICES',
    );
    assert.equal(
      extractExportedArrayVarName('export const CORE_STATE_SERVICES = [\n];'),
      'CORE_STATE_SERVICES',
    );
    assert.equal(extractExportedArrayVarName('export const NOT_AN_ARRAY = {};'), null);
  });

  it('discovers shard files in a package shard directory and returns empty for single-file packages', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-meta-shards-'));
    try {
      const barrelPath = path.join(tempDir, 'core.data.ts');
      fs.writeFileSync(barrelPath, 'export const CORE_SERVICES = [];\n', 'utf8');

      // Single-file package (no core/ directory yet)
      assert.deepEqual(discoverPackageShards(barrelPath, 'core'), []);

      // Sharded package
      const shardDir = path.join(tempDir, 'core');
      fs.mkdirSync(shardDir, { recursive: true });
      fs.writeFileSync(
        path.join(shardDir, 'state.data.ts'),
        'export const CORE_STATE_SERVICES: ServiceDoc[] = [];\n',
        'utf8',
      );
      fs.writeFileSync(
        path.join(shardDir, 'root.data.ts'),
        'export const CORE_ROOT_SERVICES: ServiceDoc[] = [];\n',
        'utf8',
      );
      fs.writeFileSync(path.join(shardDir, 'README.md'), '# ignore non-data files\n', 'utf8');

      const discovered = discoverPackageShards(barrelPath, 'core');
      assert.deepEqual(
        discovered.map((shard) => ({
          shardKey: shard.shardKey,
          varName: shard.varName,
          baseName: path.basename(shard.filePath),
        })),
        [
          { shardKey: 'root', varName: 'CORE_ROOT_SERVICES', baseName: 'root.data.ts' },
          { shardKey: 'state', varName: 'CORE_STATE_SERVICES', baseName: 'state.data.ts' },
        ],
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('routes newly discovered entries by secondary entry point, category, root, and fallback', () => {
    const aiShards = ['adk', 'forms', 'providers', 'root', 'tasks', 'testing', 'webmcp'];
    assert.equal(
      resolveShardKeyForService(
        'ai',
        { id: 'new-tool', importPath: '@angular-helpers/ai/webmcp', category: 'webmcp' },
        aiShards,
      ),
      'webmcp',
    );
    assert.equal(
      resolveShardKeyForService(
        'ai',
        { id: 'new-root-api', importPath: '@angular-helpers/ai', category: 'prompt-api' },
        aiShards,
      ),
      'root',
    );

    const coreShards = ['forms', 'root', 'router', 'rxjs-interop', 'state'];
    assert.equal(
      resolveShardKeyForService(
        'core',
        { id: 'new-rx', importPath: '@angular-helpers/core/rxjs-interop', category: 'signals' },
        coreShards,
      ),
      'rxjs-interop',
    );

    const browserShards = [
      'media-device',
      'network',
      'observer',
      'security',
      'storage-io',
      'system',
      'worker-compute',
    ];
    assert.equal(
      resolveShardKeyForService(
        'browser-web-apis',
        {
          id: 'new-observer',
          importPath: '@angular-helpers/browser-web-apis',
          category: 'observer',
        },
        browserShards,
      ),
      'observer',
    );
    assert.equal(
      resolveShardKeyForService(
        'browser-web-apis',
        { id: 'uncategorized', importPath: '@angular-helpers/browser-web-apis' },
        browserShards,
      ),
      'system',
    );
  });

  it('preserves existing shard membership for known ServiceDoc IDs while routing new entries', () => {
    const shards = [
      { shardKey: 'root', filePath: '/tmp/core/root.data.ts', varName: 'CORE_ROOT_SERVICES' },
      { shardKey: 'state', filePath: '/tmp/core/state.data.ts', varName: 'CORE_STATE_SERVICES' },
      { shardKey: 'forms', filePath: '/tmp/core/forms.data.ts', varName: 'CORE_FORMS_SERVICES' },
    ];
    const existingMembership = new Map([
      ['legacy-pinned', 'root'],
      ['signal-state', 'state'],
    ]);

    const partitioned = partitionServicesIntoShards(
      'core',
      [
        // Known ID stays in its existing shard ('root') even if importPath points elsewhere
        { id: 'legacy-pinned', importPath: '@angular-helpers/core/state', category: 'state' },
        { id: 'signal-state', importPath: '@angular-helpers/core/state', category: 'state' },
        // Newly discovered ID routes to its matching secondary entry-point shard ('forms')
        { id: 'new-form-helper', importPath: '@angular-helpers/core/forms', category: 'signals' },
      ],
      shards,
      existingMembership,
    );

    assert.deepEqual(
      partitioned.get('root')?.map((item) => item.id),
      ['legacy-pinned'],
    );
    assert.deepEqual(
      partitioned.get('state')?.map((item) => item.id),
      ['signal-state'],
    );
    assert.deepEqual(
      partitioned.get('forms')?.map((item) => item.id),
      ['new-form-helper'],
    );
  });
});
