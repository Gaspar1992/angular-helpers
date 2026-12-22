# Bilingual LinkedIn Technical Content Bank (`en` / `es`)

This directory stores versioned, ready-to-review English (`en.md`) and Spanish (`es.md`) LinkedIn technical posts for all **8 published `@angular-helpers/*` packages**.

Each post focuses on practical Angular 22+ code examples, architecture tradeoffs, and real use cases — never paid promotion or promotional spam. Human review is required before publishing any draft to LinkedIn.

---

## Directory Structure

```text
docs/social/linkedin/
├── README.md
├── release-checklist.md
├── core/v22.7.0/{en,es}.md
├── browser-web-apis/v22.10.0/{en,es}.md
├── security/v22.11.0/{en,es}.md
├── storage/v22.7.0/{en,es}.md
├── worker-http/v22.7.0/{en,es}.md
├── openlayers/v22.10.0/{en,es}.md
├── yjs/v22.3.0/{en,es}.md
└── testing/v22.3.0/{en,es}.md
```

---

## Frontmatter Schema

Every `en.md` and `es.md` draft must include YAML frontmatter with the following fields:

```yaml
---
package: core
release: 22.7.0
lang: en
title: 'Tracking previous signal values in Angular 22 without effect()'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-signal-primitives-previous-signal-and-worker-pool'
tags: ['Angular', 'Signals', 'TypeScript', 'WebDev']
---
```

| Field        | Rules                                                                                                                              |
| :----------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| `package`    | One of the 8 published packages: `core`, `browser-web-apis`, `security`, `storage`, `worker-http`, `openlayers`, `yjs`, `testing`. |
| `release`    | Semver version matching the parent folder (e.g. `22.7.0` inside `v22.7.0/`).                                                       |
| `lang`       | `'en'` for `en.md`, `'es'` for `es.md`.                                                                                            |
| `title`      | Non-empty headline summarizing the technical topic.                                                                                |
| `status`     | `'draft'`, `'ready'`, or `'published'`.                                                                                            |
| `target_url` | Valid `https://` URL pointing to the matching blog article, docs page, or live demo.                                               |
| `tags`       | Non-empty array of hashtags/topics.                                                                                                |

---

## Content Guardrails

1. **Stable public APIs only**: Every snippet must import exclusively from the stable public entry points of the 8 published `@angular-helpers/*` packages.
2. **Excluded packages & entry points**: Drafts must never import or promote `@angular-helpers/browser-web-apis/experimental` or internal/unpublished `@angular-helpers/schematics`.
3. **Bilingual parity**: Every `<package>/<release>/` folder must contain both `en.md` and `es.md` with matching `package` and `release` metadata.
4. **Educational tone**: Focus on real engineering tradeoffs, zoneless Angular 22+ ergonomics, and copy-pasteable code snippets.

---

## Validation

Run the automated policy validator locally before opening a PR or cutting a release:

```bash
pnpm run validate:social
pnpm run test:social
```

See the [Release Content Checklist](release-checklist.md) for the maintainer release workflow.
