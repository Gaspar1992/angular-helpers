---
package: browser-web-apis
release: 22.10.0
lang: en
title: 'SSR-safe Fullscreen, Notifications, and Web Share signals in Angular 22'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx'
tags: ['Angular', 'BrowserAPIs', 'Signals', 'SSR', 'TypeScript']
---

Browser APIs like Fullscreen, Web Notifications, and Web Share are notoriously awkward in Angular SSR apps: you end up scattering `isPlatformBrowser()` checks, vendor-prefixed event listeners, and manual `ngOnDestroy` cleanups across components.

In `@angular-helpers/browser-web-apis@22.10.0`, we added three signal-first `inject*()` primitives that handle capability detection, SSR guards, and `DestroyRef` teardown out of the box:

```typescript
import { Component } from '@angular/core';
import {
  injectFullscreen,
  injectNotifications,
  injectWebShare,
} from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-media-toolbar',
  template: `
    <button (click)="fullscreen.toggle()">
      {{ fullscreen.isFullscreen() ? 'Exit Fullscreen' : 'Fullscreen' }}
    </button>
    @if (webShare.isSupported()) {
      <button (click)="share()">Share</button>
    }
  `,
})
export class MediaToolbarComponent {
  readonly fullscreen = injectFullscreen();
  readonly notifications = injectNotifications();
  readonly webShare = injectWebShare();

  share(): void {
    void this.webShare.share({
      title: 'Angular Helpers',
      url: 'https://gaspar1992.github.io/angular-helpers/demo/browser-apis',
    });
  }
}
```

Why this pattern works well in zoneless Angular 22:

- `isSupported()` and `isFullscreen()` are readonly signals — templates update without Zone.js.
- Server renders safely (`isSupported() === false`) with zero `window`/`document` crashes.
- `fullscreenchange` listeners detach automatically when the component is destroyed.

Read the release breakdown & try the live demo:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx

#Angular #BrowserAPIs #Signals #SSR #TypeScript
