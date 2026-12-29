export const REPO_URL = 'https://github.com/Gaspar1992/angular-helpers';

export const COMMIT_SECTIONS = [
  { key: 'breaking', title: '⚠️ Breaking Changes' },
  { key: 'feat', title: '🚀 Features' },
  { key: 'fix', title: '🐛 Bug Fixes' },
  { key: 'perf', title: '⚡ Performance Improvements' },
  { key: 'refactor', title: '♻️ Code Refactoring' },
  { key: 'docs', title: '📚 Documentation' },
  { key: 'test', title: '🧪 Tests' },
  { key: 'chore', title: '🔧 Chores & Maintenance' },
];

const TYPE_TO_SECTION = new Map([
  ['feat', 'feat'],
  ['fix', 'fix'],
  ['perf', 'perf'],
  ['refactor', 'refactor'],
  ['docs', 'docs'],
  ['test', 'test'],
  ['chore', 'chore'],
  ['build', 'chore'],
  ['ci', 'chore'],
  ['style', 'chore'],
  ['revert', 'chore'],
]);

export const PACKAGE_SCOPE_ALIASES = {
  core: ['core', 'state', 'utils'],
  'browser-web-apis': [
    'browser-web-apis',
    'realtime',
    'clipboard',
    'sensors',
    'media',
    'hardware',
    'observers',
    'dom',
    'experimental',
  ],
  storage: ['storage'],
  security: ['security', 'auth', 'session', 'forms', 'signal-forms'],
  'worker-http': ['worker-http', 'serializer', 'transport', 'streams-polyfill'],
  openlayers: ['openlayers', 'layers', 'controls', 'interactions', 'overlays'],
  testing: ['testing', 'router'],
  yjs: ['yjs', 'awareness', 'indexeddb', 'websocket'],
  schematics: ['schematics'],
  ai: ['ai', 'webmcp'],
};

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const CONVENTIONAL_RE = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s+(.+)$/;
const TRAILING_PR_RE = /\s+\(#(\d+)\)$/;
const BULLET_RE = /^\*\s+(.+)$/;

function parseSemverTag(tag, pkgName) {
  const prefix = `${pkgName}@`;
  if (!tag.startsWith(prefix)) {
    return null;
  }
  const match = SEMVER_RE.exec(tag.slice(prefix.length));
  if (!match) {
    return null;
  }
  return {
    tag,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : null,
  };
}

function compareSemverDesc(a, b) {
  if (a.major !== b.major) return b.major - a.major;
  if (a.minor !== b.minor) return b.minor - a.minor;
  if (a.patch !== b.patch) return b.patch - a.patch;

  if (!a.prerelease && !b.prerelease) return 0;
  if (!a.prerelease) return -1;
  if (!b.prerelease) return 1;

  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    const idA = a.prerelease[i];
    const idB = b.prerelease[i];
    if (idA === undefined) return 1;
    if (idB === undefined) return -1;
    if (idA === idB) continue;

    const numA = /^\d+$/.test(idA) ? Number(idA) : null;
    const numB = /^\d+$/.test(idB) ? Number(idB) : null;
    if (numA !== null && numB !== null) return numB - numA;
    if (numA !== null) return 1;
    if (numB !== null) return -1;
    return idB.localeCompare(idA);
  }
  return 0;
}

/**
 * Sorts `<pkgName>@<semver>` git tags newest-first using SemVer precedence
 * (stable releases sort before prereleases of the same major.minor.patch).
 */
export function sortSemverTagsDesc(tags, pkgName) {
  return tags
    .map((t) => parseSemverTag(t.trim(), pkgName))
    .filter(Boolean)
    .sort(compareSemverDesc)
    .map((entry) => entry.tag);
}

/**
 * Parses a single Conventional Commit header line into structured parts.
 */
export function parseConventionalCommit(line) {
  const trimmed = (line ?? '').trim();
  const match = CONVENTIONAL_RE.exec(trimmed);
  if (!match) {
    return null;
  }

  const type = match[1].toLowerCase();
  const scope = match[2] ? match[2].trim() : null;
  const breaking = Boolean(match[3]);
  let description = match[4].trim();
  let prNumber = null;

  const prMatch = TRAILING_PR_RE.exec(description);
  if (prMatch) {
    prNumber = Number(prMatch[1]);
    description = description.slice(0, prMatch.index).trim();
  }

  return { type, scope, breaking, description, prNumber };
}

/**
 * Parses output from:
 * `git log <range> --format="%x1e%H%x1f%h%x1f%s%x1f%b%x1f" --name-only -- libs/<pkg>`
 */
export function parseGitLogOutput(raw) {
  if (!raw || !raw.trim()) {
    return [];
  }

  return raw
    .split('\x1e')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((record) => {
      const parts = record.split('\x1f');
      const hash = (parts[0] ?? '').trim();
      const shortHash = (parts[1] ?? '').trim();
      const subject = (parts[2] ?? '').trim();
      const body = (parts[3] ?? '').trim();
      const files = (parts[4] ?? '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      return { hash, shortHash, subject, body, files };
    })
    .filter((entry) => entry.hash && entry.subject);
}

function matchesPackageScope(scope, pkg) {
  if (!scope) {
    return false;
  }
  const aliases = PACKAGE_SCOPE_ALIASES[pkg] ?? [pkg];
  const scopeParts = scope
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  return scopeParts.some((part) => aliases.includes(part));
}

function isReleaseBumpOnly(commit, pkg) {
  if (/^chore\(release\):/i.test(commit.subject)) {
    return true;
  }
  const pkgPrefix = `libs/${pkg}/`;
  const pkgFiles = commit.files.filter((file) => file.startsWith(pkgPrefix));
  return pkgFiles.length === 1 && pkgFiles[0] === `${pkgPrefix}package.json`;
}

/**
 * Extracts deduplicated, package-scoped changelog entries from parsed commits.
 * For squash-merged multi-package commits whose body contains `* type(scope): ...`
 * bullets, only bullets matching the package's scope aliases are kept.
 */
export function extractPackageEntries(commits, pkg) {
  const entries = [];
  const seen = new Set();

  const pushEntry = (entry) => {
    const key = `${entry.breaking ? '!' : ''}${entry.type}|${entry.scope ?? ''}|${entry.description}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    entries.push(entry);
  };

  for (const commit of commits) {
    if (isReleaseBumpOnly(commit, pkg)) {
      continue;
    }

    const parentParsed = parseConventionalCommit(commit.subject);
    const parentPrNumber = parentParsed?.prNumber ?? null;
    const bodyHasBreaking = /^BREAKING[ -]CHANGE:/m.test(commit.body);

    const matchedBullets = [];
    for (const line of commit.body.split(/\r?\n/)) {
      const bulletMatch = BULLET_RE.exec(line.trim());
      if (!bulletMatch) {
        continue;
      }
      const parsedBullet = parseConventionalCommit(bulletMatch[1]);
      if (!parsedBullet) {
        continue;
      }
      if (parsedBullet.type === 'chore' && parsedBullet.scope === 'release') {
        continue;
      }
      if (!matchesPackageScope(parsedBullet.scope, pkg)) {
        continue;
      }
      matchedBullets.push({
        type: parsedBullet.type,
        scope: parsedBullet.scope,
        breaking: parsedBullet.breaking,
        description: parsedBullet.description,
        hash: commit.hash,
        shortHash: commit.shortHash,
        prNumber: parsedBullet.prNumber ?? parentPrNumber,
      });
    }

    if (matchedBullets.length > 0) {
      for (const bullet of matchedBullets) {
        pushEntry(bullet);
      }
      continue;
    }

    if (parentParsed) {
      if (parentParsed.type === 'chore' && parentParsed.scope === 'release') {
        continue;
      }
      pushEntry({
        type: parentParsed.type,
        scope: parentParsed.scope,
        breaking: parentParsed.breaking || bodyHasBreaking,
        description: parentParsed.description,
        hash: commit.hash,
        shortHash: commit.shortHash,
        prNumber: parentParsed.prNumber,
      });
    } else {
      pushEntry({
        type: 'chore',
        scope: null,
        breaking: bodyHasBreaking,
        description: commit.subject,
        hash: commit.hash,
        shortHash: commit.shortHash,
        prNumber: null,
      });
    }
  }

  return entries;
}

function formatEntryLine(entry, repoUrl) {
  const scopePrefix = entry.scope ? `**${entry.scope}:** ` : '';
  const commitLink = `([${entry.shortHash}](${repoUrl}/commit/${entry.hash}))`;
  const prLink = entry.prNumber ? ` ([#${entry.prNumber}](${repoUrl}/pull/${entry.prNumber}))` : '';
  return `- ${scopePrefix}${entry.description} ${commitLink}${prLink}`;
}

/**
 * Renders Angular-style Markdown release notes grouped under visual category
 * banners with linked commit hashes and PR numbers.
 */
export function formatReleaseNotes({
  name,
  pkg,
  version,
  prevTag,
  isPrerelease,
  distTag,
  entries,
  repoUrl = REPO_URL,
}) {
  const lines = [`## ${name} \`${version}\``, ''];

  if (isPrerelease) {
    lines.push(`> Prerelease published under the \`${distTag}\` npm dist-tag.`, '');
  }

  lines.push(
    '### Install',
    '',
    '```bash',
    `pnpm add ${name}@${version}`,
    '```',
    '',
    `- **Docs**: https://gaspar1992.github.io/angular-helpers/docs/${pkg}`,
    `- **Package README**: ${repoUrl}/blob/main/libs/${pkg}/README.md`,
    '',
  );

  if (!entries || entries.length === 0) {
    lines.push('_Maintenance release with no package-scoped source changes._');
  } else {
    const grouped = new Map(COMMIT_SECTIONS.map((section) => [section.key, []]));

    for (const entry of entries) {
      if (entry.breaking) {
        grouped.get('breaking').push(entry);
      }
      const sectionKey = TYPE_TO_SECTION.get(entry.type) ?? 'chore';
      grouped.get(sectionKey).push(entry);
    }

    for (const section of COMMIT_SECTIONS) {
      const items = grouped.get(section.key);
      if (!items || items.length === 0) {
        continue;
      }
      lines.push(`### ${section.title}`, '');
      for (const item of items) {
        lines.push(formatEntryLine(item, repoUrl));
      }
      lines.push('');
    }
  }

  if (prevTag) {
    if (lines[lines.length - 1] !== '') {
      lines.push('');
    }
    lines.push(`**Full Changelog**: ${repoUrl}/compare/${prevTag}...${name}@${version}`);
  }

  return lines.join('\n').trimEnd();
}
