import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import ts from 'typescript';
import { formatWithOxfmt } from './format-with-oxfmt.ts';
import { isRuntimeSymbol, resolveAliasedSymbol } from './ts-package-helpers.ts';

function makeSymbol(name, flags) {
  return { name, flags };
}

function makeChecker(aliasMap) {
  const calls = [];
  const checker = {
    getAliasedSymbol(sym) {
      calls.push(sym);
      return aliasMap.get(sym);
    },
  };
  return { checker, calls };
}

function writeExecutableScript(filePath, scriptBody) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, scriptBody, { mode: 0o755 });
}

describe('resolveAliasedSymbol', () => {
  it('returns non-alias symbols directly without calling getAliasedSymbol', () => {
    const target = makeSymbol('MyService', ts.SymbolFlags.Class);
    const { checker, calls } = makeChecker(new Map());

    const resolved = resolveAliasedSymbol(checker, target);

    assert.equal(resolved, target);
    assert.equal(calls.length, 0);
  });

  it('resolves a single alias to its target symbol', () => {
    const target = makeSymbol('injectHelper', ts.SymbolFlags.Function);
    const alias = makeSymbol('injectHelper', ts.SymbolFlags.Alias);
    const { checker } = makeChecker(new Map([[alias, target]]));

    assert.equal(resolveAliasedSymbol(checker, alias), target);
    assert.equal(isRuntimeSymbol(checker, alias), true);
  });

  it('resolves chained aliases through multiple hops', () => {
    const target = makeSymbol('CoreType', ts.SymbolFlags.Interface);
    const mid = makeSymbol('CoreType', ts.SymbolFlags.Alias);
    const outer = makeSymbol('CoreType', ts.SymbolFlags.Alias);
    const { checker } = makeChecker(
      new Map([
        [outer, mid],
        [mid, target],
      ]),
    );

    assert.equal(resolveAliasedSymbol(checker, outer), target);
    assert.equal(isRuntimeSymbol(checker, outer), false);
  });

  it('terminates safely on self-referential and multi-node alias cycles', () => {
    const selfAlias = makeSymbol('SelfCycle', ts.SymbolFlags.Alias);
    const { checker: selfChecker, calls: selfCalls } = makeChecker(
      new Map([[selfAlias, selfAlias]]),
    );

    assert.equal(resolveAliasedSymbol(selfChecker, selfAlias), selfAlias);
    assert.equal(selfCalls.length, 1);

    const a = makeSymbol('CycleA', ts.SymbolFlags.Alias);
    const b = makeSymbol('CycleB', ts.SymbolFlags.Alias);
    const { checker: cycleChecker, calls: cycleCalls } = makeChecker(
      new Map([
        [a, b],
        [b, a],
      ]),
    );

    assert.equal(resolveAliasedSymbol(cycleChecker, a), b);
    assert.equal(cycleCalls.length, 2);
  });
});

describe('formatWithOxfmt', () => {
  it('invokes local node_modules/.bin/oxfmt when present', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxfmt-local-'));
    try {
      const markerPath = path.join(tmpDir, 'invocation.json');
      const targetFile = path.join(tmpDir, 'generated.ts');
      const localBin = path.join(tmpDir, 'node_modules', '.bin', 'oxfmt');
      writeExecutableScript(
        localBin,
        `#!/usr/bin/env node\n` +
          `const fs = require('node:fs');\n` +
          `fs.writeFileSync(${JSON.stringify(markerPath)}, JSON.stringify({ bin: 'local', cwd: process.cwd(), args: process.argv.slice(2) }));\n`,
      );

      formatWithOxfmt(targetFile, tmpDir);

      const recorded = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
      assert.equal(recorded.bin, 'local');
      assert.equal(fs.realpathSync(recorded.cwd), fs.realpathSync(tmpDir));
      assert.deepEqual(recorded.args, [targetFile]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('falls back to pnpm exec oxfmt when local binary is missing', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxfmt-fallback-'));
    const binDir = path.join(tmpDir, 'fake-bin');
    const prevPath = process.env.PATH ?? '';
    try {
      const markerPath = path.join(tmpDir, 'invocation.json');
      const targetFile = path.join(tmpDir, 'generated.ts');
      const fakePnpm = path.join(binDir, 'pnpm');
      writeExecutableScript(
        fakePnpm,
        `#!/usr/bin/env node\n` +
          `const fs = require('node:fs');\n` +
          `fs.writeFileSync(${JSON.stringify(markerPath)}, JSON.stringify({ bin: 'pnpm', cwd: process.cwd(), args: process.argv.slice(2) }));\n`,
      );

      process.env.PATH = `${binDir}${path.delimiter}${prevPath}`;
      formatWithOxfmt(targetFile, tmpDir);

      const recorded = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
      assert.equal(recorded.bin, 'pnpm');
      assert.equal(fs.realpathSync(recorded.cwd), fs.realpathSync(tmpDir));
      assert.deepEqual(recorded.args, ['exec', 'oxfmt', targetFile]);
    } finally {
      process.env.PATH = prevPath;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
