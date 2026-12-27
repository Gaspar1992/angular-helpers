---
package: testing
release: 22.4.0
lang: en
title: 'Testing zoneless Angular 22 components with typed render(), getByRole, and rerender()'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/testing-zoneless-angular-components-with-render?utm_source=linkedin&utm_medium=social&utm_campaign=testing-v22.4.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/testing.png'
tags: ['Angular', 'Testing', 'Vitest', 'Zoneless', 'Accessibility']
---

Raw `TestBed` specs for zoneless Angular 22 components often accumulate boilerplate: manual `fixture.componentRef.setInput()`, untyped output spies, and brittle CSS selectors.

`@angular-helpers/testing@22.4.0` gives you a focused, zoneless-first `render()` helper with strongly typed `ComponentOutputs<T>`, semantic accessibility queries (`getByRole`, `getByText`, `getByLabelText`), `rerender()`, and aligned Angular 20–22 peer dependencies:

```typescript
import { provideZonelessChangeDetection } from '@angular/core';
import { render, type ComponentOutputs } from '@angular-helpers/testing';
import { expect, it, vi } from 'vitest';
import { ProfileCardComponent } from './profile-card.component';

it('renders inputs, queries by role, and emits typed outputs', async () => {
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

Why teams adopt this style:

- Compile-time checks on both signal `inputs` and `outputs` — renames fail fast in TypeScript.
- `getByRole('button', { name: 'Save' })` verifies real accessible semantics instead of CSS classes.
- `await view.rerender(...)` handles `setInput()` and zoneless fixture stabilization in one line.

Full guide & signal testing patterns:
https://gaspar1992.github.io/angular-helpers/blog/testing-zoneless-angular-components-with-render?utm_source=linkedin&utm_medium=social&utm_campaign=testing-v22.4.0&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/testing?utm_source=linkedin&utm_medium=social&utm_campaign=testing-v22.4.0&utm_content=en

#Angular #Testing #Vitest #Zoneless #Accessibility
