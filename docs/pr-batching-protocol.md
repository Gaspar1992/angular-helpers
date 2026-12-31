# Surface-Area PR Block Batching Protocol

## Purpose

Concurrent `apps/web` and `apps/web-e2e` UI polish, layout, and accessibility tasks often produce micro-PRs under 200 LOC that edit the same components or stylesheets within a short merge window (for example, `apps/web/src/app/demo/demo-layout/demo-layout.component.ts` or `apps/web/src/app/blog/feature/blog-post/blog-post.component.css`). Each separate PR triggers the full `.github/workflows/ci.yml` matrix and creates avoidable merge conflicts and review fatigue.

This protocol defines how maintainers and automated loops consolidate small, concurrent `apps/web` tasks into cohesive, surface-aligned **PR blocks** using [`scripts/group-pr-blocks.mjs`](../scripts/group-pr-blocks.mjs) without changing individual task scope, origin loop priorities, or CI workflow definitions.

## Primary `apps/web` Surface Boundaries

Candidate `apps/web` and `apps/web-e2e` tasks are mapped to three primary UI surfaces:

| Surface ID     | Surface Name             | Included Paths                                                                                                                                                                                     |
| :------------- | :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `demo`         | Demo shell               | `apps/web/src/app/demo/**` and matching `apps/web-e2e` demo specs (`apps/web-e2e/src/specs/demo/**`, `apps/web-e2e/src/specs/*demo*.spec.ts`)                                                      |
| `blog`         | Blog surface             | `apps/web/src/app/blog/**`, `apps/web/public/content/blog/**`, and matching `apps/web-e2e` blog specs (`apps/web-e2e/src/specs/blog/**`, `apps/web-e2e/src/specs/*blog*.spec.ts`)                  |
| `docs-landing` | Docs and landing surface | `apps/web/src/app/docs/**`, `apps/web/src/app/home/**`, `apps/web/src/app/es/**`, and matching `apps/web-e2e` docs/home specs (`apps/web-e2e/src/specs/docs/**`, `apps/web-e2e/src/specs/home/**`) |

Supporting web paths (`apps/web/src/app/shared/**`, `apps/web/src/app/core/**`, `apps/web/src/styles.css`, `apps/web-e2e/src/specs/a11y/**`, `apps/web-e2e/src/specs/ui/**`) inherit the primary surface when paired with exactly one primary surface in the same task. Tasks that touch only supporting web paths are grouped under `web-shared`.

## Size Caps and Overflow Splitting

- **Soft cap: 500 LOC** per consolidated PR block. Normal non-overlapping tasks are packed into surface blocks up to 500 estimated LOC.
- **Hard cap: 600 LOC** per consolidated PR block. Directly overlapping tasks within the same surface may exceed the 500 LOC soft cap up to 600 LOC so they stay together in a single conflict-free block.
- **Overflow splitting**: If overlapping tasks exceed the 600 LOC hard cap, `scripts/group-pr-blocks.mjs` splits them into ordered blocks by shared file affinity and emits explicit `mergeOrder` and `mergeAfter` dependencies.

## Mandatory Isolation Rules

A candidate task **must** be isolated into its own pull request (never batched into an `apps/web` UI block) when any of the following apply:

1. **Single task over 500 LOC**: Any task with `estimatedLoc > 500` (for example, a large search modal localization feature).
2. **Library changes (`libs/**`)**: Any task touching publishable libraries under `libs/**`. Never mix high-risk runtime library changes into `apps/web` UI blocks.
3. **Shared root configuration**: Any task modifying `package.json`, `nx.json`, `.github/workflows/**`, lockfiles, or shared root build/lint/TypeScript configuration files.
4. **Non-web workspace paths**: Any task modifying workspace scripts, tooling, or non-web directories outside `apps/web/**` and `apps/web-e2e/**`.
5. **Cross-surface changes**: Any task spanning multiple primary UI surfaces (for example, modifying both `demo` and `blog` components).

## Direct File Overlap Policy

Before opening concurrent PRs, `scripts/group-pr-blocks.mjs` scans all candidate tasks for direct file overlaps (such as `demo-layout.component.ts` or `blog-post.component.css`):

- **`same-block`**: Overlapping tasks in the same surface whose combined LOC fits within the 600 LOC hard cap are placed in the same PR block.
- **`ordered-merge`**: Overlapping tasks that cannot share a block (due to the 600 LOC hard cap or an isolation rule) receive explicit `mergeOrder` wave numbers and `mergeAfter` prerequisites so they merge sequentially without conflicts.

## Lockfile-Freeze Sequencing Policy

To prevent mid-sprint `pnpm-lock.yaml` merge conflicts between automated dependency updates and queued security or override tasks:

- **Single active lockfile writer**: Only **one** active PR may edit `pnpm-workspace.yaml` and/or `pnpm-lock.yaml` at a time. When multiple candidate tasks touch either file, `scripts/group-pr-blocks.mjs` isolates each task and serializes them into sequential merge waves (`mergeAfter` / `mergeOrder`), even if one PR edits `pnpm-workspace.yaml` and another edits `pnpm-lock.yaml`.
- **Rebase before next lockfile write**: Any queued lockfile-touching PR waits until the active lockfile writer merges to `main`, then rebases onto `main` before regenerating `pnpm-lock.yaml`.
- **Weekly Dependabot security grouping**: `.github/dependabot.yml` groups `npm` security updates under `applies-to: security-updates` (`patterns: ['*']`) on the weekly schedule so Dependabot batches security lockfile bumps instead of opening uncoordinated mid-sprint standalone lockfile PRs.
- **Unrelated PRs stay isolated**: Single-domain PRs with zero lockfile overlap (for example, ESLint tooling, schematics, or library runtime features) remain in independent Wave 1 PRs for targeted CI triage.
- **Documented tradeoffs**:
  - Grouping Dependabot security updates on a weekly schedule can delay automated Dependabot security PR creation by up to seven days (urgent advisories can still be addressed manually via `pnpm-workspace.yaml` overrides).
  - Keeping `pnpm-lock.yaml` coupled to a security task's runtime changes means the override lands once those runtime changes pass CI cleanly.

## Guardrails

- **Exact scope preservation**: Every consolidated PR block must preserve the exact technical scope of every included task without adding or dropping requirements.
- **No priority distortion**: Do not alter the priority values or schedules of origin loops that generate the underlying tasks.
- **Single CI verification pass**: Run all local CI checks from [`AGENTS.md`](../AGENTS.md#local-ci-verification) once for the combined block before opening the PR.

## Using `scripts/group-pr-blocks.mjs`

Prepare a JSON manifest containing an array of candidate tasks (or `{ "tasks": [...] }`) with `id`, `paths`, and `estimatedLoc`:

```json
{
  "tasks": [
    {
      "id": "883",
      "title": "fix(web): gate desktop install button on package demo routes",
      "paths": [
        "apps/web/src/app/demo/demo-layout/demo-layout.component.ts",
        "apps/web/src/app/demo/demo-layout/demo-layout.component.spec.ts"
      ],
      "estimatedLoc": 143
    },
    {
      "id": "888",
      "title": "feat(web): consolidate mobile demo bar and show full hero context",
      "paths": [
        "apps/web/src/app/demo/demo-layout/demo-layout.component.ts",
        "apps/web/src/app/demo/demo-layout/demo-layout.component.spec.ts",
        "apps/web/src/app/demo/shared/demo-hero.component.ts"
      ],
      "estimatedLoc": 122
    }
  ]
}
```

Run the helper script to generate a JSON or Markdown grouping plan:

```bash
# Machine-readable JSON output (default)
node scripts/group-pr-blocks.mjs path/to/tasks.json

# Human-readable Markdown summary
node scripts/group-pr-blocks.mjs path/to/tasks.json --format markdown

# Read from stdin
cat path/to/tasks.json | node scripts/group-pr-blocks.mjs -
```

## PR Block Checklist Template

Copy this checklist into the PR description of every consolidated `apps/web` PR block:

```markdown
## PR Block Metadata

- **Block ID**: `<surface>-<n>` (e.g. `demo-1`, `blog-1`, `docs-landing-1`)
- **UI Surface**: `demo` | `blog` | `docs-landing` | `web-shared`
- **Grouped Task IDs**: `#<id-1>`, `#<id-2>`
- **Estimated Combined LOC**: `<loc>` (soft cap: 500 LOC, hard cap: 600 LOC)
- **Merge Order / Prerequisite Blocks**: `Wave 1 (None)` | `Merge after <block-id>`

## Scope & Guardrails Checklist

- [ ] Exact technical scope of every listed task ID is preserved (no requirements added or dropped)
- [ ] No `libs/**` or shared root configuration (`package.json`, `nx.json`, `.github/workflows/**`) changes are mixed into this UI block
- [ ] All direct file overlaps across concurrent tasks are either consolidated in this block or explicitly ordered via `mergeAfter`

## Combined Block Local CI Verification (per `AGENTS.md`)

All applicable local CI verification commands from `AGENTS.md` were run once for the combined block:

- [ ] `pnpm run format:check`
- [ ] `pnpm run lint`
- [ ] `pnpm exec knip`
- [ ] `pnpm run test:scripts`
- [ ] `pnpm exec vitest run --coverage`
- [ ] `pnpm exec tsx scripts/verify-docs-consistency.ts && pnpm exec tsx scripts/verify-demo-registry.ts && pnpm run verify:snippets`
- [ ] `pnpm nx build web --configuration production && pnpm run verify:seo`
- [ ] `pnpm nx e2e web-e2e --configuration ci`
```
