# Angular Helpers — Internal Documentation Index

Welcome to the internal engineering and architecture documentation for the `angular-helpers` monorepo.

## Architecture & Guides

| Document                                                          | Scope                                                                  |
| :---------------------------------------------------------------- | :--------------------------------------------------------------------- |
| [Root README](../README.md)                                       | Monorepo overview, 9-package matrix, quickstart, and scripts.          |
| [Root README (Español)](../README.es.md)                          | Spanish onboarding guide for all 9 published packages.                 |
| [Angular Version Compatibility](angular-compatibility.md)         | Supported Angular LTS versions (20, 21, 22) and entry point rules.     |
| [CHANGELOG](../CHANGELOG.md)                                      | Workspace release history and modernization highlights.                |
| [LinkedIn Integration](linkedin/README.md)                        | Bilingual LinkedIn post registry, OAuth scope setup, and verification. |
| [Bilingual LinkedIn Content Bank](social/linkedin/README.md)      | Versioned EN/ES technical LinkedIn drafts and authoring guardrails.    |
| [Release Content Checklist](social/linkedin/release-checklist.md) | Maintainer checklist and validation steps for new package releases.    |
| [SSR & SSG Implementation](ssr-ssg-implementation.md)             | Angular SSR, prerendering, and hydration architecture for `apps/web`.  |
| [Worker Deployment Strategies](worker-deployment-strategies.md)   | Bundling and deploying Web Workers across Angular CLI and Vite.        |
| [HTTP Web Workers SDD](sdd-angular-http-web-workers.md)           | Software design document for `@angular-helpers/worker-http`.           |
| [GitHub Projects Import](github-projects-import.md)               | Backlog import and issue tracking conventions.                         |
| [PR Block Batching Protocol](pr-batching-protocol.md)             | Surface-area PR batching rules, 500–600 LOC caps, and grouping script. |

## Subdirectories

- [Design Proposals](design-proposals/) — RFCs and architectural proposals.
  - [`@angular-helpers/ai` (Prompt API + WebMCP)](design-proposals/ai-package-prompt-api-webmcp.md) — Architectural proposal unifying Chrome Prompt API, fallback providers, and Angular 22 WebMCP.
- [Research](research/) — Technical spikes and benchmarks.

## Package READMEs

- [`@angular-helpers/core`](../libs/core/README.md)
- [`@angular-helpers/browser-web-apis`](../libs/browser-web-apis/README.md)
- [`@angular-helpers/security`](../libs/security/README.md)
- [`@angular-helpers/storage`](../libs/storage/README.md)
- [`@angular-helpers/worker-http`](../libs/worker-http/README.md)
- [`@angular-helpers/openlayers`](../libs/openlayers/README.md)
- [`@angular-helpers/yjs`](../libs/yjs/README.md)
- [`@angular-helpers/testing`](../libs/testing/README.md)
- [`@angular-helpers/schematics`](../libs/schematics/README.md)
