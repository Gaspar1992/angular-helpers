import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { injectAiAgent } from '@angular-helpers/ai';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import { injectClipboardCopy } from '../../shared/utils/clipboard-copy';
import { StudioIconComponent, type StudioIconName } from '../studio-icon.component';
import { renderStudioMarkdown } from '../studio-markdown';
import { createStudioTools } from '../studio-tools';
import { StudioWorkspaceService } from '../studio-workspace.service';

@Component({
  selector: 'app-studio-ai-thread',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective, StudioIconComponent],
  styleUrls: ['../studio-markdown.css'],
  template: `
    <div class="flex h-full flex-col bg-base-100 text-base-content">
      <div
        class="flex items-center justify-between gap-2 border-b border-base-300 bg-base-200 px-3 py-2"
      >
        <div class="min-w-0 flex items-center gap-2">
          <h2 class="text-xs font-semibold m-0 truncate">AI Copilot</h2>
          <span
            class="badge badge-xs shrink-0 font-mono"
            [class.badge-warning]="isSimulatedMode()"
            [class.badge-success]="!isSimulatedMode()"
            data-testid="ai-provider-pill"
          >
            {{ isSimulatedMode() ? 'Simulated' : 'Prompt API' }}
          </span>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="text-[11px] font-mono text-base-content/75">
            {{ agent.steps().length }} step(s)
          </span>
          @if (isBusy()) {
            <button type="button" class="btn btn-xs btn-outline" (click)="agent.stop()">
              Stop
            </button>
          }
          <button type="button" class="btn btn-xs btn-ghost" (click)="clearConversation()">
            Clear
          </button>
        </div>
      </div>

      @if (isSimulatedMode()) {
        <div
          role="status"
          data-testid="ai-simulated-mode-banner"
          class="border-b border-base-300 bg-warning/10 px-3 py-1.5 text-[11px] leading-snug text-base-content"
        >
          <strong>Limited mode:</strong> Browser Prompt API is unavailable in this browser.
          Responses and workspace tools run with a deterministic simulated fallback.
        </div>
      }

      <div
        #messageFeed
        appScrollableRegion
        class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
        aria-live="polite"
        (scroll)="onFeedScroll()"
      >
        @if (agent.messages().length === 0) {
          <div class="space-y-3" data-testid="studio-ai-welcome">
            <div class="rounded-xl border border-base-300 bg-base-200 p-3 text-xs space-y-2">
              <p class="m-0 font-semibold text-base-content">
                Ask Angular Helpers docs or automate the workbench
              </p>
              <div class="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                @for (preset of starterPrompts; track preset.label) {
                  <button
                    type="button"
                    class="flex items-start gap-2.5 justify-start rounded-lg border border-base-300 bg-base-100 p-2.5 text-left text-xs font-normal transition-colors hover:border-primary hover:bg-base-200 focus-visible:outline-2 focus-visible:outline-primary"
                    [disabled]="isBusy()"
                    (click)="runPrompt(preset.prompt)"
                  >
                    <app-studio-icon [name]="preset.icon" [size]="15" class="mt-0.5 text-primary" />
                    <div class="min-w-0 flex-1">
                      <div class="font-semibold text-[12.5px] text-base-content">
                        {{ preset.label }}
                      </div>
                      <div class="mt-0.5 text-[11.5px] text-base-content/75">
                        {{ preset.description }}
                      </div>
                    </div>
                  </button>
                }
              </div>
            </div>

            <details class="rounded-lg border border-base-300 bg-base-200 px-3 py-2 text-xs">
              <summary class="cursor-pointer font-semibold text-base-content/85">
                Available agent tools (11)
              </summary>
              <ul class="mt-2 mb-0 pl-4 space-y-0.5 text-base-content/80">
                <li><code>search_angular_helpers_docs</code> — real Angular Helpers docs RAG</li>
                <li><code>open_angular_helpers_doc</code> — open any doc page in a pane</li>
                <li><code>open_angular_helpers_demo</code> — launch any live demo in a pane</li>
                <li><code>search_workspace_docs</code> — search workspace notes</li>
                <li><code>create_document</code> — add a Markdown note</li>
                <li>
                  <code>add_task_item</code> / <code>toggle_task_item</code> — manage checklists
                </li>
                <li><code>open_workspace_pane</code> — arrange split panes</li>
                <li>
                  <code>add_map_pin</code> / <code>focus_map_pin</code> — OpenLayers Field Map
                </li>
                <li><code>open_field_report_form</code> — AI Field Report form</li>
              </ul>
            </details>
          </div>
        }

        @for (msg of visibleMessages(); track msg.id) {
          @if (msg.role === 'user') {
            <article
              class="ml-6 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm"
            >
              <header
                class="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-base-content/75"
              >
                <span>You</span>
              </header>
              <p class="m-0 whitespace-pre-wrap break-words">{{ msg.content }}</p>
            </article>
          } @else {
            <article class="rounded-xl border border-base-300 bg-base-200 px-3 py-2.5 text-sm">
              <header
                class="mb-1 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-base-content/75"
              >
                <span>Assistant</span>
                <button
                  type="button"
                  class="btn btn-xs btn-ghost gap-1 normal-case font-normal focus-visible:outline-2 focus-visible:outline-primary"
                  [attr.aria-label]="'Copy assistant response'"
                  (click)="copyMessage(msg.id, msg.content)"
                >
                  <app-studio-icon
                    [name]="copiedMessageId() === msg.id ? 'check' : 'copy'"
                    [size]="12"
                  />
                  <span>{{ copiedMessageId() === msg.id ? 'Copied' : 'Copy' }}</span>
                </button>
              </header>
              <div
                class="studio-markdown text-[13.5px] leading-relaxed break-words"
                data-testid="studio-ai-markdown"
                [innerHTML]="msg.renderedHtml"
              ></div>
            </article>
          }
        }

        @if (agent.streamingReasoning()) {
          <article class="rounded-lg border border-primary/40 bg-base-200 px-3 py-2 text-xs">
            <header class="mb-1 font-semibold uppercase text-primary">reasoning (streaming)</header>
            <p class="m-0 whitespace-pre-wrap break-words">{{ agent.streamingReasoning() }}</p>
          </article>
        }

        @if (isBusy()) {
          <div
            role="status"
            data-testid="ai-thinking-indicator"
            class="flex items-center gap-2 rounded-lg border border-primary/30 bg-base-200 px-3 py-2 text-xs text-base-content/85"
          >
            <span class="loading loading-dots loading-xs text-primary" aria-hidden="true"></span>
            @if (agent.activeToolCall(); as toolCall) {
              <span
                >Running tool: <strong>{{ toolCall.name }}</strong
                >…</span
              >
            } @else if (isSimulatedMode()) {
              <span>Thinking… (simulated fallback)</span>
            } @else {
              <span>Thinking…</span>
            }
          </div>
        }

        @if (fallbackNotice(); as notice) {
          <div
            role="status"
            class="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-base-content"
          >
            {{ notice }}
          </div>
        }

        @if (errorMessage(); as message) {
          <div
            role="alert"
            class="rounded-lg border border-error/40 bg-error/10 p-3 text-xs text-base-content"
          >
            <strong>Agent error:</strong> {{ message }}
          </div>
        }

        @if (agent.steps().length > 0) {
          <details class="rounded-lg border border-base-300 bg-base-200 px-3 py-2 text-xs">
            <summary class="cursor-pointer font-semibold">
              Tool &amp; reasoning trace ({{ agent.steps().length }})
            </summary>
            <ol class="mt-2 mb-0 pl-4 space-y-1">
              @for (step of agent.steps(); track step.index) {
                <li>
                  <span class="font-semibold">Step {{ step.index + 1 }}</span> — {{ step.status }}
                  @if (step.toolCalls.length > 0) {
                    <span class="ml-1 inline-flex flex-wrap gap-1">
                      @for (call of step.toolCalls; track call.id) {
                        <span class="badge badge-xs badge-primary">{{ call.name }}</span>
                      }
                    </span>
                  }
                </li>
              }
            </ol>
          </details>
        }
      </div>

      @if (!isPinnedToBottom() && agent.messages().length > 0) {
        <div class="flex justify-center border-t border-base-300 bg-base-200 px-3 py-1">
          <button
            type="button"
            data-testid="jump-to-latest"
            class="btn btn-xs btn-outline focus-visible:outline-2 focus-visible:outline-primary"
            (click)="scrollToBottom()"
          >
            Jump to latest ↓
          </button>
        </div>
      }

      <form class="border-t border-base-300 bg-base-200 p-2.5" (submit)="submitDraft($event)">
        <div
          class="rounded-xl border border-base-300 bg-base-100 p-2 transition-colors focus-within:border-primary"
        >
          <label class="sr-only" [attr.for]="'studio-ai-input-' + threadId">Ask AI Copilot</label>
          <textarea
            [id]="'studio-ai-input-' + threadId"
            rows="2"
            class="w-full resize-none border-0 bg-base-100 p-1 text-[13px] leading-snug text-base-content focus:outline-none"
            placeholder="Ask Angular Helpers docs, launch a live demo, or manage workspace items…"
            [value]="draft()"
            (input)="draft.set($any($event.target).value)"
            (keydown)="onComposerKeydown($event)"
          ></textarea>
          <div class="mt-1 flex items-center justify-between gap-2 px-1">
            <span class="text-[11px] text-base-content/75">
              Enter to send · Shift+Enter for newline
            </span>
            @if (isBusy()) {
              <button type="button" class="btn btn-xs btn-outline" (click)="agent.stop()">
                Stop
              </button>
            } @else {
              <button
                type="submit"
                class="btn btn-xs btn-circle btn-primary"
                aria-label="Send message"
                [disabled]="!draft().trim()"
              >
                <app-studio-icon name="send" [size]="13" />
              </button>
            }
          </div>
        </div>
      </form>
    </div>
  `,
})
export class StudioAiThreadComponent {
  private readonly workspace = inject(StudioWorkspaceService);
  private readonly domSanitizer = inject(DomSanitizer);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly messageFeedRef = viewChild<ElementRef<HTMLElement>>('messageFeed');
  readonly threadId = this.workspace.activeChatThreadId();

  private readonly clipboardCopy = injectClipboardCopy({ legacy: true, resetMs: 2000 });
  readonly copiedMessageId = this.clipboardCopy.copiedKey;
  readonly draft = signal('');
  readonly fallbackNotice = signal<string | null>(null);
  readonly isPinnedToBottom = signal(true);

  readonly starterPrompts: readonly {
    icon: StudioIconName;
    label: string;
    description: string;
    prompt: string;
  }[] = [
    {
      icon: 'docs',
      label: 'Search Angular Helpers Docs',
      description: 'RAG search over official package docs & routes',
      prompt: 'Search Angular Helpers docs for @angular-helpers/ai RAG and chat threads.',
    },
    {
      icon: 'demo',
      label: 'Run Clipboard Live Demo',
      description: 'Open an interactive demo right inside a split pane',
      prompt: 'Open Clipboard live demo',
    },
    {
      icon: 'list',
      label: 'Summarize Release Checklist',
      description: 'Check open tasks in the collaborative Yjs list',
      prompt: 'Summarize the release checklist status.',
    },
    {
      icon: 'map',
      label: 'Open Field Map',
      description: 'Launch the OpenLayers map in a side pane',
      prompt: 'Open the Field Map in a split pane.',
    },
  ];

  readonly agent = injectAiAgent({
    threadId: this.threadId,
    systemPrompt:
      'You are the AI Studio workspace & Angular Helpers docs copilot. Use search_angular_helpers_docs and open_angular_helpers_doc for library documentation, open_angular_helpers_demo to launch interactive library demos in a pane, and workspace tools for notes, tasks, map pins, and split panes.',
    tools: createStudioTools(this.workspace),
    maxSteps: 4,
  });

  readonly isBusy = computed(() => {
    const status = this.agent.status();
    return status !== 'ready' && status !== 'error';
  });

  readonly isSimulatedMode = computed(() => this.agent.providerKind() !== 'built-in');

  readonly errorMessage = computed(() => {
    const err = this.agent.error();
    if (!err) return null;
    return err instanceof Error ? err.message : String(err);
  });

  readonly visibleMessages = computed(() =>
    this.agent
      .messages()
      .filter(
        (msg) => msg.role === 'user' || (msg.role === 'assistant' && msg.content.trim().length > 0),
      )
      .map((msg) => ({
        id: msg.id,
        role: msg.role,
        content: msg.content,
        renderedHtml: msg.role === 'assistant' ? this.renderMarkdown(msg.content) : '',
      })),
  );

  renderMarkdown(content: string): string {
    return renderStudioMarkdown(content, this.domSanitizer);
  }

  constructor() {
    effect(() => {
      // Re-pin scroll to latest output while the user stays near the bottom
      const tick = [
        this.agent.messages().length,
        this.agent.streamingReasoning().length,
        this.agent.steps().length,
        this.isBusy(),
      ].join(':');
      if (tick && this.isPinnedToBottom() && this.isBrowser) {
        this.scheduleScrollToBottom();
      }
    });
  }

  onFeedScroll(): void {
    const el = this.messageFeedRef()?.nativeElement;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    this.isPinnedToBottom.set(distanceFromBottom <= 40);
  }

  scrollToBottom(): void {
    this.isPinnedToBottom.set(true);
    this.scheduleScrollToBottom();
  }

  private scheduleScrollToBottom(): void {
    if (!this.isBrowser) return;
    const apply = () => {
      const el = this.messageFeedRef()?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(apply);
    } else {
      apply();
    }
  }

  onComposerKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.submitDraft(event);
    }
  }

  async copyMessage(messageId: string, content: string): Promise<void> {
    await this.clipboardCopy.copy({ text: content, key: messageId });
  }

  submitDraft(event: Event): void {
    event.preventDefault();
    const prompt = this.draft().trim();
    if (!prompt) return;
    this.draft.set('');
    void this.runPrompt(prompt);
  }

  async runPrompt(prompt: string): Promise<void> {
    this.fallbackNotice.set(null);
    this.scrollToBottom();
    try {
      const reply = await this.agent.run(prompt);
      if (!reply && this.agent.status() !== 'error') {
        this.fallbackNotice.set(
          'Simulated assistant did not produce a reply for this prompt. Try one of the quick prompts above or switch to a browser with Built-in Prompt API.',
        );
      }
    } catch {
      this.fallbackNotice.set(
        'Assistant request failed in this browser environment. Try a quick prompt or check the console for details.',
      );
    }
  }

  clearConversation(): void {
    this.fallbackNotice.set(null);
    this.agent.clear();
  }
}
