import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { injectAiAgent } from '@angular-helpers/ai';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import { createStudioTools } from '../studio-tools';
import { StudioWorkspaceService } from '../studio-workspace.service';

@Component({
  selector: 'app-studio-ai-pane',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective],
  template: `
    <div class="flex h-full flex-col bg-base-100 text-base-content">
      <div
        class="flex items-center justify-between gap-2 border-b border-base-300 bg-base-200 px-4 py-2.5"
      >
        <div>
          <h2 class="text-sm font-semibold m-0">AI Copilot</h2>
          <p class="text-xs text-base-content/75 m-0">
            Status: {{ agent.status() }} · {{ agent.steps().length }} step(s)
          </p>
        </div>
        <div class="flex items-center gap-1.5">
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

      <div class="flex flex-wrap gap-1.5 border-b border-base-300 bg-base-200 px-4 py-2">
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
        appScrollableRegion
        class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
        aria-live="polite"
      >
        @if (agent.messages().length === 0) {
          <div
            class="rounded-lg border border-base-300 bg-base-200 p-4 text-xs text-base-content/80"
          >
            <p class="font-semibold m-0 mb-1">Workspace tools ready:</p>
            <ul class="m-0 pl-4 space-y-0.5">
              <li><code>search_workspace_docs</code> — local RAG search</li>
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

        @for (msg of agent.messages(); track msg.id) {
          @if (msg.content.trim().length > 0 || msg.role === 'user') {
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
              <p class="m-0 whitespace-pre-wrap break-words">{{ msg.content }}</p>
            </article>
          }
        }

        @if (agent.streamingReasoning()) {
          <article class="rounded-lg border border-primary/40 bg-base-200 px-3 py-2 text-xs">
            <header class="mb-1 font-semibold uppercase text-primary">reasoning (streaming)</header>
            <p class="m-0 whitespace-pre-wrap break-words">{{ agent.streamingReasoning() }}</p>
          </article>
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
      </div>

      <form
        class="flex items-center gap-2 border-t border-base-300 bg-base-200 p-3"
        (submit)="submitDraft($event)"
      >
        <label class="sr-only" for="studio-ai-input">Ask AI Copilot</label>
        <input
          id="studio-ai-input"
          type="text"
          class="input input-sm input-bordered min-w-0 flex-1 bg-base-100"
          placeholder="Ask to search docs, create a note, or manage tasks…"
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
export class StudioAiPaneComponent {
  private readonly workspace = inject(StudioWorkspaceService);

  readonly draft = signal('');
  readonly fallbackNotice = signal<string | null>(null);

  readonly quickPrompts: readonly { label: string; prompt: string }[] = [
    { label: 'Search docs (RAG)', prompt: 'Search workspace docs for architecture and RAG.' },
    { label: 'Release status', prompt: 'Summarize the release checklist status.' },
    { label: 'Add task', prompt: 'Add a task to test multi-pane layout persistence.' },
    { label: 'Open doc split', prompt: 'Open the Field Release Checklist Brief in a split pane.' },
    { label: 'Focus Madrid pin', prompt: 'Focus the Field Map on Madrid HQ.' },
    { label: 'Open Field Map', prompt: 'Open the Field Map in a split pane.' },
  ];

  readonly agent = injectAiAgent({
    systemPrompt:
      'You are the AI Studio workspace copilot. Use the registered tools to search documents, create notes, manage task lists, and arrange split panes.',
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

  submitDraft(event: Event): void {
    event.preventDefault();
    const prompt = this.draft().trim();
    if (!prompt) return;
    this.draft.set('');
    void this.runPrompt(prompt);
  }

  async runPrompt(prompt: string): Promise<void> {
    this.fallbackNotice.set(null);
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
