---
package: browser-web-apis
release: 22.11.0
lang: en
title: 'SSR-safe Browser Web APIs and accessible live announcements in Angular 22'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.11.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/browser-web-apis.png'
tags: ['Angular', 'BrowserAPIs', 'Signals', 'Accessibility', 'SSR', 'TypeScript']
---

Browser APIs like Geolocation, Fullscreen, and ARIA live announcements are notoriously awkward in Angular SSR apps: you end up scattering `isPlatformBrowser()` checks, manual DOM listeners, and `ngOnDestroy` cleanups across components.

In `@angular-helpers/browser-web-apis@22.11.0`, we removed legacy deprecated wrappers, added `{ injector }` support across all 43 helpers, introduced structured `BrowserApiError`, and shipped the dedicated `@angular-helpers/browser-web-apis/a11y` entry point:

```typescript
import { Component, inject } from '@angular/core';
import { injectFullscreen, injectGeolocation } from '@angular-helpers/browser-web-apis';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-media-toolbar',
  template: `
    <button (click)="toggleFullscreen()">
      {{ fullscreen.isFullscreen() ? 'Exit Fullscreen' : 'Fullscreen' }}
    </button>
    @if (geo.isSupported()) {
      <button (click)="geo.getCurrentPosition()">Locate</button>
    }
  `,
})
export class MediaToolbarComponent {
  readonly fullscreen = injectFullscreen();
  readonly geo = injectGeolocation();
  private readonly announcer = inject(LiveAnnouncerService);

  async toggleFullscreen(): Promise<void> {
    await this.fullscreen.toggle();
    this.announcer.announce(
      this.fullscreen.isFullscreen() ? 'Entered fullscreen' : 'Exited fullscreen',
    );
  }
}
```

Why this pattern works well in zoneless Angular 22:

- `isSupported()` and `isFullscreen()` are readonly signals — templates update without Zone.js.
- Server renders safely (`isSupported() === false`) with zero `window`/`document` crashes.
- `@angular-helpers/browser-web-apis/a11y` keeps screen-reader announcements tree-shakable and SSR-safe.

Full Browser Web APIs documentation & API reference:
https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.11.0&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/browser-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.11.0&utm_content=en

#Angular #BrowserAPIs #Signals #Accessibility #SSR #TypeScript
