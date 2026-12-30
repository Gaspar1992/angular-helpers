---
title: 'Reactive Forms con Angular Signals sin código repetitivo: @angular-helpers/core/forms'
publishedAt: '2026-12-25'
lang: 'es'
tags: ['core', 'angular', 'forms', 'reactive-forms', 'signals', 'zoneless']
package: 'core'
spotlightImage: 'core-forms'
excerpt: 'Conecta FormControl, FormGroup, FormArray y AbstractControl a Angular Signals de solo lectura con controlValueSignal(), controlStatusSignal(), controlStateSignal() y controlEventsSignal() de @angular-helpers/core/forms.'
---

# Reactive Forms con Angular Signals sin código repetitivo: `@angular-helpers/core/forms`

La mayoría de las aplicaciones Angular en producción siguen usando Reactive Forms de `@angular/forms` (`FormControl`, `FormGroup`, `FormArray` y `FormRecord`), mientras migran el estado de sus componentes y los cálculos derivados a Angular Signals. Hacer ese puente a mano suele implicar repetir `toSignal(control.valueChanges, { initialValue: control.value })`, duplicar suscripciones a `statusChanges`, olvidar los campos deshabilitados de `getRawValue()` o perder transiciones de `FormResetEvent` y `TouchedChangeEvent`.

`@angular-helpers/core/forms` es un punto de entrada secundario dedicado con `@angular/forms` como peer dependency opcional. Expone cuatro primitivas orientadas a Signals construidas sobre el flujo unificado `AbstractControl.events`, con inicialización síncrona, compatibilidad zoneless y limpieza automática mediante `DestroyRef`.

---

## 1. Señales de valor y estado: `controlValueSignal()` y `controlStatusSignal()`

`controlValueSignal()` sincroniza una `Signal` de solo lectura con `control.value` (o `control.getRawValue()` cuando se pasa `{ raw: true }`, incluyendo controles deshabilitados) y se actualiza tanto en `ValueChangeEvent` como en `FormResetEvent`. Por su parte, `controlStatusSignal()` sigue `control.status` (`VALID`, `INVALID`, `PENDING`, `DISABLED`) con inicialización síncrona:

```typescript
import { Component, computed } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { debouncedSignal } from '@angular-helpers/core';
import { controlStatusSignal, controlValueSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-profile-form',
  template: `
    <p>Estado: {{ status() }}</p>
    <p>Nombre con debounce: {{ debouncedName() }}</p>
    <p>Rol (deshabilitado): {{ rawValue().role }}</p>
  `,
})
export class ProfileFormComponent {
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    role: new FormControl({ value: 'editor', disabled: true }, { nonNullable: true }),
  });

  readonly rawValue = controlValueSignal(this.form, { raw: true });
  readonly status = controlStatusSignal(this.form);

  readonly debouncedName = debouncedSignal(
    computed(() => this.rawValue().name),
    250,
  );
}
```

### Por qué mejora el uso manual de `toSignal(control.valueChanges)`

- **Instantánea inicial síncrona**: lee `control.value` / `control.getRawValue()` y `control.status` desde el primer render, evitando valores `undefined` en SSR o en el primer pintado.
- **Soporte tipado de valores raw**: pasar `{ raw: true }` conserva los controles descendientes deshabilitados con inferencia estricta de TypeScript.
- **Igualdad personalizada e inyector explícito**: acepta `{ equal }` para comparaciones estructurales y `{ injector }` fuera del constructor o inicializadores de campo.

---

## 2. Estado reactivo completo y eventos: `controlStateSignal()` y `controlEventsSignal()`

Cuando un componente necesita banderas de validez, estado de interacción, errores de validación y contadores de envíos o reinicios sin abrir múltiples suscripciones, `controlStateSignal()` agrupa todo detrás de una sola suscripción a `control.events`. Para analítica o auditoría personalizada, `controlEventsSignal()` expone el último `ControlEvent` directamente como señal de solo lectura:

```typescript
import { Component, computed } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { controlEventsSignal, controlStateSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-account-settings',
  template: `
    <p>
      Válido: {{ state.valid() }} · Modificado: {{ state.dirty() }} · Tocado:
      {{ state.touched() }}
    </p>
    <p>Envíos: {{ state.submittedCount() }} · Reinicios: {{ state.resetCount() }}</p>
    <p>Resumen: {{ summary() }}</p>
  `,
})
export class AccountSettingsComponent {
  readonly form = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
  });

  readonly state = controlStateSignal(this.form);
  readonly latestEvent = controlEventsSignal(this.form);

  readonly summary = computed(() => {
    const eventName = this.latestEvent()?.constructor.name ?? 'none';
    return `${this.state.status()} (último evento: ${eventName})`;
  });
}
```

`controlStateSignal()` expone `value`, `rawValue`, `status`, `valid`, `invalid`, `pending`, `disabled`, `enabled`, `dirty`, `pristine`, `touched`, `untouched`, `errors`, `resetCount` y `submittedCount` como señales de solo lectura con limpieza automática vía `DestroyRef`.

---

## 3. Punto de entrada secundario aislado para tree-shaking

Al vivir en `@angular-helpers/core/forms` con `@angular/forms` como peer dependency opcional (`^20.0.0 || ^21.0.0 || ^22.0.0`), las aplicaciones que solo usan las utilidades de Signals de `@angular-helpers/core` nunca empaquetan código de formularios, mientras los equipos con Reactive Forms obtienen tipado estricto en Angular 20, 21 y 22 LTS.

Consulta la referencia completa en la [documentación de Core](https://gaspar1992.github.io/angular-helpers/docs/core/control-value-signal).
