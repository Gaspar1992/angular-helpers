import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import {
  createAiAsyncValidator,
  injectAiFieldCompletion,
  injectAiFormAutofill,
} from '@angular-helpers/ai/forms';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { FocusHandoffDirective } from '../../../shared/directives/focus-handoff.directive';
import { AI_SNIPPETS } from '../ai.snippets';

const PROFILE_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    bio: { type: 'string' },
  },
  required: ['name', 'bio'],
} as const;

const AUTOFILL_PRESETS = [
  {
    label: 'Staff Angular Engineer',
    notes:
      'Elena Vance — Staff Angular engineer specializing in zoneless signals, accessible design systems, and on-device AI workflows.',
  },
  {
    label: 'Principal Frontend Architect',
    notes:
      'Marcus Rivera — Principal Angular architect leading multi-app migrations to signals and browser-native Web APIs.',
  },
] as const;

@Component({
  selector: 'app-ai-forms-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, ReactiveFormsModule, FocusHandoffDirective],
  host: { class: 'block' },
  template: `
    <div
      class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
      data-testid="ai-forms-workspace"
    >
      <!-- Left Card: Reactive Form with Autofill, Completion & Semantic Validation -->
      <div class="lg:col-span-7 min-w-0 flex flex-col">
        <app-demo-card class="h-full" [demo]="demo">
          <ng-container demo-badges>
            <span class="badge badge-sm badge-primary font-mono">@AI/FORMS</span>
          </ng-container>

          <form
            [formGroup]="form"
            class="flex-1 flex flex-col gap-4"
            aria-label="AI-assisted developer profile form"
            data-testid="ai-forms-widget"
          >
            <!-- Status bar -->
            <div
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-base-content/10 bg-base-200/50 px-3.5 py-2 text-xs"
            >
              <div class="flex items-center gap-2">
                <span
                  class="w-2 h-2 rounded-full"
                  [class.bg-success]="autofill.status() === 'ready'"
                  [class.bg-warning]="autofill.isLoading()"
                  [class.bg-error]="autofill.status() === 'error'"
                  aria-hidden="true"
                ></span>
                <span
                  class="font-mono font-semibold text-base-content"
                  data-testid="ai-forms-status"
                >
                  autofill: {{ autofill.status() }}
                </span>
              </div>
              <div class="flex items-center gap-2">
                <span class="badge badge-xs badge-outline font-mono">preserveDirty: true</span>
                <span class="badge badge-xs badge-primary font-mono">
                  {{ autofill.providerKind() }}
                </span>
              </div>
            </div>

            <!-- Source notes for autofill -->
            <div class="space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label
                  for="ai-forms-notes-input"
                  class="text-xs font-semibold text-base-content/80"
                >
                  Unstructured Profile Notes
                </label>
                <div class="flex flex-wrap gap-1.5">
                  @for (preset of presets; track preset.label) {
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost border border-border-control"
                      (click)="notes.set(preset.notes)"
                    >
                      {{ preset.label }}
                    </button>
                  }
                </div>
              </div>
              <textarea
                id="ai-forms-notes-input"
                rows="2"
                class="textarea textarea-bordered w-full text-sm"
                [value]="notes()"
                (input)="onNotesInput($event)"
                data-testid="ai-forms-notes"
              ></textarea>
              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  [attr.aria-disabled]="autofill.isLoading() ? 'true' : null"
                  (click)="runAutofill($event)"
                  data-testid="ai-forms-autofill-btn"
                >
                  {{ autofill.isLoading() ? 'Streaming preview…' : 'Stream Autofill Preview' }}
                </button>
                @if (autofill.hasPreview()) {
                  <button
                    type="button"
                    class="btn btn-sm btn-secondary"
                    [appFocusHandoff]="applyFocusTargets"
                    (click)="applyPreview()"
                    data-testid="ai-forms-apply-btn"
                  >
                    Apply Non-Dirty Fields
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    [appFocusHandoff]="autofillFocusTargets"
                    (click)="autofill.discard()"
                    data-testid="ai-forms-discard-btn"
                  >
                    Discard
                  </button>
                }
                @if (autofill.canRevert()) {
                  <button
                    type="button"
                    class="btn btn-sm btn-outline"
                    [appFocusHandoff]="autofillFocusTargets"
                    (click)="autofill.revert()"
                    data-testid="ai-forms-revert-btn"
                  >
                    Revert Snapshot
                  </button>
                }
              </div>
            </div>

            <!-- Name control -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <label for="ai-forms-name-input" class="text-xs font-semibold text-base-content/80">
                  Full Name
                </label>
                @if (form.controls.name.dirty) {
                  <span
                    class="badge badge-xs badge-warning font-mono"
                    data-testid="ai-forms-name-dirty-badge"
                  >
                    dirty (protected)
                  </span>
                }
              </div>
              <input
                id="ai-forms-name-input"
                type="text"
                autocomplete="name"
                formControlName="name"
                class="input input-bordered input-sm w-full"
                placeholder="Type manually to test dirty-field protection..."
                data-testid="ai-forms-name-input"
              />
            </div>

            <!-- Bio control with completion + async semantic validation -->
            <div class="space-y-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label for="ai-forms-bio-input" class="text-xs font-semibold text-base-content/80">
                  Professional Bio (semantic async validator)
                </label>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    class="btn btn-xs btn-ghost border border-border-control"
                    (click)="testValidBio()"
                    data-testid="ai-forms-valid-bio-btn"
                  >
                    Valid bio
                  </button>
                  <button
                    type="button"
                    class="btn btn-xs btn-ghost border border-border-control-error text-error"
                    (click)="testInvalidBio()"
                    data-testid="ai-forms-invalid-bio-btn"
                  >
                    Test phone violation
                  </button>
                  <button
                    type="button"
                    class="btn btn-xs btn-outline"
                    [attr.aria-disabled]="bioCompletion.isLoading() ? 'true' : null"
                    (click)="triggerCompletion($event)"
                    data-testid="ai-forms-complete-btn"
                  >
                    Suggest Continuation
                  </button>
                </div>
              </div>
              <textarea
                id="ai-forms-bio-input"
                rows="3"
                formControlName="bio"
                class="textarea textarea-bordered w-full text-sm"
                aria-describedby="ai-forms-bio-validation"
                [attr.aria-invalid]="bioSemanticError() !== null ? 'true' : null"
                placeholder="Describe your Angular experience (avoid personal phone numbers)..."
                data-testid="ai-forms-bio-input"
              ></textarea>

              <!-- Validation status live region -->
              <div
                id="ai-forms-bio-validation"
                aria-live="polite"
                class="min-h-6 text-xs"
                data-testid="ai-forms-validation-status"
              >
                @if (form.controls.bio.pending) {
                  <p role="status" class="text-warning font-medium">
                    Evaluating bio semantics via createAiAsyncValidator()…
                  </p>
                } @else if (bioSemanticError(); as reason) {
                  <p
                    role="alert"
                    class="text-error font-medium"
                    data-testid="ai-forms-semantic-error"
                  >
                    Semantic validation failed: {{ reason }}
                  </p>
                } @else if (form.controls.bio.value.trim().length > 0 && form.controls.bio.valid) {
                  <p
                    role="status"
                    class="text-success font-medium"
                    data-testid="ai-forms-semantic-valid"
                  >
                    Bio passes semantic validation.
                  </p>
                }
              </div>

              <!-- Inline completion banner -->
              @if (bioCompletion.hasSuggestion()) {
                <div
                  role="status"
                  aria-live="polite"
                  class="rounded-xl border border-primary/25 bg-primary/5 p-3 space-y-2 text-xs"
                  data-testid="ai-forms-completion-banner"
                >
                  <p class="font-semibold text-base-content">Inline suggestion:</p>
                  <p class="text-base-content/85">{{ bioCompletion.suggestion() }}</p>
                  <div class="flex gap-2">
                    <button
                      type="button"
                      class="btn btn-xs btn-primary"
                      [appFocusHandoff]="completionFocusTargets"
                      (click)="bioCompletion.accept()"
                      data-testid="ai-forms-accept-completion-btn"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost"
                      [appFocusHandoff]="completionFocusTargets"
                      (click)="bioCompletion.dismiss()"
                      data-testid="ai-forms-dismiss-completion-btn"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              }
            </div>
          </form>
        </app-demo-card>
      </div>

      <!-- Right Card: Staged Preview & Dirty-Field Protection Inspector -->
      <div class="lg:col-span-5 min-w-0 flex flex-col">
        <div
          class="card h-full bg-base-100 border border-base-content/10 shadow-sm p-5 flex flex-col gap-4"
          data-testid="ai-forms-inspector"
        >
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-bold text-base-content">Staged Preview &amp; Safety</h2>
            <span class="badge badge-xs badge-secondary font-mono">PREVIEW MODE</span>
          </div>

          <p class="text-xs text-base-content/75 leading-relaxed">
            <code>injectAiFormAutofill()</code> stages streamed <code>DeepPartial&lt;T&gt;</code>
            values before mutating controls. Any field you edit manually becomes
            <strong>dirty</strong> and is skipped automatically when applying previews.
          </p>

          <div
            class="rounded-xl border border-base-content/10 bg-base-200/40 p-3.5 space-y-2 text-xs"
            aria-live="polite"
            data-testid="ai-forms-staged-preview"
          >
            <div class="font-semibold text-base-content/80">Staged Autofill Preview</div>
            @if (autofill.preview(); as staged) {
              <dl class="space-y-1.5">
                <div>
                  <dt class="text-base-content/60 font-mono">name</dt>
                  <dd class="text-base-content font-medium">{{ staged.name ?? '—' }}</dd>
                </div>
                <div>
                  <dt class="text-base-content/60 font-mono">bio</dt>
                  <dd class="text-base-content">{{ staged.bio ?? '—' }}</dd>
                </div>
              </dl>
            } @else {
              <p class="text-base-content/60">
                Click <strong>Stream Autofill Preview</strong> to generate structured profile data.
              </p>
            }
          </div>

          @if (lastApplySummary(); as summary) {
            <div
              role="status"
              aria-live="polite"
              class="rounded-xl border border-base-content/10 bg-base-200/50 p-3 text-xs space-y-1"
              data-testid="ai-forms-apply-summary"
            >
              <div>
                <span class="font-semibold text-success">Applied:</span>
                {{ summary.applied.length > 0 ? summary.applied.join(', ') : 'none' }}
              </div>
              <div>
                <span class="font-semibold text-warning">Skipped (dirty):</span>
                {{ summary.skipped.length > 0 ? summary.skipped.join(', ') : 'none' }}
              </div>
            </div>
          }

          <div class="mt-auto pt-2 border-t border-base-content/10 flex justify-end">
            <button
              type="button"
              class="btn btn-xs btn-ghost"
              (click)="resetForm()"
              data-testid="ai-forms-reset-btn"
            >
              Reset Form &amp; Dirty State
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class AiFormsWidgetComponent {
  protected readonly demo = AI_SNIPPETS.forms;
  protected readonly presets = AUTOFILL_PRESETS;
  protected readonly applyFocusTargets: readonly string[] = [
    '[data-testid="ai-forms-revert-btn"]',
    '[data-testid="ai-forms-autofill-btn"]',
  ];
  protected readonly autofillFocusTargets: readonly string[] = [
    '[data-testid="ai-forms-autofill-btn"]',
  ];
  protected readonly completionFocusTargets: readonly string[] = [
    '#ai-forms-bio-input',
    '[data-testid="ai-forms-complete-btn"]',
  ];
  protected readonly notes = signal<string>(AUTOFILL_PRESETS[0].notes);
  protected readonly lastApplySummary = signal<{
    readonly applied: readonly string[];
    readonly skipped: readonly string[];
  } | null>(null);

  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true }),
    bio: new FormControl('', {
      nonNullable: true,
      asyncValidators: [
        createAiAsyncValidator({
          criteria: 'Must be a professional bio without personal phone numbers.',
          debounceMs: 120,
        }),
      ],
    }),
  });

  protected readonly autofill = injectAiFormAutofill({
    form: this.form,
    schema: PROFILE_SCHEMA,
    preserveDirty: true,
    mode: 'preview',
  });

  protected readonly bioCompletion = injectAiFieldCompletion({
    control: this.form.controls.bio,
    applyMode: 'append',
    debounceMs: 250,
    buildPrompt: (val) =>
      val.trim().length >= 3 ? `Suggest a concise continuation for this bio: ${val}` : undefined,
  });

  constructor() {
    void this.seedInitialPreview();
  }

  private async seedInitialPreview(): Promise<void> {
    try {
      await this.autofill.autofill(this.notes());
    } catch {
      // Handled reactively by autofill.error()
    }
  }

  protected onNotesInput(event: Event): void {
    this.notes.set((event.target as HTMLTextAreaElement).value);
  }

  protected bioSemanticError(): string | null {
    const err = this.form.controls.bio.errors?.['aiSemantic'] as { reason?: string } | undefined;
    return err?.reason ?? null;
  }

  protected async runAutofill(event?: Event): Promise<void> {
    if (this.autofill.isLoading()) {
      event?.preventDefault();
      return;
    }
    this.lastApplySummary.set(null);
    await this.autofill.autofill(this.notes());
  }

  protected applyPreview(): void {
    const result = this.autofill.apply();
    this.lastApplySummary.set({
      applied: result.appliedFields,
      skipped: result.skippedFields,
    });
  }

  protected testValidBio(): void {
    this.form.controls.bio.setValue(
      'Senior Angular engineer focused on zoneless signals and WCAG 2.2 accessibility.',
    );
    this.form.controls.bio.markAsDirty();
  }

  protected testInvalidBio(): void {
    this.form.controls.bio.setValue('Angular consultant — call me at 555-867-5309 for rates.');
    this.form.controls.bio.markAsDirty();
  }

  protected async triggerCompletion(event?: Event): Promise<void> {
    if (this.bioCompletion.isLoading()) {
      event?.preventDefault();
      return;
    }
    if (this.form.controls.bio.value.trim().length < 3) {
      this.form.controls.bio.setValue('Angular developer');
    }
    await this.bioCompletion.trigger();
  }

  protected resetForm(): void {
    this.form.reset({ name: '', bio: '' });
    this.autofill.clear();
    this.bioCompletion.dismiss();
    this.lastApplySummary.set(null);
  }
}
