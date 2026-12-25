# 🧪 @angular-helpers/testing

Lightweight, zoneless-first Angular 20–22 component and signal testing utilities — `render()` with strongly typed `ComponentInputs<T>` / `ComponentOutputs<T>`, semantic DOM queries (`getByRole`, `getByText`, `getByLabelText`), `rerender()`, and async signal flush helpers.

---

## Quick Path

### 1. Installation

```bash
pnpm add -D @angular-helpers/testing
ng add @angular-helpers/testing
```

### 2. Rendering & Semantic Queries

```typescript
import { provideZonelessChangeDetection } from '@angular/core';
import { render } from '@angular-helpers/testing';
import { vi, expect, it } from 'vitest';
import { ProfileCardComponent } from './profile-card.component';

it('renders inputs, handles semantic queries, and emits typed outputs', async () => {
  const onSave = vi.fn<(id: string) => void>();

  const view = await render(ProfileCardComponent, {
    providers: [provideZonelessChangeDetection()],
    inputs: { name: 'Ada' },
    outputs: { saved: onSave },
  });

  expect(view.getByText('Ada')).toBeTruthy();
  view.getByRole('button', { name: 'Save' }).click();
  expect(onSave).toHaveBeenCalledWith('ada-1');

  await view.rerender({ name: 'Grace' });
  expect(view.getByText('Grace')).toBeTruthy();
});
```

---

## Core Primitives

| Primitive                                                        | Entry Point                       | Description                                                                                                        |
| :--------------------------------------------------------------- | :-------------------------------- | :----------------------------------------------------------------------------------------------------------------- |
| `render(component, options?)`                                    | `@angular-helpers/testing`        | Renders standalone components with typed `inputs`, `outputs`, and optional projection `template`.                  |
| `getByText` / `getByRole` / `getByLabelText`                     | `@angular-helpers/testing`        | Semantic, accessibility-friendly DOM queries on `RenderResult<T>`.                                                 |
| `rerender(inputs)`                                               | `@angular-helpers/testing`        | Updates signal inputs via `ComponentRef.setInput()` and stabilizes the fixture.                                    |
| `flushEffects()` / `createMockSignal()` / `withFlushedEffects()` | `@angular-helpers/testing`        | Signal testing utilities for creating mock signals and flushing pending Angular effects.                           |
| `provideMockService()` / `MockComponent()` / `MockPipe()`        | `@angular-helpers/testing`        | Runner-agnostic service spies (Vitest, Jest, Jasmine, or custom `spyFactory`), component, pipe, and browser mocks. |
| `provideMockRouter()` / `provideMockActivatedRoute()`            | `@angular-helpers/testing/router` | Optional secondary entry point for Angular Router and `ActivatedRoute` mocks (requires `@angular/router`).         |
| `MockControlValueAccessorComponent()`                            | `@angular-helpers/testing/forms`  | Optional secondary entry point for `ControlValueAccessor` component stubs (requires `@angular/forms`).             |

---

## Interactive Documentation & Demo

👉 **[Testing Docs](https://gaspar1992.github.io/angular-helpers/docs/testing)**
👉 **[Testing Live Demo](https://gaspar1992.github.io/angular-helpers/demo/testing)**

## License

MIT
