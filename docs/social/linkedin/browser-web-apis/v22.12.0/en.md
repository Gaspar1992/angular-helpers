---
package: browser-web-apis
release: 22.12.0
lang: en
title: 'Keyboard signals, breakpoint presets, and domain entry points in @angular-helpers/browser-web-apis@22.12.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.12.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/browser-web-apis.png'
tags: ['Angular', 'Angular22', 'WebAPIs', 'Signals', 'TypeScript']
---

Handling keyboard shortcuts, modifier keys, and responsive breakpoints in zoneless Angular apps often leads to scattered `window.addEventListener` calls and manual `matchMedia` teardown.

`@angular-helpers/browser-web-apis@22.12.0` ships dedicated keyboard and responsive signal primitives alongside tree-shakable domain entry points (`/dom`, `/sensors`, `/observers`, `/media`, `/clipboard`, `/realtime`, `/hardware`, `/router`, `/common`) and an automated `ng update` migration (`v22-12-0`):

```typescript
import { Component, computed } from '@angular/core';
import {
  BREAKPOINTS_TAILWIND,
  injectBreakpoints,
  injectKeyModifier,
  injectKeyStroke,
  injectMagicKeys,
} from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-shortcut-bar',
  template: `
    <p>Viewport: {{ isDesktop() ? 'Desktop' : 'Compact' }}</p>
    <p>CapsLock: {{ capsLock() ? 'Active' : 'Off' }}</p>
  `,
})
export class ShortcutBarComponent {
  private readonly breakpoints = injectBreakpoints(BREAKPOINTS_TAILWIND);
  readonly isDesktop = this.breakpoints.greaterOrEqual('lg');
  readonly capsLock = injectKeyModifier('CapsLock');
  readonly keys = injectMagicKeys();
  readonly hasSearchKey = computed(() => this.keys.current().has('k'));

  constructor() {
    injectKeyStroke('Escape', (event) => {
      event.preventDefault();
    });
  }
}
```

Why this matters in production:

- `injectKeyStroke()`, `injectMagicKeys()`, and `injectKeyModifier()` clean up automatically via `DestroyRef` and are SSR-safe out of the box.
- `injectBreakpoints()` ships ready-to-use `BREAKPOINTS_TAILWIND`, `BREAKPOINTS_BOOTSTRAP`, and `BREAKPOINTS_MATERIAL` presets with range helpers.
- Run `ng update @angular-helpers/browser-web-apis` to relocate legacy root imports to domain subpaths automatically.

Explore `@angular-helpers/browser-web-apis` docs:
https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.12.0&utm_content=en

#Angular #Angular22 #WebAPIs #Signals #TypeScript
