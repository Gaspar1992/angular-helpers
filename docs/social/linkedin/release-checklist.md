# Release Content Checklist

Use this checklist whenever a new version of any published `@angular-helpers/*` package is released via `.github/workflows/release.yml`.

## 1. Pre-Release Authoring

- [ ] Review the new stable capabilities added in `CHANGELOG.md` for the released package(s).
- [ ] Audit newly published or updated secondary entry points under `libs/<package>/*/ng-package.json` (excluding `@angular-helpers/browser-web-apis/experimental`) and review the secondary entry-point coverage report printed by `pnpm run validate:social`.
- [ ] Create a versioned folder under `docs/social/linkedin/<package>/v<version>/` (or `docs/social/linkedin/<package>/v<version>-<entry-point>/` for promoted secondary entry points) with paired `en.md` and `es.md` drafts, and add promoted flagship entry points to `REQUIRED_SECONDARY_ENTRY_POINTS` in `scripts/validate-linkedin-content.mjs`.
- [ ] Verify every code snippet uses only stable public exports from the 9 published packages (`core`, `browser-web-apis`, `security`, `storage`, `worker-http`, `openlayers`, `yjs`, `testing`, `schematics`).
- [ ] Confirm zero references to `@angular-helpers/browser-web-apis/experimental`.
- [ ] Run `pnpm run generate:social-cards` to refresh spotlight PNG assets under `apps/web/public/assets/social/spotlights/` and reference each draft's PNG in the `image` frontmatter field.
- [ ] Verify `target_url` and every inline `https://gaspar1992.github.io/angular-helpers/` URL include standardized LinkedIn UTM query parameters (`utm_source=linkedin`, `utm_medium=social`, `utm_campaign=<package>-v<version>` or `blog-<slug>`, and `utm_content=en` for `en.md` or `utm_content=es` for `es.md`).
- [ ] If the release introduces a major new package capability or architecture pattern, add a companion English blog post under `apps/web/public/content/blog/` and register it in `apps/web/src/app/blog/config/posts.data.ts`.

## 2. Automated Verification

Run the spotlight card generator and content validation checks locally (validation is also executed automatically in `.github/workflows/ci.yml` and `.github/workflows/release.yml`):

```bash
pnpm run generate:social-cards
pnpm run validate:social -- --check-npm-published --npm-retries 3
pnpm run test:social
pnpm run verify:linkedin
```

`--check-npm-published` validates all drafts locally and verifies every already-published `ready`/`published` draft version against live npm exports, while allowing unreleased local version bumps in `libs/<pkg>/package.json` during pull requests.

When releasing a single package (e.g. `storage`), you can target it directly:

```bash
pnpm run validate:social -- --check-npm-published --npm-retries 3 --package storage
```

## 3. Post-Release Publishing (Human-in-the-Loop)

- [ ] Confirm the npm release, GitHub Release, and read-only `verify-post-publish` job succeeded in `.github/workflows/release.yml`.
- [ ] Verify live npm manifest parity for all `status: ready` and `status: published` LinkedIn drafts (newly published packages are also verified automatically post-publish in `.github/workflows/release.yml`):

```bash
pnpm run validate:social -- --check-npm --npm-retries 3
```

- [ ] Review the English (`en.md`) and Spanish (`es.md`) drafts in `docs/social/linkedin/<package>/v<version>/` and attach the corresponding spotlight PNG from `apps/web/public/assets/social/spotlights/`.
- [ ] Publish the approved English and Spanish posts manually on LinkedIn (staggered or back-to-back per your weekly schedule).
- [ ] Record each published post URN and metadata in `docs/linkedin/published-posts.json`, run `pnpm run verify:linkedin`, and update `status: published` in the frontmatter of the published draft pair in a follow-up commit.
