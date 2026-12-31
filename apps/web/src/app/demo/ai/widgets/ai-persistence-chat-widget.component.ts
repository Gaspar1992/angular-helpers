import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { AI_SNIPPETS } from '../ai.snippets';

interface ThreadPreset {
  readonly id: string;
  readonly label: string;
  readonly seedPrompt: string;
}

const THREAD_PRESETS: readonly ThreadPreset[] = [
  {
    id: 'ai-demo-persist-signals',
    label: 'Signals Thread',
    seedPrompt: 'Explain Angular signal inputs in 2 bullets',
  },
  {
    id: 'ai-demo-persist-zoneless',
    label: 'Zoneless Thread',
    seedPrompt: 'Compare zoneless Angular vs Zone.js in 2 bullets',
  },
];

@Component({
  selector: 'app-ai-persistence-chat-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent],
  host: { class: 'block' },
  template: `
    <div
      class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
      data-testid="ai-persistence-workspace"
    >
      <div class="lg:col-span-8 min-w-0 flex flex-col">
        <app-demo-card class="h-full" [demo]="demo">
          <ng-container demo-badges>
            <span class="badge badge-sm badge-secondary font-mono">PERSISTENCE + EDIT</span>
          </ng-container>

          <div class="flex-1 flex flex-col gap-4" data-testid="ai-persistence-chat-widget">
            <!-- Thread selector & status -->
            <div
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-base-content/10 bg-base-200/50 px-3.5 py-2 text-xs"
            >
              <div
                class="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Chat threads"
              >
                @for (thread of threads; track thread.id) {
                  <button
                    type="button"
                    class="btn btn-xs"
                    [class.btn-primary]="activeThreadId() === thread.id"
                    [class.btn-ghost]="activeThreadId() !== thread.id"
                    [attr.aria-pressed]="activeThreadId() === thread.id"
                    (click)="selectThread(thread.id)"
                    [attr.data-testid]="'ai-thread-btn-' + thread.id"
                  >
                    {{ thread.label }}
                  </button>
                }
              </div>
              <div class="flex items-center gap-2">
                <span
                  class="badge badge-xs badge-outline font-mono"
                  data-testid="ai-persist-thread-id"
                >
                  threadId: {{ activeThreadId() }}
                </span>
                <span class="badge badge-xs badge-primary font-mono">
                  {{ activeChat().messages().length }} msgs
                </span>
              </div>
            </div>

            <!-- Error banner with clearError() -->
            @if (activeChat().error() || activeChat().persistenceError()) {
              <div
                role="alert"
                class="alert alert-error py-2.5 text-xs flex items-center justify-between gap-2"
                data-testid="ai-persist-error-banner"
              >
                <span>Chat or persistence error occurred.</span>
                <button
                  type="button"
                  class="btn btn-xs btn-ghost"
                  (click)="activeChat().clearError()"
                  data-testid="ai-persist-clear-error-btn"
                >
                  Dismiss (clearError)
                </button>
              </div>
            }

            <!-- Message history with inline editMessage() -->
            <div
              class="flex-1 min-h-56 max-h-96 overflow-y-auto rounded-xl border border-base-content/10 bg-base-200/30 p-3.5 space-y-3"
              aria-live="polite"
              aria-label="Persisted conversation messages"
              data-testid="ai-persist-messages"
            >
              @if (activeChat().messages().length === 0) {
                <p class="text-xs text-base-content/65">
                  No messages persisted in <code>{{ activeThreadId() }}</code> yet. Send a prompt
                  below — it saves automatically via <code>withChatPersistence()</code>.
                </p>
              } @else {
                @for (msg of activeChat().messages(); track msg.id) {
                  <article
                    class="rounded-xl border border-base-content/10 p-3 space-y-2 text-xs"
                    [class.bg-primary/10]="msg.role === 'user'"
                    [class.bg-base-100]="msg.role !== 'user'"
                    [attr.data-testid]="'ai-persist-msg-' + msg.role"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-mono font-bold uppercase text-base-content/75">
                        {{ msg.role }}
                      </span>
                      @if (msg.role === 'user' && editingMessageId() !== msg.id) {
                        <button
                          type="button"
                          class="btn btn-xs btn-ghost"
                          [disabled]="activeChat().status() === 'streaming'"
                          (click)="startEdit(msg.id, msg.content)"
                          [attr.data-testid]="'ai-edit-msg-btn-' + msg.id"
                        >
                          Edit &amp; Branch
                        </button>
                      }
                    </div>

                    @if (editingMessageId() === msg.id) {
                      <div class="space-y-2" data-testid="ai-edit-msg-form">
                        <label [for]="'edit-input-' + msg.id" class="sr-only">
                          Edit message content
                        </label>
                        <input
                          [id]="'edit-input-' + msg.id"
                          type="text"
                          class="input input-bordered input-xs w-full"
                          [value]="editDraft()"
                          (input)="onEditInput($event)"
                          data-testid="ai-edit-msg-input"
                        />
                        <div class="flex gap-2">
                          <button
                            type="button"
                            class="btn btn-xs btn-primary"
                            (click)="submitEdit(msg.id)"
                            data-testid="ai-edit-msg-save-btn"
                          >
                            Save &amp; Regenerate
                          </button>
                          <button type="button" class="btn btn-xs btn-ghost" (click)="cancelEdit()">
                            Cancel
                          </button>
                        </div>
                      </div>
                    } @else {
                      <p class="whitespace-pre-line text-base-content leading-relaxed">
                        {{ msg.content }}
                      </p>
                    }
                  </article>
                }
              }
            </div>

            <!-- Prompt input -->
            <div class="flex flex-wrap gap-2">
              <label for="ai-persist-prompt-input" class="sr-only">
                Message for persisted thread
              </label>
              <input
                id="ai-persist-prompt-input"
                type="text"
                class="input input-bordered input-sm flex-1 min-w-48"
                placeholder="Ask a question to persist in Web Storage..."
                [value]="draft()"
                (input)="onDraftInput($event)"
                (keydown.enter)="send()"
                data-testid="ai-persist-input"
              />
              <button
                type="button"
                class="btn btn-sm btn-primary"
                [disabled]="activeChat().status() === 'streaming' || !draft().trim()"
                (click)="send()"
                data-testid="ai-persist-send-btn"
              >
                Send
              </button>
              <button
                type="button"
                class="btn btn-sm btn-outline"
                (click)="clearActiveThread()"
                data-testid="ai-persist-clear-btn"
              >
                Clear Thread
              </button>
            </div>
          </div>
        </app-demo-card>
      </div>

      <!-- Right Card: Persistence & Branching Explainer -->
      <div class="lg:col-span-4 min-w-0 flex flex-col">
        <div
          class="card h-full bg-base-100 border border-base-content/10 shadow-sm p-5 flex flex-col gap-4 text-xs"
        >
          <h2 class="text-sm font-bold text-base-content">How Persistence &amp; Branching Work</h2>
          <ul class="space-y-2 text-base-content/80 list-disc pl-4 leading-relaxed">
            <li>
              <code>withChatPersistence()</code> wires SSR-safe
              <code>localStorage</code> persistence into
              <code>injectChat(&#123; threadId &#125;)</code>.
            </li>
            <li>
              Switching threads preserves each conversation independently under its own storage key.
            </li>
            <li>
              Clicking <strong>Edit &amp; Branch</strong> calls
              <code>chat.editMessage(id, newPrompt)</code>, truncating subsequent turns and
              streaming a fresh assistant reply from the edited turn.
            </li>
            <li>
              <code>clearError()</code> dismisses recoverable errors without wiping persisted
              messages.
            </li>
          </ul>

          <div
            class="mt-auto rounded-xl border border-base-content/10 bg-base-200/40 p-3 space-y-1"
          >
            <div class="font-semibold text-base-content">Active Thread Summary</div>
            <div class="font-mono text-base-content/75">
              status: {{ activeChat().status() }} · provider: {{ activeChat().providerKind() }}
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class AiPersistenceChatWidgetComponent {
  protected readonly demo = AI_SNIPPETS.persistenceChat;
  protected readonly threads = THREAD_PRESETS;
  protected readonly activeThreadId = signal<string>(THREAD_PRESETS[0].id);
  protected readonly draft = signal<string>(THREAD_PRESETS[0].seedPrompt);
  protected readonly editingMessageId = signal<string | null>(null);
  protected readonly editDraft = signal<string>('');

  private readonly signalsThreadChat = injectChat({
    threadId: THREAD_PRESETS[0].id,
    systemPrompt: 'You are a concise Angular assistant.',
  });

  private readonly zonelessThreadChat = injectChat({
    threadId: THREAD_PRESETS[1].id,
    systemPrompt: 'You are a concise Angular assistant.',
  });

  protected readonly activeChat = computed(() =>
    this.activeThreadId() === THREAD_PRESETS[0].id
      ? this.signalsThreadChat
      : this.zonelessThreadChat,
  );

  protected selectThread(threadId: string): void {
    this.activeThreadId.set(threadId);
    this.editingMessageId.set(null);
    const preset = THREAD_PRESETS.find((t) => t.id === threadId);
    if (preset) {
      this.draft.set(preset.seedPrompt);
    }
  }

  protected onDraftInput(event: Event): void {
    this.draft.set((event.target as HTMLInputElement).value);
  }

  protected onEditInput(event: Event): void {
    this.editDraft.set((event.target as HTMLInputElement).value);
  }

  protected async send(): Promise<void> {
    const text = this.draft().trim();
    if (!text) return;
    this.draft.set('');
    await this.activeChat().sendMessage(text);
  }

  protected startEdit(messageId: string, content: string): void {
    this.editingMessageId.set(messageId);
    this.editDraft.set(content);
  }

  protected cancelEdit(): void {
    this.editingMessageId.set(null);
    this.editDraft.set('');
  }

  protected async submitEdit(messageId: string): Promise<void> {
    const updated = this.editDraft().trim();
    if (!updated) return;
    this.editingMessageId.set(null);
    await this.activeChat().editMessage(messageId, updated);
  }

  protected clearActiveThread(): void {
    this.editingMessageId.set(null);
    this.activeChat().clear();
  }
}
