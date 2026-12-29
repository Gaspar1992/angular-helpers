---
title: 'APIs del navegador orientadas a Signals en Angular con @angular-helpers/browser-web-apis'
publishedAt: '2026-12-24'
lang: 'es'
tags: ['browser-web-apis', 'angular', 'signals', 'clipboard', 'geolocation']
package: 'browser-web-apis'
excerpt: 'Usa primitivas inject* seguras para SSR y zoneless en @angular-helpers/browser-web-apis para portapapeles, geolocalización, batería y Wake Lock con limpieza automática vía DestroyRef.'
---

# APIs del navegador orientadas a Signals en Angular con `@angular-helpers/browser-web-apis`

Consumir APIs nativas del navegador en Angular suele exigir comprobar `isPlatformBrowser`, validar disponibilidad de funciones en `navigator`, registrar listeners manualmente y limpiarlos en `ngOnDestroy`. En aplicaciones zoneless y con SSR, cualquier descuido provoca errores en servidor o fugas de memoria.

`@angular-helpers/browser-web-apis` ofrece primitivas `inject*` orientadas a Signals para APIs del navegador como portapapeles, geolocalización, estado de batería y Screen Wake Lock, todas listas para Angular 20–22 y con limpieza automática ligada a `DestroyRef`.

---

## 1. Portapapeles, geolocalización, batería y Wake Lock con primitivas `inject*`

Cada primitiva devuelve un objeto `*Ref` con señales de solo lectura para el estado reactivo y métodos imperativos para las acciones del usuario:

```typescript
import { Component } from '@angular/core';
import {
  injectBattery,
  injectClipboard,
  injectGeolocation,
  injectWakeLock,
} from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-device-status',
  template: `
    <p>Portapapeles disponible: {{ clipboard.isSupported() }}</p>
    <p>Batería: {{ battery.info()?.level ?? 'N/D' }}</p>
    <p>Wake Lock activo: {{ wake.active() }}</p>
    <button type="button" (click)="copyToken()">Copiar enlace</button>
    <button type="button" (click)="startKiosk()">Mantener pantalla activa</button>
  `,
})
export class DeviceStatusComponent {
  readonly clipboard = injectClipboard();
  readonly geo = injectGeolocation({ watch: true });
  readonly battery = injectBattery();
  readonly wake = injectWakeLock();

  copyToken = () => this.clipboard.writeText('https://gaspar1992.github.io/angular-helpers/es');
  startKiosk = () => this.wake.request();
}
```

### Contrato de señales y acciones por primitiva

- `injectClipboard()` → `{ text, error, busy, isSupported, writeText, readText }`
- `injectGeolocation(opts?)` → `{ position, error, watching, isSupported, watch, stop, getCurrent }`
- `injectBattery()` → `{ info, error, isSupported, refresh }`
- `injectWakeLock()` → `{ active, error, isSupported, request, release }`

---

## 2. Seguridad en SSR y limpieza determinista

Cada primitiva verifica `isPlatformBrowser` e `isSupported` antes de tocar objetos globales del navegador. Durante el renderizado en servidor, `isSupported()` devuelve `false`, las señales mantienen sus valores iniciales y las llamadas imperativas se detienen de forma segura sin lanzar excepciones.

Al destruirse el componente o inyector:

- `injectGeolocation` detiene automáticamente `watchPosition`.
- `injectBattery` elimina los listeners de `BatteryManager`.
- `injectWakeLock` libera el sentinel activo.
- `injectClipboard` ignora resultados que lleguen después de la destrucción.

---

## 3. Puntos de entrada secundarios para bundles mínimos

Además de los re-exports desde el punto de entrada raíz, `@angular-helpers/browser-web-apis` agrupa sus utilidades por dominio (`/clipboard`, `/sensors`, `/observers`, `/media`, `/realtime`, `/hardware`, `/dom`, `/a11y`) para que tu aplicación importe únicamente las APIs que utiliza.

Explora todas las primitivas y demos en la [documentación de Browser Web APIs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis).
