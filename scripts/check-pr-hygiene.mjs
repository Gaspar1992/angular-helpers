#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  SURFACE_LABELS,
  classifyPath,
  evaluateTask,
  formatPlanAsMarkdown,
  groupPrBlocks,
  isLockfileFreezePath,
  normalizeRepoPath,
} from './group-pr-blocks.mjs';

export const DEFAULT_MICRO_PR_LOC_THRESHOLD = 200;
export const DEFAULT_MAX_OPEN_PRS = 50;

/**
 * Known high-churn collateral paths repeatedly carried over from stale `main` branches.
 * Each entry defines when touching the file is considered legitimate primary scope vs collateral drift.
 */
export const KNOWN_COLLATERAL_PATHS = [
  {
    path: 'apps/web/src/app/core/config/packages.generated.ts',
    reason:
      'Generated package metadata (frequently drifts from stale main branches; only modify alongside package metadata or generator changes).',
    isExpectedInPr(allPaths) {
      if (allPaths.every((p) => p === 'apps/web/src/app/core/config/packages.generated.ts')) {
        return true;
      }
      return allPaths.some(
        (p) =>
          p === 'scripts/generate-package-metadata.ts' ||
          p === 'scripts/generate-package-registry.ts' ||
          /^libs\/[^/]+\/package\.json$/.test(p),
      );
    },
  },
  {
    path: 'scripts/publish-packages.mjs',
    reason:
      'Release script (frequently drifts from stale main branches and defeats CI path scoping by triggering run_full=true).',
    isExpectedInPr(allPaths) {
      return !allPaths.some((p) => {
        const domain = classifyDomain(p).domain;
        return domain === 'web' || domain === 'lib';
      });
    },
  },
  {
    path: 'scripts/publish-packages.test.mjs',
    reason:
      'Release script test (frequently drifts from stale main branches and triggers full CI runs).',
    isExpectedInPr(allPaths) {
      return !allPaths.some((p) => {
        const domain = classifyDomain(p).domain;
        return domain === 'web' || domain === 'lib';
      });
    },
  },
  {
    path: 'libs/ai/testing/src/ai-testing.spec.ts',
    reason:
      'High-churn flaky test repeatedly piggybacked onto unrelated PRs; fix once in a dedicated PR or rebase onto main.',
    isExpectedInPr(allPaths) {
      return allPaths.every((p) => p.startsWith('libs/ai/') || classifyDomain(p).domain === 'docs');
    },
  },
  {
    path: 'libs/browser-web-apis/a11y/src/fns/inject-focus-trap.ts',
    reason:
      'Known collateral lint/import drift file in libs/browser-web-apis/a11y; revert or move to a dedicated PR.',
    isExpectedInPr(allPaths) {
      const a11yFiles = allPaths.filter((p) => p.startsWith('libs/browser-web-apis/a11y/'));
      const nonA11yNonDocFiles = allPaths.filter(
        (p) => !p.startsWith('libs/browser-web-apis/a11y/') && classifyDomain(p).domain !== 'docs',
      );
      if (nonA11yNonDocFiles.length === 0) {
        return true;
      }
      // If the PR edits other files inside a11y/ besides this single collateral file, treat it as in-scope.
      return a11yFiles.length > 1;
    },
  },
  {
    path: 'libs/browser-web-apis/dom/src/fns/inject-scroll-lock.ts',
    reason:
      'Known collateral lint/import drift file in libs/browser-web-apis/dom; revert or move to a dedicated PR.',
    isExpectedInPr(allPaths) {
      const domFiles = allPaths.filter((p) => p.startsWith('libs/browser-web-apis/dom/'));
      const nonDomNonDocFiles = allPaths.filter(
        (p) => !p.startsWith('libs/browser-web-apis/dom/') && classifyDomain(p).domain !== 'docs',
      );
      if (nonDomNonDocFiles.length === 0) {
        return true;
      }
      return domFiles.length > 1;
    },
  },
];

const KNOWN_COLLATERAL_BY_PATH = new Map(
  KNOWN_COLLATERAL_PATHS.map((entry) => [entry.path, entry]),
);

/**
 * Classify a repo-relative path into a high-level domain bucket using `classifyPath`.
 * @param {string} filePath
 * @returns {{ domain: 'web' | 'lib' | 'scripts' | 'root-config' | 'docs' | 'other', subScope: string | null, classification: ReturnType<typeof classifyPath> }}
 */
export function classifyDomain(filePath) {
  const normalized = normalizeRepoPath(filePath);
  const classification = classifyPath(normalized);

  if (classification.kind === 'primary-surface' || classification.kind === 'web-shared') {
    return {
      domain: 'web',
      subScope: classification.surface,
      classification,
    };
  }

  if (classification.kind === 'lib') {
    const match = /^libs\/([^/]+)/.exec(normalized);
    return {
      domain: 'lib',
      subScope: match ? `libs/${match[1]}` : 'libs',
      classification,
    };
  }

  if (classification.kind === 'root-config') {
    return {
      domain: 'root-config',
      subScope: 'root-config',
      classification,
    };
  }

  if (normalized.startsWith('scripts/') || normalized.startsWith('tools/')) {
    return {
      domain: 'scripts',
      subScope: normalized.startsWith('scripts/') ? 'scripts' : 'tools',
      classification,
    };
  }

  if (
    normalized.startsWith('docs/') ||
    normalized === 'AGENTS.md' ||
    normalized === 'README.md' ||
    normalized === 'CHANGELOG.md' ||
    normalized.startsWith('.github/PULL_REQUEST_TEMPLATE') ||
    normalized.startsWith('.github/ISSUE_TEMPLATE/') ||
    normalized === '.github/copilot-instructions.md'
  ) {
    return {
      domain: 'docs',
      subScope: 'docs',
      classification,
    };
  }

  return {
    domain: 'other',
    subScope: null,
    classification,
  };
}

/**
 * Normalize a PR input object into a consistent internal representation.
 * @param {{ number?: number | string, id?: number | string, title?: string, paths?: string[], files?: string[], estimatedLoc?: number, loc?: number, url?: string }} pr
 */
export function normalizePrInput(pr) {
  const rawNumber = pr.number ?? pr.id;
  const numericId =
    typeof rawNumber === 'number' ? rawNumber : Number(String(rawNumber ?? '').replace(/^#/, ''));
  const hasValidNumber = Number.isFinite(numericId) && numericId > 0;
  const taskId = hasValidNumber
    ? `#${numericId}`
    : String(rawNumber ?? 'current-pr').trim() || 'current-pr';

  const rawPaths = pr.paths ?? pr.files ?? [];
  const paths = [...new Set(rawPaths.map(normalizeRepoPath).filter(Boolean))].toSorted();

  const rawLoc = pr.estimatedLoc ?? pr.loc ?? 0;
  const estimatedLoc = Number.isFinite(rawLoc) && rawLoc >= 0 ? Math.round(rawLoc) : 0;

  return {
    number: hasValidNumber ? numericId : null,
    taskId,
    title: typeof pr.title === 'string' && pr.title.trim() !== '' ? pr.title.trim() : taskId,
    paths,
    estimatedLoc,
    url: typeof pr.url === 'string' ? pr.url : null,
  };
}

/**
 * Determine the dominant primary domain of a PR from its non-doc file counts.
 * @param {Map<string, string[]>} domainBuckets
 * @returns {string}
 */
function resolvePrimaryDomain(domainBuckets) {
  const candidates = ['web', 'lib', 'scripts', 'root-config', 'other', 'docs'];
  let bestDomain = 'other';
  let bestCount = -1;

  for (const domain of candidates) {
    const count = domainBuckets.get(domain)?.length ?? 0;
    if (count > bestCount) {
      bestCount = count;
      bestDomain = domain;
    }
  }

  return bestDomain;
}

/**
 * Detect scope drift, cross-domain mixing, and known high-churn collateral paths in a PR diff.
 * @param {ReturnType<typeof normalizePrInput>} currentPr
 * @param {{ isolationThreshold?: number }} [options]
 */
export function detectScopeDrift(currentPr, options = {}) {
  const evaluation = evaluateTask(
    {
      id: currentPr.taskId,
      paths: currentPr.paths,
      estimatedLoc: currentPr.estimatedLoc,
    },
    options,
  );

  /** @type {Map<string, string[]>} */
  const domainBuckets = new Map();
  /** @type {Map<string, string[]>} */
  const libPackageBuckets = new Map();

  for (const filePath of currentPr.paths) {
    const info = classifyDomain(filePath);
    const list = domainBuckets.get(info.domain);
    if (list) {
      list.push(filePath);
    } else {
      domainBuckets.set(info.domain, [filePath]);
    }

    if (info.domain === 'lib' && info.subScope) {
      const pkgList = libPackageBuckets.get(info.subScope);
      if (pkgList) {
        pkgList.push(filePath);
      } else {
        libPackageBuckets.set(info.subScope, [filePath]);
      }
    }
  }

  const primaryDomain = resolvePrimaryDomain(domainBuckets);
  const findings = [];
  const collateralFiles = new Map();

  const recordCollateral = (filePath, reason) => {
    const existing = collateralFiles.get(filePath);
    if (existing) {
      if (!existing.includes(reason)) {
        existing.push(reason);
      }
    } else {
      collateralFiles.set(filePath, [reason]);
    }
  };

  const webFiles = domainBuckets.get('web') ?? [];
  const libFiles = domainBuckets.get('lib') ?? [];
  const scriptFiles = domainBuckets.get('scripts') ?? [];
  const rootConfigFiles = domainBuckets.get('root-config') ?? [];

  // 1. Cross-domain: web mixed with scripts
  if (webFiles.length > 0 && scriptFiles.length > 0) {
    const minorityFiles = primaryDomain === 'scripts' ? webFiles : scriptFiles;
    findings.push({
      code: 'cross-domain-web-scripts',
      severity: 'warning',
      title: 'Cross-domain scope drift (apps/web + scripts)',
      message: `Mixes web app files (${webFiles.length}) with workspace scripts (${scriptFiles.join(', ')}). Isolate scripts/** changes into a dedicated PR so web PRs stay scoped and avoid forcing full CI runs.`,
      files: minorityFiles,
    });
    for (const filePath of minorityFiles) {
      recordCollateral(filePath, 'Cross-domain mix: apps/web/** combined with scripts/**.');
    }
  }

  // 2. Cross-domain: web mixed with libs
  if (webFiles.length > 0 && libFiles.length > 0) {
    const minorityFiles = primaryDomain === 'lib' ? webFiles : libFiles;
    findings.push({
      code: 'cross-domain-web-lib',
      severity: 'warning',
      title: 'Cross-domain scope drift (apps/web + libs)',
      message: `Mixes apps/web/** files (${webFiles.length}) with publishable library paths under libs/** (${libFiles.length}). Per docs/pr-batching-protocol.md, isolate libs/** changes from apps/web UI PRs.`,
      files: minorityFiles,
    });
    for (const filePath of minorityFiles) {
      recordCollateral(filePath, 'Cross-domain mix: apps/web/** combined with libs/**.');
    }
  }

  // 3. Cross-domain: web mixed with shared root config
  if (webFiles.length > 0 && rootConfigFiles.length > 0) {
    const minorityFiles = primaryDomain === 'root-config' ? webFiles : rootConfigFiles;
    findings.push({
      code: 'cross-domain-web-root-config',
      severity: 'warning',
      title: 'Cross-domain scope drift (apps/web + root config)',
      message: `Mixes apps/web/** files (${webFiles.length}) with shared root configuration (${rootConfigFiles.join(', ')}). Isolate shared root config changes into a dedicated PR.`,
      files: minorityFiles,
    });
    for (const filePath of minorityFiles) {
      recordCollateral(
        filePath,
        'Cross-domain mix: apps/web/** combined with shared root configuration.',
      );
    }
  }

  // 4. Cross-domain: libs mixed with scripts
  if (libFiles.length > 0 && scriptFiles.length > 0) {
    const minorityFiles = primaryDomain === 'scripts' ? libFiles : scriptFiles;
    findings.push({
      code: 'cross-domain-lib-scripts',
      severity: 'warning',
      title: 'Cross-domain scope drift (libs + scripts)',
      message: `Mixes publishable library paths (${libFiles.length}) with workspace scripts (${scriptFiles.join(', ')}). Revert collateral script diffs or move them to a dedicated PR.`,
      files: minorityFiles,
    });
    for (const filePath of minorityFiles) {
      recordCollateral(filePath, 'Cross-domain mix: libs/** combined with scripts/**.');
    }
  }

  // 5. Cross-library drift: multiple distinct libs/<pkg> packages in one PR
  if (libPackageBuckets.size > 1) {
    const sortedPkgs = [...libPackageBuckets.entries()].toSorted(
      ([pkgA, filesA], [pkgB, filesB]) => filesB.length - filesA.length || pkgA.localeCompare(pkgB),
    );
    const [dominantPkg] = sortedPkgs[0];
    const secondaryPkgs = sortedPkgs.slice(1);
    const secondaryFiles = secondaryPkgs.flatMap(([, files]) => files);

    findings.push({
      code: 'cross-library-scope-drift',
      severity: 'warning',
      title: 'Cross-library scope drift',
      message: `Touches multiple library packages (${sortedPkgs.map(([pkg]) => pkg).join(', ')}). Verify edits outside ${dominantPkg} are intentional and not piggybacked main fixes.`,
      files: secondaryFiles,
    });
    for (const filePath of secondaryFiles) {
      recordCollateral(
        filePath,
        `Outside primary library package ${dominantPkg} (possible piggybacked fix).`,
      );
    }
  }

  // 6. Multiple primary UI surfaces in a single web PR
  if (evaluation.primarySurfaces.length > 1) {
    findings.push({
      code: 'cross-surface-web',
      severity: 'warning',
      title: 'Cross-surface web PR',
      message: `Spans multiple primary UI surfaces (${evaluation.primarySurfaces.join(', ')}). Keep each UI PR aligned to a single surface when possible.`,
      files: webFiles,
    });
  }

  // 7. Known high-churn collateral paths outside primary scope
  for (const filePath of currentPr.paths) {
    const rule = KNOWN_COLLATERAL_BY_PATH.get(filePath);
    if (!rule) {
      continue;
    }
    if (!rule.isExpectedInPr(currentPr.paths)) {
      findings.push({
        code: 'known-collateral-path',
        severity: 'warning',
        title: 'Known high-churn collateral file detected',
        message: `${filePath}: ${rule.reason}`,
        files: [filePath],
      });
      recordCollateral(filePath, rule.reason);
    }
  }

  return {
    primaryDomain,
    evaluation,
    domainSummary: Object.fromEntries(
      [...domainBuckets.entries()].map(([domain, files]) => [domain, files.length]),
    ),
    findings,
    collateralFiles: [...collateralFiles.entries()]
      .map(([filePath, reasons]) => ({ path: filePath, reasons }))
      .toSorted((a, b) => a.path.localeCompare(b.path)),
  };
}

/**
 * Analyze a pull request for scope drift, cross-PR file overlaps, lockfile-freeze conflicts,
 * and unbatched small `apps/web` micro-PR waves using `scripts/group-pr-blocks.mjs`.
 *
 * @param {{
 *   currentPr: Parameters<typeof normalizePrInput>[0],
 *   openPrs?: Array<Parameters<typeof normalizePrInput>[0]>,
 *   microPrLocThreshold?: number,
 *   softCap?: number,
 *   hardCap?: number,
 * }} input
 */
export function analyzePrHygiene({
  currentPr: rawCurrentPr,
  openPrs: rawOpenPrs = [],
  microPrLocThreshold = DEFAULT_MICRO_PR_LOC_THRESHOLD,
  softCap,
  hardCap,
}) {
  const currentPr = normalizePrInput(rawCurrentPr);
  const seenIds = new Set([currentPr.taskId]);
  const otherOpenPrs = [];

  for (const rawPr of rawOpenPrs) {
    const normalized = normalizePrInput(rawPr);
    if (seenIds.has(normalized.taskId)) {
      continue;
    }
    if (normalized.paths.length === 0) {
      continue;
    }
    seenIds.add(normalized.taskId);
    otherOpenPrs.push(normalized);
  }

  const scopeDrift = detectScopeDrift(currentPr);

  const manifestTasks = [currentPr, ...otherOpenPrs]
    .filter((pr) => pr.paths.length > 0)
    .map((pr) => ({
      id: pr.taskId,
      title: pr.title,
      paths: pr.paths,
      estimatedLoc: pr.estimatedLoc,
    }));

  const plan = manifestTasks.length > 0 ? groupPrBlocks(manifestTasks, { softCap, hardCap }) : null;

  const directOverlaps = plan
    ? plan.fileOverlaps
        .filter((overlap) => overlap.taskIds.includes(currentPr.taskId))
        .map((overlap) => ({
          ...overlap,
          otherPrIds: overlap.taskIds.filter((id) => id !== currentPr.taskId),
        }))
    : [];

  const allUnits = plan ? [...plan.blocks, ...plan.isolated] : [];
  const currentUnit = allUnits.find((unit) => unit.taskIds.includes(currentPr.taskId)) ?? null;

  // Lockfile-freeze conflict involving current PR
  const currentTouchesLockfile = currentPr.paths.some(isLockfileFreezePath);
  const lockfileConflict =
    Boolean(plan) &&
    currentTouchesLockfile &&
    plan.lockfileWriters.length > 1 &&
    Boolean(currentUnit && plan.lockfileWriters.includes(currentUnit.blockId));

  // Unbatched small apps/web micro-PR wave (< 200 LOC sharing a UI surface with another open PR)
  let microPrWave = null;
  const currentSurface = scopeDrift.evaluation.surface;
  if (
    currentSurface &&
    currentPr.estimatedLoc < microPrLocThreshold &&
    currentUnit &&
    currentUnit.type === 'batch'
  ) {
    const peerPrs = otherOpenPrs.filter((pr) => {
      if (pr.estimatedLoc >= microPrLocThreshold) {
        return false;
      }
      const peerEval = evaluateTask({
        id: pr.taskId,
        paths: pr.paths,
        estimatedLoc: pr.estimatedLoc,
      });
      return peerEval.surface === currentSurface;
    });

    if (peerPrs.length > 0) {
      const wavePrs = [currentPr, ...peerPrs].toSorted((a, b) => a.taskId.localeCompare(b.taskId));
      microPrWave = {
        surface: currentSurface,
        surfaceLabel: SURFACE_LABELS[currentSurface] ?? currentSurface,
        thresholdLoc: microPrLocThreshold,
        recommendedBlockId: currentUnit.blockId,
        combinedLoc: wavePrs.reduce((sum, pr) => sum + pr.estimatedLoc, 0),
        prIds: wavePrs.map((pr) => pr.taskId),
        peerPrIds: peerPrs.map((pr) => pr.taskId).toSorted(),
      };
    }
  }

  const hasDrift =
    scopeDrift.findings.length > 0 ||
    directOverlaps.length > 0 ||
    lockfileConflict ||
    microPrWave !== null;

  const hasBlockingDrift =
    scopeDrift.findings.length > 0 || directOverlaps.length > 0 || lockfileConflict;

  return {
    currentPr,
    comparedOpenPrCount: otherOpenPrs.length,
    scopeDrift,
    directOverlaps,
    lockfileConflict,
    microPrWave,
    currentUnit,
    plan,
    hasDrift,
    hasBlockingDrift,
  };
}

/**
 * Escape a GitHub Actions workflow command property value or message.
 * @param {string} value
 * @param {boolean} [isProperty]
 */
function escapeAnnotationValue(value, isProperty = false) {
  let escaped = String(value)
    .replaceAll('%', '%25')
    .replaceAll('\r', '%0D')
    .replaceAll('\n', '%0A');
  if (isProperty) {
    escaped = escaped.replaceAll(':', '%3A').replaceAll(',', '%2C');
  }
  return escaped;
}

/**
 * Format a single GitHub Actions workflow annotation line.
 * @param {{ level: 'warning' | 'error', title: string, message: string, file?: string }} entry
 * @returns {string}
 */
export function formatAnnotation({ level, title, message, file }) {
  const props = [];
  if (file) {
    props.push(`file=${escapeAnnotationValue(file, true)}`);
  }
  if (title) {
    props.push(`title=${escapeAnnotationValue(title, true)}`);
  }
  const propPrefix = props.length > 0 ? ` ${props.join(',')}` : '';
  return `::${level}${propPrefix}::${escapeAnnotationValue(message)}`;
}

/**
 * Build GitHub Actions annotations (`::warning::` in advisory mode, `::error::` in strict mode).
 * @param {ReturnType<typeof analyzePrHygiene>} analysis
 * @param {{ strict?: boolean }} [options]
 * @returns {string[]}
 */
export function formatHygieneAnnotations(analysis, { strict = false } = {}) {
  const level = strict ? 'error' : 'warning';
  const annotations = [];

  for (const finding of analysis.scopeDrift.findings) {
    if (finding.code === 'known-collateral-path' && finding.files.length === 1) {
      annotations.push(
        formatAnnotation({
          level,
          file: finding.files[0],
          title: finding.title,
          message: finding.message,
        }),
      );
    } else if (finding.files.length > 0 && finding.files.length <= 5) {
      for (const filePath of finding.files) {
        annotations.push(
          formatAnnotation({
            level,
            file: filePath,
            title: finding.title,
            message: finding.message,
          }),
        );
      }
    } else {
      annotations.push(
        formatAnnotation({
          level,
          title: finding.title,
          message: finding.message,
        }),
      );
    }
  }

  for (const overlap of analysis.directOverlaps) {
    annotations.push(
      formatAnnotation({
        level,
        file: overlap.path,
        title: 'Cross-PR file overlap',
        message: `Also modified by open PR(s) ${overlap.otherPrIds.join(', ')} (resolution: ${overlap.resolution}; blocks: ${overlap.blockIds.join(', ')}).`,
      }),
    );
  }

  if (analysis.lockfileConflict && analysis.plan) {
    annotations.push(
      formatAnnotation({
        level,
        title: 'Lockfile-freeze sequencing conflict',
        message: `Multiple open PRs edit pnpm-lock.yaml or pnpm-workspace.yaml. Required merge sequence: ${analysis.plan.lockfileWriters.join(' -> ')}.`,
      }),
    );
  }

  if (analysis.microPrWave) {
    const wave = analysis.microPrWave;
    annotations.push(
      formatAnnotation({
        level: 'warning',
        title: 'Unbatched apps/web micro-PR wave',
        message: `${analysis.currentPr.taskId} (${analysis.currentPr.estimatedLoc} LOC) shares the ${wave.surfaceLabel} (${wave.surface}) surface with open micro-PR(s) ${wave.peerPrIds.join(', ')} (${wave.combinedLoc} combined LOC). Consider batching into block ${wave.recommendedBlockId} via scripts/group-pr-blocks.mjs.`,
      }),
    );
  }

  return annotations;
}

/**
 * Render the GitHub Step Summary Markdown report for a PR hygiene analysis.
 * @param {ReturnType<typeof analyzePrHygiene>} analysis
 * @param {{ strict?: boolean, fetchWarning?: string | null }} [options]
 * @returns {string}
 */
export function formatHygieneSummaryMarkdown(
  analysis,
  { strict = false, fetchWarning = null } = {},
) {
  const modeLabel = strict ? 'Strict (blocking on drift)' : 'Advisory (non-blocking)';
  const statusBadge = !analysis.hasDrift
    ? '✅ Clean — no scope drift or cross-PR overlaps detected'
    : strict && analysis.hasBlockingDrift
      ? '❌ Hygiene findings detected (strict mode failed)'
      : '⚠️ Advisory findings detected (review before merge)';

  const lines = [
    '## PR Hygiene & Overlap Check',
    '',
    `- **Pull Request**: \`${analysis.currentPr.taskId}\` — ${analysis.currentPr.title}`,
    `- **Mode**: ${modeLabel}`,
    `- **Status**: ${statusBadge}`,
    `- **Changed Files / Est. LOC**: ${analysis.currentPr.paths.length} file(s), ${analysis.currentPr.estimatedLoc} LOC`,
    `- **Primary Domain**: \`${analysis.scopeDrift.primaryDomain}\`${analysis.scopeDrift.evaluation.surface ? ` (UI surface: \`${analysis.scopeDrift.evaluation.surface}\`)` : ''}`,
    `- **Compared Open PRs**: ${analysis.comparedOpenPrCount}`,
    '',
  ];

  if (fetchWarning) {
    lines.push(`> [!NOTE]`, `> ${fetchWarning}`, '');
  }

  if (analysis.scopeDrift.findings.length > 0) {
    lines.push('### Scope Drift & Collateral Files', '');
    for (const finding of analysis.scopeDrift.findings) {
      lines.push(`- **${finding.title}**: ${finding.message}`);
    }
    lines.push('');

    if (analysis.scopeDrift.collateralFiles.length > 0) {
      lines.push('| Collateral File | Reason(s) | Recommended Action |');
      lines.push('| :-------------- | :-------- | :----------------- |');
      for (const item of analysis.scopeDrift.collateralFiles) {
        lines.push(
          `| \`${item.path}\` | ${item.reasons.join(' ')} | Revert from this branch or move to a dedicated PR |`,
        );
      }
      lines.push('');
    }
  }

  if (analysis.directOverlaps.length > 0) {
    lines.push('### Direct Cross-PR File Overlaps', '');
    lines.push('| File | Other Open PR(s) | Block(s) | Resolution |');
    lines.push('| :--- | :--------------- | :------- | :--------- |');
    for (const overlap of analysis.directOverlaps) {
      lines.push(
        `| \`${overlap.path}\` | ${overlap.otherPrIds.join(', ')} | ${overlap.blockIds.join(', ')} | \`${overlap.resolution}\` |`,
      );
    }
    lines.push('');
  }

  if (analysis.lockfileConflict && analysis.plan) {
    lines.push('### Lockfile-Freeze Sequencing Warning', '');
    lines.push(
      `Only one active PR may edit \`pnpm-workspace.yaml\` or \`pnpm-lock.yaml\` per merge wave. Sequence: ${analysis.plan.lockfileWriters.map((id) => `\`${id}\``).join(' -> ')}.`,
    );
    lines.push('');
  }

  if (analysis.microPrWave) {
    const wave = analysis.microPrWave;
    lines.push('### Unbatched `apps/web` Micro-PR Wave', '');
    lines.push(
      `This PR (${analysis.currentPr.estimatedLoc} LOC) is under the ${wave.thresholdLoc} LOC threshold and shares the **${wave.surfaceLabel}** (\`${wave.surface}\`) surface with ${wave.peerPrIds.length} other open micro-PR(s): ${wave.peerPrIds.join(', ')} (**${wave.combinedLoc} combined LOC**).`,
    );
    lines.push('');
    lines.push(
      `Recommended consolidation block: \`${wave.recommendedBlockId}\` (${wave.prIds.join(', ')}).`,
    );
    lines.push('');
  }

  if (analysis.currentUnit && analysis.currentUnit.mergeAfter.length > 0) {
    lines.push(
      `> [!WARNING]`,
      `> **Merge Ordering**: \`${analysis.currentUnit.blockId}\` is assigned to **Wave ${analysis.currentUnit.mergeOrder}** and should merge after: ${analysis.currentUnit.mergeAfter.map((id) => `\`${id}\``).join(', ')}.`,
      '',
    );
  }

  if (
    analysis.plan &&
    (analysis.directOverlaps.length > 0 ||
      analysis.lockfileConflict ||
      analysis.microPrWave !== null)
  ) {
    lines.push('<details>');
    lines.push(
      '<summary><strong>Recommended PR Block Grouping Plan (scripts/group-pr-blocks.mjs)</strong></summary>',
    );
    lines.push('');
    lines.push(formatPlanAsMarkdown(analysis.plan));
    lines.push('</details>');
    lines.push('');
  }

  if (analysis.hasDrift) {
    lines.push('### How to Resolve', '');
    lines.push(
      '1. **Strip collateral `main` fixes**: Do not piggyback unrelated flaky test edits, lint/import fixes, generated metadata (`packages.generated.ts`), or release script changes onto feature PRs. Revert collateral files (`git checkout origin/main -- <path>`) and rebase onto `main`, or open a single dedicated fix PR.',
    );
    lines.push(
      '2. **Coordinate overlapping PRs**: Batch small concurrent `apps/web` PRs (< 200 LOC) on the same UI surface using `node scripts/group-pr-blocks.mjs`, or merge sequentially following the `mergeAfter` order above.',
    );
    lines.push(
      '3. **Policy reference**: See [`docs/pr-batching-protocol.md`](docs/pr-batching-protocol.md) and [`AGENTS.md`](AGENTS.md#pr-block-batching-protocol).',
    );
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Parse a truthy boolean flag from environment variables.
 * @param {string | undefined} value
 * @returns {boolean}
 */
export function parseBooleanFlag(value) {
  if (!value) {
    return false;
  }
  const normalized = String(value).trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

/**
 * Parse CLI arguments for `scripts/check-pr-hygiene.mjs`.
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} [env]
 */
export function parseCliArgs(argv, env = process.env) {
  let fixturePath = null;
  let strict =
    parseBooleanFlag(env.PR_HYGIENE_STRICT) ||
    String(env.PR_HYGIENE_MODE ?? '')
      .trim()
      .toLowerCase() === 'strict';
  let microPrLocThreshold = DEFAULT_MICRO_PR_LOC_THRESHOLD;
  let maxOpenPrs = DEFAULT_MAX_OPEN_PRS;
  let showHelp = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      showHelp = true;
    } else if (arg === '--fail-on-drift' || arg === '--strict') {
      strict = true;
    } else if (arg === '--advisory') {
      strict = false;
    } else if (arg === '--fixture' || arg === '--input' || arg === '-i') {
      fixturePath = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === '--micro-pr-loc') {
      microPrLocThreshold = Number(argv[i + 1]);
      i += 1;
    } else if (arg === '--max-open-prs') {
      maxOpenPrs = Number(argv[i + 1]);
      i += 1;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (!Number.isFinite(microPrLocThreshold) || microPrLocThreshold <= 0) {
    throw new Error(`--micro-pr-loc must be a positive number (received ${microPrLocThreshold}).`);
  }

  if (!Number.isFinite(maxOpenPrs) || maxOpenPrs < 0) {
    throw new Error(`--max-open-prs must be a non-negative number (received ${maxOpenPrs}).`);
  }

  return { fixturePath, strict, microPrLocThreshold, maxOpenPrs, showHelp };
}

/**
 * Fetch JSON from the GitHub REST API.
 * @param {string} url
 * @param {string} token
 * @param {typeof fetch} fetchImpl
 */
async function githubGetJson(url, token, fetchImpl = fetch) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'angular-helpers-pr-hygiene',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetchImpl(url, { headers });
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status} ${response.statusText} for ${url}`);
  }
  return response.json();
}

/**
 * Fetch all changed files and total LOC (additions + deletions) for a PR via GitHub REST API.
 * @param {{ repo: string, prNumber: number, token: string, fetchImpl?: typeof fetch, apiBaseUrl?: string }} params
 */
export async function fetchPullRequestFiles({
  repo,
  prNumber,
  token,
  fetchImpl = fetch,
  apiBaseUrl = 'https://api.github.com',
}) {
  const paths = [];
  let estimatedLoc = 0;

  for (let page = 1; page <= 5; page += 1) {
    const url = `${apiBaseUrl}/repos/${repo}/pulls/${prNumber}/files?per_page=100&page=${page}`;
    const files = await githubGetJson(url, token, fetchImpl);
    if (!Array.isArray(files) || files.length === 0) {
      break;
    }
    for (const file of files) {
      if (file?.filename) {
        paths.push(normalizeRepoPath(file.filename));
      }
      const additions = Number(file?.additions ?? 0);
      const deletions = Number(file?.deletions ?? 0);
      if (Number.isFinite(additions) && Number.isFinite(deletions)) {
        estimatedLoc += additions + deletions;
      }
    }
    if (files.length < 100) {
      break;
    }
  }

  return {
    paths: [...new Set(paths)].toSorted(),
    estimatedLoc,
  };
}

/**
 * Read changed files and LOC locally using `git diff --numstat`.
 * @param {string} baseSha
 * @param {string} headSha
 * @param {string} [cwd]
 */
function readLocalGitDiff(baseSha, headSha, cwd = process.cwd()) {
  const output = execFileSync('git', ['diff', '--numstat', `${baseSha}...${headSha}`], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const paths = [];
  let estimatedLoc = 0;

  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const parts = trimmed.split('\t');
    if (parts.length < 3) {
      continue;
    }
    const additions = Number(parts[0]);
    const deletions = Number(parts[1]);
    const filePath = parts.slice(2).join('\t');
    if (Number.isFinite(additions)) {
      estimatedLoc += additions;
    }
    if (Number.isFinite(deletions)) {
      estimatedLoc += deletions;
    }
    if (filePath) {
      paths.push(normalizeRepoPath(filePath));
    }
  }

  return {
    paths: [...new Set(paths)].toSorted(),
    estimatedLoc,
  };
}

/**
 * Fetch open PRs targeting `baseRef` and their changed file lists with bounded concurrency.
 * @param {{ repo: string, baseRef: string, currentPrNumber: number | null, token: string, maxOpenPrs?: number, fetchImpl?: typeof fetch, apiBaseUrl?: string }} params
 */
export async function fetchOpenPullRequests({
  repo,
  baseRef,
  currentPrNumber,
  token,
  maxOpenPrs = DEFAULT_MAX_OPEN_PRS,
  fetchImpl = fetch,
  apiBaseUrl = 'https://api.github.com',
}) {
  if (maxOpenPrs <= 0) {
    return [];
  }

  const perPage = Math.min(100, maxOpenPrs);
  const url = `${apiBaseUrl}/repos/${repo}/pulls?state=open&base=${encodeURIComponent(baseRef)}&per_page=${perPage}`;
  const rawPrs = await githubGetJson(url, token, fetchImpl);
  if (!Array.isArray(rawPrs)) {
    return [];
  }

  const candidates = rawPrs
    .filter((pr) => typeof pr?.number === 'number' && pr.number !== currentPrNumber)
    .slice(0, maxOpenPrs);

  const results = [];
  const concurrency = 6;

  for (let i = 0; i < candidates.length; i += concurrency) {
    const batch = candidates.slice(i, i + concurrency);
    const settled = await Promise.all(
      batch.map(async (pr) => {
        const diff = await fetchPullRequestFiles({
          repo,
          prNumber: pr.number,
          token,
          fetchImpl,
          apiBaseUrl,
        });
        return {
          number: pr.number,
          title: pr.title ?? `#${pr.number}`,
          paths: diff.paths,
          estimatedLoc: diff.estimatedLoc,
          url: pr.html_url ?? null,
        };
      }),
    );
    results.push(...settled);
  }

  return results;
}

/**
 * Execute the full PR hygiene check, emit annotations, write GITHUB_STEP_SUMMARY, and return exit code.
 * @param {{
 *   currentPr?: Parameters<typeof normalizePrInput>[0],
 *   openPrs?: Array<Parameters<typeof normalizePrInput>[0]>,
 *   strict?: boolean,
 *   microPrLocThreshold?: number,
 *   stepSummaryPath?: string | null,
 *   log?: (line: string) => void,
 *   fetchWarning?: string | null,
 * }} options
 */
export function runPrHygieneCheck({
  currentPr,
  openPrs = [],
  strict = false,
  microPrLocThreshold = DEFAULT_MICRO_PR_LOC_THRESHOLD,
  stepSummaryPath = process.env.GITHUB_STEP_SUMMARY ?? null,
  log = console.log,
  fetchWarning = null,
}) {
  const analysis = analyzePrHygiene({
    currentPr,
    openPrs,
    microPrLocThreshold,
  });

  const annotations = formatHygieneAnnotations(analysis, { strict });
  for (const annotation of annotations) {
    log(annotation);
  }

  const markdown = formatHygieneSummaryMarkdown(analysis, { strict, fetchWarning });
  log(markdown);

  if (stepSummaryPath) {
    fs.appendFileSync(stepSummaryPath, `${markdown}\n`, 'utf8');
  }

  const exitCode = strict && analysis.hasBlockingDrift ? 1 : 0;

  return {
    analysis,
    annotations,
    markdown,
    exitCode,
  };
}

function printHelp() {
  console.log(`Usage: node scripts/check-pr-hygiene.mjs [options]

Inspect a pull request for cross-domain scope drift, known collateral files,
cross-PR file overlaps, lockfile-freeze conflicts, and unbatched apps/web micro-PR waves.

Options:
  -i, --fixture <path>    JSON fixture file containing { currentPr, openPrs }
  --fail-on-drift         Exit non-zero when scope drift, overlap, or lockfile conflicts are detected
  --strict                Alias for --fail-on-drift
  --advisory              Force advisory mode (exit 0; default)
  --micro-pr-loc <n>      LOC threshold for apps/web micro-PR wave detection (default: ${DEFAULT_MICRO_PR_LOC_THRESHOLD})
  --max-open-prs <n>      Maximum open PRs to inspect via GitHub API (default: ${DEFAULT_MAX_OPEN_PRS})
  -h, --help              Show this help message

Environment variables:
  PR_HYGIENE_STRICT       Set to "true" to enable blocking enforcement (default: false)
  GITHUB_TOKEN            GitHub token with contents:read and pull-requests:read
  GITHUB_REPOSITORY       Repository in owner/repo format
  PR_NUMBER               Pull request number
  PR_TITLE                Pull request title
  BASE_REF                Target base branch (default: main)
  BASE_SHA / HEAD_SHA     Optional fallback git SHAs for local diff inspection
  GITHUB_STEP_SUMMARY     Path to write Markdown step summary
`);
}

async function runCli() {
  const args = parseCliArgs(process.argv.slice(2), process.env);
  if (args.showHelp) {
    printHelp();
    return;
  }

  let currentPr = null;
  let openPrs = [];
  let fetchWarning = null;

  if (args.fixturePath) {
    const rawText =
      args.fixturePath === '-'
        ? fs.readFileSync(0, 'utf8')
        : fs.readFileSync(path.resolve(args.fixturePath), 'utf8');
    const fixture = JSON.parse(rawText);
    currentPr = fixture.currentPr;
    openPrs = Array.isArray(fixture.openPrs) ? fixture.openPrs : [];
  } else {
    const repo = process.env.GITHUB_REPOSITORY ?? '';
    const token = process.env.GITHUB_TOKEN ?? '';
    const prNumber = Number(process.env.PR_NUMBER ?? '');
    const prTitle =
      process.env.PR_TITLE ??
      (Number.isFinite(prNumber) && prNumber > 0 ? `#${prNumber}` : 'Local diff');
    const baseRef = process.env.BASE_REF || 'main';
    const baseSha = process.env.BASE_SHA || '';
    const headSha = process.env.HEAD_SHA || 'HEAD';

    if (repo && token && Number.isFinite(prNumber) && prNumber > 0) {
      try {
        const currentDiff = await fetchPullRequestFiles({ repo, prNumber, token });
        currentPr = {
          number: prNumber,
          title: prTitle,
          paths: currentDiff.paths,
          estimatedLoc: currentDiff.estimatedLoc,
        };
      } catch (error) {
        fetchWarning = `Failed to fetch PR #${prNumber} files from GitHub API (${error instanceof Error ? error.message : String(error)}); falling back to local git diff.`;
      }

      try {
        openPrs = await fetchOpenPullRequests({
          repo,
          baseRef,
          currentPrNumber: prNumber,
          token,
          maxOpenPrs: args.maxOpenPrs,
        });
      } catch (error) {
        const openErr = `Cross-PR overlap comparison skipped (${error instanceof Error ? error.message : String(error)}).`;
        fetchWarning = fetchWarning ? `${fetchWarning} ${openErr}` : openErr;
      }
    }

    if (!currentPr) {
      if (baseSha) {
        const localDiff = readLocalGitDiff(baseSha, headSha);
        currentPr = {
          number: Number.isFinite(prNumber) && prNumber > 0 ? prNumber : 'local',
          title: prTitle,
          paths: localDiff.paths,
          estimatedLoc: localDiff.estimatedLoc,
        };
      } else {
        fetchWarning =
          fetchWarning ??
          'Missing GITHUB_TOKEN/PR_NUMBER and BASE_SHA; no changed files could be resolved.';
        currentPr = {
          number: Number.isFinite(prNumber) && prNumber > 0 ? prNumber : 'local',
          title: prTitle,
          paths: [],
          estimatedLoc: 0,
        };
      }
    }
  }

  const result = runPrHygieneCheck({
    currentPr,
    openPrs,
    strict: args.strict,
    microPrLocThreshold: args.microPrLocThreshold,
    fetchWarning,
  });

  process.exitCode = result.exitCode;
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(path.resolve(invokedPath)).href) {
  runCli().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}`);
    process.exitCode = 1;
  });
}
