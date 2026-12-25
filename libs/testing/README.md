# 🧪 @angular-helpers/testing

Lightweight, zoneless-first Angular 20–22 component and signal testing utilities — `render()` with strongly typed `ComponentInputs<T>` / `ComponentOutputs<T>`, Testing-Library-style DOM queries (`getBy*`, `queryBy*`, `getAllBy*`, `queryAllBy*`, `findBy*`, `findAllBy*`), `waitFor` / `waitForElementToBeRemoved`, element-targeted `click()` / `type()`, `rerender()`, and signal flush helpers.

---

## Quick Path

### 1. Installation

```bash
pnpm add -D @angular-helpers/testing
ng add @angular-helpers/testing
```

### 2. Rendering, Semantic Queries & Async Helpers

```typescript
import { provideZonelessChangeDetection } from '@angular/core';
import { render, waitFor } from '@angular-helpers/testing';
import { vi, expect, it } from 'vitest';
import { ProfileCardComponent } from './profile-card.component';

it('renders inputs, handles semantic queries, and emits typed outputs', async () => {
  const onSave = vi.fn<(id: string) => void>();

  const { getByText, getByRole, queryByTestId, findByText, click, rerender } = await render(
    ProfileCardComponent,
    {
      providers: [provideZonelessChangeDetection()],
      inputs: { name: 'Ada' },
      outputs: { saved: onSave },
    },
  );

  expect(getByText('Ada')).toBeTruthy();
  expect(queryByTestId('error-banner')).toBeNull();

  click(getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledWith('ada-1');

  await waitFor(() => expect(queryByTestId('saving-spinner')).toBeNull());
  expect(await findByText('Saved')).toBeTruthy();

  await rerender({ name: 'Grace' });
  expect(getByText('Grace')).toBeTruthy();
});
```

---

## Core Primitives

| Primitive                                                                      | Description                                                                                                              |
| :----------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| `render(component, options?)`                                                  | Renders standalone components with typed `inputs`, `outputs`, and optional projection `template`.                        |
| `getBy*` / `queryBy*` / `getAllBy*` / `queryAllBy*` / `findBy*` / `findAllBy*` | Bound semantic queries on `RenderResult<T>` for `Text`, `Role`, `LabelText`, `TestId`, and `PlaceholderText`.            |
| `click(target)` / `type(target, value)` / `fillForm(...)`                      | Element interaction helpers accepting CSS selectors or queried `HTMLElement` instances with automatic `detectChanges()`. |
| `waitFor()` / `waitForElementToBeRemoved()`                                    | Change-detection-aware async polling helpers (`TestBed.tick()`) for zoneless and Zone.js tests.                          |
| `rerender(inputs)`                                                             | Updates signal inputs via `ComponentRef.setInput()` and stabilizes the fixture.                                          |
| `flushEffects()` / `createMockSignal()` / `withFlushedEffects()`               | Signal testing utilities for creating mock signals and flushing pending Angular effects.                                 |
| `provideMockService()` / `MockComponent()` / `MockPipe()`                      | Service, component, and pipe mocking helpers (plus `provideBrowserApiMocks()` for browser DI token mocks).               |

---

## Interactive Documentation & Demo

👉 **[Testing Docs](https://gaspar1992.github.io/angular-helpers/docs/testing)**
👉 **[Testing Live Demo](https://gaspar1992.github.io/angular-helpers/demo/testing)**

## License

MIT
