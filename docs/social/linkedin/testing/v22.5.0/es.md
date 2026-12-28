---
package: testing
release: 22.5.0
lang: es
title: 'Spies agnósticos al runner, waitFor y subpaths aislados en @angular-helpers/testing@22.5.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/testing?utm_source=linkedin&utm_medium=social&utm_campaign=testing-v22.5.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/testing.png'
tags: ['Angular', 'Testing', 'Vitest', 'Zoneless', 'TypeScript']
---

Las utilidades compartidas de testing en Angular suelen romperse al migrar entre Jasmine, Jest y Vitest cuando importan estáticamente un runner concreto.

`@angular-helpers/testing@22.5.0` hace que los spies sean agnósticos al runner mediante `createMockSpy()`, amplía las consultas de `RenderResult` y `waitFor()`, y aísla los helpers de formularios y enrutado en `@angular-helpers/testing/forms` y `@angular-helpers/testing/router`:

```typescript
import { createMockSpy, render, waitFor } from '@angular-helpers/testing';

it('verifica UI accesible con spies agnósticos al runner', async () => {
  const onSubmit = createMockSpy();
  const view = await render(MyComponent);

  await waitFor(() => {
    expect(view.getByRole('button')).toBeTruthy();
  });

  onSubmit('submitted');
});
```

Mejoras clave en `v22.5.0`:

- `createMockSpy()` detecta automáticamente fábricas personalizadas, Vitest (`vi.fn`), Jest (`jest.fn`), Jasmine (`jasmine.createSpy`) o un fallback ligero sin dependencias.
- Los entry points aislados `/forms` y `/router` evitan arrastrar dependencias innecesarias en tests unitarios.
- `waitFor()` y las consultas semánticas de `RenderResult` simplifican pruebas zoneless en Angular 22.

Documentación de `@angular-helpers/testing`:
https://gaspar1992.github.io/angular-helpers/docs/testing?utm_source=linkedin&utm_medium=social&utm_campaign=testing-v22.5.0&utm_content=es

#Angular #Testing #Vitest #Zoneless #TypeScript
