---
package: core
release: 22.9.0-forms
lang: es
title: 'Conecta Reactive Forms de Angular con Signals sin boilerplate de toSignal()'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-forms-reactive-signal-bridges?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-forms&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/core-forms.png'
tags: ['Angular', 'Angular22', 'Signals', 'ReactiveForms', 'TypeScript']
---

¿Sigues conectando `toSignal(control.valueChanges)` y `statusChanges` a mano en cada componente con Reactive Forms?

`@angular-helpers/core/forms` puentea `FormControl`, `FormGroup`, `FormArray` y `AbstractControl` hacia Signals de solo lectura sobre `AbstractControl.events` — con cuatro primitivas enfocadas (`controlValueSignal()`, `controlStatusSignal()`, `controlStateSignal()` y `controlEventsSignal()`), inicialización síncrona y limpieza automática vía `DestroyRef`:

```typescript
import { Component, computed } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { debouncedSignal } from '@angular-helpers/core';
import {
  controlEventsSignal,
  controlStateSignal,
  controlStatusSignal,
  controlValueSignal,
} from '@angular-helpers/core/forms';

@Component({
  selector: 'app-profile-editor',
  template: `
    <p>Estado: {{ status() }} (Válido: {{ state.valid() }}, Modificado: {{ state.dirty() }})</p>
    <p>Nombre con debounce: {{ debouncedName() }}</p>
  `,
})
export class ProfileEditorComponent {
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    role: new FormControl({ value: 'editor', disabled: true }, { nonNullable: true }),
  });

  readonly rawValue = controlValueSignal(this.form, { raw: true });
  readonly status = controlStatusSignal(this.form);
  readonly state = controlStateSignal(this.form);
  readonly latestEvent = controlEventsSignal(this.form);

  readonly debouncedName = debouncedSignal(
    computed(() => this.rawValue().name),
    250,
  );
}
```

Por qué elegir `@angular-helpers/core/forms`:

- Inicialización síncrona y soporte `{ raw: true }` para controles deshabilitados sin parpadeos `undefined`.
- Una única suscripción a `control.events` en `controlStateSignal()` para validez, dirty/touched, errores y contadores de submit/reset.
- Dependencia opcional de `@angular/forms` aislada en un punto de entrada secundario tree-shakable compatible con Angular 20, 21 y 22 LTS.

Guía completa y ejemplos:
https://gaspar1992.github.io/angular-helpers/blog/core-forms-reactive-signal-bridges?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-forms&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0-forms&utm_content=es

#Angular #Angular22 #Signals #ReactiveForms #TypeScript
