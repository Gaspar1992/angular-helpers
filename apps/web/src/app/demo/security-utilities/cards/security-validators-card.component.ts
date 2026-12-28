import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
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

      <form [formGroup]="form" class="space-y-6">
        <app-demo-field
          #passwordField
          fieldId="validators-password"
          label="Password (min score 3)"
          [errors]="passwordErrors()"
          errorTestId="validators-password-weak"
        >
          <input
            id="validators-password"
            type="password"
            formControlName="password"
            [attr.aria-invalid]="passwordField.hasError() ? 'true' : null"
            [attr.aria-describedby]="passwordField.describedBy()"
            class="demo-input w-full font-mono"
            data-testid="validators-password"
          />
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
            formControlName="homepage"
            [attr.aria-invalid]="homepageField.hasError() ? 'true' : null"
            [attr.aria-describedby]="homepageField.describedBy()"
            class="demo-input w-full font-mono"
            data-testid="validators-homepage"
          />
        </app-demo-field>

        <div
          class="mt-10 p-5 bg-base-content/5 rounded-[2rem] border border-base-content/5 shadow-inner flex items-center justify-between"
          data-testid="validators-status"
        >
          <span class="text-[10px] font-black text-text-muted uppercase tracking-[0.2em]"
            >Form Status</span
          >
          <span
            class="badge font-black px-4"
            [class.badge-success]="form.valid"
            [class.badge-error]="!form.valid"
          >
            {{ form.valid ? 'VALID' : 'INVALID' }}
          </span>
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

  private readonly formRevision = toSignal(
    merge(this.form.valueChanges, this.form.statusChanges).pipe(map((_, index) => index + 1)),
    { initialValue: 0 },
  );

  readonly passwordErrors = computed(() => {
    this.formRevision();
    const errors = this.form.controls.password.errors;
    if (!errors) return [];
    const messages: string[] = [];
    if (errors['required']) {
      messages.push('Password is required');
    }
    const weak = errors['weakPassword'] as { score: number; required: number } | undefined;
    if (weak) {
      messages.push(`Score ${weak.score} / required ${weak.required}`);
    }
    return messages;
  });

  readonly bioErrors = computed(() => {
    this.formRevision();
    return this.form.controls.bio.errors?.['unsafeHtml'] ? ['Unsafe HTML detected'] : [];
  });

  readonly homepageErrors = computed(() => {
    this.formRevision();
    return this.form.controls.homepage.errors?.['unsafeUrl'] ? ['Scheme not allowed'] : [];
  });
}
