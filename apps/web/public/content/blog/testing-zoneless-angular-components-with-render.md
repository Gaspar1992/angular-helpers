---
title: 'Zoneless Angular 22 Component Testing with @angular-helpers/testing'
publishedAt: '2026-12-16'
tags: ['testing', 'angular', 'zoneless', 'signals', 'vitest', 'a11y']
package: 'testing'
excerpt: 'Write readable, accessibility-first tests for zoneless Angular 22 standalone components using render(), strongly typed ComponentOutputs<T>, semantic queries (getByRole, getByText, getByLabelText), and rerender().'
---

# Zoneless Angular 22 Component Testing with `@angular-helpers/testing`

Testing standalone, signal-driven Angular 22 components with raw `TestBed` often means repeating the same boilerplate in every spec: configuring `TestBed`, creating a fixture, calling `fixture.componentRef.setInput(...)`, subscribing to outputs manually, and querying elements with fragile CSS selectors.

`@angular-helpers/testing` eliminates that friction with a lightweight, zoneless-first `render()` API designed around TypeScript type safety and accessible DOM queries.

---

## 1. Typed `render()`, `ComponentInputs<T>`, and `ComponentOutputs<T>`

`render()` infers your component's signal inputs (`input()`, `model()`) and outputs (`output()`) directly from the component class. If you rename an input or change an output payload type, TypeScript catches the mismatch in your tests immediately:

```typescript
import { provideZonelessChangeDetection } from '@angular/core';
import { render, type ComponentOutputs } from '@angular-helpers/testing';
import { describe, expect, it, vi } from 'vitest';
import { ProfileCardComponent } from './profile-card.component';

describe('ProfileCardComponent', () => {
  it('renders inputs, queries by role, and emits typed outputs', async () => {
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

## 2. Accessibility-First Semantic Queries

Instead of coupling specs to `.btn-primary` or `data-test-id` attributes, `RenderResult<T>` exposes semantic queries:

- `getByRole(role, { name? })` — locates elements by implicit or explicit ARIA role (`button`, `link`, `textbox`, `checkbox`, `heading`, or custom `[role="..."]`) and optional accessible name (`aria-label` or text content).
- `getByText(text | RegExp)` — matches visible text nodes cleanly.
- `getByLabelText(label | RegExp)` — finds form controls by their associated `<label>` or `aria-label`.

Testing through semantic roles doubles as an accessibility smoke check: if a clickable `<div>` lacks `role="button"`, `getByRole('button')` fails right away.

---

## 3. Updating Signal Inputs with `rerender()`

In zoneless Angular, updating signal inputs requires `ComponentRef.setInput()` followed by fixture stabilization. `view.rerender(inputs)` wraps that sequence into a single `await`:

```typescript
await view.rerender({ name: 'Grace Hopper' });
expect(view.getByText('Grace Hopper')).toBeTruthy();
```

---

## 4. Signal & Browser Environment Helpers

Beyond `render()`, `@angular-helpers/testing` includes:

- `createSignalHarness()` and `flushMicrotasks()` for testing standalone signal compositions and `effect()` reactions.
- `mockBrowserApis()` for deterministic Vitest/jsdom mocks of `matchMedia`, observers, clipboard, and storage.
- `mockService()`, `mockRouter()`, and `mockHttp()` for lean unit test doubles.

---

## Getting Started

```bash
ng add @angular-helpers/testing
```

Read the complete API reference in the [Testing documentation](https://gaspar1992.github.io/angular-helpers/docs/testing) or try the [interactive Testing demo](https://gaspar1992.github.io/angular-helpers/demo/testing).
