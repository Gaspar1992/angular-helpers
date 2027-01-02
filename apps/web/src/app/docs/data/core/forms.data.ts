import type { ServiceDoc } from '../../models/doc-meta.model';

export const CORE_FORMS_SERVICES: ServiceDoc[] = [
  {
    id: 'control-value-signal',
    name: 'controlValueSignal',
    symbolKind: 'function',
    description:
      'Bridges an Angular Reactive Forms `AbstractControl` value (or raw value including disabled controls) to a strongly typed readonly `Signal<T>`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'forms',
    ssrSupport: 'ssr-safe',
    related: [
      'linked-control-value',
      'control-status-signal',
      'control-state-signal',
      'control-events-signal',
    ],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Initializes synchronously from control.value (or control.getRawValue() when raw: true).',
      'Supports custom ValueEqualityFn<T> via equal and explicit injection via { injector }.',
      'Automatically unsubscribes from AbstractControl.events on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'controlValueSignal',
        signature:
          'controlValueSignal<TValue, TRawValue>(control: AbstractControl<TValue, TRawValue>, options?: ControlValueSignalOptions<TValue | TRawValue>): Signal<TValue | TRawValue>',
        description:
          'Returns a readonly Signal synchronized with control.value or control.getRawValue().',
        returns: 'Signal<TValue | TRawValue>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl } from '@angular/forms';
import { controlValueSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-search-input',
  template: \`<p>Query: {{ query() }}</p>\`,
})
export class SearchInputComponent {
  readonly queryControl = new FormControl('', { nonNullable: true });
  readonly query = controlValueSignal(this.queryControl);
}`,
  },
  {
    id: 'linked-control-value',
    name: 'linkedControlValue',
    symbolKind: 'function',
    description:
      'Creates a bidirectional `WritableSignal<T>` synchronized with an Angular Reactive Forms `AbstractControl` value (or raw value including disabled controls).',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'forms',
    ssrSupport: 'ssr-safe',
    related: [
      'control-value-signal',
      'control-status-signal',
      'control-state-signal',
      'control-events-signal',
    ],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Initializes synchronously from control.value (or control.getRawValue() when raw: true).',
      'Calling .set() or .update() writes back synchronously via setValue (default) or patchValue (writeMode: "patch") with re-entrancy and equality guards.',
      'Supports emitEvent, onlySelf, custom ValueEqualityFn<T> via equal, explicit { injector }, and automatic DestroyRef cleanup.',
    ],
    methods: [
      {
        name: 'linkedControlValue',
        signature:
          'linkedControlValue<TValue, TRawValue>(control: AbstractControl<TValue, TRawValue>, options?: LinkedControlValueOptions<TValue | TRawValue>): WritableSignal<TValue | TRawValue>',
        description:
          'Returns a WritableSignal bidirectionally synchronized with control.value or control.getRawValue().',
        returns: 'WritableSignal<TValue | TRawValue>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl } from '@angular/forms';
import { linkedControlValue } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-linked-search',
  template: \`
    <p>Query: {{ query() }}</p>
    <button type="button" (click)="query.set('angular')">Set Angular</button>
  \`,
})
export class LinkedSearchComponent {
  readonly queryControl = new FormControl('', { nonNullable: true });
  readonly query = linkedControlValue(this.queryControl);
}`,
  },
  {
    id: 'control-status-signal',
    name: 'controlStatusSignal',
    symbolKind: 'function',
    description:
      'Bridges `AbstractControl.status` to a readonly `Signal<FormControlStatus>` initialized synchronously and updated on validation or disabled status changes.',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'forms',
    ssrSupport: 'ssr-safe',
    related: ['control-value-signal', 'control-state-signal', 'control-events-signal'],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Initializes synchronously from control.status and tracks VALID, INVALID, PENDING, and DISABLED transitions.',
      'Automatically unsubscribes on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'controlStatusSignal',
        signature:
          'controlStatusSignal(control: AbstractControl, options?: ControlStatusSignalOptions): Signal<FormControlStatus>',
        description: 'Returns a readonly Signal tracking the current FormControlStatus.',
        returns: 'Signal<FormControlStatus>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl, Validators } from '@angular/forms';
import { controlStatusSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-email-status',
  template: \`<span>Status: {{ status() }}</span>\`,
})
export class EmailStatusComponent {
  readonly email = new FormControl('', [Validators.required, Validators.email]);
  readonly status = controlStatusSignal(this.email);
}`,
  },
  {
    id: 'control-state-signal',
    name: 'controlStateSignal',
    symbolKind: 'function',
    description:
      'Exposes a complete readonly signal bundle (value, rawValue, status, validity/interaction flags, errors, resetCount, submittedCount) backed by a single `AbstractControl.events` subscription.',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'forms',
    ssrSupport: 'ssr-safe',
    related: ['control-value-signal', 'control-status-signal', 'control-events-signal'],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Uses a single AbstractControl.events subscription with computed() derived flags.',
      'Tracks resetCount and submittedCount in addition to value, rawValue, status, dirty/pristine, touched/untouched, and errors.',
    ],
    methods: [
      {
        name: 'controlStateSignal',
        signature:
          'controlStateSignal<TValue, TRawValue>(control: AbstractControl<TValue, TRawValue>, options?: ControlStateSignalOptions<TValue, TRawValue>): ControlStateSignal<TValue, TRawValue>',
        description:
          'Returns a readonly signal bundle for all reactive state properties of an AbstractControl.',
        returns: 'ControlStateSignal<TValue, TRawValue>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { controlStateSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-signup-summary',
  template: \`<p>Valid: {{ state.valid() }} · Dirty: {{ state.dirty() }}</p>\`,
})
export class SignupSummaryComponent {
  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  readonly state = controlStateSignal(this.form);
}`,
  },
  {
    id: 'control-events-signal',
    name: 'controlEventsSignal',
    symbolKind: 'function',
    description:
      'Exposes the latest `ControlEvent` emitted by `AbstractControl.events` as a readonly `Signal<ControlEvent<TValue> | undefined>`, initialized to `undefined`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'forms',
    ssrSupport: 'ssr-safe',
    related: ['control-value-signal', 'control-status-signal', 'control-state-signal'],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Initializes to undefined and updates on every ControlEvent emitted by AbstractControl.events.',
      'Automatically unsubscribes on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'controlEventsSignal',
        signature:
          'controlEventsSignal<TValue, TRawValue>(control: AbstractControl<TValue, TRawValue>, options?: ControlEventsSignalOptions): Signal<ControlEvent<TValue> | undefined>',
        description:
          'Returns a readonly Signal emitting the latest ControlEvent from control.events.',
        returns: 'Signal<ControlEvent<TValue> | undefined>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl } from '@angular/forms';
import { controlEventsSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-event-watcher',
  template: \`<p>Last event: {{ latestEvent()?.constructor?.name ?? 'none' }}</p>\`,
})
export class EventWatcherComponent {
  readonly control = new FormControl('');
  readonly latestEvent = controlEventsSignal(this.control);
}`,
  },
  {
    id: 'form-error-summary-signal',
    name: 'formErrorSummarySignal',
    symbolKind: 'function',
    description:
      'Collects structured, WCAG 2.2-ready validation error summaries from an Angular Reactive Forms `AbstractControl`, `FormGroup`, or `FormArray` into a `FormErrorSummarySignal` bundle with SSR-safe focus helpers.',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'forms',
    ssrSupport: 'ssr-safe',
    related: ['control-state-signal', 'control-status-signal', 'unsaved-changes-guard'],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Supports static or signal-driven visibility ("all" | "touched" | "dirty" | "submitted"), custom field labels, per-key message overrides, and FORM_ERROR_MESSAGES DI defaults.',
      'Exposes errors, count, hasErrors, firstError, submitted, focusControl(), and focusFirstError() on the returned FormErrorSummarySignal.',
      'Automatically unsubscribes from AbstractControl.events on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'formErrorSummarySignal',
        signature:
          'formErrorSummarySignal(control: AbstractControl, options?: FormErrorSummaryOptions): FormErrorSummarySignal',
        description:
          'Returns a FormErrorSummarySignal bundle exposing active validation error entries and focus helpers for control.',
        returns: 'FormErrorSummarySignal',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { formErrorSummarySignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-signup-errors',
  template: \`
    @if (summary.hasErrors()) {
      <ul role="alert">
        @for (item of summary.errors(); track item.path + item.key) {
          <li>{{ item.message }}</li>
        }
      </ul>
    }
  \`,
})
export class SignupErrorsComponent {
  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  readonly summary = formErrorSummarySignal(this.form, { visibility: 'touched' });
}`,
  },
  {
    id: 'unsaved-changes-guard',
    name: 'unsavedChangesGuard',
    symbolKind: 'function',
    description:
      'Tracks unsaved changes from an `AbstractControl`, `Signal<boolean>`, or predicate function, wires an SSR-safe `beforeunload` listener, and pairs with `createUnsavedChangesCanDeactivateGuard` for Angular Router route protection.',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'forms',
    ssrSupport: 'ssr-safe',
    related: ['form-error-summary-signal', 'control-state-signal', 'control-events-signal'],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms and @angular/router peer dependencies).',
      'Registers an SSR-safe browser beforeunload listener while dirty and cleans it up automatically via DestroyRef.',
      'Exposes dirty, canDeactivate(), markSaved(), and bypassOnce() on the returned UnsavedChangesGuard handle.',
    ],
    methods: [
      {
        name: 'unsavedChangesGuard',
        signature:
          'unsavedChangesGuard(source: UnsavedChangesSource, options?: UnsavedChangesGuardOptions): UnsavedChangesGuard',
        description:
          'Creates a reactive UnsavedChangesGuard handle tracking dirty state and browser beforeunload protection.',
        returns: 'UnsavedChangesGuard',
      },
      {
        name: 'createUnsavedChangesCanDeactivateGuard',
        signature:
          'createUnsavedChangesCanDeactivateGuard<T>(selector?: (component: T) => UnsavedChangesGuard | null | undefined, options?: UnsavedChangesCanDeactivateOptions<T>): CanDeactivateFn<T>',
        description:
          'Creates a functional Angular Router CanDeactivateFn that delegates to a component UnsavedChangesGuard.',
        returns: 'CanDeactivateFn<T>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import {
  createUnsavedChangesCanDeactivateGuard,
  unsavedChangesGuard,
} from '@angular-helpers/core/forms';

@Component({
  selector: 'app-profile-editor',
  template: \`<button type="button" (click)="save()">Save</button>\`,
})
export class ProfileEditorComponent {
  readonly form = new FormGroup({ name: new FormControl('', { nonNullable: true }) });
  readonly unsavedChangesGuard = unsavedChangesGuard(this.form);

  save(): void {
    this.unsavedChangesGuard.markSaved();
  }
}

export const profileCanDeactivate = createUnsavedChangesCanDeactivateGuard<ProfileEditorComponent>();`,
  },
];
