import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import {
  AI_CHAT_PERSISTENCE,
  createIndexedDbChatPersistenceAdapter,
  injectChat,
  injectChatThreads,
} from '@angular-helpers/ai';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { FocusHandoffDirective } from '../../../shared/directives/focus-handoff.directive';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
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
  imports: [DemoCardComponent, FocusHandoffDirective, ScrollableRegionDirective],
  host: { class: 'block' },
  template: `
    <div
      class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
      data-testid="ai-persistence-workspace"
    >
      <div class="lg:col-span-8 min-w-0 flex flex-col">
        <app-demo-card class="h-full" [demo]="demo">
          <ng-container demo-badges>
            <span class="badge badge-sm badge-secondary font-mono">INDEXEDDB + THREADS</span>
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
                @for (thread of availableThreads(); track thread.id) {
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
                <button
                  type="button"
                  class="btn btn-xs btn-outline"
                  (click)="createNewThread()"
                  data-testid="ai-thread-new-btn"
                >
                  + New Thread
                </button>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="badge badge-xs badge-outline font-mono"
                  data-testid="ai-persist-storage-backend"
                >
                  {{ storageBackendLabel }}
                </span>
                <span
                  class="badge badge-xs badge-outline font-mono"
                  data-testid="ai-persist-thread-id"
                >
                  threadId: {{ activeThreadId() }}
                </span>
                <span class="badge badge-xs badge-primary font-mono">
                  {{ chat.messages().length }} msgs
                </span>
              </div>
            </div>

            <!-- Error banner with clearError() -->
            @if (chat.error() || chat.persistenceError() || chatThreads.error()) {
              <div
                role="alert"
                class="rounded-xl border border-error/30 bg-error/10 px-3.5 py-2.5 text-xs font-medium text-error-text flex flex-wrap items-center justify-between gap-2"
                data-testid="ai-persist-error-banner"
              >
                <span>Chat or persistence error occurred.</span>
                <button
                  type="button"
                  class="btn btn-xs btn-ghost shrink-0"
                  [appFocusHandoff]="errorDismissFocusTargets"
                  (click)="clearErrors()"
                  data-testid="ai-persist-clear-error-btn"
                >
                  Dismiss (clearError)
                </button>
              </div>
            }

            <!-- Message history with inline editMessage() -->
            <div
              class="flex-1 min-h-56 max-h-96 overflow-y-auto rounded-xl border border-base-content/10 bg-base-200/30 p-3.5 space-y-3"
              [appScrollableRegion]="'Persisted conversation messages'"
              data-testid="ai-persist-messages"
            >
              @if (chat.messages().length === 0) {
                <p class="text-xs text-base-content/65">
                  No messages persisted in <code>{{ activeThreadId() }}</code> yet. Send a prompt
                  below — it saves automatically via
                  <code>createIndexedDbChatPersistenceAdapter()</code>.
                </p>
              } @else {
                @for (msg of chat.messages(); track msg.id) {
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
                          [attr.aria-disabled]="chat.status() === 'streaming' ? 'true' : null"
                          [appFocusHandoff]="['#edit-input-' + msg.id, '#ai-persist-prompt-input']"
                          (click)="startEdit(msg.id, msg.content, $event)"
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
                            [appFocusHandoff]="[
                              '[data-testid=&quot;ai-edit-msg-btn-' + msg.id + '&quot;]',
                              '#ai-persist-prompt-input',
                            ]"
                            (click)="submitEdit(msg.id)"
                            data-testid="ai-edit-msg-save-btn"
                          >
                            Save &amp; Regenerate
                          </button>
                          <button
                            type="button"
                            class="btn btn-xs btn-ghost"
                            [appFocusHandoff]="[
                              '[data-testid=&quot;ai-edit-msg-btn-' + msg.id + '&quot;]',
                              '#ai-persist-prompt-input',
                            ]"
                            (click)="cancelEdit()"
                            data-testid="ai-edit-msg-cancel-btn"
                          >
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
                placeholder="Ask a question to persist in IndexedDB..."
                [value]="draft()"
                (input)="onDraftInput($event)"
                (keydown.enter)="send()"
                data-testid="ai-persist-input"
              />
              <button
                type="button"
                class="btn btn-sm btn-primary"
                [attr.aria-disabled]="isSendDisabled() ? 'true' : null"
                (click)="send($event)"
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

      <!-- Right Card: IndexedDB Thread Directory & Persistence Explainer -->
      <div class="lg:col-span-4 min-w-0 flex flex-col">
        <div class="demo-card h-full p-5 sm:p-6 flex flex-col gap-4 text-xs">
          <div class="flex items-center justify-between gap-2 pb-3 border-b border-base-content/10">
            <h2 class="text-sm font-bold text-base-content">Persisted Threads</h2>
            <button
              type="button"
              class="btn btn-xs btn-ghost"
              [attr.aria-disabled]="chatThreads.isLoading() ? 'true' : null"
              (click)="refreshThreads($event)"
              data-testid="ai-threads-refresh-btn"
            >
              Refresh
            </button>
          </div>

          <div
            class="max-h-40 overflow-y-auto rounded-xl border border-base-content/10 bg-base-200/35 p-2.5 space-y-1.5"
            [appScrollableRegion]="'Persisted chat thread directory'"
            data-testid="ai-persist-thread-list"
          >
            @if (chatThreads.threads().length === 0) {
              <p class="text-base-content/65 m-0 px-1 py-1">
                Send a message to persist a thread via <code>injectChatThreads()</code>.
              </p>
            } @else {
              <ul aria-label="Stored thread IDs" class="list-none p-0 m-0 space-y-1">
                @for (threadId of chatThreads.threads(); track threadId) {
                  <li
                    class="flex items-center justify-between gap-2 rounded-lg border border-base-content/10 bg-base-100 px-2.5 py-1.5"
                    data-testid="ai-persisted-thread-item"
                  >
                    <button
                      type="button"
                      class="font-mono text-left truncate flex-1 hover:text-primary cursor-pointer"
                      [class.font-bold]="activeThreadId() === threadId"
                      (click)="selectThread(threadId)"
                    >
                      {{ threadId }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost text-error"
                      [attr.aria-label]="'Delete thread ' + threadId"
                      [appFocusHandoff]="deleteThreadFocusTargets"
                      (click)="deletePersistedThread(threadId)"
                      [attr.data-testid]="'ai-delete-thread-btn-' + threadId"
                    >
                      Delete
                    </button>
                  </li>
                }
              </ul>
            }
          </div>

          <ul class="space-y-2 text-base-content/80 list-disc pl-4 leading-relaxed m-0">
            <li>
              <code>createIndexedDbChatPersistenceAdapter()</code> stores threads and binary
              attachments natively in IndexedDB with SSR-safe degradation.
            </li>
            <li>
              <code>injectChatThreads()</code> tracks stored thread IDs reactively and refreshes
              automatically on save, clear, or delete.
            </li>
            <li>
              Clicking <strong>Edit &amp; Branch</strong> calls
              <code>chat.editMessage(id, newPrompt)</code> to truncate and regenerate from any user
              turn.
            </li>
          </ul>

          <div
            class="mt-auto rounded-xl border border-base-content/10 bg-base-200/40 p-3 space-y-1"
          >
            <div class="font-semibold text-base-content">Active Thread Summary</div>
            <div class="font-mono text-base-content/75">
              status: {{ chat.status() }} · provider: {{ chat.providerKind() }} · stored:
              {{ chatThreads.threads().length }}
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class AiPersistenceChatWidgetComponent {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly diPersistence = inject(AI_CHAT_PERSISTENCE, { optional: true });

  private readonly hasIndexedDb =
    isPlatformBrowser(this.platformId) && typeof globalThis.indexedDB !== 'undefined';

  private readonly persistenceAdapter = this.hasIndexedDb
    ? createIndexedDbChatPersistenceAdapter({
        dbName: 'angular-helpers-demo-chat',
        platformId: this.platformId,
      })
    : (this.diPersistence ?? undefined);

  protected readonly storageBackendLabel = this.hasIndexedDb ? 'IndexedDB' : 'Web Storage';
  protected readonly demo = AI_SNIPPETS.persistenceChat;
  protected readonly errorDismissFocusTargets: readonly string[] = ['#ai-persist-prompt-input'];
  protected readonly deleteThreadFocusTargets: readonly string[] = [
    '[data-testid="ai-persisted-thread-item"] button',
    '[data-testid="ai-threads-refresh-btn"]',
  ];
  protected readonly activeThreadId = signal<string>(THREAD_PRESETS[0].id);
  protected readonly draft = signal<string>(THREAD_PRESETS[0].seedPrompt);
  protected readonly editingMessageId = signal<string | null>(null);
  protected readonly editDraft = signal<string>('');
  private readonly customThreads = signal<readonly ThreadPreset[]>([]);
  private customThreadSeq = 0;

  readonly chatThreads = injectChatThreads({
    adapter: this.persistenceAdapter,
  });

  readonly chat = injectChat({
    threadId: this.activeThreadId,
    persistence: this.persistenceAdapter,
    systemPrompt: 'You are a concise Angular assistant.',
  });

  protected readonly availableThreads = computed<readonly ThreadPreset[]>(() => [
    ...THREAD_PRESETS,
    ...this.customThreads(),
  ]);

  protected readonly isSendDisabled = computed(
    () => this.chat.status() === 'streaming' || !this.draft().trim(),
  );

  protected selectThread(threadId: string): void {
    this.activeThreadId.set(threadId);
    this.editingMessageId.set(null);
    const preset = this.availableThreads().find((t) => t.id === threadId);
    if (preset) {
      this.draft.set(preset.seedPrompt);
    }
    this.liveAnnouncer.announce(`Switched to thread ${threadId}.`);
  }

  protected createNewThread(): void {
    const seq = ++this.customThreadSeq;
    const id = `ai-demo-persist-custom-${seq}`;
    const next: ThreadPreset = {
      id,
      label: `Thread #${seq}`,
      seedPrompt: 'How does provideAi() fallback work?',
    };
    this.customThreads.update((list) => [...list, next]);
    this.activeThreadId.set(id);
    this.editingMessageId.set(null);
    this.draft.set(next.seedPrompt);
    this.liveAnnouncer.announce(`Created new thread ${next.label}.`);
  }

  protected onDraftInput(event: Event): void {
    this.draft.set((event.target as HTMLInputElement).value);
  }

  protected onEditInput(event: Event): void {
    this.editDraft.set((event.target as HTMLInputElement).value);
  }

  protected async send(event?: Event): Promise<void> {
    if (this.isSendDisabled()) {
      event?.preventDefault();
      return;
    }
    const text = this.draft().trim();
    if (!text) return;
    this.draft.set('');
    this.liveAnnouncer.announce('Prompt submitted. Generating response.');
    await this.chat.sendMessage(text);
    if (this.chat.status() === 'ready' && !this.chat.error()) {
      this.liveAnnouncer.announce('Assistant response complete.');
    }
  }

  protected startEdit(messageId: string, content: string, event?: Event): void {
    if (this.chat.status() === 'streaming') {
      event?.preventDefault();
      return;
    }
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
    this.liveAnnouncer.announce('Message updated. Regenerating assistant response.');
    await this.chat.editMessage(messageId, updated);
    if (this.chat.status() === 'ready' && !this.chat.error()) {
      this.liveAnnouncer.announce('Branched assistant response complete.');
    }
  }

  protected clearActiveThread(): void {
    this.editingMessageId.set(null);
    this.chat.clear();
    this.liveAnnouncer.announce('Active thread cleared.');
  }

  protected async refreshThreads(event?: Event): Promise<void> {
    if (this.chatThreads.isLoading()) {
      event?.preventDefault();
      return;
    }
    const list = await this.chatThreads.refresh();
    this.liveAnnouncer.announce(`Refreshed persisted threads. ${list.length} stored.`);
  }

  protected async deletePersistedThread(threadId: string): Promise<void> {
    await this.chatThreads.deleteThread(threadId);
    if (this.activeThreadId() === threadId) {
      this.chat.clear();
    }
    this.liveAnnouncer.announce(`Deleted persisted thread ${threadId}.`);
  }

  protected clearErrors(): void {
    this.chat.clearError();
    this.chatThreads.clearError();
  }
}
