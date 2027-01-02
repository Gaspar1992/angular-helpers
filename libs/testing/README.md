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
import { extendExpect } from '@angular-helpers/testing/matchers';
import { vi, expect, it } from 'vitest';
import { ProfileCardComponent } from './profile-card.component';

extendExpect(expect);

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

  expect(getByText('Ada')).toBeVisible();
  expect(queryByTestId('error-banner')).not.toBeInTheDocument();

  const saveButton = getByRole('button', { name: 'Save' });
  expect(saveButton).toBeEnabled();
  expect(saveButton).toHaveAccessibleName('Save');

  click(saveButton);
  expect(onSave).toHaveBeenCalledWith('ada-1');

  await waitFor(() => expect(queryByTestId('saving-spinner')).not.toBeInTheDocument());
  expect(await findByText('Saved')).toBeVisible();

  await rerender({ name: 'Grace' });
  expect(getByText('Grace')).toBeInTheDocument();
});
```

---

## Core Primitives

| Primitive                                                                      | Entry Point                         | Description                                                                                                                                                                                          |
| :----------------------------------------------------------------------------- | :---------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `render(component, options?)`                                                  | `@angular-helpers/testing`          | Renders standalone components with typed `inputs`, `outputs`, `componentProviders`, `importOverrides`, `childComponentOverrides`, and optional projection `template`.                                |
| `getBy*` / `queryBy*` / `getAllBy*` / `queryAllBy*` / `findBy*` / `findAllBy*` | `@angular-helpers/testing`          | Bound semantic queries on `RenderResult<T>` for `Text`, `Role`, `LabelText`, `TestId`, and `PlaceholderText`.                                                                                        |
| `click(target)` / `type(target, value)` / `fillForm(...)`                      | `@angular-helpers/testing`          | Element interaction helpers accepting CSS selectors or queried `HTMLElement` instances with automatic `detectChanges()`.                                                                             |
| `waitFor()` / `waitForElementToBeRemoved()`                                    | `@angular-helpers/testing`          | Change-detection-aware async polling helpers (`TestBed.tick()`) for zoneless and Zone.js tests.                                                                                                      |
| `rerender(inputs)`                                                             | `@angular-helpers/testing`          | Updates signal inputs via `ComponentRef.setInput()` and stabilizes the fixture.                                                                                                                      |
| `flushEffects()` / `createMockSignal()` / `withFlushedEffects()`               | `@angular-helpers/testing`          | Signal testing utilities for creating mock signals and flushing pending Angular effects.                                                                                                             |
| `provideMockService()` / `MockComponent()` / `MockPipe()`                      | `@angular-helpers/testing`          | Runner-agnostic service spies (Vitest, Jest, Jasmine, or custom `spyFactory`), component, pipe, and browser mocks.                                                                                   |
| `renderWithRouter()` / `provideMockRouter()` / `provideMockActivatedRoute()`   | `@angular-helpers/testing/router`   | Optional secondary entry point for standalone routed component rendering (`provideRouter` + `provideLocationMocks`) and Router / `ActivatedRoute` mocks (requires `@angular/router`).                |
| `MockControlValueAccessorComponent()`                                          | `@angular-helpers/testing/forms`    | Optional secondary entry point for `ControlValueAccessor` component stubs (requires `@angular/forms`).                                                                                               |
| `domMatchers` / `extendExpect(expect?)`                                        | `@angular-helpers/testing/matchers` | Optional zero-dependency secondary entry point providing Vitest- and Jest-compatible semantic DOM and WCAG 2.2 accessibility matchers (`toBeVisible`, `toBeDisabled`, `toHaveAccessibleName`, etc.). |

---

## Interactive Documentation & Demo

👉 **[Testing Docs](https://gaspar1992.github.io/angular-helpers/docs/testing)**
👉 **[Testing Live Demo](https://gaspar1992.github.io/angular-helpers/demo/testing)**

- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
