import type { ServiceDoc } from '../../models/doc-meta.model';

export const AI_FORMS_SERVICES: ServiceDoc[] = [
  {
    id: 'ai-forms',
    name: 'Angular Forms Primitives',
    apiName: '@angular-helpers/ai/forms',
    symbolKind: 'utility',
    description:
      'Optional secondary entry point (`@angular-helpers/ai/forms`) providing signal-first AI primitives for Angular Reactive Forms and Signal Forms: `injectAiFormAutofill` for streaming dirty-protected autofill with staged preview, `FormArray` factories, selective apply, revert snapshots, and schema error mapping; `injectAiFieldCompletion` for debounced abortable inline suggestions; and `createAiAsyncValidator` / `createAiSignalFormValidator` for debounced semantic validation.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/forms',
    releaseChannel: 'next',
    category: 'prompt-api',
    ssrSupport: 'ssr-noop',
    related: ['inject-structured-object', 'ai-resource', 'provide-ai', 'with-fallback-provider'],
    methods: [
      {
        name: 'injectAiFormAutofill',
        signature:
          'injectAiFormAutofill<const Schema extends AiSchema, TForm extends AiFormTarget<InferAiSchema<Schema>>>(options: AiFormAutofillOptions<Schema, TForm>): AiFormAutofillHandle<InferAiSchema<Schema>>',
        description:
          'Streams `DeepPartial<T>` previews on top of `injectStructuredObject()` into a Reactive `FormGroup` or Signal Form target with `preserveDirty: true` by default, optional `arrayItemFactories` for `FormArray` resizing, staged preview, selective `apply()`, one-step `revert()` snapshots, and path-indexed `AiSchemaValidationError` mapping.',
        returns: 'AiFormAutofillHandle<InferAiSchema<Schema>>',
      },
      {
        name: 'injectAiFieldCompletion',
        signature:
          'injectAiFieldCompletion<T = string>(options: AiFieldCompletionOptions<T>): AiFieldCompletionHandle',
        description:
          'Streams debounced, abortable inline field suggestions on top of `aiResource()` for a Reactive `AbstractControl`, Signal Form field, or `WritableSignal`, exposing a dismissible `suggestion()` signal and explicit `accept()` / `dismiss()` actions.',
        returns: 'AiFieldCompletionHandle',
      },
      {
        name: 'createAiAsyncValidator',
        signature:
          'createAiAsyncValidator<T = unknown>(options: AiAsyncValidatorOptions<T>): AsyncValidatorFn',
        description:
          'Creates a debounced, abortable Angular `AsyncValidatorFn` that waits for initial provider availability probes within `availabilityTimeoutMs`, evaluates semantic criteria, and returns standard Angular `ValidationErrors` when invalid.',
        returns: 'AsyncValidatorFn',
      },
      {
        name: 'createAiSignalFormValidator',
        signature:
          'createAiSignalFormValidator<T = unknown>(options: AiSignalFormAsyncValidatorOptions<T>): AiSignalFormAsyncValidatorFn<T>',
        description:
          'Creates a debounced, abortable semantic AI async validator for Angular Signal Forms (accepting an `AiSignalFormField`, `FieldContext`-compatible object, or plain `Signal`) without statically importing `@angular/forms/signals`, resolving to an `AiSignalFormValidationError` when invalid or `null` when valid.',
        returns: 'AiSignalFormAsyncValidatorFn<T>',
      },
      {
        name: 'applyAiSchemaErrorsToForm',
        signature:
          'applyAiSchemaErrorsToForm<T>(target: AiFormTarget<T>, error: AiSchemaValidationError, errorKey?: string): { readonly fieldErrors: Readonly<Record<string, readonly AiSchemaValidationIssue[]>>; readonly clear: () => void }',
        description:
          'Maps `AiSchemaValidationError` issues onto matching Angular Reactive Form controls or Signal Form schema error stores by path without clobbering unrelated control errors.',
        returns:
          '{ readonly fieldErrors: Readonly<Record<string, readonly AiSchemaValidationIssue[]>>; readonly clear: () => void }',
      },
      {
        name: 'createAiSignalFormErrorBridge',
        signature: 'createAiSignalFormErrorBridge<T = unknown>(): AiSignalFormErrorBridge<T>',
        description:
          'Creates a structural Angular 21–22 Signal Forms schema error bridge exposing `validateTree`, `validateField()`, `bind()`, `applySchemaError()`, and `clear()` so AI schema validation errors surface through native readonly `FieldState.errors()` signals without statically importing `@angular/forms/signals`.',
        returns: 'AiSignalFormErrorBridge<T>',
      },
      {
        name: 'groupAiSchemaIssuesByPath',
        signature:
          'groupAiSchemaIssuesByPath(error: AiSchemaValidationError): Readonly<Record<string, readonly AiSchemaValidationIssue[]>>',
        description:
          'Groups `AiSchemaValidationError.issues` into a dot-delimited path map (using `""` for root-level issues).',
        returns: 'Readonly<Record<string, readonly AiSchemaValidationIssue[]>>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import {
  createAiAsyncValidator,
  injectAiFieldCompletion,
  injectAiFormAutofill,
} from '@angular-helpers/ai/forms';

const PROFILE_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    bio: { type: 'string' },
  },
  required: ['name', 'bio'],
} as const;

@Component({
  selector: 'app-ai-profile-form',
  imports: [ReactiveFormsModule],
  template: \`
    <form [formGroup]="form" aria-label="AI-assisted profile form">
      <div>
        <label for="profile-name">Full Name</label>
        <input id="profile-name" type="text" formControlName="name" placeholder="Elena Vance" />
      </div>

      <div>
        <label for="profile-bio">Professional Bio</label>
        <textarea
          id="profile-bio"
          rows="3"
          formControlName="bio"
          aria-describedby="profile-bio-status"
          placeholder="Describe your Angular experience..."
        ></textarea>

        <div id="profile-bio-status" aria-live="polite">
          @if (form.controls.bio.pending) {
            <p role="status">Validating bio semantics…</p>
          } @else if (bioSemanticError(); as reason) {
            <p role="alert">{{ reason }}</p>
          }
        </div>

        @if (bioCompletion.hasSuggestion()) {
          <div role="status" aria-live="polite">
            <p>Suggestion: {{ bioCompletion.suggestion() }}</p>
            <button type="button" (click)="bioCompletion.accept()">Accept suggestion</button>
            <button type="button" (click)="bioCompletion.dismiss()">Dismiss</button>
          </div>
        }
      </div>

      <div>
        <button
          type="button"
          (click)="autofillProfile()"
          [disabled]="autofill.isLoading()"
        >
          {{ autofill.isLoading() ? 'Streaming preview…' : 'Autofill from notes' }}
        </button>

        @if (autofill.hasPreview()) {
          <button type="button" (click)="autofill.apply()">Apply preview</button>
          <button type="button" (click)="autofill.discard()">Discard</button>
        }

        @if (autofill.canRevert()) {
          <button type="button" (click)="autofill.revert()">Revert</button>
        }
      </div>

      @if (autofill.preview(); as staged) {
        <section aria-live="polite">
          <h3>Staged Autofill Preview</h3>
          <p><strong>Name:</strong> {{ staged.name }}</p>
          <p><strong>Bio:</strong> {{ staged.bio }}</p>
        </section>
      }
    </form>
  \`,
})
export class AiProfileFormComponent {
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true }),
    bio: new FormControl('', {
      nonNullable: true,
      asyncValidators: [
        createAiAsyncValidator({
          criteria: 'Must be a professional bio without personal phone numbers.',
        }),
      ],
    }),
  });

  readonly autofill = injectAiFormAutofill({
    form: this.form,
    schema: PROFILE_SCHEMA,
  });

  readonly bioCompletion = injectAiFieldCompletion({
    control: this.form.controls.bio,
    buildPrompt: (val) => \`Suggest a concise continuation for this bio: \${val}\`,
  });

  bioSemanticError(): string | null {
    const err = this.form.controls.bio.errors?.['aiSemantic'] as { reason?: string } | undefined;
    return err?.reason ?? null;
  }

  async autofillProfile(): Promise<void> {
    await this.autofill.autofill(
      'Staff Angular engineer Elena Vance specializing in zoneless signals and on-device AI.',
    );
  }
}`,
    browserSupport: 'Angular 20–22 with @angular/forms (optional peer dependency)',
    requiresSecureContext: false,
    notes: [
      '`@angular/forms` is declared as an optional peer dependency so consumers of `@angular-helpers/ai` without Angular Forms incur zero bundle overhead.',
      'Preserves Chrome user-gesture rules by never auto-downloading models inside constructors or effects.',
      'Dirty-field protection (`preserveDirty: true`) is enabled by default in `injectAiFormAutofill()`.',
    ],
    guides: [
      {
        title: 'Dirty-Protected Autofill, Inline Completion & Semantic Validation',
        description:
          'Combine `injectAiFormAutofill()`, `injectAiFieldCompletion()`, and `createAiAsyncValidator()` in a single Reactive Form with staged previews, selective field apply, one-step revert snapshots, and accessible validation feedback.',
        files: [
          {
            name: 'speaker-profile-form.component.ts',
            language: 'ts',
            content: `import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  createAiAsyncValidator,
  injectAiFieldCompletion,
  injectAiFormAutofill,
} from '@angular-helpers/ai/forms';

const SPEAKER_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    bio: { type: 'string' },
  },
  required: ['name', 'bio'],
} as const;

@Component({
  selector: 'app-speaker-profile-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  templateUrl: './speaker-profile-form.component.html',
})
export class SpeakerProfileFormComponent {
  readonly notes = signal(
    'Maya Chen — Principal Angular architect focused on zoneless change detection and accessible design systems.',
  );

  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    bio: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
      asyncValidators: [
        createAiAsyncValidator({
          criteria: 'Must be a concise professional bio without phone numbers or private emails.',
          debounceMs: 350,
        }),
      ],
    }),
  });

  readonly autofill = injectAiFormAutofill({
    form: this.form,
    schema: SPEAKER_SCHEMA,
    preserveDirty: true,
    mode: 'preview',
  });

  readonly bioCompletion = injectAiFieldCompletion({
    control: this.form.controls.bio,
    applyMode: 'append',
    buildPrompt: (value) => \`Suggest a concise continuation for this bio: \${value}\`,
  });

  semanticReason(): string | null {
    const err = this.form.controls.bio.errors?.['aiSemantic'] as { reason?: string } | undefined;
    return err?.reason ?? null;
  }

  async generatePreview(): Promise<void> {
    await this.autofill.autofill(this.notes());
  }
}`,
          },
          {
            name: 'speaker-profile-form.component.html',
            language: 'html',
            content: `<form [formGroup]="form" aria-label="Speaker profile">
  <label for="speaker-name">Name</label>
  <input id="speaker-name" type="text" formControlName="name" />

  <label for="speaker-bio">Bio</label>
  <textarea
    id="speaker-bio"
    rows="3"
    formControlName="bio"
    aria-describedby="speaker-bio-feedback"
  ></textarea>

  <div id="speaker-bio-feedback" aria-live="polite">
    @if (form.controls.bio.pending) {
      <p role="status">Checking bio semantics…</p>
    } @else if (semanticReason(); as reason) {
      <p role="alert">{{ reason }}</p>
    }
  </div>

  @if (bioCompletion.hasSuggestion()) {
    <div role="status" aria-live="polite">
      <p>{{ bioCompletion.suggestion() }}</p>
      <button type="button" (click)="bioCompletion.accept()">Accept</button>
      <button type="button" (click)="bioCompletion.dismiss()">Dismiss</button>
    </div>
  }

  <div>
    <button type="button" (click)="generatePreview()" [disabled]="autofill.isLoading()">
      Generate Autofill Preview
    </button>
    @if (autofill.hasPreview()) {
      <button type="button" (click)="autofill.apply()">Apply Non-Dirty Fields</button>
      <button type="button" (click)="autofill.discard()">Discard Preview</button>
    }
    @if (autofill.canRevert()) {
      <button type="button" (click)="autofill.revert()">Revert Last Apply</button>
    }
  </div>
</form>`,
          },
        ],
      },
    ],
  },
];
