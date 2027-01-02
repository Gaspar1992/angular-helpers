/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..', '..');
export const defaultStatsPath = path.join(rootDir, 'dist', 'angular-helpers', 'browser-stats.json');

export function normalizePath(filePath) {
  return String(filePath ?? '').replaceAll('\\', '/');
}

export function matchesModule(candidate, target) {
  const normalized = normalizePath(candidate);
  return normalized === target || normalized.endsWith(`/${target}`);
}

export function parseStatsPath(argv) {
  const statsFlagIndex = argv.indexOf('--stats');
  if (statsFlagIndex !== -1 && argv[statsFlagIndex + 1]) {
    return path.resolve(argv[statsFlagIndex + 1]);
  }
  return defaultStatsPath;
}

export function checkNoStaticImportEdge(inputs, { sourceModule, targetModule, remediation }) {
  const errors = [];
  const sourceKey = Object.keys(inputs ?? {}).find((key) => matchesModule(key, sourceModule));
  if (!sourceKey) {
    errors.push(`Could not locate ${sourceModule} in browser-stats.json inputs.`);
    return errors;
  }

  const sourceImports = inputs[sourceKey]?.imports ?? [];
  const staticEdges = sourceImports.filter(
    (imp) => imp?.kind !== 'dynamic-import' && matchesModule(imp?.path, targetModule),
  );
  if (staticEdges.length > 0) {
    const kinds = staticEdges.map((imp) => imp.kind ?? 'unknown').join(', ');
    const suffix = remediation ? ` ${remediation}` : '';
    errors.push(
      `${sourceModule} has ${staticEdges.length} static import edge(s) (${kinds}) to ${targetModule}.${suffix}`,
    );
  }

  return errors;
}

export function runChunkVerificationCli({
  label,
  verify,
  formatSummary,
  argv = process.argv.slice(2),
}) {
  const statsPath = parseStatsPath(argv);
  if (!fs.existsSync(statsPath)) {
    console.error(
      `Browser stats file not found at ${statsPath}. Run "pnpm nx build web --configuration production --stats-json" first.`,
    );
    process.exit(1);
  }

  const stats = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
  const { errors, summary } = verify(stats);

  const summaryLine = formatSummary?.(summary);
  if (summaryLine) {
    console.log(summaryLine);
  }

  if (errors.length > 0) {
    console.error(`\n${label} failed with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(`${label} passed.`);
}
