---
title: 'Declarative OpenLayers Shapes, Testing User Events, Storage Envelopes & Resilient WebSockets'
publishedAt: 'TBD-AFTER-NPM-RELEASE'
tags: ['release', 'angular', 'openlayers', 'testing', 'storage', 'browser-web-apis']
package: 'none'
excerpt: 'What shipped in the December 28 consolidation wave across @angular-helpers/openlayers, @angular-helpers/testing, @angular-helpers/storage, and @angular-helpers/browser-web-apis: declarative map shapes and ARIA map regions, within/prettyDOM/createUserEvent, TTL & schema migration codecs, and clipboard + WebSocket buffering upgrades.'
---

# Declarative OpenLayers Shapes, Testing User Events, Storage Envelopes & Resilient WebSockets

This consolidation release delivers developer-experience and reliability upgrades across four published `@angular-helpers/*` packages: `@angular-helpers/openlayers`, `@angular-helpers/testing`, `@angular-helpers/storage`, and `@angular-helpers/browser-web-apis`. Every API below is tree-shakable, zoneless-ready, and compatible with Angular 20–22.

---

## 1. `@angular-helpers/openlayers`: Declarative Shapes & Accessible Map Regions

Composing vector features in templates no longer requires manually building OpenLayers `Feature` objects in TypeScript. `@angular-helpers/openlayers/layers` now exports four standalone declarative shape components — `OlMarkerComponent`, `OlPolylineComponent`, `OlPolygonComponent`, and `OlCircleComponent` — that project cleanly inside `<ol-vector-layer>`.

In parallel, `<ol-map>` now exposes keyboard focus (`tabindex="0"`), an accessible landmark (`role="region"` with `ariaLabel` / `ariaLabelledBy` inputs), and a high-contrast `:focus-visible` ring so interactive maps meet WCAG keyboard accessibility expectations out of the box:

```typescript
import { Component, signal } from '@angular/core';
import { OlMapComponent, type Coordinate } from '@angular-helpers/openlayers/core';
import {
  OlCircleComponent,
  OlMarkerComponent,
  OlPolygonComponent,
  OlPolylineComponent,
  OlTileLayerComponent,
  OlVectorLayerComponent,
} from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-delivery-map',
  imports: [
    OlMapComponent,
    OlTileLayerComponent,
    OlVectorLayerComponent,
    OlMarkerComponent,
    OlPolylineComponent,
    OlPolygonComponent,
    OlCircleComponent,
  ],
  template: `
    <ol-map [center]="hub()" [zoom]="13" ariaLabel="Live delivery coverage map">
      <ol-tile-layer />
      <ol-vector-layer>
        <ol-marker [position]="hub()" label="Distribution Hub" />
        <ol-polyline [coordinates]="route()" />
        <ol-polygon [coordinates]="zone()" />
        <ol-circle [center]="hub()" [radius]="1200" />
      </ol-vector-layer>
    </ol-map>
  `,
})
export class DeliveryMapComponent {
  readonly hub = signal<Coordinate>([-3.7038, 40.4168]);
  readonly route = signal<Coordinate[]>([
    [-3.7038, 40.4168],
    [-3.692, 40.422],
  ]);
  readonly zone = signal<Coordinate[]>([
    [-3.71, 40.41],
    [-3.69, 40.41],
    [-3.69, 40.425],
    [-3.71, 40.425],
    [-3.71, 40.41],
  ]);
}
```

---

## 2. `@angular-helpers/testing`: Scoped Queries, `prettyDOM`, `ByRoleOptions` & `createUserEvent()`

Writing accessibility-first tests for zoneless Angular components gets a major ergonomic upgrade in `@angular-helpers/testing`:

- **`within(container)`**: Scope semantic queries (`getByRole`, `getByText`, `getByLabelText`, etc.) to a specific dialog, card, or list item.
- **`ByRoleOptions`**: Filter role queries precisely by `name`, `level`, `checked`, `selected`, `pressed`, `expanded`, `disabled`, and `hidden`.
- **`createUserEvent(fixture?)`**: Simulate realistic user interactions (`click`, `dblClick`, `type`, `clear`, `selectOptions`, `keyboard`, `tab`, `hover`, `upload`) with automatic change detection synchronization.
- **`prettyDOM(element)`**: Format readable DOM snapshots when debugging failed assertions.

```typescript
import {
  createUserEvent,
  prettyDOM,
  render,
  within,
  type ByRoleOptions,
} from '@angular-helpers/testing';
import { CheckoutFormComponent } from './checkout-form.component';

it('submits the billing section cleanly', async () => {
  const view = await render(CheckoutFormComponent);
  const user = createUserEvent(view.fixture);

  const billingRegion = view.getByRole('region', { name: 'Billing' });
  const scoped = within(billingRegion);

  const submitQuery: ByRoleOptions = { name: /place order/i };
  await user.type(scoped.getByLabelText('Coupon code'), 'SAVE20');
  await user.click(scoped.getByRole('button', submitQuery));

  expect(prettyDOM(billingRegion)).toContain('SAVE20');
});
```

---

## 3. `@angular-helpers/storage`: Versioned Envelopes, TTL & Structured Migration Errors

`@angular-helpers/storage` now exposes its codec and envelope primitives directly from the main entry point so applications and custom transports can inspect, encode, decode, and migrate persisted payloads consistently:

- **`encodeForTransport()` / `decodeFromTransport()`**: Wrap values in a metadata envelope when `ttl` or `version` is configured and decode them safely across transports.
- **`isStorageEnvelope()`**: Runtime type guard to distinguish enveloped records from legacy raw payloads.
- **`resolveStoragePayload()`**: Evaluate TTL expiry, schema version drift, and migration hooks into a typed `ResolvedStoragePayload<T>`.
- **`StorageMigrationError`**: Structured error class carrying typed `code` (`MIGRATION_MISSING`, `MIGRATION_FAILED`, `VERSION_MISMATCH`, `VALIDATION_FAILED`, `DECODE_FAILED`), `key`, `fromVersion`, and `toVersion`.

```typescript
import {
  decodeFromTransport,
  encodeForTransport,
  isStorageEnvelope,
  resolveStoragePayload,
  StorageMigrationError,
} from '@angular-helpers/storage';

interface SettingsV2 {
  theme: 'light' | 'dark';
  compact: boolean;
}

export async function migrateSettings(): Promise<void> {
  const encoded = encodeForTransport<SettingsV2>({ theme: 'dark', compact: true }, undefined, {
    version: 2,
    ttl: 60_000,
  });

  if (isStorageEnvelope(encoded)) {
    const resolved = await resolveStoragePayload<SettingsV2>(
      encoded,
      { theme: 'light', compact: false },
      {
        version: 2,
        migrate: (raw, fromVersion) => {
          if (fromVersion === 1) {
            const prev = raw as { theme?: 'light' | 'dark' };
            return { theme: prev.theme ?? 'light', compact: false };
          }
          throw new StorageMigrationError('MIGRATION_MISSING', 'Unsupported settings version', {
            key: 'app:settings',
            fromVersion,
            toVersion: 2,
          });
        },
      },
      { key: 'app:settings' },
    );

    const decoded = decodeFromTransport<SettingsV2>(encoded.data, undefined);
    console.log(resolved.value, resolved.expired, decoded);
  }
}
```

---

## 4. `@angular-helpers/browser-web-apis`: Clipboard Sync & WebSocket Send Buffering

Two heavily used entry points in `@angular-helpers/browser-web-apis` received practical reliability improvements:

- **Clipboard (`@angular-helpers/browser-web-apis/clipboard`)**:
  - `injectClipboard()` now supports `copiedDuring`, `legacy` fallback (`document.execCommand('copy')`), and `read: true` to listen to `copy`/`cut` events on `DOCUMENT` and keep `text()` synchronized.
  - `CopyButtonDirective` (`[copyButton]`) provides a drop-in accessible copy trigger with `copiedDuring`, `legacy`, `data-copied` attribute binding, and automatic screen-reader announcements via `LiveAnnouncerService`.
- **Realtime (`@angular-helpers/browser-web-apis/realtime`)**:
  - `WebSocketClient` now supports bounded offline send buffering with typed `WebSocketBufferOverflowPolicy` (`'drop-oldest' | 'drop-newest' | 'error'`) and `WebSocketRawPayload` (`string | ArrayBuffer | ArrayBufferView | Blob`).

```typescript
import { Component } from '@angular/core';
import { CopyButtonDirective, injectClipboard } from '@angular-helpers/browser-web-apis/clipboard';
import {
  WebSocketClient,
  type WebSocketBufferOverflowPolicy,
  type WebSocketRawPayload,
} from '@angular-helpers/browser-web-apis/realtime';

@Component({
  selector: 'app-share-toolbar',
  imports: [CopyButtonDirective],
  template: `
    <button copyButton [copyText]="inviteUrl" [copiedDuring]="2000" [legacy]="true">
      Copy invite link
    </button>
    <p>Last copied: {{ clipboard.text() }}</p>
  `,
})
export class ShareToolbarComponent {
  readonly inviteUrl = 'https://gaspar1992.github.io/angular-helpers';
  readonly clipboard = injectClipboard({ copiedDuring: 2000, legacy: true, read: true });

  readonly overflowPolicy: WebSocketBufferOverflowPolicy = 'drop-oldest';

  sendPayload(client: WebSocketClient, payload: WebSocketRawPayload): void {
    client.sendRaw(payload);
  }
}
```

---

## Upgrade & Explore

Once the bumped package versions are live on npm, update each package or explore the interactive demos and API references:

- [`@angular-helpers/openlayers` docs](/docs/openlayers) · [Demo](/demo/openlayers)
- [`@angular-helpers/testing` docs](/docs/testing) · [Demo](/demo/testing)
- [`@angular-helpers/storage` docs](/docs/storage) · [Demo](/demo/storage)
- [`@angular-helpers/browser-web-apis` docs](/docs/browser-web-apis) · [Demo](/demo/browser-apis)
