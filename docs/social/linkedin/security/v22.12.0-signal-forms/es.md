---
package: security
release: 22.12.0-signal-forms
lang: es
title: 'Validación segura para Signal Forms en Angular con strongPassword, hibpPassword y safeHtml'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/demo/security-signal-forms?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.12.0-signal-forms&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/security-signal-forms.png'
tags: ['Angular', 'Angular22', 'SignalForms', 'Security', 'TypeScript']
---

Validar formularios con Angular Signal Forms no debería obligarte a reescribir reglas de entropía de contraseñas, consultas de filtraciones y listas blancas de HTML en cada pantalla de registro.

`@angular-helpers/security/signal-forms` ofrece reglas diseñadas directamente sobre `@angular/forms/signals` — incluyendo `strongPassword()`, la validación asíncrona con k-anonimato `hibpPassword()` y `safeHtml()` segura en SSR:

```typescript
import { Component, signal } from '@angular/core';
import { FormField, form, required } from '@angular/forms/signals';
import { hibpPassword, safeHtml, strongPassword } from '@angular-helpers/security/signal-forms';

@Component({
  selector: 'app-secure-signup',
  imports: [FormField],
  template: `
    <input type="password" [formField]="signupForm.password" />
    <textarea [formField]="signupForm.bio"></textarea>
  `,
})
export class SecureSignupComponent {
  readonly model = signal({ password: '', bio: '' });

  readonly signupForm = form(this.model, (p) => {
    required(p.password);
    strongPassword(p.password, { minScore: 3 });
    hibpPassword(p.password, { debounceMs: 300 });
    safeHtml(p.bio);
  });
}
```

Por qué adoptar `@angular-helpers/security/signal-forms`:

- `strongPassword()` comparte el mismo motor de puntuación por entropía que `SecurityValidators` en Reactive Forms.
- `hibpPassword()` consulta Have I Been Pwned mediante k-anonimato con debounce integrado y comportamiento fail-open ante caídas de red.
- `safeHtml()` valida etiquetas y atributos permitidos en el navegador sin bloquear el renderizado SSR.

Prueba el playground interactivo de Signal Forms:
https://gaspar1992.github.io/angular-helpers/demo/security-signal-forms?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.12.0-signal-forms&utm_content=es

#Angular #Angular22 #SignalForms #Security #TypeScript
