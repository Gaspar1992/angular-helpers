import { Component, inject, viewChild } from '@angular/core';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { SignalFormsValidatorsCardComponent } from './cards/signal-forms-validators-card.component';

@Component({
  selector: 'app-security-signal-forms-demo',
  imports: [DemoHeroComponent, SignalFormsValidatorsCardComponent],
  host: { class: 'demo-surface' },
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
        <p class="text-xs sm:text-sm text-base-content/70 leading-snug font-medium mt-1 m-0">
          Angular Signal Forms bridge from
          <code
            class="bg-primary/10 px-1.5 py-0.5 rounded-md text-primary font-bold border border-primary/20"
            >&#64;angular-helpers/security/signal-forms</code
          >
        </p>
      </app-demo-hero>

      <app-security-signal-forms-validators-card class="block max-w-3xl mx-auto w-full" />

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
  private readonly deepLink = inject(DemoDeepLinkService);
  private readonly card = viewChild.required(SignalFormsValidatorsCardComponent);

  constructor() {
    this.deepLink.connect({ section: 'security' });
  }

  get model() {
    return this.card().model;
  }
}
