---
package: browser-web-apis
release: 22.10.0
lang: es
title: 'Signals seguros en SSR para Fullscreen, Notifications y Web Share en Angular 22'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx'
tags: ['Angular', 'BrowserAPIs', 'Signals', 'SSR', 'TypeScript']
---

Integrar APIs nativas del navegador como Fullscreen, Web Notifications o Web Share en aplicaciones Angular con SSR suele llenarte los componentes de comprobaciones `isPlatformBrowser()`, prefijos de navegador y listeners que hay que limpiar manualmente en `ngOnDestroy`.

En `@angular-helpers/browser-web-apis@22.10.0` añadimos tres primitivas `inject*()` basadas en Signals que resuelven detección de soporte, seguridad en SSR y limpieza automática con `DestroyRef`:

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
      {{ fullscreen.isFullscreen() ? 'Salir de pantalla completa' : 'Pantalla completa' }}
    </button>
    @if (webShare.isSupported()) {
      <button (click)="share()">Compartir</button>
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

Por qué encaja tan bien en Angular 22 zoneless:

- `isSupported()` e `isFullscreen()` son signals de solo lectura: la vista reacciona sin Zone.js.
- En el servidor devuelve `isSupported() === false` sin errores de `window` o `document`.
- Los listeners de `fullscreenchange` se desconectan automáticamente al destruir el componente.

Resumen completo del lanzamiento y demo interactiva:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx

#Angular #BrowserAPIs #Signals #SSR #TypeScript
