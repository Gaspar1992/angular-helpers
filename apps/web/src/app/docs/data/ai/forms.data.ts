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
          'Maps `AiSchemaValidationError` issues onto matching Angular Reactive Form controls or structurally typed Signal Form fields by path without clobbering unrelated control errors.',
        returns:
          '{ readonly fieldErrors: Readonly<Record<string, readonly AiSchemaValidationIssue[]>>; readonly clear: () => void }',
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
import { FormControl, FormGroup } from '@angular/forms';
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
  template: '',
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
}`,
    browserSupport: 'Angular 20–22 with @angular/forms (optional peer dependency)',
    requiresSecureContext: false,
    notes: [
      '`@angular/forms` is declared as an optional peer dependency so consumers of `@angular-helpers/ai` without Angular Forms incur zero bundle overhead.',
      'Preserves Chrome user-gesture rules by never auto-downloading models inside constructors or effects.',
      'Dirty-field protection (`preserveDirty: true`) is enabled by default in `injectAiFormAutofill()`.',
    ],
  },
];
