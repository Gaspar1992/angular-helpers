import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  SecurityContext,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { injectAiAgent } from '@angular-helpers/ai';
import { marked } from 'marked';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import { createStudioTools } from '../studio-tools';
import { StudioWorkspaceService } from '../studio-workspace.service';

@Component({
  selector: 'app-studio-ai-thread',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective],
  styles: `
    :host ::ng-deep .studio-markdown :where(p) {
      margin: 0 0 0.5rem;
    }
    :host ::ng-deep .studio-markdown :where(p:last-child) {
      margin-bottom: 0;
    }
    :host ::ng-deep .studio-markdown :where(h1, h2, h3, h4) {
      font-weight: 700;
      margin: 0.75rem 0 0.35rem;
      line-height: 1.3;
    }
    :host ::ng-deep .studio-markdown :where(ul, ol) {
      margin: 0.25rem 0 0.5rem;
      padding-left: 1.25rem;
    }
    :host ::ng-deep .studio-markdown :where(ul) {
      list-style-type: disc;
    }
    :host ::ng-deep .studio-markdown :where(ol) {
      list-style-type: decimal;
    }
    :host ::ng-deep .studio-markdown :where(li) {
      margin-bottom: 0.2rem;
    }
    :host ::ng-deep .studio-markdown :where(blockquote) {
      border-left: 3px solid var(--color-primary);
      margin: 0.5rem 0;
      padding: 0.25rem 0.75rem;
      background: var(--color-base-300);
      border-radius: 0.25rem;
    }
    :host ::ng-deep .studio-markdown :where(code) {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.8em;
      padding: 0.1rem 0.3rem;
      border-radius: 0.25rem;
      background: var(--color-base-300);
    }
    :host ::ng-deep .studio-markdown :where(pre) {
      overflow-x: auto;
      margin: 0.5rem 0;
      padding: 0.65rem 0.75rem;
      border-radius: 0.5rem;
      background: var(--color-base-300);
      border: 1px solid var(--color-base-300);
    }
    :host ::ng-deep .studio-markdown :where(pre code) {
      padding: 0;
      background: none;
    }
    :host ::ng-deep .studio-markdown :where(strong) {
      font-weight: 700;
    }
    :host ::ng-deep .studio-markdown :where(a) {
      color: var(--color-primary);
      text-decoration: underline;
    }
  `,
  template: `
    <div class="flex h-full flex-col bg-base-100 text-base-content">
      <div
        class="flex items-center justify-between gap-2 border-b border-base-300 bg-base-200 px-3 py-2"
      >
        <div class="min-w-0">
          <h2 class="text-xs font-semibold m-0 truncate">AI Copilot</h2>
          <p class="text-[11px] text-base-content/75 m-0">
            Status: {{ agent.status() }} · {{ agent.steps().length }} step(s)
          </p>
        </div>
        <div class="flex items-center gap-1">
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

      <div class="flex flex-wrap gap-1.5 border-b border-base-300 bg-base-200 px-3 py-2">
        @for (preset of quickPrompts; track preset.label) {
          <button
            type="button"
            class="btn btn-xs btn-outline"
            [disabled]="isBusy()"
            (click)="runPrompt(preset.prompt)"
          >
            {{ preset.label }}
          </button>
        }
      </div>

      <div
        #messageFeed
        appScrollableRegion
        class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
        aria-live="polite"
        (scroll)="onFeedScroll()"
      >
        @if (agent.messages().length === 0) {
          <div
            class="rounded-lg border border-base-300 bg-base-200 p-3 text-xs text-base-content/80"
          >
            <p class="font-semibold m-0 mb-1">Workspace &amp; docs tools ready:</p>
            <ul class="m-0 pl-4 space-y-0.5">
              <li><code>search_angular_helpers_docs</code> — real Angular Helpers docs RAG</li>
              <li><code>open_angular_helpers_doc</code> — open any doc page in a pane</li>
              <li><code>search_workspace_docs</code> — search workspace notes</li>
              <li><code>create_document</code> — add a Markdown note</li>
              <li>
                <code>add_task_item</code> / <code>toggle_task_item</code> — manage checklists
              </li>
              <li><code>open_workspace_pane</code> — arrange split panes</li>
              <li><code>add_map_pin</code> / <code>focus_map_pin</code> — OpenLayers Field Map</li>
              <li><code>open_field_report_form</code> — AI Field Report form</li>
            </ul>
          </div>
        }

        @for (msg of visibleMessages(); track msg.id) {
          <article
            class="rounded-lg border border-base-300 px-3 py-2 text-sm"
            [class.bg-base-200]="msg.role !== 'user'"
            [class.bg-primary/10]="msg.role === 'user'"
          >
            <header
              class="mb-1 flex items-center justify-between text-xs font-semibold uppercase text-base-content/75"
            >
              <span>{{ msg.role }}</span>
            </header>
            @if (msg.role === 'user') {
              <p class="m-0 whitespace-pre-wrap break-words">{{ msg.content }}</p>
            } @else {
              <div
                class="studio-markdown text-sm leading-relaxed break-words"
                data-testid="studio-ai-markdown"
                [innerHTML]="msg.renderedHtml"
              ></div>
            }
          </article>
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

      <form
        class="flex items-center gap-2 border-t border-base-300 bg-base-200 p-2.5"
        (submit)="submitDraft($event)"
      >
        <label class="sr-only" [attr.for]="'studio-ai-input-' + threadId">Ask AI Copilot</label>
        <input
          [id]="'studio-ai-input-' + threadId"
          type="text"
          class="input input-sm input-bordered min-w-0 flex-1 bg-base-100"
          placeholder="Ask Angular Helpers docs, create a note, or manage tasks…"
          [value]="draft()"
          (input)="draft.set($any($event.target).value)"
        />
        <button
          type="submit"
          class="btn btn-sm btn-primary"
          [disabled]="!draft().trim() || isBusy()"
        >
          Send
        </button>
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

  readonly draft = signal('');
  readonly fallbackNotice = signal<string | null>(null);
  readonly isPinnedToBottom = signal(true);

  readonly quickPrompts: readonly { label: string; prompt: string }[] = [
    {
      label: 'Angular Helpers Docs',
      prompt: 'Search Angular Helpers docs for @angular-helpers/ai RAG and chat threads.',
    },
    { label: 'Clipboard live demo', prompt: 'Open Clipboard live demo' },
    { label: 'Search notes (RAG)', prompt: 'Search workspace docs for architecture and RAG.' },
    { label: 'Release status', prompt: 'Summarize the release checklist status.' },
    { label: 'Add task', prompt: 'Add a task to test multi-pane layout persistence.' },
    { label: 'Focus Madrid pin', prompt: 'Focus the Field Map on Madrid HQ.' },
    { label: 'Open Field Map', prompt: 'Open the Field Map in a split pane.' },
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
    const rawHtml = marked.parse(content, {
      async: false,
      gfm: true,
      breaks: true,
    }) as string;
    return this.domSanitizer.sanitize(SecurityContext.HTML, rawHtml) ?? '';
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
