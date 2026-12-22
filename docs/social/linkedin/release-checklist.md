# Release Content Checklist

Use this checklist whenever a new version of any published `@angular-helpers/*` package is released via `.github/workflows/release.yml`.

## 1. Pre-Release Authoring

- [ ] Review the new stable capabilities added in `CHANGELOG.md` for the released package(s).
- [ ] Create a versioned folder under `docs/social/linkedin/<package>/v<version>/` with paired `en.md` and `es.md` drafts.
- [ ] Verify every code snippet uses only stable public exports from the 8 published packages (`core`, `browser-web-apis`, `security`, `storage`, `worker-http`, `openlayers`, `yjs`, `testing`).
- [ ] Confirm zero references to `@angular-helpers/browser-web-apis/experimental` or unpublished `@angular-helpers/schematics`.
- [ ] Link each draft's `target_url` to a live blog post, docs page, or interactive demo on `https://gaspar1992.github.io/angular-helpers/`.
- [ ] If the release introduces a major new package capability or architecture pattern, add a companion English blog post under `apps/web/public/content/blog/` and register it in `apps/web/src/app/blog/config/posts.data.ts`.

## 2. Automated Verification

Run the content validation checks locally (also executed automatically in `.github/workflows/ci.yml` and `.github/workflows/release.yml`):

```bash
pnpm run validate:social
pnpm run test:social
```

When releasing a single package (e.g. `storage`), you can target it directly:

```bash
pnpm run validate:social -- --package storage
```

## 3. Post-Release Publishing (Human-in-the-Loop)

- [ ] Confirm the npm release and GitHub Release succeeded in `.github/workflows/release.yml`.
- [ ] Review the English (`en.md`) and Spanish (`es.md`) drafts in `docs/social/linkedin/<package>/v<version>/`.
- [ ] Publish the approved English and Spanish posts manually on LinkedIn (staggered or back-to-back per your weekly schedule).
- [ ] Update `status: published` in the frontmatter of the published draft pair in a follow-up commit.
