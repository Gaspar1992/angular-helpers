You are an expert in TypeScript, Angular, and scalable web application development. You write functional, maintainable, performant, and accessible code following Angular and TypeScript best practices.

## Available Skills

| Skill                       | Description                                                                                                                             | Location                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `angular-performance-tuner` | Guidelines and instructions for tuning Angular application performance, ensuring zoneless safety, and enforcing accessibility standards | [SKILL.md](skills/angular-performance-tuner/SKILL.md) |

## TypeScript Best Practices

- Use strict type checking
- Prefer type inference when the type is obvious
- Avoid the `any` type; use `unknown` when type is uncertain

## Angular Best Practices

- Always use standalone components over NgModules
- Must NOT set `standalone: true` inside Angular decorators. It's the default in Angular v20+.
- Use signals for state management
- Implement lazy loading for feature routes
- Do NOT use the `@HostBinding` and `@HostListener` decorators. Put host bindings inside the `host` object of the `@Component` or `@Directive` decorator instead
- Use `NgOptimizedImage` for all static images.
  - `NgOptimizedImage` does not work for inline base64 images.

## Accessibility Requirements

- It MUST pass all AXE checks.
- It MUST follow all WCAG AA minimums, including focus management, color contrast, and ARIA attributes.

### Components

- Keep components small and focused on a single responsibility
- Explicitly declare `changeDetection: ChangeDetectionStrategy.OnPush` on all production components in publishable libraries under `libs/` so Angular 20 and 21 consumers receive OnPush in partial compilation output (enforced by `eslint.config.js` via `pnpm run lint`)
- Use `input()` and `output()` functions instead of decorators
- Use `computed()` for derived state
- Prefer inline templates for small components
- Prefer Reactive forms instead of Template-driven ones
- Do NOT use `ngClass`, use `class` bindings instead
- Do NOT use `ngStyle`, use `style` bindings instead
- When using external templates/styles, use paths relative to the component TS file.

## State Management

- Use signals for local component state
- Use `computed()` for derived state
- Keep state transformations pure and predictable
- Do NOT use `mutate` on signals, use `update` or `set` instead

## Templates

- Keep templates simple and avoid complex logic
- Use native control flow (`@if`, `@for`, `@switch`) instead of `*ngIf`, `*ngFor`, `*ngSwitch`
- Use the async pipe to handle observables
- Do not assume globals like (`new Date()`) are available.

## Services

- Design services around a single responsibility
- Use the `providedIn: 'root'` option for singleton services
- Use the `inject()` function instead of constructor injection

## PR Block Batching Protocol

When multiple concurrent `apps/web` or `apps/web-e2e` UI polish/accessibility tasks are ready in the same wave, batch them into cohesive, surface-aligned PR blocks using `node scripts/group-pr-blocks.mjs <manifest.json>` before opening pull requests. See [`docs/pr-batching-protocol.md`](docs/pr-batching-protocol.md) for the full specification and copy-pasteable PR block checklist template.

- **Surface map**:
  - `demo`: `apps/web/src/app/demo/**` and matching `apps/web-e2e` demo specs.
  - `blog`: `apps/web/src/app/blog/**`, `apps/web/public/content/blog/**`, and matching `apps/web-e2e` blog specs.
  - `docs-landing`: `apps/web/src/app/docs/**`, `apps/web/src/app/home/**`, `apps/web/src/app/es/**`, and matching `apps/web-e2e` docs/home specs.
- **Size caps**: Enforce a **500 LOC soft cap** and **600 LOC hard cap** per consolidated block. Keep directly overlapping files (such as `demo-layout.component.ts` or `blog-post.component.css`) in the same surface block up to 600 LOC, or split overflows into ordered blocks with explicit `mergeAfter` ordering.
- **Mandatory isolation**: Always isolate into a separate PR any single task over 500 LOC, any task touching `libs/**`, any task touching shared root configuration (`package.json`, `nx.json`, `.github/workflows/**`, `.github/dependabot.yml`), any non-web workspace task, or any cross-surface task.
- **Lockfile-freeze sequencing**: Allow only one active PR to edit `pnpm-workspace.yaml` and/or `pnpm-lock.yaml` at a time; serialize additional lockfile writers into sequential merge waves (`mergeAfter`) and rely on `.github/dependabot.yml` (`applies-to: security-updates`) to batch automated npm security bumps weekly.
- **Anti-piggybacking rule (no unrelated `main` fixes)**: Never piggyback unrelated `main` branch fixes—such as flaky test edits (for example, `libs/ai/testing/src/ai-testing.spec.ts`), unrelated lint/import cleanups (for example, `libs/browser-web-apis/a11y/src/fns/inject-focus-trap.ts` or `libs/browser-web-apis/dom/src/fns/inject-scroll-lock.ts`), or release script diffs (`scripts/publish-packages.mjs`)—onto feature or UI pull requests. If a branch hits a pre-existing failure on `main`, either rebase onto `main` after the fix lands or open a **single dedicated fix PR** so multiple branches do not collide on the same collateral files.
- **Advisory CI PR hygiene check**: On pull requests targeting `main`, the read-only `changes` job in `.github/workflows/ci.yml` runs `node scripts/check-pr-hygiene.mjs` (in advisory mode, `PR_HYGIENE_STRICT: 'false'`) after `scripts/detect-ci-changes.mjs` to flag cross-domain scope drift, known collateral files, direct cross-PR file overlaps, lockfile-freeze conflicts, and unbatched `< 200 LOC` `apps/web` micro-PR waves via `::warning::` annotations and the GitHub Step Summary. Resolve warnings by reverting collateral files (`git checkout origin/main -- <path>`), rebasing onto `main`, or consolidating/sequencing overlapping PRs per [`docs/pr-batching-protocol.md`](docs/pr-batching-protocol.md).
- **Block PR checklist**: Include the grouped task IDs, confirm exact task scope preservation without mixing `libs/**` or root config changes, and confirm all applicable local CI checks below ran once for the combined block.

## Local CI Verification

Before opening a pull request, run the pull request CI verification commands from `.github/workflows/ci.yml` in dependency order:

```bash
# 1. Static checks, script parity, dependency audit, and schematics (CI runs these in static-and-packages)
pnpm run format:check
pnpm nx run-many -t generate-package-metadata generate-docs-source-map -p web
pnpm run lint
pnpm exec knip
pnpm run test:scripts
pnpm run audit:deps
pnpm nx build @angular-helpers/schematics
SKIP_SCHEMATICS_BUILD=1 pnpm nx test @angular-helpers/schematics

# 2. Build publishable packages once and validate exports (CI builds and runs lint:packages in build-packages)
pnpm nx run-many -t build:prod
pnpm run lint:packages

# 3. Unit tests with V8 coverage (CI shards Vitest across 2 runners on PRs / 4 on main and merges reports in Lint, format and unit tests)
pnpm exec vitest run --coverage
node scripts/generate-coverage-summary.js

# 4. Offline documentation consistency (CI runs these in docs-consistency)
pnpm exec tsx scripts/verify-docs-consistency.ts
pnpm exec tsx scripts/verify-demo-registry.ts

# 5. Browser tests (Chromium — CI builds web once without upstream ^build library builds, runs verify:seo, verify:docs-chunks, and verify:initial-chunks, and shards Playwright across 2 runners on PRs / 4 on main)
pnpm nx build web --configuration production --stats-json
pnpm run verify:seo
pnpm run verify:docs-chunks
pnpm run verify:initial-chunks
pnpm nx e2e web-e2e --configuration ci
```

Post-merge and nightly exhaustive checks (`.github/workflows/exhaustive-checks.yml` — runs on pushes to `main`, nightly on a schedule, and via manual `workflow_dispatch`; `pnpm run audit:deps` also runs in `.github/workflows/release.yml` before publishing):

```bash
# 1. Dependency vulnerability audit (dependency-audit)
pnpm run audit:deps

# 2. Angular 20–22 LTS compatibility verification (build-packages -> angular-lts-compat; requires build:prod first)
pnpm nx run-many -t build:prod
node scripts/verify-angular-lts.mjs --angular 20
node scripts/verify-angular-lts.mjs --angular 21
node scripts/verify-angular-lts.mjs --angular 22

# 3. Snippet compilation and strict npm latest parity (snippets-and-npm-parity)
pnpm run verify:snippets
pnpm run verify:npm-parity -- --strict-network

# 4. Verify live npm-release GitHub Environment deployment branch policy (verify-release-env)
GITHUB_TOKEN="$(gh auth token)" node scripts/verify-npm-release-env.mjs
```

Prerequisites and notes:

- `.nvmrc` and `package.json` `devEngines.runtime.version` must stay pinned to the same Node 24 LTS version (update `.nvmrc`, `package.json`, and `pnpm-lock.yaml` together). Verify local parity against `.nvmrc` with `pnpm exec node -v`.
- **CI job scoping (`changes` gate), `ci:run` Stitch gate, collapsed jobs, and dynamic sharding**: Pull requests from `stitch/*` branches skip CI jobs automatically unless labeled `ci:run` (`on.pull_request.types` includes `labeled`), keeping runner capacity free for human and consolidated block PRs. `pnpm run audit:deps` runs inside `static-and-packages` in `.github/workflows/ci.yml`, `pnpm run lint:packages` runs inside `build-packages` directly after `build:prod`, advisory `scripts/check-pr-hygiene.mjs` runs inside `changes`, and `unit-tests-merge` serves as the `Lint, format and unit tests` required aggregator (there are no standalone `dependency-audit`, `pr-hygiene`, `validate-packages`, or `lint-and-unit` jobs in `ci.yml`). On `push` to `main`, `.github/workflows/ci.yml` sets all gate outputs to `true`, spawns 4 shards for both `unit-tests` and `browser-tests-shard`, and runs the complete suite (including `cross-browser-smoke`). On `pull_request`, `unit-tests` and `browser-tests-shard` spawn 2 shards, `static-and-packages`, `unit-tests`, and both aggregators (`Lint, format and unit tests` via `unit-tests-merge` and `Browser tests (chromium)` via `browser-tests`) always run, while the lightweight `changes` job (`actions/setup-node` with `.nvmrc`, shallow checkout, and `scripts/detect-ci-changes.mjs` via GitHub API PR files or shallow git diff) scopes optional jobs:
  - Shared root config changes (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `nx.json`, `tsconfig*.json`, `vitest.config.ts`, `.nvmrc`, `.github/workflows/ci.yml`, `.github/actions/setup/**`, or `scripts/**`) set `run_full=true` and run all PR jobs.
  - Otherwise, `build-packages` (including `pnpm run lint:packages`) runs when any path under `libs/` changes (`run_packages=true`); `build-web` and `browser-tests-shard` run when `apps/web/**`, `apps/web-e2e/**`, or `vite.config.ts` change (`run_web=true`); `docs-consistency` runs when `docs/**`, `apps/web/src/app/docs/**`, `apps/web/src/app/demo/**`, `apps/web/src/app/blog/**`, `apps/web/public/content/blog/**`, `apps/web/src/app/core/config/packages.data.ts`, `apps/web/src/app/home/config/home.config.ts`, `README.md`, `README.es.md`, `libs/*/README.md`, `libs/*/package.json`, `libs/*/docs-allowlist.json`, `libs/**/ng-package.json`, non-test `libs/**/src/**/*.ts` (excluding `*.spec.ts`, `*.test.ts`, and `*.bench.ts`), or `scripts/verify-*` change (`run_docs=true`).
  - Both aggregator jobs (`unit-tests-merge` and `browser-tests`) fail if `changes` fails or if any gated upstream job is unexpectedly skipped when its gate output is `true`. Locally, run the full command sequence above (or the subset matching your changes) before opening a PR.
- `pnpm run test:scripts` verifies that `scripts/lint-packages.mjs`, `scripts/verify-angular-lts.mjs`, `scripts/publish-packages.mjs`, `scripts/verify-snippets.ts` (opt-out docs dataset and `DEMO_REGISTRY` coverage), `.github/workflows/release.yml` (`workflow_dispatch.inputs.package.options`), and `eslint.config.js` (`@nx/enforce-module-boundaries` `scope:*` constraints, schematics override parity, library `libs/**/*.ts` OnPush enforcement, and Web Worker `no-restricted-imports` globs against secondary entry points) cover every non-private `@angular-helpers/*` library under `libs/*/package.json`, tests `scripts/publish-packages.mjs` release helpers, verifies `.github/dependabot.yml` grouping and `pnpm-workspace.yaml` peer rules (`strictPeerDependencies: true` and `2.x` prerelease-compatible `peerDependencyRules.allowedVersions` for `@emnapi/core` and `@emnapi/runtime`), and enforces `publish` job isolation and release guardrails in `.github/workflows/release.yml` (direct SHA-pinned `actions/setup-node` with `.nvmrc`, without `./.github/actions/setup` or `pnpm install`, `if: github.ref == 'refs/heads/main'` and `environment.name: npm-release` on `jobs.publish`, `workflow_dispatch.inputs.dry_run.default: true`, and `persist-credentials: false` on `actions/checkout`).
- `pnpm nx build @angular-helpers/schematics` must run before `pnpm nx test @angular-helpers/schematics` (or `pnpm run test:ci`, which generates build-time web metadata and docs source map before running `vitest run --coverage && nx test @angular-helpers/schematics`).
- To reproduce CI's sharded Vitest flow locally: run `pnpm exec vitest run --shard=<index>/2 --reporter=dot --reporter=github-actions --reporter=blob --coverage` (for PRs; `/4` for `main`) for each shard, then `pnpm exec vitest run --merge-reports=.vitest-reports --reporter=dot --reporter=github-actions --reporter=junit --coverage` to merge reports and enforce all coverage thresholds.
- `pnpm run lint` enforces `oxlint --deny-warnings .`, `nx run-many -t lint` (including `@angular-eslint/prefer-on-push-component-change-detection` across `apps/web/src/app/**/*.ts` and `libs/**/*.ts`, plus explicit `changeDetection: ChangeDetectionStrategy.OnPush` on all non-test, non-benchmark publishable library components under `libs/**/*.ts`), `pnpm run lint:scripts` (`eslint --max-warnings=0 scripts tools`), and `pnpm run lint:tokens`.
- `pnpm nx run-many -t build:prod` must run before `pnpm run lint:packages` and `node scripts/verify-angular-lts.mjs --angular <20|21|22>`. In PR CI (`.github/workflows/ci.yml`), `build-packages` runs `build:prod` and `pnpm run lint:packages` directly on the local `dist/` directory; in `.github/workflows/exhaustive-checks.yml`, `build-packages` uploads `dist-packages` for `angular-lts-compat`.
- `web:build` compiles `@angular-helpers/*` directly from `libs/*/src/` via `tsconfig.json` path mappings and does not depend on upstream `^build` library builds. `pnpm e2e:smoke` (also run by `.husky/pre-push` unless `SKIP_BROWSER_TESTS=1` or `CI=true`) runs the `chromium-smoke` project covering `specs/home` and `specs/docs`, while `pnpm nx e2e web-e2e --configuration ci` runs the full `chromium` suite. Both `pnpm e2e:smoke` and `pnpm nx e2e web-e2e` automatically trigger a cached `web` build via Nx (`dependsOn: ["^build"]` on `web-e2e`) and require installed Playwright Chromium binaries (`pnpm exec playwright install --with-deps chromium`).
- `test:browser ci` accepts optional Playwright flags such as `--shard=1/4`, `--workers=4`, and `--reporter=blob` (for example `node scripts/task-runner.js test:browser ci --shard=1/4 --workers=4` after `pnpm nx build web --configuration production`; CI defaults to `workers: 4` per shard in `apps/web-e2e/playwright.config.ts`). Running `pnpm nx build web --configuration production` before `pnpm nx e2e web-e2e --configuration ci` populates the Nx cache (including `web:build-workers` and its worker verification) so `web-e2e` reuses the cached production build without rebuilding twice.
- Accessibility E2E specs are organized into topic-focused files under `apps/web-e2e/src/specs/a11y/` (`axe-routes.spec.ts`, `interactive-widgets.spec.ts`, `keyboard-focus.spec.ts`, `control-border-contrast.spec.ts`, `gradient-contrast.spec.ts`, `dual-theme-contrast.spec.ts`, sharing helpers in `a11y-helpers.ts`) so Playwright distributes tests evenly across shards; add new accessibility checks to the matching spec file rather than a single monolithic file.
- Optional (post-merge only): `.github/workflows/ci.yml` also runs `cross-browser-smoke` on pushes to `main` via `pnpm exec playwright install --with-deps firefox` followed by `pnpm nx e2e web-e2e --configuration cross`.

## Release Environment (`npm-release`) Bootstrap & Audit

The `npm-release` GitHub Environment backs npm OIDC Trusted Publishing in `.github/workflows/release.yml` (`jobs.publish`). To enforce a platform-level `main`-only boundary matching `github-pages` (without adding required reviewers so automated `push` releases on `main` stay fast), maintainers with repository admin permissions can apply and audit the policy with `gh api`:

```bash
# Idempotent bootstrap: enable custom branch policies and restrict npm-release to "main"
gh api --method PUT repos/Gaspar1992/angular-helpers/environments/npm-release \
  --input - <<'EOF'
{
  "deployment_branch_policy": {
    "protected_branches": false,
    "custom_branch_policies": true
  }
}
EOF

if ! gh api repos/Gaspar1992/angular-helpers/environments/npm-release/deployment-branch-policies \
  --jq '.branch_policies[] | select(.name == "main" and .type == "branch") | .id' | grep -q .; then
  gh api --method POST repos/Gaspar1992/angular-helpers/environments/npm-release/deployment-branch-policies \
    -f name=main -f type=branch
fi
```

```bash
# Read-only audit: verify protection_rules contains branch_policy, custom_branch_policies is true,
# and deployment-branch-policies returns exactly one policy ({ "name": "main", "type": "branch" })
gh api repos/Gaspar1992/angular-helpers/environments/npm-release \
  --jq '{name, protection_rules, deployment_branch_policy}'
gh api repos/Gaspar1992/angular-helpers/environments/npm-release/deployment-branch-policies \
  --jq '{total_count, branch_policies: [.branch_policies[] | {name, type}]}'

# Automated fail-closed verification (same script run by verify-release-env in release.yml and exhaustive-checks.yml)
GITHUB_TOKEN="$(gh auth token)" node scripts/verify-npm-release-env.mjs
```

<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->
