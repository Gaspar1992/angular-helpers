# LinkedIn Integration & Bilingual Publishing Registry

This directory tracks published LinkedIn technical posts for `angular-helpers` and documents the OAuth scope upgrade and verification workflow for the `composio:LINKEDIN` integration.

## Prerequisites (Maintainer Action Required)

Before automated publishing and organization analytics can succeed, the repository maintainer must complete three external setup steps outside of Git:

1. **Create or designate the official LinkedIn Company Page**
   - Create (or designate) the official LinkedIn Company Page for `angular-helpers`.
   - Assign `grodriguez1992` as an **approved Administrator** (`role=ADMINISTRATOR`, `state=APPROVED`).
2. **Request and approve official LinkedIn API scopes**
   - On the connected LinkedIn Developer App, request and approve the following official OAuth scopes:
     - `w_member_social` — publish posts as an authenticated personal member profile
     - `w_organization_social` — publish posts as the `angular-helpers` Company Page
     - `r_organization_admin` — resolve administered organizations via `GET_COMPANY_INFO`
     - `r_organization_social` — query organization share stats, page stats, network size, post content, and reactions
3. **Re-authenticate `composio:LINKEDIN` and enable post creation**
   - Re-authenticate the `composio:LINKEDIN` workspace connection with the approved scopes above.
   - Enable the LinkedIn post creation tool in the workspace tool catalog alongside the existing read-only tools.

## Guardrails

- **Documented APIs only**: Use only official LinkedIn REST APIs and OAuth scopes.
- **No paid advertising**: Keep paid ad endpoints (`GET_AD_TARGETING_FACETS`, `SEARCH_AD_TARGETING_ENTITIES`) and promotional spam strictly out of scope.
- **Public packages only**: Publish only documented, public `@angular-helpers/*` packages (`browser-web-apis`, `core`, `openlayers`, `schematics`, `security`, `storage`, `testing`, `worker-http`, `yjs`). Undocumented or unpublished packages and experimental entry points are excluded and rejected by the validators.
- **No committed secrets**: Never commit OAuth tokens, client secrets, or personal credentials to the repository. Pass `LINKEDIN_ACCESS_TOKEN` exclusively via environment variables when running live checks.
- **Human approval required**: Require explicit maintainer approval before publishing any external post on LinkedIn.

## Post Registry (`docs/linkedin/published-posts.json`)

Every approved English (`en`) or Spanish (`es`) post published to LinkedIn is recorded in [`published-posts.json`](./published-posts.json) (validated by [`published-posts.schema.json`](./published-posts.schema.json)):

```json
{
  "$schema": "./published-posts.schema.json",
  "organizationUrn": "urn:li:organization:12345678",
  "posts": [
    {
      "postUrn": "urn:li:share:7300000000000000000",
      "language": "en",
      "targetPackage": "@angular-helpers/browser-web-apis",
      "publishedAt": "2026-12-21T18:00:00Z",
      "authorType": "organization",
      "title": "Signal-first Browser Web APIs in Angular 22",
      "approvedBy": "grodriguez1992"
    }
  ]
}
```

## Verification Check

Run the offline registry validation (safe for CI, requires no credentials):

```bash
pnpm run verify:linkedin
```

After completing the OAuth scope upgrade and Company Page setup, run live verification against all 6 required LinkedIn REST API endpoints (`GET_COMPANY_INFO`, `GET_ORG_PAGE_STATS`, `GET_SHARE_STATS`, `GET_NETWORK_SIZE`, `GET_POST_CONTENT`, and `LIST_REACTIONS`):

```bash
LINKEDIN_ACCESS_TOKEN="<your-oauth-token>" pnpm run verify:linkedin -- --live
```

Optional flags:

- `--require-posts`: Fail `--live` verification if `docs/linkedin/published-posts.json` contains no registered posts yet.
- `LINKEDIN_API_VERSION`: Override the `Linkedin-Version` header (defaults to `202504`).
