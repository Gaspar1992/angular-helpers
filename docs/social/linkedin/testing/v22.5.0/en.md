---
package: testing
release: 22.5.0
lang: en
title: 'Runner-agnostic spies, waitFor, and isolated subpaths in @angular-helpers/testing@22.5.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/testing?utm_source=linkedin&utm_medium=social&utm_campaign=testing-v22.5.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/testing.png'
tags: ['Angular', 'Testing', 'Vitest', 'Zoneless', 'TypeScript']
---

Shared Angular test utilities often break when teams migrate between Jasmine, Jest, and Vitest because of hard-coded runner imports.

`@angular-helpers/testing@22.5.0` makes spies completely runner-agnostic with `createMockSpy()`, expands `RenderResult` queries and `waitFor()`, and isolates forms and router helpers into dedicated `@angular-helpers/testing/forms` and `@angular-helpers/testing/router` subpaths:

```typescript
import { createMockSpy, render, waitFor } from '@angular-helpers/testing';

it('verifies accessible UI with runner-agnostic spies', async () => {
  const onSubmit = createMockSpy();
  const view = await render(MyComponent);

  await waitFor(() => {
    expect(view.getByRole('button')).toBeTruthy();
  });

  onSubmit('submitted');
});
```

What improved in `v22.5.0`:

- `createMockSpy()` resolves custom spy factories, Vitest (`vi.fn`), Jest (`jest.fn`), Jasmine (`jasmine.createSpy`), or a zero-dependency fallback automatically.
- Isolated `/forms` and `/router` entry points prevent unused `@angular/forms` or `@angular/router` test imports from leaking into unit test bundles.
- Expanded `RenderResult` queries and `waitFor()` streamline zoneless Angular 22 assertions.

Explore `@angular-helpers/testing` docs:
https://gaspar1992.github.io/angular-helpers/docs/testing?utm_source=linkedin&utm_medium=social&utm_campaign=testing-v22.5.0&utm_content=en

#Angular #Testing #Vitest #Zoneless #TypeScript
