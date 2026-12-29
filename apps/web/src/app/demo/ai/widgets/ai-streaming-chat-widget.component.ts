import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { type AiChatMessage, injectChat } from '@angular-helpers/ai';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { AI_SNIPPETS } from '../ai.snippets';

export interface ChatPromptPreset {
  readonly label: string;
  readonly prompt: string;
}

const CHAT_PROMPT_PRESETS: readonly ChatPromptPreset[] = [
  {
    label: 'Signal inputs',
    prompt: 'Explain Angular signal inputs in 2 bullets',
  },
  {
    label: 'Zoneless vs Zone.js',
    prompt: 'Compare zoneless Angular vs Zone.js in 2 bullets',
  },
  {
    label: 'Fallback routing',
    prompt: 'How does provideAi() fallback work?',
  },
];

const INITIAL_CHAT_MESSAGES: readonly AiChatMessage[] = [
  {
    id: 'ai-demo-seed-user',
    role: 'user',
    content: 'Explain Angular signal inputs in 2 bullets',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  },
  {
    id: 'ai-demo-seed-assistant',
    role: 'assistant',
    content: [
      '• Reactive by default: `input()` and `input.required()` expose read-only signals that automatically notify `computed()` and `effect()` when parent bindings change.',
      '• Zero lifecycle boilerplate: Eliminate `ngOnChanges` hooks with built-in `transform` and `alias` options directly on the signal declaration.',
    ].join('\n'),
    createdAt: new Date('2026-01-01T00:00:01.000Z'),
  },
];

@Component({
  selector: 'app-ai-streaming-chat-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, ScrollableRegionDirective],
  host: { class: 'block' },
  template: `
    <app-demo-card [demo]="demo">
      <ng-container demo-badges>
        <span class="badge badge-sm badge-primary font-mono">INJECTCHAT</span>
      </ng-container>

      <div class="space-y-4" data-testid="ai-streaming-chat-widget">
        <!-- Quick Prompt Presets -->
        <div
          class="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Prompt presets"
          data-testid="ai-chat-presets"
        >
          <span class="text-xs font-semibold text-base-content/65 mr-1">Presets:</span>
          @for (preset of presets; track preset.label) {
            <button
              type="button"
              class="rounded-full border border-base-content/15 bg-base-200/70 px-2.5 py-1 text-xs font-medium text-base-content hover:border-primary/40 hover:bg-primary/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              [disabled]="isBusy()"
              (click)="runPreset(preset.prompt)"
            >
              {{ preset.label }}
            </button>
          }
        </div>

        <!-- Conversation Thread -->
        <div
          class="space-y-3 min-h-[160px] max-h-[340px] overflow-y-auto rounded-xl border border-base-content/10 bg-base-100/70 p-4"
          [appScrollableRegion]="'Streaming chat conversation'"
          aria-live="polite"
          aria-relevant="additions text"
          data-testid="ai-chat-messages"
        >
          @if (chat.messages().length === 0) {
            <p class="text-xs text-base-content/60 text-center py-8 m-0">
              Conversation cleared. Select a preset or send a prompt to start streaming.
            </p>
          } @else {
            @for (msg of chat.messages(); track msg.id) {
              @if (msg.role === 'user') {
                <div class="flex justify-end">
                  <div
                    class="max-w-[85%] rounded-2xl rounded-br-sm bg-primary text-primary-content px-3.5 py-2.5 text-sm font-medium shadow-sm whitespace-pre-wrap"
                    data-testid="ai-chat-user-message"
                  >
                    {{ msg.content }}
                  </div>
                </div>
              } @else {
                <div class="flex justify-start">
                  <div
                    class="max-w-[92%] rounded-2xl rounded-bl-sm bg-base-200/80 border border-base-content/10 text-base-content px-4 py-3 text-sm space-y-1.5"
                    data-testid="ai-chat-assistant-message"
                  >
                    <div class="flex items-center gap-1.5 text-xs font-semibold text-primary">
                      <span
                        class="w-1.5 h-1.5 rounded-full bg-primary shrink-0"
                        [class.animate-pulse]="isBusy()"
                        aria-hidden="true"
                      ></span>
                      <span>{{ assistantLabel() }}</span>
                    </div>
                    <p class="m-0 leading-relaxed whitespace-pre-wrap text-base-content/90">
                      {{ msg.content }}
                    </p>
                  </div>
                </div>
              }
            }
          }
        </div>

        @if (errorMessage(); as errText) {
          <div
            role="alert"
            class="rounded-xl border border-error/30 bg-error/10 px-3.5 py-2.5 text-xs font-medium text-error"
            data-testid="ai-chat-error"
          >
            {{ errText }}
          </div>
        }

        <!-- Prompt Input Bar -->
        <form
          class="pt-2 border-t border-base-content/10 flex flex-wrap sm:flex-nowrap items-center gap-2"
          (submit)="onSubmit($event)"
        >
          <label for="ai-chat-input" class="sr-only">Chat prompt</label>
          <input
            id="ai-chat-input"
            type="text"
            class="input input-bordered input-sm flex-1 min-w-[200px] bg-base-100 text-sm"
            placeholder="Ask about Angular signals, zoneless, or on-device AI..."
            [value]="promptDraft()"
            (input)="onPromptInput($event)"
            data-testid="ai-chat-input"
          />
          <button
            type="submit"
            class="btn btn-primary btn-sm font-semibold"
            [disabled]="isBusy() || !promptDraft().trim()"
            data-testid="ai-chat-send-btn"
          >
            Send
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm border border-base-content/20 font-semibold"
            [disabled]="!isBusy()"
            (click)="chat.stop()"
            data-testid="ai-chat-stop-btn"
          >
            Stop
          </button>
          <button
            type="button"
            class="btn btn-outline btn-error btn-sm font-semibold"
            [disabled]="chat.messages().length === 0 && !isBusy()"
            (click)="chat.clear()"
            data-testid="ai-chat-clear-btn"
          >
            Clear
          </button>
        </form>
      </div>
    </app-demo-card>
  `,
})
export class AiStreamingChatWidgetComponent {
  protected readonly demo = AI_SNIPPETS.streamingChat;
  protected readonly presets = CHAT_PROMPT_PRESETS;

  readonly chat = injectChat({
    systemPrompt: 'You are a concise Angular 22 and @angular-helpers/ai assistant.',
    initialMessages: INITIAL_CHAT_MESSAGES,
  });

  protected readonly promptDraft = signal('');
  protected readonly isBusy = computed(
    () => this.chat.status() === 'submitted' || this.chat.status() === 'streaming',
  );
  protected readonly assistantLabel = computed(() =>
    this.chat.providerKind() === 'built-in'
      ? 'Assistant (Built-in Prompt API)'
      : 'Assistant (Simulated Stream)',
  );
  protected readonly errorMessage = computed(() => {
    const err = this.chat.error();
    if (!err) return null;
    return err instanceof Error ? err.message : String(err);
  });

  protected onPromptInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    if (target) {
      this.promptDraft.set(target.value);
    }
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    const text = this.promptDraft().trim();
    if (!text || this.isBusy()) {
      return;
    }
    this.promptDraft.set('');
    await this.send(text);
  }

  protected async runPreset(prompt: string): Promise<void> {
    if (this.isBusy()) {
      return;
    }
    this.promptDraft.set('');
    await this.send(prompt);
  }

  private async send(prompt: string): Promise<void> {
    try {
      await this.chat.sendMessage(prompt);
    } catch {
      // Error state is already captured reactively in chat.error().
    }
  }
}
