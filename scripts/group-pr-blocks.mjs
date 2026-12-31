#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export const DEFAULT_SOFT_CAP = 500;
export const DEFAULT_HARD_CAP = 600;
export const DEFAULT_ISOLATION_LOC_THRESHOLD = 500;

export const SURFACE_LABELS = {
  demo: 'Demo shell',
  blog: 'Blog surface',
  'docs-landing': 'Docs & landing surface',
  'web-shared': 'Web shared shell',
};

const SURFACE_ORDER = ['demo', 'blog', 'docs-landing', 'web-shared'];

export const LOCKFILE_FREEZE_FILES = new Set(['pnpm-workspace.yaml', 'pnpm-lock.yaml']);

const SHARED_ROOT_CONFIG_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.github/dependabot.yml',
  'nx.json',
  'eslint.config.js',
  'knip.json',
  'tsconfig.json',
  'tsconfig.base.json',
  'tsconfig.build.json',
  'tsconfig.schematics.base.json',
  'vite.config.ts',
  'vitest.config.ts',
  '.oxlintrc.json',
  '.oxfmtrc.json',
  '.nvmrc',
]);

/**
 * Normalize a repo-relative file path to POSIX separators without a leading `./`.
 * @param {string} filePath
 * @returns {string}
 */
export function normalizeRepoPath(filePath) {
  return String(filePath).trim().replaceAll('\\', '/').replace(/^\.\//, '');
}

/**
 * Check whether a normalized path is governed by the lockfile-freeze sequencing policy.
 * @param {string} normalizedPath
 * @returns {boolean}
 */
export function isLockfileFreezePath(normalizedPath) {
  return LOCKFILE_FREEZE_FILES.has(normalizeRepoPath(normalizedPath));
}

/**
 * Check whether a normalized path targets shared root configuration.
 * @param {string} normalizedPath
 * @returns {boolean}
 */
export function isSharedRootConfigPath(normalizedPath) {
  return (
    SHARED_ROOT_CONFIG_FILES.has(normalizedPath) || normalizedPath.startsWith('.github/workflows/')
  );
}

/**
 * Classify a single repo-relative path into an apps/web surface or workspace category.
 * @param {string} filePath
 * @returns {{ kind: 'primary-surface' | 'web-shared' | 'lib' | 'root-config' | 'non-web', surface: string | null }}
 */
export function classifyPath(filePath) {
  const normalized = normalizeRepoPath(filePath);

  if (normalized.startsWith('libs/')) {
    return { kind: 'lib', surface: null };
  }

  if (isSharedRootConfigPath(normalized)) {
    return { kind: 'root-config', surface: null };
  }

  // Primary surface 1: Demo shell
  if (
    normalized.startsWith('apps/web/src/app/demo/') ||
    normalized.startsWith('apps/web-e2e/src/specs/demo/') ||
    /^apps\/web-e2e\/src\/specs\/.*demo[^/]*\.spec\.ts$/.test(normalized)
  ) {
    return { kind: 'primary-surface', surface: 'demo' };
  }

  // Primary surface 2: Blog surface
  if (
    normalized.startsWith('apps/web/src/app/blog/') ||
    normalized.startsWith('apps/web/public/content/blog/') ||
    normalized.startsWith('apps/web-e2e/src/specs/blog/') ||
    /^apps\/web-e2e\/src\/specs\/.*blog[^/]*\.spec\.ts$/.test(normalized)
  ) {
    return { kind: 'primary-surface', surface: 'blog' };
  }

  // Primary surface 3: Docs and landing surface
  if (
    normalized.startsWith('apps/web/src/app/docs/') ||
    normalized.startsWith('apps/web/src/app/home/') ||
    normalized.startsWith('apps/web/src/app/es/') ||
    normalized.startsWith('apps/web-e2e/src/specs/docs/') ||
    normalized.startsWith('apps/web-e2e/src/specs/home/')
  ) {
    return { kind: 'primary-surface', surface: 'docs-landing' };
  }

  // Supporting web / web-e2e paths (shared components, core services, styles, a11y/ui specs)
  if (normalized.startsWith('apps/web/') || normalized.startsWith('apps/web-e2e/')) {
    return { kind: 'web-shared', surface: 'web-shared' };
  }

  return { kind: 'non-web', surface: null };
}

/**
 * Normalize and validate a candidate task manifest (either an array or `{ tasks: [...] }`).
 * @param {unknown} rawManifest
 * @returns {Array<{ id: string, title?: string, paths: string[], estimatedLoc: number }>}
 */
export function parseManifest(rawManifest) {
  const rawTasks = Array.isArray(rawManifest)
    ? rawManifest
    : rawManifest && typeof rawManifest === 'object' && Array.isArray(rawManifest.tasks)
      ? rawManifest.tasks
      : null;

  if (!rawTasks) {
    throw new Error('Manifest must be a JSON array of tasks or an object with a "tasks" array.');
  }

  const seenIds = new Set();

  return rawTasks.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Task at index ${index} must be an object.`);
    }

    const rawId = entry.id;
    if (rawId === undefined || rawId === null || String(rawId).trim() === '') {
      throw new Error(`Task at index ${index} is missing a non-empty "id".`);
    }
    const id = String(rawId).trim();
    if (seenIds.has(id)) {
      throw new Error(`Duplicate task id "${id}" in manifest.`);
    }
    seenIds.add(id);

    const rawPaths = entry.paths ?? entry.targetPaths ?? entry.files;
    if (!Array.isArray(rawPaths) || rawPaths.length === 0) {
      throw new Error(`Task "${id}" must specify a non-empty "paths" array.`);
    }

    const normalizedPaths = [
      ...new Set(rawPaths.map(normalizeRepoPath).filter(Boolean)),
    ].toSorted();
    if (normalizedPaths.length === 0) {
      throw new Error(`Task "${id}" has no valid non-empty file paths.`);
    }

    const rawLoc = entry.estimatedLoc ?? entry.loc;
    if (typeof rawLoc !== 'number' || !Number.isFinite(rawLoc) || rawLoc < 0) {
      throw new Error(`Task "${id}" must specify a finite non-negative "estimatedLoc" number.`);
    }

    const normalizedTask = {
      id,
      paths: normalizedPaths,
      estimatedLoc: rawLoc,
    };

    if (typeof entry.title === 'string' && entry.title.trim() !== '') {
      normalizedTask.title = entry.title.trim();
    }

    return normalizedTask;
  });
}

/**
 * Determine the surface classification and any isolation reasons for a normalized task.
 * @param {{ id: string, paths: string[], estimatedLoc: number }} task
 * @param {{ isolationThreshold?: number }} [options]
 * @returns {{ surface: string | null, primarySurfaces: string[], isolationReasons: string[] }}
 */
export function evaluateTask(task, options = {}) {
  const isolationThreshold = options.isolationThreshold ?? DEFAULT_ISOLATION_LOC_THRESHOLD;
  const reasons = [];
  const primarySurfaces = new Set();
  const libPaths = [];
  const rootConfigPaths = [];
  const nonWebPaths = [];

  if (task.estimatedLoc > isolationThreshold) {
    reasons.push(
      `Estimated size (${task.estimatedLoc} LOC) exceeds single-task isolation threshold (${isolationThreshold} LOC).`,
    );
  }

  for (const filePath of task.paths) {
    const classification = classifyPath(filePath);
    if (classification.kind === 'lib') {
      libPaths.push(filePath);
    } else if (classification.kind === 'root-config') {
      rootConfigPaths.push(filePath);
    } else if (classification.kind === 'non-web') {
      nonWebPaths.push(filePath);
    } else if (classification.kind === 'primary-surface' && classification.surface) {
      primarySurfaces.add(classification.surface);
    }
  }

  if (libPaths.length > 0) {
    reasons.push(`Touches publishable library path(s) under libs/** (${libPaths.join(', ')}).`);
  }

  if (rootConfigPaths.length > 0) {
    reasons.push(`Touches shared root configuration (${rootConfigPaths.join(', ')}).`);
  }

  if (nonWebPaths.length > 0) {
    reasons.push(`Touches non-web workspace path(s) (${nonWebPaths.join(', ')}).`);
  }

  const orderedPrimarySurfaces = SURFACE_ORDER.filter((surface) => primarySurfaces.has(surface));
  if (orderedPrimarySurfaces.length > 1) {
    reasons.push(`Spans multiple primary UI surfaces (${orderedPrimarySurfaces.join(', ')}).`);
  }

  const surface =
    reasons.length > 0
      ? null
      : orderedPrimarySurfaces.length === 1
        ? orderedPrimarySurfaces[0]
        : 'web-shared';

  return {
    surface,
    primarySurfaces: orderedPrimarySurfaces,
    isolationReasons: reasons,
  };
}

/**
 * Count how many file paths two task sets share directly.
 * @param {Set<string>} pathSetA
 * @param {string[]} pathsB
 * @returns {number}
 */
function countSharedPaths(pathSetA, pathsB) {
  let shared = 0;
  for (const filePath of pathsB) {
    if (pathSetA.has(filePath)) {
      shared += 1;
    }
  }
  return shared;
}

/**
 * Count how many parent directories two path sets share (secondary affinity signal).
 * @param {Set<string>} dirSetA
 * @param {string[]} pathsB
 * @returns {number}
 */
function countSharedDirectories(dirSetA, pathsB) {
  let shared = 0;
  const seen = new Set();
  for (const filePath of pathsB) {
    const dir = path.posix.dirname(filePath);
    if (!seen.has(dir) && dirSetA.has(dir)) {
      seen.add(dir);
      shared += 1;
    }
  }
  return shared;
}

/**
 * Group tasks within a single surface into connected components by direct file overlap.
 * @param {Array<{ id: string, paths: string[], estimatedLoc: number }>} surfaceTasks
 * @returns {Array<Array<{ id: string, paths: string[], estimatedLoc: number }>>}
 */
function buildOverlapComponents(surfaceTasks) {
  const fileToIndices = new Map();
  for (let i = 0; i < surfaceTasks.length; i += 1) {
    for (const filePath of surfaceTasks[i].paths) {
      const list = fileToIndices.get(filePath);
      if (list) {
        list.push(i);
      } else {
        fileToIndices.set(filePath, [i]);
      }
    }
  }

  const visited = Array.from({ length: surfaceTasks.length }, () => false);
  const components = [];

  for (let start = 0; start < surfaceTasks.length; start += 1) {
    if (visited[start]) {
      continue;
    }

    const queue = [start];
    visited[start] = true;
    const indices = [];

    while (queue.length > 0) {
      const current = queue.shift();
      indices.push(current);

      for (const filePath of surfaceTasks[current].paths) {
        const neighbors = fileToIndices.get(filePath) ?? [];
        for (const neighbor of neighbors) {
          if (!visited[neighbor]) {
            visited[neighbor] = true;
            queue.push(neighbor);
          }
        }
      }
    }

    components.push(indices.toSorted((a, b) => a - b).map((idx) => surfaceTasks[idx]));
  }

  return components;
}

/**
 * Split an overlapping component that exceeds `hardCap` into ordered blocks by shared file affinity.
 * @param {Array<{ id: string, paths: string[], estimatedLoc: number }>} component
 * @param {number} hardCap
 * @returns {Array<Array<{ id: string, paths: string[], estimatedLoc: number }>>}
 */
function splitOversizedOverlapComponent(component, hardCap) {
  const remaining = [...component];
  const fileFrequency = new Map();
  for (const task of remaining) {
    for (const filePath of task.paths) {
      fileFrequency.set(filePath, (fileFrequency.get(filePath) ?? 0) + 1);
    }
  }

  const scoreOverlapWeight = (task) => {
    let weight = 0;
    for (const filePath of task.paths) {
      if ((fileFrequency.get(filePath) ?? 0) > 1) {
        weight += fileFrequency.get(filePath) - 1;
      }
    }
    return weight;
  };

  remaining.sort(
    (a, b) =>
      scoreOverlapWeight(b) - scoreOverlapWeight(a) ||
      b.estimatedLoc - a.estimatedLoc ||
      a.id.localeCompare(b.id),
  );

  const chunks = [];

  while (remaining.length > 0) {
    const seed = remaining.shift();
    const currentChunk = [seed];
    let currentLoc = seed.estimatedLoc;
    const chunkPaths = new Set(seed.paths);

    while (true) {
      let bestIndex = -1;
      let bestShared = -1;
      let bestLoc = -1;

      for (let i = 0; i < remaining.length; i += 1) {
        const candidate = remaining[i];
        if (currentLoc + candidate.estimatedLoc > hardCap) {
          continue;
        }
        const shared = countSharedPaths(chunkPaths, candidate.paths);
        if (shared > bestShared || (shared === bestShared && candidate.estimatedLoc > bestLoc)) {
          bestIndex = i;
          bestShared = shared;
          bestLoc = candidate.estimatedLoc;
        }
      }

      if (bestIndex === -1) {
        break;
      }

      const [picked] = remaining.splice(bestIndex, 1);
      currentChunk.push(picked);
      currentLoc += picked.estimatedLoc;
      for (const filePath of picked.paths) {
        chunkPaths.add(filePath);
      }
    }

    chunks.push(currentChunk);
  }

  return chunks;
}

/**
 * Pack tasks belonging to a single UI surface into PR blocks respecting soft and hard LOC caps.
 * @param {string} surface
 * @param {Array<{ id: string, paths: string[], estimatedLoc: number }>} surfaceTasks
 * @param {{ softCap: number, hardCap: number }} caps
 * @returns {Array<{ tasks: Array<{ id: string, paths: string[], estimatedLoc: number }>, totalEstimatedLoc: number, exceedsSoftCap: boolean, sharedFiles: string[] }>}
 */
function packSurfaceBlocks(surface, surfaceTasks, caps) {
  const { softCap, hardCap } = caps;
  const components = buildOverlapComponents(surfaceTasks);

  /** @type {Array<{ tasks: Array<{ id: string, paths: string[], estimatedLoc: number }>, totalLoc: number, locked: boolean }>} */
  const units = [];

  for (const component of components) {
    const totalLoc = component.reduce((sum, task) => sum + task.estimatedLoc, 0);
    if (component.length > 1 && totalLoc > hardCap) {
      const splitChunks = splitOversizedOverlapComponent(component, hardCap);
      for (const chunk of splitChunks) {
        units.push({
          tasks: chunk,
          totalLoc: chunk.reduce((sum, task) => sum + task.estimatedLoc, 0),
          locked: true,
        });
      }
    } else {
      units.push({
        tasks: component,
        totalLoc,
        locked: totalLoc > softCap,
      });
    }
  }

  // Sort units: larger / multi-task units first for balanced packing, deterministic by first task id.
  units.sort((a, b) => {
    const aHasOverlap = a.tasks.length > 1 ? 1 : 0;
    const bHasOverlap = b.tasks.length > 1 ? 1 : 0;
    if (aHasOverlap !== bHasOverlap) {
      return bHasOverlap - aHasOverlap;
    }
    if (b.totalLoc !== a.totalLoc) {
      return b.totalLoc - a.totalLoc;
    }
    return a.tasks[0].id.localeCompare(b.tasks[0].id);
  });

  /** @type {Array<{ tasks: Array<{ id: string, paths: string[], estimatedLoc: number }>, totalLoc: number, pathSet: Set<string>, dirSet: Set<string>, locked: boolean }>} */
  const bins = [];

  for (const unit of units) {
    if (unit.locked) {
      const pathSet = new Set(unit.tasks.flatMap((t) => t.paths));
      const dirSet = new Set([...pathSet].map((p) => path.posix.dirname(p)));
      bins.push({
        tasks: [...unit.tasks],
        totalLoc: unit.totalLoc,
        pathSet,
        dirSet,
        locked: true,
      });
      continue;
    }

    const unitPaths = unit.tasks.flatMap((t) => t.paths);
    let bestBinIndex = -1;
    let bestDirAffinity = -1;
    let bestRemainingSpace = Number.POSITIVE_INFINITY;

    for (let i = 0; i < bins.length; i += 1) {
      const bin = bins[i];
      if (bin.locked) {
        continue;
      }
      if (bin.totalLoc + unit.totalLoc > softCap) {
        continue;
      }

      const dirAffinity = countSharedDirectories(bin.dirSet, unitPaths);
      const remainingSpace = softCap - (bin.totalLoc + unit.totalLoc);

      if (
        dirAffinity > bestDirAffinity ||
        (dirAffinity === bestDirAffinity && remainingSpace < bestRemainingSpace)
      ) {
        bestBinIndex = i;
        bestDirAffinity = dirAffinity;
        bestRemainingSpace = remainingSpace;
      }
    }

    if (bestBinIndex === -1) {
      const pathSet = new Set(unitPaths);
      const dirSet = new Set([...pathSet].map((p) => path.posix.dirname(p)));
      bins.push({
        tasks: [...unit.tasks],
        totalLoc: unit.totalLoc,
        pathSet,
        dirSet,
        locked: false,
      });
    } else {
      const targetBin = bins[bestBinIndex];
      targetBin.tasks.push(...unit.tasks);
      targetBin.totalLoc += unit.totalLoc;
      for (const filePath of unitPaths) {
        targetBin.pathSet.add(filePath);
        targetBin.dirSet.add(path.posix.dirname(filePath));
      }
    }
  }

  return bins.map((bin) => {
    const sortedTasks = bin.tasks.toSorted((a, b) => a.id.localeCompare(b.id));
    const fileCounts = new Map();
    for (const task of sortedTasks) {
      for (const filePath of task.paths) {
        fileCounts.set(filePath, (fileCounts.get(filePath) ?? 0) + 1);
      }
    }
    const sharedFiles = [...fileCounts.entries()]
      .filter(([, count]) => count > 1)
      .map(([filePath]) => filePath)
      .toSorted();

    return {
      surface,
      tasks: sortedTasks,
      totalEstimatedLoc: bin.totalLoc,
      exceedsSoftCap: bin.totalLoc > softCap,
      sharedFiles,
    };
  });
}

/**
 * Group candidate tasks into consolidated PR blocks and isolated PRs.
 * @param {unknown} rawManifest
 * @param {{ softCap?: number, hardCap?: number, isolationThreshold?: number }} [options]
 */
export function groupPrBlocks(rawManifest, options = {}) {
  const softCap = options.softCap ?? DEFAULT_SOFT_CAP;
  const hardCap = options.hardCap ?? DEFAULT_HARD_CAP;
  const isolationThreshold = options.isolationThreshold ?? softCap;

  if (!Number.isFinite(softCap) || softCap <= 0) {
    throw new Error(`softCap must be a positive finite number (received ${softCap}).`);
  }
  if (!Number.isFinite(hardCap) || hardCap < softCap) {
    throw new Error(
      `hardCap (${hardCap}) must be a finite number greater than or equal to softCap (${softCap}).`,
    );
  }

  const tasks = parseManifest(rawManifest);
  const surfaceBuckets = new Map(SURFACE_ORDER.map((surface) => [surface, []]));
  const isolated = [];

  for (const task of tasks) {
    const evaluation = evaluateTask(task, { isolationThreshold });
    if (evaluation.isolationReasons.length > 0 || !evaluation.surface) {
      isolated.push({
        blockId: `isolated-${task.id}`,
        surface: 'isolated',
        surfaceLabel: 'Isolated PR',
        type: 'isolated',
        tasks: [task],
        taskIds: [task.id],
        totalEstimatedLoc: task.estimatedLoc,
        exceedsSoftCap: task.estimatedLoc > softCap,
        sharedFiles: [],
        reasons: evaluation.isolationReasons,
        mergeOrder: 1,
        mergeAfter: [],
      });
    } else {
      surfaceBuckets.get(evaluation.surface).push(task);
    }
  }

  const blocks = [];

  for (const surface of SURFACE_ORDER) {
    const surfaceTasks = surfaceBuckets.get(surface);
    if (!surfaceTasks || surfaceTasks.length === 0) {
      continue;
    }

    const packed = packSurfaceBlocks(surface, surfaceTasks, { softCap, hardCap });
    packed.forEach((entry, index) => {
      blocks.push({
        blockId: `${surface}-${index + 1}`,
        surface,
        surfaceLabel: SURFACE_LABELS[surface] ?? surface,
        type: 'batch',
        tasks: entry.tasks,
        taskIds: entry.tasks.map((t) => t.id),
        totalEstimatedLoc: entry.totalEstimatedLoc,
        exceedsSoftCap: entry.exceedsSoftCap,
        sharedFiles: entry.sharedFiles,
        mergeOrder: 1,
        mergeAfter: [],
      });
    });
  }

  // Detect all direct file overlaps across all resulting PR units (batch blocks + isolated PRs)
  const allPrUnits = [...blocks, ...isolated];
  const fileToTasks = new Map();
  const fileToBlocks = new Map();

  for (const unit of allPrUnits) {
    for (const task of unit.tasks) {
      for (const filePath of task.paths) {
        const taskList = fileToTasks.get(filePath);
        if (taskList) {
          taskList.push(task.id);
        } else {
          fileToTasks.set(filePath, [task.id]);
        }

        const blockList = fileToBlocks.get(filePath);
        if (blockList) {
          if (!blockList.includes(unit.blockId)) {
            blockList.push(unit.blockId);
          }
        } else {
          fileToBlocks.set(filePath, [unit.blockId]);
        }
      }
    }
  }

  const unitById = new Map(allPrUnits.map((unit) => [unit.blockId, unit]));
  const fileOverlaps = [];

  for (const [filePath, taskIds] of [...fileToTasks.entries()].toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (taskIds.length < 2) {
      continue;
    }
    const blockIds = fileToBlocks.get(filePath) ?? [];
    const resolution = blockIds.length === 1 ? 'same-block' : 'ordered-merge';
    fileOverlaps.push({
      path: filePath,
      taskIds: [...taskIds].toSorted((a, b) => a.localeCompare(b)),
      blockIds,
      resolution,
    });

    if (blockIds.length > 1) {
      for (let i = 1; i < blockIds.length; i += 1) {
        const dependentUnit = unitById.get(blockIds[i]);
        const prerequisiteBlockId = blockIds[i - 1];
        if (dependentUnit && !dependentUnit.mergeAfter.includes(prerequisiteBlockId)) {
          dependentUnit.mergeAfter.push(prerequisiteBlockId);
        }
      }
    }
  }

  // Enforce lockfile-freeze sequencing: at most one active PR may edit
  // pnpm-workspace.yaml and/or pnpm-lock.yaml per merge wave.
  const lockfileWriters = allPrUnits
    .filter((unit) => unit.tasks.some((task) => task.paths.some(isLockfileFreezePath)))
    .map((unit) => unit.blockId);

  if (lockfileWriters.length > 1) {
    for (let i = 1; i < lockfileWriters.length; i += 1) {
      const dependentUnit = unitById.get(lockfileWriters[i]);
      const prerequisiteBlockId = lockfileWriters[i - 1];
      if (dependentUnit && !dependentUnit.mergeAfter.includes(prerequisiteBlockId)) {
        dependentUnit.mergeAfter.push(prerequisiteBlockId);
      }
    }
  }

  // Compute topological mergeOrder wave numbers (1 = can merge immediately, 2 = after wave 1, etc.)
  const computedOrder = new Map();
  const resolveOrder = (blockId) => {
    if (computedOrder.has(blockId)) {
      return computedOrder.get(blockId);
    }
    const unit = unitById.get(blockId);
    if (!unit || unit.mergeAfter.length === 0) {
      computedOrder.set(blockId, 1);
      return 1;
    }
    const order = 1 + Math.max(...unit.mergeAfter.map(resolveOrder));
    computedOrder.set(blockId, order);
    return order;
  };

  for (const unit of allPrUnits) {
    unit.mergeOrder = resolveOrder(unit.blockId);
  }

  const totalEstimatedLoc = tasks.reduce((sum, task) => sum + task.estimatedLoc, 0);

  return {
    config: {
      softCap,
      hardCap,
      isolationThreshold,
    },
    summary: {
      totalTasks: tasks.length,
      totalEstimatedLoc,
      batchBlockCount: blocks.length,
      isolatedPrCount: isolated.length,
      totalPrCount: blocks.length + isolated.length,
      overlappingFileCount: fileOverlaps.length,
      lockfileWriterCount: lockfileWriters.length,
    },
    blocks,
    isolated,
    fileOverlaps,
    lockfileWriters,
  };
}

/**
 * Render a grouping plan as Markdown with tables and a PR block checklist template.
 * @param {ReturnType<typeof groupPrBlocks>} plan
 * @returns {string}
 */
export function formatPlanAsMarkdown(plan) {
  const lines = [
    '# PR Block Grouping Plan',
    '',
    `- **Tasks**: ${plan.summary.totalTasks} (${plan.summary.totalEstimatedLoc} estimated LOC)`,
    `- **Resulting PRs**: ${plan.summary.totalPrCount} (${plan.summary.batchBlockCount} surface block(s), ${plan.summary.isolatedPrCount} isolated PR(s))`,
    `- **Caps**: ${plan.config.softCap} LOC soft cap / ${plan.config.hardCap} LOC hard cap`,
    `- **Overlapping files detected**: ${plan.summary.overlappingFileCount}`,
    '',
  ];

  if (plan.blocks.length > 0) {
    lines.push('## Surface PR Blocks', '');
    lines.push(
      '| Block ID | Surface | Tasks | Est. LOC | Merge Wave | Merge After | Shared Files |',
    );
    lines.push(
      '| :------- | :------ | :---- | -------: | ---------: | :---------- | :----------- |',
    );
    for (const block of plan.blocks) {
      const locLabel = block.exceedsSoftCap
        ? `${block.totalEstimatedLoc} (soft cap exceeded)`
        : `${block.totalEstimatedLoc}`;
      const mergeAfterLabel = block.mergeAfter.length > 0 ? block.mergeAfter.join(', ') : 'None';
      const sharedLabel =
        block.sharedFiles.length > 0
          ? block.sharedFiles.map((filePath) => `\`${filePath}\``).join(', ')
          : 'None';
      lines.push(
        `| \`${block.blockId}\` | ${block.surfaceLabel} | ${block.taskIds.join(', ')} | ${locLabel} | ${block.mergeOrder} | ${mergeAfterLabel} | ${sharedLabel} |`,
      );
    }
    lines.push('');
  }

  if (plan.isolated.length > 0) {
    lines.push('## Isolated Pull Requests', '');
    lines.push('| PR ID | Task | Est. LOC | Merge Wave | Merge After | Isolation Reason(s) |');
    lines.push('| :---- | :--- | -------: | ---------: | :---------- | :------------------ |');
    for (const pr of plan.isolated) {
      const mergeAfterLabel = pr.mergeAfter.length > 0 ? pr.mergeAfter.join(', ') : 'None';
      lines.push(
        `| \`${pr.blockId}\` | ${pr.taskIds.join(', ')} | ${pr.totalEstimatedLoc} | ${pr.mergeOrder} | ${mergeAfterLabel} | ${pr.reasons.join(' ')} |`,
      );
    }
    lines.push('');
  }

  if (plan.fileOverlaps.length > 0) {
    lines.push('## Direct File Overlaps', '');
    lines.push('| File | Tasks | Block(s) | Resolution |');
    lines.push('| :--- | :---- | :------- | :--------- |');
    for (const overlap of plan.fileOverlaps) {
      lines.push(
        `| \`${overlap.path}\` | ${overlap.taskIds.join(', ')} | ${overlap.blockIds.join(', ')} | \`${overlap.resolution}\` |`,
      );
    }
    lines.push('');
  }

  if (plan.lockfileWriters && plan.lockfileWriters.length > 1) {
    lines.push('## Lockfile-Freeze Sequencing', '');
    lines.push(
      `Only one active PR may edit \`pnpm-workspace.yaml\` or \`pnpm-lock.yaml\` at a time. Ordered sequence: ${plan.lockfileWriters.map((id) => `\`${id}\``).join(' -> ')}.`,
    );
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Parse CLI arguments for `scripts/group-pr-blocks.mjs`.
 * @param {string[]} argv
 */
export function parseCliArgs(argv) {
  let inputPath = null;
  let format = 'json';
  let softCap = DEFAULT_SOFT_CAP;
  let hardCap = DEFAULT_HARD_CAP;
  let showHelp = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      showHelp = true;
    } else if (arg === '--markdown') {
      format = 'markdown';
    } else if (arg === '--format') {
      format = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--input' || arg === '-i') {
      inputPath = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === '--soft-cap') {
      softCap = Number(argv[i + 1]);
      i += 1;
    } else if (arg === '--hard-cap') {
      hardCap = Number(argv[i + 1]);
      i += 1;
    } else if (!arg.startsWith('-') && !inputPath) {
      inputPath = arg;
    } else if (arg === '-') {
      inputPath = '-';
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (format !== 'json' && format !== 'markdown') {
    throw new Error(`Unsupported --format "${format}". Expected "json" or "markdown".`);
  }

  return { inputPath, format, softCap, hardCap, showHelp };
}

function printHelp() {
  console.log(`Usage: node scripts/group-pr-blocks.mjs [manifest.json] [options]

Group candidate apps/web tasks into surface-aligned PR blocks under a 500-600 LOC cap.

Options:
  -i, --input <path>    Path to JSON task manifest (or "-" to read from stdin)
  --format <type>       Output format: "json" (default) or "markdown"
  --markdown            Shorthand for "--format markdown"
  --soft-cap <number>   Soft LOC cap per block and single-task isolation limit (default: ${DEFAULT_SOFT_CAP})
  --hard-cap <number>   Hard LOC cap per block for overlapping tasks (default: ${DEFAULT_HARD_CAP})
  -h, --help            Show this help message
`);
}

function runCli() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.showHelp) {
    printHelp();
    return;
  }

  const rawText =
    !args.inputPath || args.inputPath === '-'
      ? fs.readFileSync(0, 'utf8')
      : fs.readFileSync(path.resolve(args.inputPath), 'utf8');

  const manifest = JSON.parse(rawText);
  const plan = groupPrBlocks(manifest, {
    softCap: args.softCap,
    hardCap: args.hardCap,
    isolationThreshold: args.softCap,
  });

  if (args.format === 'markdown') {
    console.log(formatPlanAsMarkdown(plan));
  } else {
    console.log(JSON.stringify(plan, null, 2));
  }
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(path.resolve(invokedPath)).href) {
  try {
    runCli();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}`);
    process.exitCode = 1;
  }
}
