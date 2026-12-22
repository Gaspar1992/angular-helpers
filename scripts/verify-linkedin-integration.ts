#!/usr/bin/env node
/**
 * LinkedIn Integration & Post Registry Verification Script
 *
 * Offline registry validation (default, safe for CI):
 *   pnpm run verify:linkedin
 *
 * Live LinkedIn REST API verification (requires LINKEDIN_ACCESS_TOKEN in env):
 *   LINKEDIN_ACCESS_TOKEN="..." pnpm run verify:linkedin -- --live
 *   LINKEDIN_ACCESS_TOKEN="..." pnpm run verify:linkedin -- --live --require-posts
 *
 * Verifies:
 * 1. docs/linkedin/published-posts.json schema, URN syntax, public package allowlist
 *    (excluding private @angular-helpers/schematics), and absence of committed secrets.
 * 2. In --live mode, confirms documented LinkedIn REST endpoints succeed:
 *    - GET_COMPANY_INFO (organizationAcls with role=ADMINISTRATOR&state=APPROVED)
 *    - GET_ORG_PAGE_STATS (organizationPageStatistics)
 *    - GET_SHARE_STATS (organizationalEntityShareStatistics)
 *    - GET_NETWORK_SIZE (networkSizes)
 *    - GET_POST_CONTENT (/rest/posts/{urn}) for each registered post
 *    - LIST_REACTIONS (/rest/reactions/(entity:{urn})) for each registered post
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export type SupportedLanguage = 'en' | 'es';
export type AuthorType = 'organization' | 'member';

export interface PublishedPostEntry {
  postUrn: string;
  language: SupportedLanguage;
  targetPackage: string;
  publishedAt: string;
  authorType: AuthorType;
  title?: string;
  url?: string;
  approvedBy?: string;
}

export interface PublishedPostsRegistry {
  $schema?: string;
  organizationUrn: string | null;
  posts: PublishedPostEntry[];
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface LiveCheckResult {
  action:
    | 'GET_COMPANY_INFO'
    | 'GET_ORG_PAGE_STATS'
    | 'GET_SHARE_STATS'
    | 'GET_NETWORK_SIZE'
    | 'GET_POST_CONTENT'
    | 'LIST_REACTIONS';
  target: string;
  status: 'pass' | 'fail' | 'skip';
  httpStatus?: number;
  message: string;
}

export interface LiveVerificationSummary {
  ok: boolean;
  organizationUrn: string | null;
  checks: LiveCheckResult[];
}

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string> },
) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

const ORGANIZATION_URN_REGEX = /^urn:li:organization:[0-9]+$/;
const POST_URN_REGEX = /^urn:li:(share|ugcPost):[0-9]+$/;
const ISO_DATE_REGEX =
  /^([0-9]{4})-([0-9]{2})-([0-9]{2})(T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2}))?$/;

const SECRET_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'Bearer token', pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i },
  { label: 'LinkedIn OAuth token prefix', pattern: /\bAQ[A-Z][A-Za-z0-9_-]{30,}\b/ },
  {
    label: 'OAuth client secret field',
    pattern: /"(?:client_secret|access_token|refresh_token)"/i,
  },
];

const EXCLUDED_PRIVATE_PACKAGES = new Set(['@angular-helpers/schematics']);
const DEFAULT_LINKEDIN_API_VERSION = '202504';

export function discoverPublicPackages(workspaceRoot: string): Set<string> {
  const libsDir = join(workspaceRoot, 'libs');
  const publicPackages = new Set<string>();

  if (!existsSync(libsDir)) {
    return publicPackages;
  }

  for (const entry of readdirSync(libsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }

    const packageJsonPath = join(libsDir, entry.name, 'package.json');
    if (!existsSync(packageJsonPath)) {
      continue;
    }

    const parsed = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
      name?: unknown;
      private?: unknown;
    };

    if (
      typeof parsed.name === 'string' &&
      parsed.name.startsWith('@angular-helpers/') &&
      parsed.private !== true &&
      !EXCLUDED_PRIVATE_PACKAGES.has(parsed.name)
    ) {
      publicPackages.add(parsed.name);
    }
  }

  return publicPackages;
}

function isValidIsoDateString(value: string): boolean {
  const match = ISO_DATE_REGEX.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dateCheck = new Date(Date.UTC(year, month - 1, day));

  if (
    dateCheck.getUTCFullYear() !== year ||
    dateCheck.getUTCMonth() !== month - 1 ||
    dateCheck.getUTCDate() !== day
  ) {
    return false;
  }

  return !Number.isNaN(Date.parse(value));
}

export function scanForCommittedSecrets(rawContent: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const { label, pattern } of SECRET_PATTERNS) {
    if (pattern.test(rawContent)) {
      issues.push({
        field: 'registry',
        message: `Potential credential detected (${label}). Never commit OAuth tokens or secrets.`,
      });
    }
  }
  return issues;
}

export function validatePublishedPostsRegistry(
  registry: unknown,
  allowedPackages: ReadonlySet<string>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (typeof registry !== 'object' || registry === null || Array.isArray(registry)) {
    return [{ field: 'root', message: 'Registry root must be a JSON object.' }];
  }

  const record = registry as Record<string, unknown>;

  if (record['organizationUrn'] !== null) {
    if (
      typeof record['organizationUrn'] !== 'string' ||
      !ORGANIZATION_URN_REGEX.test(record['organizationUrn'])
    ) {
      issues.push({
        field: 'organizationUrn',
        message: 'organizationUrn must be null or match "urn:li:organization:<numeric-id>".',
      });
    }
  }

  if (!Array.isArray(record['posts'])) {
    issues.push({ field: 'posts', message: 'posts must be an array.' });
    return issues;
  }

  const seenUrns = new Set<string>();

  for (const [index, item] of record['posts'].entries()) {
    const prefix = `posts[${index}]`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      issues.push({ field: prefix, message: 'Each post entry must be a JSON object.' });
      continue;
    }

    const post = item as Record<string, unknown>;

    if (typeof post['postUrn'] !== 'string' || !POST_URN_REGEX.test(post['postUrn'])) {
      issues.push({
        field: `${prefix}.postUrn`,
        message: 'postUrn must match "urn:li:share:<id>" or "urn:li:ugcPost:<id>".',
      });
    } else if (seenUrns.has(post['postUrn'])) {
      issues.push({
        field: `${prefix}.postUrn`,
        message: `Duplicate postUrn "${post['postUrn']}" found in registry.`,
      });
    } else {
      seenUrns.add(post['postUrn']);
    }

    if (post['language'] !== 'en' && post['language'] !== 'es') {
      issues.push({
        field: `${prefix}.language`,
        message: 'language must be either "en" or "es".',
      });
    }

    if (typeof post['targetPackage'] !== 'string') {
      issues.push({
        field: `${prefix}.targetPackage`,
        message: 'targetPackage must be a published @angular-helpers/* package name.',
      });
    } else if (EXCLUDED_PRIVATE_PACKAGES.has(post['targetPackage'])) {
      issues.push({
        field: `${prefix}.targetPackage`,
        message: `Private package "${post['targetPackage']}" is excluded from LinkedIn publishing.`,
      });
    } else if (!allowedPackages.has(post['targetPackage'])) {
      issues.push({
        field: `${prefix}.targetPackage`,
        message: `Unknown or unpublished targetPackage "${post['targetPackage']}". Allowed packages: ${[...allowedPackages].toSorted().join(', ')}.`,
      });
    }

    if (typeof post['publishedAt'] !== 'string' || !isValidIsoDateString(post['publishedAt'])) {
      issues.push({
        field: `${prefix}.publishedAt`,
        message: 'publishedAt must be a valid ISO 8601 date (YYYY-MM-DD) or timestamp.',
      });
    }

    if (post['authorType'] !== 'organization' && post['authorType'] !== 'member') {
      issues.push({
        field: `${prefix}.authorType`,
        message: 'authorType must be either "organization" or "member".',
      });
    }

    if (
      post['title'] !== undefined &&
      (typeof post['title'] !== 'string' || !post['title'].trim())
    ) {
      issues.push({
        field: `${prefix}.title`,
        message: 'title, when provided, must be a non-empty string.',
      });
    }

    if (post['url'] !== undefined) {
      if (typeof post['url'] !== 'string' || !post['url'].startsWith('https://')) {
        issues.push({
          field: `${prefix}.url`,
          message: 'url, when provided, must be an https:// URL.',
        });
      }
    }

    if (
      post['approvedBy'] !== undefined &&
      (typeof post['approvedBy'] !== 'string' || !post['approvedBy'].trim())
    ) {
      issues.push({
        field: `${prefix}.approvedBy`,
        message: 'approvedBy, when provided, must be a non-empty string.',
      });
    }
  }

  return issues;
}

function parseJsonSafe(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function extractOrganizationUrn(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }

  const elements = (payload as { elements?: unknown }).elements;
  if (!Array.isArray(elements)) {
    return null;
  }

  for (const item of elements) {
    if (typeof item === 'object' && item !== null) {
      const org = (item as { organization?: unknown }).organization;
      if (typeof org === 'string' && ORGANIZATION_URN_REGEX.test(org)) {
        return org;
      }
    }
  }

  return null;
}

async function runEndpointCheck(
  fetchImpl: FetchLike,
  action: LiveCheckResult['action'],
  target: string,
  url: string,
  headers: Record<string, string>,
): Promise<{ result: LiveCheckResult; payload: unknown }> {
  const response = await fetchImpl(url, { method: 'GET', headers });
  const bodyText = await response.text();
  const payload = parseJsonSafe(bodyText);

  if (response.ok) {
    return {
      result: {
        action,
        target,
        status: 'pass',
        httpStatus: response.status,
        message: `HTTP ${response.status} OK`,
      },
      payload,
    };
  }

  const errorMessage =
    typeof payload === 'object' &&
    payload !== null &&
    typeof (payload as { message?: unknown }).message === 'string'
      ? (payload as { message: string }).message
      : bodyText.slice(0, 200) || `HTTP ${response.status}`;

  return {
    result: {
      action,
      target,
      status: 'fail',
      httpStatus: response.status,
      message: `HTTP ${response.status}: ${errorMessage}`,
    },
    payload,
  };
}

export async function verifyLinkedInLive(options: {
  accessToken: string;
  registry: PublishedPostsRegistry;
  apiVersion?: string;
  requirePosts?: boolean;
  fetchImpl?: FetchLike;
}): Promise<LiveVerificationSummary> {
  const fetchImpl: FetchLike = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const apiVersion = options.apiVersion ?? DEFAULT_LINKEDIN_API_VERSION;

  const v2Headers: Record<string, string> = {
    Authorization: `Bearer ${options.accessToken}`,
    'X-Restli-Protocol-Version': '2.0.0',
  };

  const restHeaders: Record<string, string> = {
    ...v2Headers,
    'Linkedin-Version': apiVersion,
  };

  const checks: LiveCheckResult[] = [];

  // 1. GET_COMPANY_INFO (requires r_organization_admin)
  const companyInfoUrl =
    'https://api.linkedin.com/v2/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED';
  const companyInfo = await runEndpointCheck(
    fetchImpl,
    'GET_COMPANY_INFO',
    'role=ADMINISTRATOR&state=APPROVED',
    companyInfoUrl,
    v2Headers,
  );

  const discoveredOrgUrn = extractOrganizationUrn(companyInfo.payload);
  const effectiveOrgUrn = options.registry.organizationUrn ?? discoveredOrgUrn;

  if (companyInfo.result.status === 'pass' && !discoveredOrgUrn) {
    checks.push({
      ...companyInfo.result,
      status: 'fail',
      message:
        'HTTP 200 returned, but no approved ADMINISTRATOR organization URN was found in elements[].',
    });
  } else {
    checks.push(companyInfo.result);
  }

  // 2-4. Organization analytics endpoints
  if (effectiveOrgUrn) {
    const encodedOrgUrn = encodeURIComponent(effectiveOrgUrn);

    const orgPageStats = await runEndpointCheck(
      fetchImpl,
      'GET_ORG_PAGE_STATS',
      effectiveOrgUrn,
      `https://api.linkedin.com/v2/organizationPageStatistics?q=organization&organization=${encodedOrgUrn}`,
      v2Headers,
    );
    checks.push(orgPageStats.result);

    const shareStats = await runEndpointCheck(
      fetchImpl,
      'GET_SHARE_STATS',
      effectiveOrgUrn,
      `https://api.linkedin.com/v2/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${encodedOrgUrn}`,
      v2Headers,
    );
    checks.push(shareStats.result);

    const networkSize = await runEndpointCheck(
      fetchImpl,
      'GET_NETWORK_SIZE',
      effectiveOrgUrn,
      `https://api.linkedin.com/v2/networkSizes/${encodedOrgUrn}?edgeType=CompanyFollowedByMember`,
      v2Headers,
    );
    checks.push(networkSize.result);
  } else {
    for (const action of ['GET_ORG_PAGE_STATS', 'GET_SHARE_STATS', 'GET_NETWORK_SIZE'] as const) {
      checks.push({
        action,
        target: 'organization',
        status: 'fail',
        message: 'Skipped: no valid organization URN available from registry or GET_COMPANY_INFO.',
      });
    }
  }

  // 5-6. Per-post content and reactions endpoints
  if (options.registry.posts.length === 0) {
    const emptyStatus = options.requirePosts ? 'fail' : 'skip';
    const emptyMessage = options.requirePosts
      ? 'No registered posts found in docs/linkedin/published-posts.json (--require-posts enabled).'
      : 'No registered posts in docs/linkedin/published-posts.json yet.';

    checks.push(
      { action: 'GET_POST_CONTENT', target: 'posts', status: emptyStatus, message: emptyMessage },
      { action: 'LIST_REACTIONS', target: 'posts', status: emptyStatus, message: emptyMessage },
    );
  } else {
    for (const post of options.registry.posts) {
      const encodedPostUrn = encodeURIComponent(post.postUrn);

      const postContent = await runEndpointCheck(
        fetchImpl,
        'GET_POST_CONTENT',
        post.postUrn,
        `https://api.linkedin.com/rest/posts/${encodedPostUrn}`,
        restHeaders,
      );
      checks.push(postContent.result);

      const reactions = await runEndpointCheck(
        fetchImpl,
        'LIST_REACTIONS',
        post.postUrn,
        `https://api.linkedin.com/rest/reactions/(entity:${encodedPostUrn})?q=entity`,
        restHeaders,
      );
      checks.push(reactions.result);
    }
  }

  return {
    ok: checks.every((check) => check.status !== 'fail'),
    organizationUrn: effectiveOrgUrn,
    checks,
  };
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const liveMode = args.has('--live');
  const requirePosts = args.has('--require-posts');

  const workspaceRoot = resolve(process.cwd());
  const registryPath = join(workspaceRoot, 'docs/linkedin/published-posts.json');

  if (!existsSync(registryPath)) {
    console.error(`❌ Missing LinkedIn post registry at ${registryPath}`);
    process.exit(1);
  }

  const rawContent = readFileSync(registryPath, 'utf8');
  const secretIssues = scanForCommittedSecrets(rawContent);
  const parsed = parseJsonSafe(rawContent);
  const allowedPackages = discoverPublicPackages(workspaceRoot);
  const validationIssues = [
    ...secretIssues,
    ...validatePublishedPostsRegistry(parsed, allowedPackages),
  ];

  if (validationIssues.length > 0) {
    console.error('❌ LinkedIn post registry validation failed:\n');
    for (const issue of validationIssues) {
      console.error(`  - [${issue.field}] ${issue.message}`);
    }
    process.exit(1);
  }

  const registry = parsed as PublishedPostsRegistry;
  console.log(
    `✅ LinkedIn post registry valid (${registry.posts.length} registered posts, ${allowedPackages.size} public packages allowed).`,
  );

  if (!liveMode) {
    return;
  }

  const accessToken = process.env['LINKEDIN_ACCESS_TOKEN']?.trim();
  if (!accessToken) {
    console.error(
      '❌ LINKEDIN_ACCESS_TOKEN environment variable is required when running with --live.',
    );
    process.exit(1);
  }

  console.log('\n🔍 Running live LinkedIn REST API verification...');
  const summary = await verifyLinkedInLive({
    accessToken,
    registry,
    apiVersion: process.env['LINKEDIN_API_VERSION']?.trim() || DEFAULT_LINKEDIN_API_VERSION,
    requirePosts,
  });

  for (const check of summary.checks) {
    const icon = check.status === 'pass' ? '✅' : check.status === 'skip' ? '⚠️' : '❌';
    console.log(`  ${icon} ${check.action} (${check.target}): ${check.message}`);
  }

  if (!summary.ok) {
    console.error('\n❌ Live LinkedIn verification failed.');
    process.exit(1);
  }

  console.log(
    `\n✅ Live LinkedIn verification passed${summary.organizationUrn ? ` for ${summary.organizationUrn}` : ''}.`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  await main();
}
