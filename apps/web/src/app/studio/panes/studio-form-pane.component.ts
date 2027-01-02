import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import {
  createAiAsyncValidator,
  injectAiFieldCompletion,
  injectAiFormAutofill,
} from '@angular-helpers/ai/forms';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import type { StudioReportSeverity } from '../studio.models';
import { StudioWorkspaceService } from '../studio-workspace.service';

const FIELD_REPORT_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    locationName: { type: 'string' },
    summary: { type: 'string' },
  },
  required: ['title', 'locationName', 'summary'],
} as const;

@Component({
  selector: 'app-studio-form-pane',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ScrollableRegionDirective],
  template: `
    <div class="flex h-full flex-col bg-base-100 text-base-content">
      <div
        class="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 bg-base-200 px-4 py-2.5"
      >
        <div>
          <h2 class="text-sm font-semibold m-0">AI Field Report</h2>
          <p class="text-xs text-base-content/75 m-0">
            Powered by <code>@angular-helpers/ai/forms</code> — autofill, completion &amp; semantic
            validation.
          </p>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="badge badge-xs badge-primary font-mono">{{ autofill.status() }}</span>
          <span class="badge badge-xs badge-outline font-mono">preserveDirty: true</span>
        </div>
      </div>

      <div appScrollableRegion class="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <section class="rounded-lg border border-base-300 bg-base-200 p-3 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label for="studio-report-source" class="text-xs font-semibold">
              Source Notes for AI Autofill
            </label>
            <div class="flex flex-wrap items-center gap-1.5">
              <label class="sr-only" for="studio-report-doc-picker"
                >Import notes from document</label
              >
              <select
                id="studio-report-doc-picker"
                class="select select-xs select-bordered bg-base-100"
                (change)="importFromDocument($any($event.target).value)"
              >
                <option value="">Pull from workspace doc…</option>
                @for (doc of workspace.docs(); track doc.id) {
                  <option [value]="doc.id">{{ doc.title }}</option>
                }
              </select>
            </div>
          </div>
          <textarea
            id="studio-report-source"
            rows="3"
            class="textarea textarea-bordered w-full text-xs bg-base-100"
            [value]="sourceNotes()"
            (input)="sourceNotes.set($any($event.target).value)"
            placeholder="Paste field notes or pull from a workspace document…"
          ></textarea>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-xs btn-primary"
              [disabled]="autofill.isLoading() || !sourceNotes().trim()"
              (click)="runAutofill()"
            >
              Autofill Preview
            </button>
            <button
              type="button"
              class="btn btn-xs btn-outline"
              [disabled]="!autofill.preview()"
              (click)="autofill.apply()"
            >
              Apply Preview
            </button>
            <button
              type="button"
              class="btn btn-xs btn-ghost"
              [disabled]="!autofill.canRevert()"
              (click)="autofill.revert()"
            >
              Revert
            </button>
          </div>
          @if (autofill.preview(); as preview) {
            <div class="rounded border border-primary/30 bg-base-100 px-2.5 py-1.5 text-xs">
              <strong>Staged:</strong> {{ preview.title || '—' }} ·
              {{ preview.locationName || '—' }}
            </div>
          }
        </section>

        <form [formGroup]="form" class="space-y-3" (submit)="submitReport($event)">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="studio-report-title" class="text-xs font-semibold block mb-1">
                Report Title
              </label>
              <input
                id="studio-report-title"
                type="text"
                formControlName="title"
                class="input input-sm input-bordered w-full bg-base-100"
                placeholder="Release verification update"
              />
            </div>
            <div>
              <label for="studio-report-location" class="text-xs font-semibold block mb-1">
                Location
              </label>
              <input
                id="studio-report-location"
                type="text"
                formControlName="locationName"
                class="input input-sm input-bordered w-full bg-base-100"
                placeholder="Madrid HQ"
              />
            </div>
          </div>

          <div>
            <label for="studio-report-severity" class="text-xs font-semibold block mb-1">
              Severity
            </label>
            <select
              id="studio-report-severity"
              formControlName="severity"
              class="select select-sm select-bordered w-full sm:w-48 bg-base-100"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>

          <div class="space-y-1.5">
            <label for="studio-report-summary" class="text-xs font-semibold block">
              Executive Summary
            </label>
            <textarea
              id="studio-report-summary"
              rows="3"
              formControlName="summary"
              class="textarea textarea-bordered w-full text-sm bg-base-100"
              placeholder="Write a concise, professional field summary…"
            ></textarea>

            @if (summaryCompletion.suggestion(); as suggestion) {
              <div
                class="flex flex-wrap items-center justify-between gap-2 rounded border border-primary/30 bg-base-200 px-2.5 py-1.5 text-xs"
                aria-live="polite"
              >
                <span class="min-w-0 flex-1"> <strong>Suggestion:</strong> {{ suggestion }} </span>
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    class="btn btn-xs btn-primary"
                    (click)="summaryCompletion.accept()"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    class="btn btn-xs btn-ghost"
                    (click)="summaryCompletion.dismiss()"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            }

            @if (form.controls.summary.pending) {
              <p class="text-xs text-base-content/75 m-0">
                Checking summary with <code>createAiAsyncValidator()</code>…
              </p>
            } @else if (summarySemanticError(); as reason) {
              <p role="alert" class="text-xs text-error m-0">Semantic validation: {{ reason }}</p>
            }
          </div>

          <div class="flex items-center gap-2">
            <button
              type="submit"
              class="btn btn-sm btn-primary"
              [disabled]="!form.controls.title.value.trim() || !form.controls.summary.value.trim()"
            >
              Save Report to Yjs
            </button>
            @if (savedNotice()) {
              <span role="status" class="text-xs text-success font-medium">
                {{ savedNotice() }}
              </span>
            }
          </div>
        </form>

        <section class="border-t border-base-300 pt-3">
          <h3 class="text-xs font-bold uppercase tracking-wide text-base-content/75 m-0 mb-2">
            Saved Reports ({{ workspace.reports().length }})
          </h3>
          <ul class="m-0 list-none space-y-2 p-0">
            @for (report of workspace.reports(); track report.id) {
              <li class="rounded-lg border border-base-300 bg-base-200 px-3 py-2 text-xs">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <strong>{{ report.title }}</strong>
                  <span
                    class="badge badge-xs uppercase"
                    [class.badge-error]="report.severity === 'high'"
                    [class.badge-warning]="report.severity === 'medium'"
                    [class.badge-ghost]="report.severity === 'low'"
                  >
                    {{ report.severity }}
                  </span>
                </div>
                <p class="m-0 mt-0.5 text-base-content/75">{{ report.locationName }}</p>
                <p class="m-0 mt-1 text-base-content/85">{{ report.summary }}</p>
              </li>
            }
          </ul>
        </section>
      </div>
    </div>
  `,
})
export class StudioFormPaneComponent {
  readonly workspace = inject(StudioWorkspaceService);

  readonly sourceNotes = signal(
    'Madrid HQ — Verified @angular-helpers/ai v22.0.0-rc.0 multi-pane workflow with local RAG search and Yjs cross-tab sync.',
  );
  readonly savedNotice = signal<string | null>(null);

  readonly form = new FormGroup({
    title: new FormControl('', { nonNullable: true }),
    locationName: new FormControl('', { nonNullable: true }),
    severity: new FormControl<StudioReportSeverity>('low', { nonNullable: true }),
    summary: new FormControl('', {
      nonNullable: true,
      asyncValidators: [
        createAiAsyncValidator({
          criteria: 'Must be a concise, factual engineering report without personal phone numbers.',
          debounceMs: 180,
        }),
      ],
    }),
  });

  readonly autofill = injectAiFormAutofill({
    form: this.form,
    schema: FIELD_REPORT_SCHEMA,
    preserveDirty: true,
    mode: 'preview',
  });

  readonly summaryCompletion = injectAiFieldCompletion({
    control: this.form.controls.summary,
    applyMode: 'append',
    debounceMs: 300,
    buildPrompt: (val) =>
      val.trim().length >= 8
        ? `Suggest one concise continuation sentence for this field report: ${val}`
        : undefined,
  });

  readonly summarySemanticError = computed(() => {
    const errors = this.form.controls.summary.errors;
    const semantic = errors?.['aiSemantic'] as { reason?: string } | undefined;
    return semantic?.reason ?? null;
  });

  importFromDocument(docId: string): void {
    if (!docId) return;
    const doc = this.workspace.getDocumentById(docId);
    if (doc) {
      this.sourceNotes.set(`${doc.title}\n\n${doc.content}`);
    }
  }

  async runAutofill(): Promise<void> {
    try {
      await this.autofill.autofill(this.sourceNotes());
    } catch {
      // Exposed via autofill.error()
    }
  }

  submitReport(event: Event): void {
    event.preventDefault();
    const raw = this.form.getRawValue();
    if (!raw.title.trim() || !raw.summary.trim()) return;
    this.workspace.saveFieldReport(raw);
    this.savedNotice.set('Saved and synced via Yjs.');
    this.form.reset({ title: '', locationName: '', severity: 'low', summary: '' });
  }
}
