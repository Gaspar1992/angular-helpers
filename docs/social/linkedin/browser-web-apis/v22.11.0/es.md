---
package: browser-web-apis
release: 22.11.0
lang: es
title: 'APIs del navegador seguras en SSR y anuncios accesibles en Angular 22'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.11.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/browser-web-apis.png'
tags: ['Angular', 'BrowserAPIs', 'Signals', 'Accesibilidad', 'SSR', 'TypeScript']
---

Integrar APIs nativas del navegador como Geolocation, Fullscreen o anuncios ARIA en aplicaciones Angular con SSR suele llenarte los componentes de comprobaciones `isPlatformBrowser()`, listeners manuales y limpieza en `ngOnDestroy`.

En `@angular-helpers/browser-web-apis@22.11.0` eliminamos los wrappers deprecados heredados, añadimos soporte de `{ injector }` en los 43 helpers, incorporamos `BrowserApiError` estructurado y lanzamos el entry point dedicado `@angular-helpers/browser-web-apis/a11y`:

```typescript
import { Component, inject } from '@angular/core';
import { injectFullscreen, injectGeolocation } from '@angular-helpers/browser-web-apis';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-media-toolbar',
  template: `
    <button (click)="toggleFullscreen()">
      {{ fullscreen.isFullscreen() ? 'Salir de pantalla completa' : 'Pantalla completa' }}
    </button>
    @if (geo.isSupported()) {
      <button (click)="geo.getCurrentPosition()">Ubicar</button>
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
      this.fullscreen.isFullscreen()
        ? 'Modo pantalla completa activado'
        : 'Modo pantalla completa desactivado',
    );
  }
}
```

Por qué encaja tan bien en Angular 22 zoneless:

- `isSupported()` e `isFullscreen()` son signals de solo lectura: la vista reacciona sin Zone.js.
- En el servidor devuelve `isSupported() === false` sin errores de `window` o `document`.
- `@angular-helpers/browser-web-apis/a11y` mantiene los anuncios para lectores de pantalla tree-shakables y seguros en SSR.

Documentación completa de Browser Web APIs y referencia de API:
https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.11.0&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/browser-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.11.0&utm_content=es

#Angular #BrowserAPIs #Signals #Accesibilidad #SSR #TypeScript
