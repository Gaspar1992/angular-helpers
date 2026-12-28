---
package: browser-web-apis
release: 22.12.0
lang: es
title: 'Signals de teclado, presets de breakpoints y entry points de dominio en @angular-helpers/browser-web-apis@22.12.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.12.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/browser-web-apis.png'
tags: ['Angular', 'Angular22', 'WebAPIs', 'Signals', 'TypeScript']
---

Gestionar atajos de teclado, teclas modificadoras y breakpoints responsivos en apps zoneless de Angular suele repartir `window.addEventListener` y suscripciones `matchMedia` difíciles de limpiar.

`@angular-helpers/browser-web-apis@22.12.0` añade primitivas de teclado y breakpoints basadas en signals, entry points de dominio tree-shakable (`/dom`, `/sensors`, `/observers`, `/media`, `/clipboard`, `/realtime`, `/hardware`, `/router`, `/common`) y migración automática con `ng update` (`v22-12-0`):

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
    <p>Vista: {{ isDesktop() ? 'Escritorio' : 'Compacta' }}</p>
    <p>Bloq Mayús: {{ capsLock() ? 'Activo' : 'Inactivo' }}</p>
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

Ventajas en producción:

- `injectKeyStroke()`, `injectMagicKeys()` e `injectKeyModifier()` se limpian automáticamente con `DestroyRef` y son seguros en SSR.
- `injectBreakpoints()` incluye presets `BREAKPOINTS_TAILWIND`, `BREAKPOINTS_BOOTSTRAP` y `BREAKPOINTS_MATERIAL` con helpers de rango.
- Ejecuta `ng update @angular-helpers/browser-web-apis` para migrar imports a los nuevos entry points automáticamente.

Documentación de `@angular-helpers/browser-web-apis`:
https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.12.0&utm_content=es

#Angular #Angular22 #WebAPIs #Signals #TypeScript
