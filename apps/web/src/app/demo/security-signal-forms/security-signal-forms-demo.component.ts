import { Component, computed, signal } from '@angular/core';
import { JsonPipe } from '@angular/common';
import { FormField, form, required } from '@angular/forms/signals';
import {
  hibpPassword,
  noScriptInjection,
  safeHtml,
  safeUrl,
  strongPassword,
} from '@angular-helpers/security/signal-forms';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoFieldComponent } from '../shared/demo-field.component';
import { DemoCardComponent } from '../shared/demo-card.component';
import { SECURITY_SNIPPETS } from '../security/security.snippets';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';

interface SignupModel {
  email: string;
  password: string;
  bio: string;
  homepage: string;
}

@Component({
  selector: 'app-security-signal-forms-demo',
  imports: [
    JsonPipe,
    FormField,
    DemoHeroComponent,
    DemoFieldComponent,
    DemoCardComponent,
    ScrollableRegionDirective,
  ],
  styleUrls: ['../services/demo.styles.css'],
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="🧪"
        eyebrow="@angular-helpers/security/signal-forms"
        title="Signal Forms Validators"
        [tags]="[
          { label: 'strongPassword', tone: 'primary' },
          { label: 'hibpPassword', tone: 'accent' },
          { label: 'safeHtml', tone: 'info' },
          { label: 'safeUrl', tone: 'info' },
          { label: 'noScriptInjection', tone: 'secondary' },
        ]"
      >
        <p
          class="text-base sm:text-lg text-base-content/70 max-w-2xl mx-auto leading-relaxed font-medium m-0"
        >
          Angular Signal Forms bridge from
          <code
            class="bg-primary/10 px-2 py-0.5 rounded-lg text-primary font-bold border border-primary/20"
            >&#64;angular-helpers/security/signal-forms</code
          >
        </p>
      </app-demo-hero>

      <app-demo-card
        class="block max-w-3xl mx-auto"
        [demo]="demo"
        cardClass="svc-card"
        data-testid="sf-card"
      >
        <ng-container demo-badges>
          <span class="badge badge-outline border-primary/30 text-primary font-bold"
            >Signal Forms</span
          >
        </ng-container>

        <form class="space-y-8">
          <app-demo-field
            #emailField
            fieldId="sf-email"
            label="Email Address"
            [errors]="emailErrors()"
            errorTestId="sf-email-error"
          >
            <input
              id="sf-email"
              type="email"
              [formField]="f.email"
              [attr.aria-invalid]="emailField.hasError() ? 'true' : null"
              [attr.aria-describedby]="emailField.describedBy()"
              placeholder="user@example.com"
              class="demo-input w-full"
              data-testid="sf-email"
            />
          </app-demo-field>

          <app-demo-field
            #passwordField
            fieldId="sf-password"
            label="Secure Password"
            [status]="f.password().pending() ? 'Checking breach corpus…' : ''"
            statusTestId="sf-password-pending"
            [errors]="passwordErrors()"
            errorTestId="sf-password-error"
          >
            <input
              id="sf-password"
              type="password"
              [formField]="f.password"
              [attr.aria-invalid]="passwordField.hasError() ? 'true' : null"
              [attr.aria-describedby]="passwordField.describedBy()"
              placeholder="••••••••"
              class="demo-input w-full font-mono"
              data-testid="sf-password"
            />
          </app-demo-field>

          <app-demo-field
            #bioField
            fieldId="sf-bio"
            label="Bio (Safe HTML Allowed)"
            [errors]="bioErrors()"
            errorTestId="sf-bio-error"
          >
            <input
              id="sf-bio"
              type="text"
              [formField]="f.bio"
              [attr.aria-invalid]="bioField.hasError() ? 'true' : null"
              [attr.aria-describedby]="bioField.describedBy()"
              placeholder="Tell us about yourself..."
              class="demo-input w-full"
              data-testid="sf-bio"
            />
          </app-demo-field>

          <app-demo-field
            #homepageField
            fieldId="sf-homepage"
            label="Homepage URL"
            [errors]="homepageErrors()"
            errorTestId="sf-homepage-error"
          >
            <input
              id="sf-homepage"
              type="url"
              [formField]="f.homepage"
              [attr.aria-invalid]="homepageField.hasError() ? 'true' : null"
              [attr.aria-describedby]="homepageField.describedBy()"
              placeholder="https://..."
              class="demo-input w-full font-mono"
              data-testid="sf-homepage"
            />
          </app-demo-field>

          <div
            class="mt-12 pt-8 border-t border-base-content/5 flex items-center justify-between"
            data-testid="sf-status"
          >
            <div class="flex gap-6">
              <div class="flex flex-col">
                <span class="text-[10px] text-text-muted uppercase font-black tracking-widest"
                  >Valid</span
                >
                <span
                  class="font-black text-sm"
                  [class.text-success]="f().valid()"
                  [class.text-error]="!f().valid()"
                  >{{ f().valid() ? 'YES' : 'NO' }}</span
                >
              </div>
              <div class="flex flex-col">
                <span class="text-[10px] text-text-muted uppercase font-black tracking-widest"
                  >Pending</span
                >
                <span class="font-black text-sm text-info">{{
                  f().pending() ? 'SYNC...' : 'DONE'
                }}</span>
              </div>
            </div>

            <button class="btn btn-primary font-black px-10 shadow-2xl" [disabled]="!f().valid()">
              Submit Registration
            </button>
          </div>

          <div
            class="mt-8 p-6 bg-base-content/5 rounded-2xl border border-base-content/5 shadow-inner"
          >
            <span
              class="text-[10px] text-text-muted uppercase font-black block mb-4 tracking-widest"
              >Real-time Model State</span
            >
            <pre
              class="text-[11px] font-mono overflow-auto text-primary leading-relaxed font-black"
              data-testid="sf-value"
              [appScrollableRegion]="'Real-time Model State JSON'"
              >{{ currentValue() | json }}</pre>
          </div>
        </form>
      </app-demo-card>

      <div
        class="mt-16 p-8 bg-primary/5 rounded-[2.5rem] border border-primary/10 max-w-3xl mx-auto shadow-2xl"
      >
        <h3 class="text-base-content font-black mb-4 flex items-center gap-3">
          <span class="text-2xl">ℹ️</span> Technical Implementation
        </h3>
        <p class="text-sm text-text-muted leading-relaxed font-medium">
          This demo utilizes the cutting-edge
          <strong class="text-base-content">Angular Signal Forms API</strong>. Password validation
          is performed via a composite strategy: synchronous entropy analysis (<code
            class="text-primary font-bold"
            >strongPassword</code
          >) and asynchronous k-anonymity breach verification (<code class="text-accent font-bold"
            >hibpPassword</code
          >).
        </p>
      </div>
    </div>
  `,
})
export class SecuritySignalFormsDemoComponent {
  readonly demo = SECURITY_SNIPPETS.signalForms;
  readonly model = signal<SignupModel>({
    email: '',
    password: '',
    bio: '',
    homepage: '',
  });

  readonly f = form(this.model, (p) => {
    required(p.email, { message: 'Email is required' });
    required(p.password, { message: 'Password is required' });

    // Custom security validators
    strongPassword(p.password, { minScore: 3 });
    hibpPassword(p.password);

    // Sanitization and injection checks
    safeHtml(p.bio);
    noScriptInjection(p.bio);
    safeUrl(p.homepage, { schemes: ['https:'] });
  });

  readonly currentValue = computed(() => this.model());

  readonly emailErrors = computed(() =>
    this.f.email().touched() && this.f.email().invalid()
      ? this.f
          .email()
          .errors()
          .map((err) => err.message ?? err.kind)
      : [],
  );

  readonly passwordErrors = computed(() =>
    this.f.password().touched() && this.f.password().invalid()
      ? this.f
          .password()
          .errors()
          .map((err) => err.message ?? err.kind)
      : [],
  );

  readonly bioErrors = computed(() =>
    this.f.bio().touched() && this.f.bio().invalid()
      ? this.f
          .bio()
          .errors()
          .map((err) => err.message ?? err.kind)
      : [],
  );

  readonly homepageErrors = computed(() =>
    this.f.homepage().touched() && this.f.homepage().invalid()
      ? this.f
          .homepage()
          .errors()
          .map((err) => err.message ?? err.kind)
      : [],
  );
}
