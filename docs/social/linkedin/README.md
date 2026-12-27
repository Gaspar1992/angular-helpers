# Bilingual LinkedIn Technical Content Bank (`en` / `es`)

This directory stores versioned, ready-to-review English (`en.md`) and Spanish (`es.md`) LinkedIn technical posts for all **9 published `@angular-helpers/*` packages**.

Each post focuses on practical Angular 22+ code examples, architecture tradeoffs, and real use cases — never paid promotion or promotional spam. Human review is required before publishing any draft to LinkedIn.

---

## Directory Structure

```text
docs/social/linkedin/
├── README.md
├── release-checklist.md
├── core/
│   ├── v22.8.0/{en,es}.md
│   ├── v22.8.0-forms/{en,es}.md
│   ├── v22.8.0-state/{en,es}.md
│   ├── v22.9.0-router/{en,es}.md
│   └── v22.9.0-rxjs-interop/{en,es}.md
├── browser-web-apis/v22.11.0/{en,es}.md
├── security/
│   ├── v22.12.0/{en,es}.md
│   └── v22.12.0-signal-forms/{en,es}.md
├── storage/v22.8.0/{en,es}.md
├── worker-http/
│   ├── v22.8.0/{en,es}.md
│   └── v22.8.0-realtime/{en,es}.md
├── openlayers/
│   ├── v22.11.0/{en,es}.md
│   └── v22.12.0-webgl/{en,es}.md
├── yjs/v22.4.0/{en,es}.md
├── testing/v22.4.0/{en,es}.md
└── schematics/
    ├── v1.0.0/{en,es}.md
    └── v1.0.0-lts-migrations/{en,es}.md
```

### Secondary Entry-Point Draft Convention

When promoting a secondary entry point (`@angular-helpers/<package>/<entry-point>`), place the bilingual pair under:

```text
docs/social/linkedin/<package>/v<version>-<entry-point>/{en,es}.md
```

- Set `release: <version>-<entry-point>` in both `en.md` and `es.md` frontmatter (for example, `release: 22.12.0-signal-forms` inside `security/v22.12.0-signal-forms/`).
- Add a dedicated spotlight card in `scripts/generate-social-code-cards.mjs` when the entry point introduces a flagship capability.
- `pnpm run validate:social` scans `libs/<package>/*/ng-package.json` (excluding `@angular-helpers/browser-web-apis/experimental`), classifies each secondary entry point as **dedicated**, **mentioned**, or **uncovered**, prints a coverage report, and enforces `REQUIRED_SECONDARY_ENTRY_POINTS`.

---

## Frontmatter Schema

Every `en.md` and `es.md` draft must include YAML frontmatter with the following fields:

```yaml
---
package: core
release: 22.8.0
lang: en
title: 'Tracking previous signal values in Angular 22 without effect()'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-signal-primitives-previous-signal-and-worker-pool?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/core.png'
tags: ['Angular', 'Signals', 'TypeScript', 'WebDev']
---
```

| Field        | Rules                                                                                                                                                                                        |
| :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package`    | One of the 9 published packages: `core`, `browser-web-apis`, `security`, `storage`, `worker-http`, `openlayers`, `yjs`, `testing`, `schematics`.                                             |
| `release`    | Semver version matching the parent folder (e.g. `22.8.0` inside `v22.8.0/`).                                                                                                                 |
| `lang`       | `'en'` for `en.md`, `'es'` for `es.md`.                                                                                                                                                      |
| `title`      | Non-empty headline summarizing the technical topic.                                                                                                                                          |
| `status`     | `'draft'`, `'ready'`, or `'published'`.                                                                                                                                                      |
| `target_url` | Valid `https://` URL with `utm_source=linkedin`, `utm_medium=social`, `utm_campaign=<package>-v<version>` (or `blog-<slug>`), and `utm_content=<lang>` (`en` for `en.md`, `es` for `es.md`). |
| `image`      | Path to an existing spotlight PNG under `apps/web/public/assets/social/spotlights/` generated via `pnpm run generate:social-cards`.                                                          |
| `tags`       | Non-empty array of hashtags/topics.                                                                                                                                                          |

---

## Content Guardrails

1. **Stable public APIs only**: Every snippet must import exclusively from the stable public entry points of the 9 published `@angular-helpers/*` packages.
2. **Excluded entry points**: Drafts must never import or promote `@angular-helpers/browser-web-apis/experimental`.
3. **Bilingual parity**: Every `<package>/<release>/` folder must contain both `en.md` and `es.md` with matching `package` and `release` metadata.
4. **Educational tone**: Focus on real engineering tradeoffs, zoneless Angular 22+ ergonomics, and copy-pasteable code snippets.
5. **Attribution & visuals**: Tag every `target_url` and inline site URL with standardized LinkedIn UTM parameters (`utm_source=linkedin`, `utm_medium=social`, `utm_campaign`, and `utm_content=<lang>`) and attach the matching spotlight PNG generated by `pnpm run generate:social-cards`.

---

## Validation

Run the automated policy validator locally before opening a PR or cutting a release:

```bash
pnpm run validate:social
pnpm run test:social
```

See the [Release Content Checklist](release-checklist.md) for the maintainer release workflow.
