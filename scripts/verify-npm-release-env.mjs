#!/usr/bin/env node

import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_REPOSITORY = 'Gaspar1992/angular-helpers';
export const DEFAULT_ENVIRONMENT = 'npm-release';
export const DEFAULT_BRANCH = 'main';
export const DEFAULT_API_BASE_URL = 'https://api.github.com';
export const DEFAULT_TIMEOUT_MS = 15_000;

const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const REMEDIATION_HINT =
  'Remediation: run the idempotent `gh api` bootstrap commands in AGENTS.md ("Release Environment (`npm-release`) Bootstrap & Audit") to enable custom branch policies and restrict `npm-release` to branch `main`.';

/**
 * Parses CLI flags and environment defaults for npm-release environment verification.
 *
 * @param {{ argv?: string[]; env?: Record<string, string | undefined> }} [options]
 * @returns {{
 *   repository: string;
 *   environment: string;
 *   expectedBranch: string;
 *   apiBaseUrl: string;
 *   token: string;
 *   timeoutMs: number;
 * }}
 */
export function parseArgs({ argv = process.argv.slice(2), env = process.env } = {}) {
  let repository = env.GITHUB_REPOSITORY?.trim() || DEFAULT_REPOSITORY;
  let environment = env.NPM_RELEASE_ENVIRONMENT?.trim() || DEFAULT_ENVIRONMENT;
  let expectedBranch = env.NPM_RELEASE_BRANCH?.trim() || DEFAULT_BRANCH;
  let apiBaseUrl = env.GITHUB_API_URL?.trim() || DEFAULT_API_BASE_URL;
  let timeoutMs = DEFAULT_TIMEOUT_MS;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--repo=')) {
      repository = arg.slice('--repo='.length).trim();
    } else if (arg === '--repo' && typeof argv[i + 1] === 'string') {
      repository = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith('--environment=')) {
      environment = arg.slice('--environment='.length).trim();
    } else if (arg === '--environment' && typeof argv[i + 1] === 'string') {
      environment = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith('--branch=')) {
      expectedBranch = arg.slice('--branch='.length).trim();
    } else if (arg === '--branch' && typeof argv[i + 1] === 'string') {
      expectedBranch = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith('--api-url=')) {
      apiBaseUrl = arg.slice('--api-url='.length).trim();
    } else if (arg === '--api-url' && typeof argv[i + 1] === 'string') {
      apiBaseUrl = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith('--timeout-ms=')) {
      const parsed = Number(arg.slice('--timeout-ms='.length).trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        timeoutMs = parsed;
      }
    } else if (arg === '--timeout-ms' && typeof argv[i + 1] === 'string') {
      const parsed = Number(argv[i + 1].trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        timeoutMs = parsed;
      }
      i += 1;
    }
  }

  const token = env.GITHUB_TOKEN?.trim() || env.GH_TOKEN?.trim() || '';

  return {
    repository,
    environment,
    expectedBranch,
    apiBaseUrl: apiBaseUrl.replace(/\/+$/, ''),
    token,
    timeoutMs,
  };
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates the GitHub Environment response and deployment-branch-policies response
 * against the required main-only custom branch policy.
 *
 * @param {{
 *   environmentData: unknown;
 *   policiesData: unknown;
 *   environment?: string;
 *   expectedBranch?: string;
 * }} params
 * @returns {{ ok: boolean; errors: string[] }}
 */
export function validateNpmReleaseEnvironmentPolicy({
  environmentData,
  policiesData,
  environment = DEFAULT_ENVIRONMENT,
  expectedBranch = DEFAULT_BRANCH,
}) {
  const errors = [];

  if (!isPlainObject(environmentData)) {
    errors.push(
      `Environment "${environment}" payload must be a JSON object (received ${typeof environmentData}).`,
    );
  } else {
    const policy = environmentData.deployment_branch_policy;
    if (!isPlainObject(policy)) {
      errors.push(
        `Environment "${environment}" has missing or null deployment_branch_policy (expected custom_branch_policies: true and protected_branches: false).`,
      );
    } else {
      if (policy.custom_branch_policies !== true) {
        errors.push(
          `Environment "${environment}" deployment_branch_policy.custom_branch_policies must be true (got ${JSON.stringify(policy.custom_branch_policies)}).`,
        );
      }
      if (policy.protected_branches !== false) {
        errors.push(
          `Environment "${environment}" deployment_branch_policy.protected_branches must be false (got ${JSON.stringify(policy.protected_branches)}).`,
        );
      }
    }

    const protectionRules = environmentData.protection_rules;
    const hasBranchPolicyRule =
      Array.isArray(protectionRules) &&
      protectionRules.some((rule) => isPlainObject(rule) && rule.type === 'branch_policy');

    if (!hasBranchPolicyRule) {
      errors.push(
        `Environment "${environment}" protection_rules must include a rule with type "branch_policy" (got ${JSON.stringify(protectionRules ?? null)}).`,
      );
    }
  }

  if (!isPlainObject(policiesData)) {
    errors.push(
      `Environment "${environment}" deployment-branch-policies payload must be a JSON object (received ${typeof policiesData}).`,
    );
  } else {
    const branchPolicies = policiesData.branch_policies;
    if (policiesData.total_count !== undefined && policiesData.total_count !== 1) {
      errors.push(
        `Environment "${environment}" deployment-branch-policies total_count must be 1 (got ${JSON.stringify(policiesData.total_count)}).`,
      );
    }

    if (!Array.isArray(branchPolicies)) {
      errors.push(
        `Environment "${environment}" deployment-branch-policies.branch_policies must be an array (got ${JSON.stringify(branchPolicies ?? null)}).`,
      );
    } else {
      const summary = branchPolicies.map((rule) =>
        isPlainObject(rule) ? { name: rule.name, type: rule.type } : rule,
      );

      if (branchPolicies.length !== 1) {
        errors.push(
          `Environment "${environment}" deployment-branch-policies must contain exactly 1 rule for { name: "${expectedBranch}", type: "branch" } (got ${branchPolicies.length}: ${JSON.stringify(summary)}).`,
        );
      } else {
        const [onlyRule] = branchPolicies;
        if (
          !isPlainObject(onlyRule) ||
          onlyRule.name !== expectedBranch ||
          onlyRule.type !== 'branch'
        ) {
          errors.push(
            `Environment "${environment}" deployment-branch-policies rule must be { name: "${expectedBranch}", type: "branch" } (got ${JSON.stringify(summary[0])}).`,
          );
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
  };
}

/**
 * Formats a fail-closed error message listing every policy drift violation
 * and pointing maintainers to the AGENTS.md remediation commands.
 *
 * @param {{
 *   repository: string;
 *   environment: string;
 *   errors: string[];
 * }} params
 * @returns {string}
 */
export function formatFailureMessage({ repository, environment, errors }) {
  const details = errors.map((error) => `  - ${error}`).join('\n');
  return [
    `npm-release environment policy verification failed for ${repository} (environment: ${environment}):`,
    details,
    REMEDIATION_HINT,
  ].join('\n');
}

async function fetchGitHubJson({ url, token, fetchImpl, timeoutMs }) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'angular-helpers-verify-npm-release-env',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`GitHub API request failed for ${url}: ${message}`);
  }

  let bodyText = '';
  try {
    bodyText = await response.text();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed reading GitHub API response body from ${url}: ${message}`);
  }

  if (!response.ok) {
    let apiMessage = bodyText.trim();
    try {
      const parsed = JSON.parse(bodyText);
      if (isPlainObject(parsed) && typeof parsed.message === 'string') {
        apiMessage = parsed.message;
      }
    } catch {
      // Keep raw body text when response is not JSON.
    }
    const suffix = apiMessage ? ` (${apiMessage})` : '';
    throw new Error(
      `GitHub API request failed for ${url} with HTTP ${response.status} ${response.statusText || ''}`.trim() +
        suffix,
    );
  }

  try {
    return JSON.parse(bodyText);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`GitHub API returned invalid JSON for ${url}: ${message}`);
  }
}

/**
 * Queries the GitHub REST API for the target environment and its deployment branch policies,
 * failing closed on missing credentials, API errors, or any policy drift.
 *
 * @param {{
 *   repository?: string;
 *   environment?: string;
 *   expectedBranch?: string;
 *   apiBaseUrl?: string;
 *   token?: string;
 *   timeoutMs?: number;
 *   fetchImpl?: typeof fetch;
 * }} options
 * @returns {Promise<{ ok: boolean; errors: string[]; message: string }>}
 */
export async function verifyNpmReleaseEnvironment({
  repository = DEFAULT_REPOSITORY,
  environment = DEFAULT_ENVIRONMENT,
  expectedBranch = DEFAULT_BRANCH,
  apiBaseUrl = DEFAULT_API_BASE_URL,
  token = '',
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!REPOSITORY_PATTERN.test(repository)) {
    const errors = [
      `Invalid repository "${repository}". Expected "owner/repo" format (e.g. "${DEFAULT_REPOSITORY}").`,
    ];
    return {
      ok: false,
      errors,
      message: formatFailureMessage({ repository, environment, errors }),
    };
  }

  if (!token) {
    const errors = [
      'Missing GITHUB_TOKEN environment variable (required to query GitHub Environment deployment branch policies).',
    ];
    return {
      ok: false,
      errors,
      message: formatFailureMessage({ repository, environment, errors }),
    };
  }

  const normalizedBaseUrl = apiBaseUrl.replace(/\/+$/, '');
  const encodedEnv = encodeURIComponent(environment);
  const environmentUrl = `${normalizedBaseUrl}/repos/${repository}/environments/${encodedEnv}`;
  const policiesUrl = `${environmentUrl}/deployment-branch-policies`;

  try {
    const [environmentData, policiesData] = await Promise.all([
      fetchGitHubJson({ url: environmentUrl, token, fetchImpl, timeoutMs }),
      fetchGitHubJson({ url: policiesUrl, token, fetchImpl, timeoutMs }),
    ]);

    const validation = validateNpmReleaseEnvironmentPolicy({
      environmentData,
      policiesData,
      environment,
      expectedBranch,
    });

    if (!validation.ok) {
      return {
        ok: false,
        errors: validation.errors,
        message: formatFailureMessage({
          repository,
          environment,
          errors: validation.errors,
        }),
      };
    }

    return {
      ok: true,
      errors: [],
      message: `Verified GitHub Environment "${environment}" on ${repository}: custom_branch_policies=true, protected_branches=false, protection_rules includes branch_policy, and deployment-branch-policies has 1 rule ({ name: "${expectedBranch}", type: "branch" }).`,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errors = [errorMessage];
    return {
      ok: false,
      errors,
      message: formatFailureMessage({ repository, environment, errors }),
    };
  }
}

/**
 * CLI entrypoint returning a numeric exit code (0 on pass, 1 on failure).
 *
 * @param {{
 *   argv?: string[];
 *   env?: Record<string, string | undefined>;
 *   fetchImpl?: typeof fetch;
 *   stdout?: { write: (chunk: string) => unknown };
 *   stderr?: { write: (chunk: string) => unknown };
 * }} [options]
 * @returns {Promise<number>}
 */
export async function runCli({
  argv = process.argv.slice(2),
  env = process.env,
  fetchImpl = globalThis.fetch,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  const options = parseArgs({ argv, env });
  const result = await verifyNpmReleaseEnvironment({ ...options, fetchImpl });

  if (result.ok) {
    stdout.write(`${result.message}\n`);
    return 0;
  }

  stderr.write(`${result.message}\n`);
  return 1;
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const exitCode = await runCli();
  process.exitCode = exitCode;
}
