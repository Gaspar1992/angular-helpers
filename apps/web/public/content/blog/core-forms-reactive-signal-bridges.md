---
title: 'Reactive Forms to Angular Signals Without Boilerplate: @angular-helpers/core/forms'
publishedAt: '2026-12-25'
tags: ['core', 'angular', 'forms', 'reactive-forms', 'signals', 'zoneless']
package: 'core'
spotlightImage: 'core-forms'
excerpt: 'Bridge FormControl, FormGroup, FormArray, and AbstractControl to readonly Angular Signals with controlValueSignal(), controlStatusSignal(), controlStateSignal(), and controlEventsSignal() from @angular-helpers/core/forms.'
---

# Reactive Forms to Angular Signals Without Boilerplate: `@angular-helpers/core/forms`

Most production Angular applications still rely on `@angular/forms` Reactive Forms (`FormControl`, `FormGroup`, `FormArray`, and `FormRecord`), while migrating component state and derived computations to Angular Signals. Bridging the two manually usually means wiring `toSignal(control.valueChanges, { initialValue: control.value })`, repeating `statusChanges`, missing disabled-field updates from `getRawValue()`, and forgetting `FormResetEvent` or `TouchedChangeEvent` transitions.

`@angular-helpers/core/forms` is a dedicated secondary entry point with an optional `@angular/forms` peer dependency. It exposes four focused signal primitives built on Angular's unified `AbstractControl.events` stream — initialized synchronously, zoneless-ready, and automatically cleaned up via `DestroyRef`.

---

## 1. Value & Status Signals: `controlValueSignal()` and `controlStatusSignal()`

`controlValueSignal()` synchronizes a readonly `Signal` with `control.value` (or `control.getRawValue()` when `{ raw: true }` is passed, including disabled controls) and updates on both `ValueChangeEvent` and `FormResetEvent`. `controlStatusSignal()` tracks `control.status` (`VALID`, `INVALID`, `PENDING`, `DISABLED`) with synchronous initialization:

```typescript
import { Component, computed } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { debouncedSignal } from '@angular-helpers/core';
import { controlStatusSignal, controlValueSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-profile-form',
  template: `
    <p>Status: {{ status() }}</p>
    <p>Debounced name: {{ debouncedName() }}</p>
    <p>Role (disabled): {{ rawValue().role }}</p>
  `,
})
export class ProfileFormComponent {
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    role: new FormControl({ value: 'editor', disabled: true }, { nonNullable: true }),
  });

  readonly rawValue = controlValueSignal(this.form, { raw: true });
  readonly status = controlStatusSignal(this.form);

  readonly debouncedName = debouncedSignal(
    computed(() => this.rawValue().name),
    250,
  );
}
```

### Why This Beats Manual `toSignal(control.valueChanges)`

- **Synchronous initial snapshot**: Reads `control.value` / `control.getRawValue()` and `control.status` immediately so there is no `undefined` flash on first paint or SSR.
- **Typed raw-value support**: Passing `{ raw: true }` preserves disabled descendant fields with strict TypeScript inference.
- **Custom equality & explicit injector**: Accepts `{ equal }` for structural comparisons and `{ injector }` when created outside a constructor or field initializer.

---

## 2. Full Reactive State & Event Streams: `controlStateSignal()` and `controlEventsSignal()`

When a component needs validity flags, interaction state, validation errors, and reset/submit counters without opening multiple subscriptions, `controlStateSignal()` bundles all of them behind a single `control.events` subscription. For custom analytics or audit hooks, `controlEventsSignal()` exposes the latest `ControlEvent` directly as a readonly signal:

```typescript
import { Component, computed } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { controlEventsSignal, controlStateSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-account-settings',
  template: `
    <p>Valid: {{ state.valid() }} · Dirty: {{ state.dirty() }} · Touched: {{ state.touched() }}</p>
    <p>Submits: {{ state.submittedCount() }} · Resets: {{ state.resetCount() }}</p>
    <p>Summary: {{ summary() }}</p>
  `,
})
export class AccountSettingsComponent {
  readonly form = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
  });

  readonly state = controlStateSignal(this.form);
  readonly latestEvent = controlEventsSignal(this.form);

  readonly summary = computed(() => {
    const eventName = this.latestEvent()?.constructor.name ?? 'none';
    return `${this.state.status()} (last event: ${eventName})`;
  });
}
```

`controlStateSignal()` exposes `value`, `rawValue`, `status`, `valid`, `invalid`, `pending`, `disabled`, `enabled`, `dirty`, `pristine`, `touched`, `untouched`, `errors`, `resetCount`, and `submittedCount` — all as readonly signals with automatic `DestroyRef` teardown.

---

## 3. Isolated Secondary Entry Point for Clean Tree-Shaking

Because `@angular-helpers/core/forms` lives in its own secondary entry point with `@angular/forms` declared as an optional peer dependency (`^20.0.0 || ^21.0.0 || ^22.0.0`), apps that only use `@angular-helpers/core` signal utilities never bundle forms code, while Reactive Forms teams get strict TypeScript support across Angular 20, 21, and 22 LTS.

Explore the full API reference in the [Core documentation](https://gaspar1992.github.io/angular-helpers/docs/core/control-value-signal) or try the [interactive Core demo](https://gaspar1992.github.io/angular-helpers/demo/core).
