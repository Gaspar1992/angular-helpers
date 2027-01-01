import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { type AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { map, merge } from 'rxjs';
import { SecurityValidators } from '@angular-helpers/security/forms';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoFieldComponent } from '../../shared/demo-field.component';
import { SECURITY_SNIPPETS } from '../../security/security.snippets';

@Component({
  selector: 'app-security-validators-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DemoCardComponent, DemoFieldComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card" data-testid="validators-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-primary/30 text-primary font-bold"
          >Reactive Forms</span
        >
      </ng-container>

      <form [formGroup]="form" (ngSubmit)="validateForm()" class="space-y-6" novalidate>
        <app-demo-field
          #passwordField
          fieldId="validators-password"
          label="Password (min score 3)"
          hintId="validators-password-checklist"
          [errors]="passwordErrors()"
          errorTestId="validators-password-weak"
        >
          <input
            id="validators-password"
            type="password"
            autocomplete="new-password"
            formControlName="password"
            [attr.aria-invalid]="passwordField.hasError() ? 'true' : null"
            [attr.aria-describedby]="passwordField.describedBy()"
            class="demo-input w-full font-mono"
            data-testid="validators-password"
          />
          <ul
            id="validators-password-checklist"
            class="flex flex-wrap items-center gap-4 text-xs list-none m-0 p-0"
            data-testid="validators-password-checklist"
          >
            <li
              class="inline-flex items-center gap-1.5 transition-colors"
              [class.text-success]="passwordHasValue()"
              [class.font-semibold]="passwordHasValue()"
              [class.text-text-muted]="!passwordHasValue()"
              [attr.data-satisfied]="passwordHasValue() ? 'true' : 'false'"
              data-testid="validators-rule-required"
            >
              @if (passwordHasValue()) {
                <svg
                  class="w-3.5 h-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9"></circle>
                  <path d="M9 12l2 2 4-4" stroke-linecap="round" stroke-linejoin="round"></path>
                </svg>
              } @else {
                <svg
                  class="w-3.5 h-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9"></circle>
                </svg>
              }
              <span class="sr-only">{{ passwordHasValue() ? 'Met: ' : 'Not met: ' }}</span>
              <span>Required</span>
            </li>
            <li
              class="inline-flex items-center gap-1.5 transition-colors"
              [class.text-success]="passwordMeetsScore()"
              [class.font-semibold]="passwordMeetsScore()"
              [class.text-text-muted]="!passwordMeetsScore()"
              [attr.data-satisfied]="passwordMeetsScore() ? 'true' : 'false'"
              data-testid="validators-rule-score"
            >
              @if (passwordMeetsScore()) {
                <svg
                  class="w-3.5 h-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9"></circle>
                  <path d="M9 12l2 2 4-4" stroke-linecap="round" stroke-linejoin="round"></path>
                </svg>
              } @else {
                <svg
                  class="w-3.5 h-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9"></circle>
                </svg>
              }
              <span class="sr-only">{{ passwordMeetsScore() ? 'Met: ' : 'Not met: ' }}</span>
              <span>Strength score 3+</span>
            </li>
          </ul>
        </app-demo-field>

        <app-demo-field
          #bioField
          fieldId="validators-bio"
          label="Bio (safe HTML only)"
          [errors]="bioErrors()"
          errorTestId="validators-bio-unsafe"
        >
          <input
            id="validators-bio"
            type="text"
            formControlName="bio"
            [attr.aria-invalid]="bioField.hasError() ? 'true' : null"
            [attr.aria-describedby]="bioField.describedBy()"
            class="demo-input w-full"
            data-testid="validators-bio"
          />
        </app-demo-field>

        <app-demo-field
          #homepageField
          fieldId="validators-homepage"
          label="Homepage (https only)"
          [errors]="homepageErrors()"
          errorTestId="validators-homepage-unsafe"
        >
          <input
            id="validators-homepage"
            type="url"
            autocomplete="url"
            formControlName="homepage"
            [attr.aria-invalid]="homepageField.hasError() ? 'true' : null"
            [attr.aria-describedby]="homepageField.describedBy()"
            class="demo-input w-full font-mono"
            data-testid="validators-homepage"
          />
        </app-demo-field>

        <div class="pt-2 flex flex-wrap items-center justify-between gap-4">
          <button type="submit" class="btn btn-primary font-black" data-testid="validators-submit">
            Validate Form
          </button>
          <div class="flex items-center gap-2" data-testid="validators-status">
            <span class="sr-only">Form Status</span>
            <span
              class="badge font-black px-4"
              [class.bg-base-content/5]="formStatus() === 'NOT CHECKED'"
              [class.border-base-content/15]="formStatus() === 'NOT CHECKED'"
              [class.text-text-muted]="formStatus() === 'NOT CHECKED'"
              [class.badge-success]="formStatus() === 'VALID'"
              [class.badge-error]="formStatus() === 'INVALID'"
            >
              {{ formStatus() }}
            </span>
          </div>
        </div>
      </form>
    </app-demo-card>
  `,
})
export class SecurityValidatorsCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.securityValidators;
  private readonly fb = inject(FormBuilder);

  readonly form = this.fb.nonNullable.group({
    password: ['', [Validators.required, SecurityValidators.strongPassword({ minScore: 3 })]],
    bio: ['', [SecurityValidators.safeHtml()]],
    homepage: ['', [SecurityValidators.safeUrl({ schemes: ['https:'] })]],
  });

  readonly submitted = signal(false);

  private readonly formRevision = toSignal(
    merge(
      this.form.events,
      this.form.controls.password.events,
      this.form.controls.bio.events,
      this.form.controls.homepage.events,
    ).pipe(map((_, index) => index + 1)),
    { initialValue: 0 },
  );

  readonly passwordHasValue = computed(() => {
    this.formRevision();
    return !this.form.controls.password.hasError('required');
  });

  readonly passwordMeetsScore = computed(() => {
    this.formRevision();
    const control = this.form.controls.password;
    return !control.hasError('required') && !control.hasError('weakPassword');
  });

  readonly formStatus = computed<'NOT CHECKED' | 'VALID' | 'INVALID'>(() => {
    this.formRevision();
    if (!this.submitted() && this.form.pristine && this.form.untouched) {
      return 'NOT CHECKED';
    }
    return this.form.valid ? 'VALID' : 'INVALID';
  });

  readonly passwordErrors = computed(() => {
    this.formRevision();
    const control = this.form.controls.password;
    if (!this.shouldShowErrors(control) || !control.errors) return [];
    const messages: string[] = [];
    if (control.errors['required']) {
      messages.push('Password is required');
    }
    const weak = control.errors['weakPassword'] as { score: number; required: number } | undefined;
    if (weak) {
      messages.push(`Score ${weak.score} / required ${weak.required}`);
    }
    return messages;
  });

  readonly bioErrors = computed(() => {
    this.formRevision();
    const control = this.form.controls.bio;
    if (!this.shouldShowErrors(control)) return [];
    return control.errors?.['unsafeHtml'] ? ['Unsafe HTML detected'] : [];
  });

  readonly homepageErrors = computed(() => {
    this.formRevision();
    const control = this.form.controls.homepage;
    if (!this.shouldShowErrors(control)) return [];
    return control.errors?.['unsafeUrl'] ? ['Scheme not allowed'] : [];
  });

  validateForm(): void {
    this.submitted.set(true);
    this.form.markAllAsTouched();
  }

  private shouldShowErrors(control: AbstractControl): boolean {
    return control.touched || control.dirty || this.submitted();
  }
}
