---
package: testing
release: 22.4.0
lang: es
title: 'Tests en Angular 22 zoneless con render() tipado, getByRole y rerender()'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/testing-zoneless-angular-components-with-render?utm_source=linkedin&utm_medium=social&utm_campaign=testing-v22.4.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/testing.png'
tags: ['Angular', 'Testing', 'Vitest', 'Zoneless', 'Accesibilidad']
---

Escribir specs con `TestBed` puro para componentes zoneless en Angular 22 suele llenar los archivos de boilerplate: llamadas manuales a `fixture.componentRef.setInput()`, suscripciones sin tipado a outputs y selectores CSS frágiles.

`@angular-helpers/testing@22.4.0` ofrece un helper `render()` ligero y zoneless-first con `ComponentOutputs<T>` tipado, consultas semánticas de accesibilidad (`getByRole`, `getByText`, `getByLabelText`), `rerender()` y compatibilidad alineada para Angular 20–22:

```typescript
import { provideZonelessChangeDetection } from '@angular/core';
import { render, type ComponentOutputs } from '@angular-helpers/testing';
import { expect, it, vi } from 'vitest';
import { ProfileCardComponent } from './profile-card.component';

it('renderiza inputs, consulta por rol y emite outputs tipados', async () => {
  const onSave = vi.fn<(id: string) => void>();
  const outputs: ComponentOutputs<ProfileCardComponent> = { saved: onSave };

  const view = await render(ProfileCardComponent, {
    providers: [provideZonelessChangeDetection()],
    inputs: { name: 'Ada Lovelace' },
    outputs,
  });

  expect(view.getByText('Ada Lovelace')).toBeTruthy();
  view.getByRole('button', { name: 'Save' }).click();
  expect(onSave).toHaveBeenCalledWith('ada-1');

  await view.rerender({ name: 'Grace Hopper' });
  expect(view.getByText('Grace Hopper')).toBeTruthy();
});
```

Por qué mejora tus tests:

- Validación en tiempo de compilación para `inputs` y `outputs` de Signals.
- `getByRole('button', { name: 'Save' })` comprueba accesibilidad real en lugar de clases CSS.
- `await view.rerender(...)` ejecuta `setInput()` y estabiliza el fixture zoneless en una sola línea.

Guía completa y patrones para probar Signals:
https://gaspar1992.github.io/angular-helpers/blog/testing-zoneless-angular-components-with-render?utm_source=linkedin&utm_medium=social&utm_campaign=testing-v22.4.0&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/testing?utm_source=linkedin&utm_medium=social&utm_campaign=testing-v22.4.0&utm_content=es

#Angular #Testing #Vitest #Zoneless #Accesibilidad
