import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_REPO = 'Gaspar1992/angular-helpers';
export const MAX_TOPICS = 20;
export const MAX_TOPIC_LENGTH = 50;
export const MAX_DESCRIPTION_LENGTH = 350;

const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_API_VERSION = '2022-11-28';
const TOPIC_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REPO_SLUG_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ALLOWED_CONFIG_KEYS = new Set(['description', 'homepage', 'has_discussions', 'topics']);

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CONFIG_PATH = path.resolve(
  SCRIPT_DIR,
  '..',
  '.github',
  'repository-metadata.json',
);

export const MISSING_ADMIN_TOKEN_MESSAGE = [
  'Missing REPO_ADMIN_TOKEN environment variable required for --apply mode.',
  'The default GITHUB_TOKEN cannot modify repository settings or topics.',
  'Setup:',
  '  1. Create a fine-grained Personal Access Token (or GitHub App token) with',
  '     "Administration: Read and write" permission on the target repository.',
  '  2. Save it as the REPO_ADMIN_TOKEN repository secret in GitHub Actions',
  '     (Settings -> Secrets and variables -> Actions), or export REPO_ADMIN_TOKEN locally.',
  '  3. To inspect drift without modifying settings, run with --check instead.',
].join('\n');

/**
 * Validates GitHub repository topics against GitHub's constraints:
 * - Array of 1..20 unique lowercase hyphenated strings, each <= 50 characters.
 */
export function validateTopics(topics) {
  const errors = [];

  if (!Array.isArray(topics)) {
    return { ok: false, errors: ['"topics" must be an array of strings.'] };
  }

  if (topics.length === 0) {
    errors.push('"topics" must contain at least one topic.');
  }

  if (topics.length > MAX_TOPICS) {
    errors.push(
      `"topics" contains ${topics.length} entries, exceeding GitHub's maximum of ${MAX_TOPICS}.`,
    );
  }

  const seen = new Set();
  for (let i = 0; i < topics.length; i += 1) {
    const topic = topics[i];
    if (typeof topic !== 'string' || topic.length === 0) {
      errors.push(`"topics[${i}]" must be a non-empty string.`);
      continue;
    }

    if (topic.length > MAX_TOPIC_LENGTH) {
      errors.push(
        `Topic "${topic}" is ${topic.length} characters long, exceeding GitHub's maximum of ${MAX_TOPIC_LENGTH}.`,
      );
    }

    if (!TOPIC_PATTERN.test(topic)) {
      errors.push(
        `Topic "${topic}" must be a lowercase alphanumeric hyphenated string (matching ${TOPIC_PATTERN}).`,
      );
    }

    if (seen.has(topic)) {
      errors.push(`Duplicate topic "${topic}" found in "topics".`);
    }
    seen.add(topic);
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Validates the declarative `.github/repository-metadata.json` payload.
 */
export function validateMetadataConfig(config) {
  const errors = [];

  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return { ok: false, errors: ['Metadata configuration must be a JSON object.'] };
  }

  for (const key of Object.keys(config)) {
    if (!ALLOWED_CONFIG_KEYS.has(key)) {
      errors.push(
        `Unsupported metadata key "${key}". Allowed keys: ${[...ALLOWED_CONFIG_KEYS].join(', ')}.`,
      );
    }
  }

  if (typeof config.description !== 'string' || config.description.trim().length === 0) {
    errors.push('"description" must be a non-empty string.');
  } else if (config.description.length > MAX_DESCRIPTION_LENGTH) {
    errors.push(
      `"description" is ${config.description.length} characters long, exceeding GitHub's maximum of ${MAX_DESCRIPTION_LENGTH}.`,
    );
  }

  if (typeof config.homepage !== 'string' || config.homepage.trim().length === 0) {
    errors.push('"homepage" must be a non-empty HTTPS URL string.');
  } else {
    try {
      const parsed = new URL(config.homepage);
      if (parsed.protocol !== 'https:') {
        errors.push(`"homepage" must use the https: protocol (received "${config.homepage}").`);
      }
    } catch {
      errors.push(`"homepage" must be a valid HTTPS URL (received "${config.homepage}").`);
    }
  }

  if (typeof config.has_discussions !== 'boolean') {
    errors.push('"has_discussions" must be a boolean.');
  }

  const topicsValidation = validateTopics(config.topics);
  if (!topicsValidation.ok) {
    errors.push(...topicsValidation.errors);
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Builds the request body for `PATCH /repos/{owner}/{repo}`.
 */
export function buildRepoPatchPayload(config) {
  return {
    description: config.description,
    homepage: config.homepage,
    has_discussions: config.has_discussions,
  };
}

/**
 * Builds the request body for `PUT /repos/{owner}/{repo}/topics`.
 */
export function buildTopicsPutPayload(config) {
  return {
    names: [...config.topics],
  };
}

/**
 * Compares desired declarative metadata against live GitHub REST API repository data.
 */
export function diffMetadata(desired, live) {
  const diffs = [];
  const repoChanges = {};

  const liveDescription = typeof live?.description === 'string' ? live.description : '';
  if (desired.description !== liveDescription) {
    repoChanges.description = desired.description;
    diffs.push({
      field: 'description',
      expected: desired.description,
      actual: liveDescription,
    });
  }

  const liveHomepage = typeof live?.homepage === 'string' ? live.homepage : '';
  if (desired.homepage !== liveHomepage) {
    repoChanges.homepage = desired.homepage;
    diffs.push({
      field: 'homepage',
      expected: desired.homepage,
      actual: liveHomepage,
    });
  }

  const liveDiscussions = Boolean(live?.has_discussions);
  if (desired.has_discussions !== liveDiscussions) {
    repoChanges.has_discussions = desired.has_discussions;
    diffs.push({
      field: 'has_discussions',
      expected: desired.has_discussions,
      actual: liveDiscussions,
    });
  }

  const desiredTopics = [...desired.topics].sort();
  const liveTopics = Array.isArray(live?.topics)
    ? [...new Set(live.topics.map((topic) => String(topic).toLowerCase()))].sort()
    : [];

  const desiredSet = new Set(desiredTopics);
  const liveSet = new Set(liveTopics);

  const addedTopics = desiredTopics.filter((topic) => !liveSet.has(topic));
  const removedTopics = liveTopics.filter((topic) => !desiredSet.has(topic));
  const topicsChanged = addedTopics.length > 0 || removedTopics.length > 0;

  if (topicsChanged) {
    diffs.push({
      field: 'topics',
      expected: desiredTopics,
      actual: liveTopics,
    });
  }

  return {
    inSync: diffs.length === 0,
    repoChanges,
    topicsChanged,
    addedTopics,
    removedTopics,
    diffs,
  };
}

/**
 * Formats a human-readable summary of metadata drift.
 */
export function formatDiffReport(diff, repo = DEFAULT_REPO) {
  if (diff.inSync) {
    return `GitHub repository metadata for ${repo} is in sync with .github/repository-metadata.json.`;
  }

  const lines = [`Metadata drift detected for ${repo}:`];
  for (const entry of diff.diffs) {
    if (entry.field === 'topics') {
      lines.push(
        `  - topics: +[${diff.addedTopics.join(', ')}] -[${diff.removedTopics.join(', ')}]`,
      );
    } else {
      lines.push(
        `  - ${entry.field}: live=${JSON.stringify(entry.actual)} -> desired=${JSON.stringify(entry.expected)}`,
      );
    }
  }
  return lines.join('\n');
}

/**
 * Parses CLI arguments for `--check`, `--apply`, `--repo`, and `--config`.
 */
export function parseCliArgs(argv) {
  let mode = null;
  let repo = null;
  let configPath = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check' || arg === '--apply') {
      const nextMode = arg.slice(2);
      if (mode && mode !== nextMode) {
        return {
          ok: false,
          error: 'Specify only one mode: either --check or --apply.',
        };
      }
      mode = nextMode;
    } else if (arg === '--repo') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        return { ok: false, error: 'Missing value for --repo (expected "owner/repo").' };
      }
      repo = value;
      i += 1;
    } else if (arg === '--config') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        return { ok: false, error: 'Missing value for --config (expected file path).' };
      }
      configPath = value;
      i += 1;
    } else {
      return {
        ok: false,
        error: `Unknown argument "${arg}". Usage: node scripts/sync-github-metadata.mjs <--check|--apply> [--repo owner/repo] [--config path]`,
      };
    }
  }

  if (!mode) {
    return {
      ok: false,
      error:
        'Missing required mode flag. Usage: node scripts/sync-github-metadata.mjs <--check|--apply> [--repo owner/repo] [--config path]',
    };
  }

  return { ok: true, mode, repo, configPath };
}

function buildHeaders(token, includeJsonBody = false) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
    'User-Agent': 'angular-helpers-metadata-sync',
  };
  if (includeJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function githubRequest(fetchImpl, url, { method = 'GET', token = '', body } = {}) {
  const response = await fetchImpl(url, {
    method,
    headers: buildHeaders(token, body !== undefined),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    let apiMessage = '';
    try {
      const payload = await response.json();
      if (payload && typeof payload.message === 'string') {
        apiMessage = payload.message;
      }
    } catch {
      // Ignore non-JSON error bodies.
    }

    const detail = apiMessage ? `: ${apiMessage}` : '';
    const permissionHint =
      response.status === 403 && method !== 'GET'
        ? ' Verify that REPO_ADMIN_TOKEN grants "Administration: Read and write" permission on this repository.'
        : '';

    throw new Error(
      `GitHub API ${method} ${url} failed with status ${response.status}${detail}.${permissionHint}`,
    );
  }

  return response.json();
}

/**
 * Loads `.github/repository-metadata.json`, validates it, and checks or applies
 * repository settings and topics via the GitHub REST API.
 */
export async function syncGitHubMetadata({
  mode,
  repo = process.env.GITHUB_REPOSITORY || DEFAULT_REPO,
  configPath = DEFAULT_CONFIG_PATH,
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (mode !== 'check' && mode !== 'apply') {
    return {
      ok: false,
      exitCode: 1,
      message: `Invalid mode "${mode}". Expected "check" or "apply".`,
    };
  }

  if (!REPO_SLUG_PATTERN.test(repo)) {
    return {
      ok: false,
      exitCode: 1,
      message: `Invalid repository slug "${repo}". Expected "owner/repo".`,
    };
  }

  if (!fs.existsSync(configPath)) {
    return {
      ok: false,
      exitCode: 1,
      message: `Metadata configuration file not found at ${configPath}.`,
    };
  }

  let config;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (error) {
    return {
      ok: false,
      exitCode: 1,
      message: `Failed to parse JSON in ${configPath}: ${error.message}`,
    };
  }

  const validation = validateMetadataConfig(config);
  if (!validation.ok) {
    return {
      ok: false,
      exitCode: 1,
      message: `Invalid metadata configuration in ${configPath}:\n${validation.errors.map((e) => `  - ${e}`).join('\n')}`,
    };
  }

  const adminToken = typeof env.REPO_ADMIN_TOKEN === 'string' ? env.REPO_ADMIN_TOKEN.trim() : '';
  const readToken =
    adminToken || (typeof env.GITHUB_TOKEN === 'string' ? env.GITHUB_TOKEN.trim() : '');

  if (mode === 'apply' && !adminToken) {
    return {
      ok: false,
      exitCode: 1,
      message: MISSING_ADMIN_TOKEN_MESSAGE,
    };
  }

  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      exitCode: 1,
      message: 'Global fetch API is unavailable in this Node.js runtime.',
    };
  }

  const repoUrl = `${GITHUB_API_BASE}/repos/${repo}`;
  const topicsUrl = `${repoUrl}/topics`;

  let liveRepo;
  try {
    liveRepo = await githubRequest(fetchImpl, repoUrl, {
      method: 'GET',
      token: mode === 'apply' ? adminToken : readToken,
    });
  } catch (error) {
    return {
      ok: false,
      exitCode: 1,
      message: error.message,
    };
  }

  const diff = diffMetadata(config, liveRepo);

  if (mode === 'check') {
    return {
      ok: diff.inSync,
      exitCode: diff.inSync ? 0 : 1,
      diff,
      message: formatDiffReport(diff, repo),
    };
  }

  if (diff.inSync) {
    return {
      ok: true,
      exitCode: 0,
      applied: false,
      diff,
      message: `GitHub repository metadata for ${repo} is already in sync; no API writes needed.`,
    };
  }

  const updatedTargets = [];
  try {
    if (Object.keys(diff.repoChanges).length > 0) {
      await githubRequest(fetchImpl, repoUrl, {
        method: 'PATCH',
        token: adminToken,
        body: buildRepoPatchPayload(config),
      });
      updatedTargets.push('repository settings');
    }

    if (diff.topicsChanged) {
      await githubRequest(fetchImpl, topicsUrl, {
        method: 'PUT',
        token: adminToken,
        body: buildTopicsPutPayload(config),
      });
      updatedTargets.push('topics');
    }
  } catch (error) {
    return {
      ok: false,
      exitCode: 1,
      diff,
      message: error.message,
    };
  }

  return {
    ok: true,
    exitCode: 0,
    applied: true,
    diff,
    message: `Successfully updated ${updatedTargets.join(' and ')} for ${repo}.\n${formatDiffReport(diff, repo)}`,
  };
}

async function main() {
  const parsed = parseCliArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(parsed.error);
    process.exitCode = 1;
    return;
  }

  const result = await syncGitHubMetadata({
    mode: parsed.mode,
    repo: parsed.repo || process.env.GITHUB_REPOSITORY || DEFAULT_REPO,
    configPath: parsed.configPath ? path.resolve(parsed.configPath) : DEFAULT_CONFIG_PATH,
  });

  if (result.ok) {
    console.log(result.message);
  } else {
    console.error(result.message);
  }
  process.exitCode = result.exitCode;
}

const isDirectExecution =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  await main();
}
