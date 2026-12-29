# Release-Gated Blog Drafts

Drafts in `docs/drafts/` are intentionally staged **outside** `apps/web/public/content/blog/` so they are ignored by `scripts/generate-feeds.mjs` (`rss.xml` / `sitemap.xml`) and `scripts/verify-prerender-seo.mjs` until the corresponding npm package versions are live.

---

## Release Gate: `december-28-consolidation-roundup.md`

### Required npm Release Precondition

Do **not** publish this draft or register it in `apps/web/src/app/blog/config/posts.data.ts` until `pnpm run release:publish` has published the bumped versions containing the December 28 commits (`079f4af8`, `f5ff7905`, `852a72d7`) for all four packages on npm:

- `@angular-helpers/openlayers` (`> 22.13.0`) — `OlMarkerComponent`, `OlPolylineComponent`, `OlPolygonComponent`, `OlCircleComponent`, ARIA map region (`079f4af8`)
- `@angular-helpers/testing` (`> 22.5.0`) — `within`, `prettyDOM`, `createUserEvent`, `ByRoleOptions` (`079f4af8`)
- `@angular-helpers/storage` (`> 22.9.0`) — `encodeForTransport`, `decodeFromTransport`, `isStorageEnvelope`, `resolveStoragePayload`, `StorageMigrationError` (`f5ff7905`)
- `@angular-helpers/browser-web-apis` (`> 22.12.0`) — `injectClipboard`, `CopyButtonDirective`, `WebSocketClient`, `WebSocketBufferOverflowPolicy`, `WebSocketRawPayload` (`852a72d7`)

> **Guardrails**:
>
> - Keep `@angular-helpers/ai` excluded (not published on npm).
> - Keep all `/experimental` APIs excluded.
> - Keep `package: 'none'` in frontmatter because this is a multi-package consolidation roundup.

### Publication Steps (After `pnpm run release:publish`)

1. **Verify npm publication** for all four packages:

   ```bash
   for pkg in openlayers testing storage browser-web-apis; do
     npm view "@angular-helpers/${pkg}" version
   done
   ```

2. **Move the draft into the blog content directory** and update `publishedAt` from `'TBD-AFTER-NPM-RELEASE'` to the actual `YYYY-MM-DD` publication date:

   ```bash
   git mv docs/drafts/december-28-consolidation-roundup.md \
     apps/web/public/content/blog/december-28-consolidation-roundup.md
   ```

   Ensure the frontmatter retains `package: 'none'`.

3. **Register the post at the top of `BLOG_POSTS`** in `apps/web/src/app/blog/config/posts.data.ts`:

   ```typescript
   {
     slug: 'december-28-consolidation-roundup',
     title:
       'Declarative OpenLayers Shapes, Testing User Events, Storage Envelopes & Resilient WebSockets',
     publishedAt: 'YYYY-MM-DD',
     readingTimeMinutes: 4,
     tags: ['release', 'angular', 'openlayers', 'testing', 'storage', 'browser-web-apis'],
     excerpt:
       'What shipped in the December 28 consolidation wave across @angular-helpers/openlayers, @angular-helpers/testing, @angular-helpers/storage, and @angular-helpers/browser-web-apis: declarative map shapes and ARIA map regions, within/prettyDOM/createUserEvent, TTL & schema migration codecs, and clipboard + WebSocket buffering upgrades.',
   },
   ```

4. **Regenerate feeds, build, and verify SEO**:

   ```bash
   pnpm run generate:feeds
   pnpm run build:web -- --skip-nx-cache
   pnpm run verify:seo
   ```

5. **Commit and push** so GitHub Pages deploys the updated `apps/web/public/rss.xml` and Zapier syndicates the new item to LinkedIn.
