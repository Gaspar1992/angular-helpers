---
title: 'Pruebas de componentes Angular 22 zoneless con @angular-helpers/testing'
publishedAt: '2026-12-30'
lang: 'es'
tags: ['testing', 'angular', 'zoneless', 'signals', 'vitest', 'a11y']
package: 'testing'
spotlightImage: 'testing'
excerpt: 'Escribe pruebas legibles y centradas en accesibilidad para componentes standalone de Angular 22 zoneless usando render(), ComponentOutputs<T> fuertemente tipado, consultas semánticas (getByRole, getByText, getByLabelText) y rerender().'
---

# Pruebas de componentes Angular 22 zoneless con `@angular-helpers/testing`

Probar componentes standalone de Angular 22 basados en Signals directamente con `TestBed` suele implicar repetir la misma ceremonia en cada spec: configurar `TestBed`, crear el fixture, invocar `fixture.componentRef.setInput(...)`, suscribirse manualmente a outputs y consultar el DOM con selectores CSS frágiles.

`@angular-helpers/testing` elimina esa fricción con una API `render()` ligera y pensada desde el inicio para aplicaciones zoneless, con tipado estricto en TypeScript y consultas DOM orientadas a accesibilidad.

---

## 1. `render()`, `ComponentInputs<T>` y `ComponentOutputs<T>` tipados

`render()` infiere las entradas basadas en Signals (`input()`, `model()`) y las salidas (`output()`) directamente desde la clase del componente. Si renombras un input o cambias el tipo de un output, TypeScript detecta el error en tus pruebas de inmediato:

```typescript
import { provideZonelessChangeDetection } from '@angular/core';
import { render, type ComponentOutputs } from '@angular-helpers/testing';
import { describe, expect, it, vi } from 'vitest';
import { ProfileCardComponent } from './profile-card.component';

describe('ProfileCardComponent', () => {
  it('renderiza entradas, consulta por rol y emite salidas tipadas', async () => {
    const onSave = vi.fn<(id: string) => void>();
    const outputs: ComponentOutputs<ProfileCardComponent> = {
      saved: onSave,
    };

    const view = await render(ProfileCardComponent, {
      providers: [provideZonelessChangeDetection()],
      inputs: { name: 'Ada Lovelace', role: 'Engineer' },
      outputs,
    });

    expect(view.getByText('Ada Lovelace')).toBeTruthy();

    view.getByRole('button', { name: 'Save' }).click();
    expect(onSave).toHaveBeenCalledWith('ada-1');
  });
});
```

---

## 2. Consultas semánticas orientadas a accesibilidad

En lugar de acoplar tus specs a clases como `.btn-primary` o atributos `data-test-id`, `RenderResult<T>` expone consultas semánticas:

- `getByRole(role, { name? })` — localiza elementos por rol ARIA implícito o explícito (`button`, `link`, `textbox`, `checkbox`, `heading` o `[role="..."]`) y nombre accesible opcional (`aria-label` o contenido de texto).
- `getByText(text | RegExp)` — busca nodos de texto visibles con claridad.
- `getByLabelText(label | RegExp)` — encuentra controles de formulario mediante su `<label>` asociado o `aria-label`.

Probar mediante roles semánticos actúa además como verificación temprana de accesibilidad: si un `<div>` clicable carece de `role="button"`, `getByRole('button')` falla al instante.

---

## 3. Actualización de entradas Signal con `rerender()`

En Angular zoneless, actualizar signal inputs requiere llamar a `ComponentRef.setInput()` seguido de la estabilización del fixture. `view.rerender(inputs)` encapsula esa secuencia en un único `await`:

```typescript
await view.rerender({ name: 'Grace Hopper' });
expect(view.getByText('Grace Hopper')).toBeTruthy();
```

---

## 4. Utilidades para Signals y entorno de navegador

Además de `render()`, `@angular-helpers/testing` incluye:

- `createSignalHarness()` y `flushMicrotasks()` para probar composiciones de Signals y reacciones de `effect()`.
- `mockBrowserApis()` para mocks deterministas en Vitest/jsdom de `matchMedia`, observadores, portapapeles y almacenamiento.
- `mockService()`, `mockRouter()` y `mockHttp()` para dobles de prueba ligeros en tests unitarios.

---

## Primeros pasos

```bash
ng add @angular-helpers/testing
```

Consulta la referencia completa en la [documentación de Testing](https://gaspar1992.github.io/angular-helpers/docs/testing) o prueba la [demo interactiva de Testing](https://gaspar1992.github.io/angular-helpers/demo/testing).
