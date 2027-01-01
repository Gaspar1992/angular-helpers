import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { isAbsolute, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const METRICS = ['lines', 'statements', 'functions', 'branches'];

function stripCommentsOutsideStrings(source) {
  let result = '';
  let i = 0;
  let quote = null;

  while (i < source.length) {
    const ch = source[i];
    const prev = source[i - 1];

    if (quote) {
      result += ch;
      if (ch === quote && prev !== '\\') {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      result += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i);
      i = nl === -1 ? source.length : nl;
      continue;
    }

    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }

    result += ch;
    i += 1;
  }

  return result;
}

function extractBalancedObjectBlock(source, openBraceIndex) {
  let i = openBraceIndex;
  let depth = 0;
  let quote = null;

  while (i < source.length) {
    const ch = source[i];
    const prev = source[i - 1];

    if (quote) {
      if (ch === quote && prev !== '\\') {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      i += 1;
      continue;
    }

    if (ch === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i);
      i = nl === -1 ? source.length : nl + 1;
      continue;
    }

    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }

    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openBraceIndex, i + 1);
      }
    }

    i += 1;
  }

  return null;
}

function parseMetricNumbers(objectBody) {
  const result = {};
  for (const match of objectBody.matchAll(
    /\b(lines|statements|functions|branches)\s*:\s*(\d+(?:\.\d+)?)/g,
  )) {
    result[match[1]] = Number(match[2]);
  }
  return result;
}

export function parseCoverageThresholdsFromSource(source) {
  const startMatch = /const\s+coverageThresholds\s*=\s*\{/.exec(source);
  if (!startMatch) {
    return null;
  }

  const openBraceIndex = startMatch.index + startMatch[0].length - 1;
  const block = extractBalancedObjectBlock(source, openBraceIndex);
  if (!block) {
    return null;
  }

  const cleaned = stripCommentsOutsideStrings(block.slice(1, -1));
  const globs = {};
  let topLevelWithoutGlobs = '';

  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let j = i + 1;
      while (j < cleaned.length && !(cleaned[j] === quote && cleaned[j - 1] !== '\\')) {
        j += 1;
      }
      const key = cleaned.slice(i + 1, j);
      let k = j + 1;
      while (k < cleaned.length && /\s/.test(cleaned[k])) {
        k += 1;
      }
      if (cleaned[k] === ':') {
        k += 1;
        while (k < cleaned.length && /\s/.test(cleaned[k])) {
          k += 1;
        }
        if (cleaned[k] === '{') {
          const nested = extractBalancedObjectBlock(cleaned, k);
          if (nested) {
            globs[key] = parseMetricNumbers(nested.slice(1, -1));
            i = k + nested.length;
            continue;
          }
        }
      }
      topLevelWithoutGlobs += cleaned.slice(i, j + 1);
      i = j + 1;
      continue;
    }

    topLevelWithoutGlobs += ch;
    i += 1;
  }

  const global = parseMetricNumbers(topLevelWithoutGlobs);
  return { global, globs };
}

export function parseCoverageThresholds(vitestConfigPath) {
  if (!existsSync(vitestConfigPath)) {
    return null;
  }
  const source = readFileSync(vitestConfigPath, 'utf8');
  return parseCoverageThresholdsFromSource(source);
}

function normalizeRelativePath(filePath, rootDir) {
  const rel = isAbsolute(filePath) ? relative(rootDir, filePath) : filePath;
  return rel.replaceAll('\\', '/').replace(/^\.\//, '');
}

function computePct(covered, total) {
  return total > 0 ? Math.floor((covered / total) * 10000) / 100 : 100;
}

export function getStatusBadge(pct, threshold) {
  if (typeof threshold === 'number') {
    return pct >= threshold ? '🟢' : '🔴';
  }
  if (pct >= 80) return '🟢';
  if (pct >= 60) return '🟡';
  return '🔴';
}

function getPackageMetricThreshold(pkg, metric, thresholds) {
  if (!thresholds) {
    return undefined;
  }

  const prefix = `${pkg}/`;
  const matchingValues = [];
  for (const [glob, globThresholds] of Object.entries(thresholds.globs)) {
    if (glob.startsWith(prefix) && typeof globThresholds[metric] === 'number') {
      matchingValues.push(globThresholds[metric]);
    }
  }

  if (matchingValues.length > 0) {
    return Math.max(...matchingValues);
  }

  return thresholds.global[metric];
}

export function evaluateCoverageThresholds(summary, thresholds, rootDir = process.cwd()) {
  if (!thresholds) {
    return [];
  }

  const breaches = [];
  const total = summary.total;

  if (total) {
    for (const metric of METRICS) {
      const threshold = thresholds.global[metric];
      const metricData = total[metric];
      if (typeof threshold !== 'number' || !metricData) {
        continue;
      }
      const actual =
        typeof metricData.pct === 'number'
          ? metricData.pct
          : computePct(metricData.covered || 0, metricData.total || 0);
      if (actual < threshold) {
        breaches.push({ scope: 'global', metric, actual, threshold });
      }
    }
  }

  const fileEntries = Object.entries(summary)
    .filter(([filePath]) => filePath !== 'total')
    .map(([filePath, stats]) => ({
      relPath: normalizeRelativePath(filePath, rootDir),
      stats,
    }));

  for (const [glob, globThresholds] of Object.entries(thresholds.globs)) {
    const matched = fileEntries.filter(({ relPath }) => posix.matchesGlob(relPath, glob));
    if (matched.length === 0) {
      continue;
    }

    const totals = {
      lines: { total: 0, covered: 0 },
      statements: { total: 0, covered: 0 },
      functions: { total: 0, covered: 0 },
      branches: { total: 0, covered: 0 },
    };

    for (const { stats } of matched) {
      for (const metric of METRICS) {
        totals[metric].total += stats[metric]?.total || 0;
        totals[metric].covered += stats[metric]?.covered || 0;
      }
    }

    for (const metric of METRICS) {
      const threshold = globThresholds[metric];
      if (typeof threshold !== 'number') {
        continue;
      }
      const actual = computePct(totals[metric].covered, totals[metric].total);
      if (actual < threshold) {
        breaches.push({ scope: glob, metric, actual, threshold });
      }
    }
  }

  return breaches;
}

export function formatCoverageAnnotation(breach) {
  const scopeLabel = breach.scope === 'global' ? 'Global' : breach.scope;
  return `::error title=Coverage threshold failed::${scopeLabel} ${breach.metric} coverage (${breach.actual}%) is below the configured threshold (${breach.threshold}%)`;
}

function formatRow(name, data, threshold) {
  const pct =
    typeof data.pct === 'number' ? data.pct : computePct(data.covered || 0, data.total || 0);
  const badge = getStatusBadge(pct, threshold);
  const thresholdCell = typeof threshold === 'number' ? `${threshold}%` : '—';
  return `| **${name}** | **${pct}%** | ${thresholdCell} | ${badge} | ${data.covered} / ${data.total} |`;
}

export function buildCoverageSummaryMarkdown(summary, thresholds, breaches = []) {
  const total = summary.total;
  const lines = [
    '## 📊 Test Coverage Summary',
    '',
    '| Metric | Coverage | Threshold | Status | Covered / Total |',
    '| :--- | :---: | :---: | :---: | :---: |',
    formatRow('Lines', total.lines, thresholds?.global?.lines),
    formatRow('Statements', total.statements, thresholds?.global?.statements),
    formatRow('Functions', total.functions, thresholds?.global?.functions),
    formatRow('Branches', total.branches, thresholds?.global?.branches),
    '',
  ];

  if (breaches.length > 0) {
    lines.push('### ❌ Coverage Threshold Failures');
    lines.push('');
    for (const breach of breaches) {
      const scopeLabel = breach.scope === 'global' ? 'Global' : `\`${breach.scope}\``;
      lines.push(
        `- ${scopeLabel} **${breach.metric}**: ${breach.actual}% (required >= ${breach.threshold}%)`,
      );
    }
    lines.push('');
  }

  // Group by packages/libraries
  const packageStats = new Map();
  for (const [filePath, stats] of Object.entries(summary)) {
    if (filePath === 'total') continue;

    let pkg = 'other';
    const match = filePath.replaceAll('\\', '/').match(/(?:libs|apps)\/([^/]+)/);
    if (match) {
      pkg = match[0];
    }

    if (!packageStats.has(pkg)) {
      packageStats.set(pkg, {
        lines: { total: 0, covered: 0 },
        statements: { total: 0, covered: 0 },
        functions: { total: 0, covered: 0 },
        branches: { total: 0, covered: 0 },
      });
    }

    const current = packageStats.get(pkg);
    for (const key of METRICS) {
      current[key].total += stats[key]?.total || 0;
      current[key].covered += stats[key]?.covered || 0;
    }
  }

  if (packageStats.size > 0) {
    lines.push('<details>');
    lines.push('<summary><strong>📦 Coverage by Package / App</strong></summary>');
    lines.push('');
    lines.push('| Package | Lines | Statements | Functions | Branches |');
    lines.push('| :--- | :---: | :---: | :---: | :---: |');

    const sortedPackages = Array.from(packageStats.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    );

    for (const [pkg, stats] of sortedPackages) {
      const calcPct = (m) => (m.total > 0 ? ((m.covered / m.total) * 100).toFixed(1) : '100.0');
      const linesPct = Number(calcPct(stats.lines));
      const stmtsPct = Number(calcPct(stats.statements));
      const funcsPct = Number(calcPct(stats.functions));
      const branchPct = Number(calcPct(stats.branches));

      const linesBadge = getStatusBadge(
        linesPct,
        getPackageMetricThreshold(pkg, 'lines', thresholds),
      );
      const stmtsBadge = getStatusBadge(
        stmtsPct,
        getPackageMetricThreshold(pkg, 'statements', thresholds),
      );
      const funcsBadge = getStatusBadge(
        funcsPct,
        getPackageMetricThreshold(pkg, 'functions', thresholds),
      );
      const branchBadge = getStatusBadge(
        branchPct,
        getPackageMetricThreshold(pkg, 'branches', thresholds),
      );

      lines.push(
        `| \`${pkg}\` | ${linesPct}% ${linesBadge} | ${stmtsPct}% ${stmtsBadge} | ${funcsPct}% ${funcsBadge} | ${branchPct}% ${branchBadge} |`,
      );
    }

    lines.push('');
    lines.push('</details>');
    lines.push('');
  }

  lines.push('> [!TIP]');
  lines.push(
    '> Download the `coverage-report` artifact from this run to explore full line-by-line HTML reports.',
  );
  lines.push('');

  return lines.join('\n');
}

export function run(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const summaryPath = options.summaryPath ?? resolve(rootDir, 'coverage/coverage-summary.json');
  const vitestConfigPath = options.vitestConfigPath ?? resolve(rootDir, 'vitest.config.ts');
  const stepSummaryPath =
    options.stepSummaryPath !== undefined
      ? options.stepSummaryPath
      : process.env.GITHUB_STEP_SUMMARY;
  const log = options.log ?? console.log;
  const error = options.error ?? console.error;

  if (!existsSync(summaryPath)) {
    log('No coverage summary found at', summaryPath);
    return { skipped: true, breaches: [], annotations: [], markdown: '' };
  }

  const raw = readFileSync(summaryPath, 'utf8');
  let summary;
  try {
    summary = JSON.parse(raw);
  } catch (err) {
    error('Failed to parse coverage-summary.json:', err.message);
    return { skipped: true, breaches: [], annotations: [], markdown: '' };
  }

  const total = summary.total;
  if (!total) {
    log('No total coverage metrics found.');
    return { skipped: true, breaches: [], annotations: [], markdown: '' };
  }

  const thresholds = parseCoverageThresholds(vitestConfigPath);
  const breaches = evaluateCoverageThresholds(summary, thresholds, rootDir);
  const annotations = breaches.map(formatCoverageAnnotation);

  for (const annotation of annotations) {
    log(annotation);
  }

  const markdown = buildCoverageSummaryMarkdown(summary, thresholds, breaches);
  log(markdown);

  if (stepSummaryPath) {
    appendFileSync(stepSummaryPath, markdown, 'utf8');
    log('Successfully written to GITHUB_STEP_SUMMARY');
  }

  return { skipped: false, breaches, annotations, markdown };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  run();
}
