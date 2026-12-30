import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { AiStreamingChatWidgetComponent } from './widgets/ai-streaming-chat-widget.component';
import { AiStructuredJsonWidgetComponent } from './widgets/ai-structured-json-widget.component';
import { AiDiagnosticsWidgetComponent } from './widgets/ai-diagnostics-widget.component';
import { AiPlaygroundStateService } from './ai-playground-state.service';

@Component({
  selector: 'app-ai-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [AiPlaygroundStateService],
  imports: [
    DemoHeroComponent,
    WidgetErrorFallbackComponent,
    AiStreamingChatWidgetComponent,
    AiStructuredJsonWidgetComponent,
    AiDiagnosticsWidgetComponent,
  ],
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="✦"
        eyebrow="@angular-helpers/ai"
        title="On-Device AI & Streaming Signals"
        subtitle="Signal-first streaming chat, progressive structured JSON, and W3C Prompt API detection with graceful fallback."
        [tags]="[
          { label: 'injectChat', tone: 'primary' },
          { label: 'injectStructuredObject', tone: 'secondary' },
          { label: 'injectLanguageModel', tone: 'success' },
          { label: 'Fallback Provider', tone: 'accent' },
        ]"
      />

      <!-- Main Playground Grid matching approved layout: 8-col stacked left, 4-col diagnostics right -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div class="lg:col-span-8 flex flex-col gap-6">
          @boundary {
            <app-ai-streaming-chat-widget />
          } @error (let err) {
            <app-widget-error-fallback
              [error]="err"
              widgetName="Streaming Chat"
              [compact]="true"
              (retry)="$reset()"
            />
          }

          @boundary {
            <app-ai-structured-json-widget />
          } @error (let err) {
            <app-widget-error-fallback
              [error]="err"
              widgetName="Structured JSON Output"
              [compact]="true"
              (retry)="$reset()"
            />
          }
        </div>

        <aside class="lg:col-span-4" aria-label="Prompt API Diagnostics">
          @boundary {
            <app-ai-diagnostics-widget />
          } @error (let err) {
            <app-widget-error-fallback
              [error]="err"
              widgetName="Prompt API Diagnostics"
              [compact]="true"
              (retry)="$reset()"
            />
          }
        </aside>
      </div>
    </div>
  `,
})
export class AiDemoComponent {
  private readonly deepLink = inject(DemoDeepLinkService);

  constructor() {
    this.deepLink.connect({ section: 'ai' });
  }
}
