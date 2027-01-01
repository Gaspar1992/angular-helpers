import { JsonPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import {
  type AiChatMessage,
  type AiToolResult,
  defineAiTool,
  injectAiAgent,
} from '@angular-helpers/ai';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { FocusHandoffDirective } from '../../../shared/directives/focus-handoff.directive';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { AI_SNIPPETS } from '../ai.snippets';

interface AgentPreset {
  readonly label: string;
  readonly prompt: string;
}

const AGENT_PRESETS: readonly AgentPreset[] = [
  {
    label: 'Release status',
    prompt: 'Check release status for v2.4.0 and summarize blockers',
  },
  {
    label: 'Search AI docs',
    prompt: 'Search @angular-helpers/ai docs for injectAiAgent examples',
  },
];

const GET_RELEASE_STATUS_TOOL = defineAiTool({
  name: 'getReleaseStatus',
  description: 'Fetches current release health, target version metadata, and blocking issues.',
  inputSchema: {
    type: 'object',
    properties: {
      release: { type: 'string', description: 'Semantic version tag (e.g. v2.4.0).' },
      includeBlockers: { type: 'boolean', description: 'Include active release blockers.' },
    },
    required: ['release'],
  } as const,
  execute: ({ release, includeBlockers }) => ({
    release: release || 'v2.4.0',
    status: 'at_risk',
    blockers:
      includeBlockers === false
        ? []
        : ['WebGPU fallback timeout on Safari', 'Signal memory leak in stream'],
  }),
});

const SEARCH_DOCS_TOOL = defineAiTool({
  name: 'searchDocs',
  description: 'Queries indexed @angular-helpers/ai API docs and signal usage examples.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search keywords.' },
      limit: { type: 'number', description: 'Maximum results to return.' },
    },
    required: ['query'],
  } as const,
  execute: ({ query, limit }) => {
    const max = typeof limit === 'number' && limit > 0 ? limit : 3;
    return {
      query,
      matches: [
        'injectAiAgent — Multi-step tool loop with human-in-the-loop approval',
        'injectLanguageDetector — BCP-47 language candidates with prompt fallback',
        'aiResource — Declarative signal-driven inference resource',
      ].slice(0, max),
    };
  },
});

const INITIAL_AGENT_MESSAGES: readonly AiChatMessage[] = [
  {
    id: 'agent-seed-user',
    role: 'user',
    content: 'Check release status and summarize blockers',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  },
  {
    id: 'agent-seed-assistant',
    role: 'assistant',
    content:
      'Release v2.4.0 is currently at_risk with 2 active blocker(s):\n• WebGPU fallback timeout on Safari\n• Signal memory leak in stream',
    createdAt: new Date('2026-01-01T00:00:01.000Z'),
  },
];

@Component({
  selector: 'app-ai-agent-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [JsonPipe, DemoCardComponent, FocusHandoffDirective, ScrollableRegionDirective],
  host: { class: 'block' },
  template: `
    <div
      class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
      data-testid="ai-agent-workspace"
    >
      <!-- Left Primary Card: Agent & Tool Loop (~58% / 7 cols) -->
      <div class="lg:col-span-7 min-w-0 flex flex-col">
        <app-demo-card class="h-full" [demo]="demo">
          <ng-container demo-badges>
            <span class="badge badge-sm badge-primary font-mono">INJECTAIAGENT</span>
          </ng-container>

          <div class="flex-1 flex flex-col gap-4" data-testid="ai-agent-widget">
            <!-- Quick Presets -->
            <div
              class="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Agent prompt presets"
            >
              <span class="text-xs font-semibold text-base-content/65 mr-1">Presets:</span>
              @for (preset of presets; track preset.label) {
                <button
                  type="button"
                  class="rounded-full border border-border-control bg-base-200/70 px-2.5 py-1 text-xs font-medium text-base-content not-aria-disabled:hover:border-primary not-aria-disabled:hover:bg-primary/10 not-aria-disabled:hover:text-primary transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:cursor-not-allowed"
                  [attr.aria-disabled]="isBusy() ? 'true' : null"
                  (click)="runPreset(preset.prompt, $event)"
                >
                  {{ preset.label }}
                </button>
              }
            </div>

            <!-- Pending Human Approval Prompt -->
            @if (agent.pendingApprovals().length > 0) {
              <div
                class="rounded-xl border border-warning/40 bg-warning/10 p-3.5 space-y-2.5"
                role="region"
                aria-label="Pending tool approvals"
                data-testid="ai-agent-approval-banner"
              >
                @for (req of agent.pendingApprovals(); track req.toolCallId) {
                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <div class="space-y-0.5 min-w-0">
                      <p class="text-xs font-semibold text-warning m-0">
                        Approval required:
                        <code class="font-mono text-base-content">{{ req.toolCall.name }}</code>
                      </p>
                      <p class="text-xs font-mono text-base-content/75 m-0 truncate">
                        {{ req.toolCall.args | json }}
                      </p>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        class="btn btn-success btn-xs font-semibold"
                        data-testid="ai-agent-approve-btn"
                        [appFocusHandoff]="approvalFocusTargets"
                        (click)="respondApproval(req.toolCallId, true)"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        class="btn btn-outline btn-error btn-xs font-semibold"
                        data-testid="ai-agent-deny-btn"
                        [appFocusHandoff]="approvalFocusTargets"
                        (click)="respondApproval(req.toolCallId, false)"
                      >
                        Deny
                      </button>
                    </div>
                  </div>
                }
              </div>
            }

            <!-- Conversation & Tool Execution Trace -->
            <div
              class="min-h-[240px] max-h-[420px] flex-1 overflow-y-auto rounded-xl border border-base-content/10 bg-base-100/70 p-4 space-y-3.5"
              [appScrollableRegion]="'Agent conversation and tool trace'"
              data-testid="ai-agent-feed"
            >
              @if (agent.messages().length === 0 && agent.steps().length === 0) {
                <p class="text-xs text-base-content/60 text-center py-8 m-0">
                  Trace cleared. Run a preset or ask the agent to call a tool.
                </p>
              } @else {
                @for (msg of agent.messages(); track msg.id) {
                  @if (msg.role === 'user') {
                    <div class="flex items-start gap-2.5">
                      <span
                        class="w-7 h-7 rounded-lg bg-base-200 border border-base-content/10 flex items-center justify-center text-xs font-bold text-base-content/75 shrink-0"
                        aria-hidden="true"
                      >
                        U
                      </span>
                      <div class="space-y-1 min-w-0">
                        <span
                          class="text-[11px] font-semibold uppercase tracking-wider text-base-content/60"
                          >User</span
                        >
                        <p
                          class="m-0 rounded-lg border border-base-content/10 bg-base-200/70 px-3 py-2 text-sm text-base-content"
                        >
                          {{ msg.content }}
                        </p>
                      </div>
                    </div>
                  } @else if (msg.role === 'assistant') {
                    @if (msg.content) {
                      <div class="flex items-start gap-2.5">
                        <span
                          class="w-7 h-7 rounded-lg bg-primary/15 border border-primary/30 flex items-center justify-center text-xs font-bold text-primary shrink-0"
                          aria-hidden="true"
                        >
                          ✦
                        </span>
                        <div class="space-y-1 min-w-0 flex-1">
                          <span
                            class="text-[11px] font-semibold uppercase tracking-wider text-primary"
                            >Assistant</span
                          >
                          <div
                            class="rounded-lg border border-base-content/10 bg-base-200/60 px-3.5 py-2.5 text-sm text-base-content whitespace-pre-line"
                            data-testid="ai-agent-assistant-reply"
                          >
                            {{ msg.content }}
                          </div>
                        </div>
                      </div>
                    }
                    @if (msg.toolCalls?.length) {
                      @for (call of msg.toolCalls; track call.id) {
                        @let result = toolResultsByCallId().get(call.id);
                        <div
                          class="ml-0 sm:ml-9 rounded-xl border border-base-content/15 bg-base-200/50 overflow-hidden"
                          data-testid="ai-agent-tool-trace"
                        >
                          <div
                            class="px-3.5 py-2 bg-base-200/90 border-b border-base-content/10 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div class="flex items-center gap-2 text-xs font-mono">
                              <span
                                class="w-2 h-2 rounded-full"
                                [class.bg-success]="result && !result.denied && !result.isError"
                                [class.bg-warning]="!result || result.denied"
                                [class.bg-error]="result?.isError"
                                aria-hidden="true"
                              ></span>
                              <span class="text-base-content/75">tool_call:</span>
                              <span class="font-semibold text-primary">{{ call.name }}</span>
                            </div>
                            <span
                              class="badge badge-xs font-mono"
                              [class.badge-success]="result && !result.denied && !result.isError"
                              [class.badge-warning]="!result || result.denied"
                              [class.badge-error]="result?.isError"
                            >
                              {{ toolStatusLabel(call.id, result) }}
                            </span>
                          </div>
                          <div class="p-3 space-y-2.5 text-xs font-mono">
                            <div>
                              <div class="text-[11px] font-sans text-base-content/60 mb-1">
                                Arguments
                              </div>
                              <pre
                                class="m-0 rounded-lg border border-base-content/10 bg-base-100/80 p-2 overflow-x-auto text-base-content/85"
                                [appScrollableRegion]="call.name + ' arguments JSON'"
                                data-testid="ai-agent-tool-args"
                                >{{ call.args | json }}</pre>
                            </div>
                            @if (result) {
                              <div>
                                <div class="text-[11px] font-sans text-base-content/60 mb-1">
                                  Result
                                </div>
                                <pre
                                  class="m-0 rounded-lg border border-base-content/10 bg-base-100/80 p-2 overflow-x-auto"
                                  [appScrollableRegion]="call.name + ' result JSON'"
                                  [class.text-success]="!result.denied && !result.isError"
                                  [class.text-warning]="result.denied"
                                  [class.text-error]="result.isError"
                                  data-testid="ai-agent-tool-result"
                                  >{{
                                    (result.denied
                                      ? { denied: true, reason: result.denialReason }
                                      : result.isError
                                        ? { error: result.error }
                                        : result.output
                                    ) | json
                                  }}</pre>
                              </div>
                            }
                          </div>
                        </div>
                      }
                    }
                  }
                }
              }
            </div>

            @if (errorMessage(); as errText) {
              <div
                role="alert"
                class="rounded-xl border border-error/30 bg-error/10 px-3.5 py-2 text-xs font-medium text-error"
                data-testid="ai-agent-error"
              >
                {{ errText }}
              </div>
            }

            <!-- Bottom Prompt Input Bar -->
            <form
              class="pt-2 border-t border-base-content/10 flex flex-wrap sm:flex-nowrap items-center gap-2"
              (submit)="onSubmit($event)"
            >
              <label for="ai-agent-input" class="sr-only">Agent prompt</label>
              <input
                id="ai-agent-input"
                type="text"
                class="input input-bordered input-sm flex-1 min-w-[200px] bg-base-100 text-sm"
                placeholder="Ask the agent to run a tool or inspect release status..."
                [value]="promptDraft()"
                (input)="onPromptInput($event)"
                data-testid="ai-agent-input"
              />
              <button
                type="button"
                class="btn btn-outline btn-sm font-semibold"
                [attr.aria-disabled]="isClearDisabled() ? 'true' : null"
                (click)="clear($event)"
                data-testid="ai-agent-clear-btn"
              >
                Clear
              </button>
              @if (isBusy()) {
                <button
                  type="button"
                  class="btn btn-outline btn-error btn-sm font-semibold"
                  [appFocusHandoff]="stopFocusTargets"
                  (click)="stop()"
                  data-testid="ai-agent-stop-btn"
                >
                  Stop
                </button>
              } @else {
                <button
                  type="submit"
                  class="btn btn-primary btn-sm font-semibold"
                  [attr.aria-disabled]="isRunDisabled() ? 'true' : null"
                  [appFocusHandoff]="runFocusTargets"
                  (click)="onRunClick($event)"
                  data-testid="ai-agent-run-btn"
                >
                  Run Agent
                </button>
              }
            </form>
          </div>
        </app-demo-card>
      </div>

      <!-- Right Companion Card: Registered Tools & Approval (~42% / 5 cols) -->
      <aside class="lg:col-span-5 min-w-0 flex flex-col" aria-label="Registered Tools and Approval">
        <div
          class="demo-viewer-card flex-1 flex flex-col justify-between gap-5 rounded-3xl border border-base-content/10 bg-base-200/50 p-5 sm:p-6"
          data-testid="ai-agent-tools-panel"
        >
          <div class="space-y-4">
            <div
              class="flex items-center justify-between gap-2 pb-3 border-b border-base-content/10"
            >
              <h3 class="text-base font-bold text-base-content m-0">
                Registered Tools &amp; Approval
              </h3>
              <span class="badge badge-sm badge-outline font-mono">
                {{ registeredTools.length }} tools
              </span>
            </div>

            <div class="space-y-3">
              @for (tool of registeredTools; track tool.name) {
                <div
                  class="rounded-xl border border-base-content/10 bg-base-100/70 p-3.5 space-y-2"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-mono text-xs font-semibold text-primary">{{
                      tool.name
                    }}</span>
                    <span
                      class="badge badge-xs font-mono"
                      [class.badge-success]="lastCalledToolName() === tool.name"
                      [class.badge-ghost]="lastCalledToolName() !== tool.name"
                    >
                      {{ lastCalledToolName() === tool.name ? 'Active' : 'Standby' }}
                    </span>
                  </div>
                  <p class="m-0 text-xs text-base-content/75 leading-relaxed">
                    {{ tool.description }}
                  </p>
                  <div
                    class="rounded-lg border border-base-content/10 bg-base-200/70 px-2.5 py-1.5 font-mono text-xs text-base-content/80"
                  >
                    {{ tool.signature }}
                  </div>
                </div>
              }
            </div>
          </div>

          <div class="space-y-3 pt-4 border-t border-base-content/10">
            <label
              class="flex items-center justify-between gap-3 rounded-xl border border-base-content/10 bg-base-100/70 p-3 cursor-pointer"
            >
              <div class="space-y-0.5">
                <span class="block text-sm font-semibold text-base-content">
                  Require human approval
                </span>
                <span class="block text-xs text-base-content/70">
                  Pause execution before invoking agent tools
                </span>
              </div>
              <input
                type="checkbox"
                class="toggle toggle-primary toggle-sm"
                [checked]="requireApproval()"
                (change)="onApprovalToggle($event)"
                data-testid="ai-agent-approval-toggle"
              />
            </label>

            <div
              class="flex items-center justify-between gap-2 rounded-xl border border-success/30 bg-success/10 px-3.5 py-2.5 text-xs"
              data-testid="ai-agent-provider-status"
            >
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-success shrink-0" aria-hidden="true"></span>
                <span class="font-medium text-success">{{ providerStatusLabel() }}</span>
              </div>
              <span class="font-mono text-base-content/75">{{ agent.status() }}</span>
            </div>
          </div>
        </div>
      </aside>
    </div>
  `,
})
export class AiAgentWidgetComponent {
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  protected readonly demo = AI_SNIPPETS.aiAgent;
  protected readonly presets = AGENT_PRESETS;

  protected readonly registeredTools = [
    {
      name: GET_RELEASE_STATUS_TOOL.name,
      description: GET_RELEASE_STATUS_TOOL.description,
      signature: '(release: string, includeBlockers?: boolean)',
    },
    {
      name: SEARCH_DOCS_TOOL.name,
      description: SEARCH_DOCS_TOOL.description,
      signature: '(query: string, limit?: number)',
    },
  ] as const;

  protected readonly promptDraft = signal('');
  protected readonly requireApproval = signal(false);

  readonly agent = injectAiAgent({
    tools: [GET_RELEASE_STATUS_TOOL, SEARCH_DOCS_TOOL],
    initialMessages: INITIAL_AGENT_MESSAGES,
    requiresApproval: () => this.requireApproval(),
  });

  protected readonly isBusy = computed(() => {
    const status = this.agent.status();
    return (
      status === 'submitted' ||
      status === 'calling-tool' ||
      status === 'awaiting-approval' ||
      status === 'streaming'
    );
  });

  protected readonly toolResultsByCallId = computed(() => {
    const map = new Map<string, AiToolResult>();
    for (const msg of this.agent.messages()) {
      if (msg.role === 'tool' && msg.toolResult) {
        map.set(msg.toolResult.toolCallId, msg.toolResult);
      }
    }
    return map;
  });

  protected readonly pendingApprovalIds = computed(
    () => new Set(this.agent.pendingApprovals().map((req) => req.toolCallId)),
  );

  protected readonly activeToolCallIds = computed(
    () => new Set(this.agent.activeToolCalls().map((call) => call.id)),
  );

  protected readonly inFlightStepToolCallIds = computed(() => {
    const ids = new Set<string>();
    for (const step of this.agent.steps()) {
      if (step.status === 'running' || step.status === 'awaiting-approval') {
        for (const call of step.toolCalls) {
          ids.add(call.id);
        }
      }
    }
    return ids;
  });

  protected readonly lastCalledToolName = computed<string | null>(() => {
    const messages = this.agent.messages();
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const toolCalls = messages[i].toolCalls;
      if (toolCalls && toolCalls.length > 0) {
        return toolCalls[toolCalls.length - 1].name;
      }
    }
    return null;
  });

  protected readonly providerStatusLabel = computed(() => {
    const kind =
      this.agent.providerKind() === 'built-in' ? 'Built-in Prompt API' : 'Fallback Provider Active';
    const usage = this.agent.contextUsage();
    const windowSize = this.agent.contextWindow();
    if (usage !== null && windowSize !== null) {
      return `${kind} · ${usage} / ${windowSize} tokens`;
    }
    const messageCount = this.agent.messages().length;
    if (messageCount > 0) {
      return `${kind} · ${messageCount} seeded ${messageCount === 1 ? 'message' : 'messages'}`;
    }
    return `${kind} · Context: idle`;
  });

  protected readonly errorMessage = computed(() => {
    const err = this.agent.error();
    if (!err) return null;
    return err instanceof Error ? err.message : String(err);
  });

  private lastAnnouncedApprovalKey = '';

  constructor() {
    effect(() => {
      const pending = this.agent.pendingApprovals();
      const key = pending.map((req) => req.toolCallId).join(',');
      if (!key) {
        this.lastAnnouncedApprovalKey = '';
        return;
      }
      if (key === this.lastAnnouncedApprovalKey) {
        return;
      }
      this.lastAnnouncedApprovalKey = key;
      const toolNames = pending.map((req) => req.toolCall.name).join(', ');
      this.liveAnnouncer.announce(
        pending.length === 1
          ? `Approval required for tool ${toolNames}. Execution paused.`
          : `Approval required for ${pending.length} tools (${toolNames}). Execution paused.`,
      );
    });
  }

  protected toolStatusLabel(callId: string, result: AiToolResult | undefined): string {
    if (result) {
      if (result.denied) return 'Denied';
      if (result.isError) return 'Error';
      return 'Completed';
    }
    if (this.pendingApprovalIds().has(callId)) {
      return 'Awaiting approval';
    }
    if (this.activeToolCallIds().has(callId)) {
      return 'Running';
    }
    if (this.isBusy() && this.inFlightStepToolCallIds().has(callId)) {
      return this.agent.status() === 'awaiting-approval' ? 'Awaiting approval' : 'Running';
    }
    return 'Aborted';
  }

  protected onPromptInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    if (target) {
      this.promptDraft.set(target.value);
    }
  }

  protected onApprovalToggle(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    if (target) {
      this.requireApproval.set(target.checked);
    }
  }

  protected readonly approvalFocusTargets: readonly string[] = [
    '[data-testid="ai-agent-approve-btn"]',
    '#ai-agent-input',
  ];

  protected readonly stopFocusTargets: readonly string[] = [
    '[data-testid="ai-agent-run-btn"]',
    '#ai-agent-input',
  ];

  protected readonly runFocusTargets: readonly string[] = [
    '[data-testid="ai-agent-stop-btn"]',
    '#ai-agent-input',
  ];

  protected readonly isClearDisabled = computed(
    () => this.agent.messages().length === 0 && this.agent.steps().length === 0 && !this.isBusy(),
  );

  protected readonly isRunDisabled = computed(() => !this.promptDraft().trim());

  protected onRunClick(event: Event): void {
    if (this.isRunDisabled() || this.isBusy()) {
      event.preventDefault();
    }
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    const text = this.promptDraft().trim();
    if (!text || this.isBusy()) {
      return;
    }
    this.promptDraft.set('');
    await this.runPrompt(text);
  }

  protected async runPreset(prompt: string, event?: Event): Promise<void> {
    if (this.isBusy()) {
      event?.preventDefault();
      return;
    }
    this.promptDraft.set('');
    await this.runPrompt(prompt);
  }

  protected respondApproval(toolCallId: string, approved: boolean): void {
    this.agent.respondToToolApproval({
      toolCallId,
      approved,
      ...(approved ? {} : { reason: 'Denied by user in playground.' }),
    });
    this.liveAnnouncer.announce(approved ? 'Tool call approved.' : 'Tool call denied.');
  }

  protected stop(): void {
    this.agent.stop();
    this.liveAnnouncer.announce('Agent execution stopped.');
  }

  protected clear(event?: Event): void {
    if (this.isClearDisabled()) {
      event?.preventDefault();
      return;
    }
    this.agent.clear();
    this.liveAnnouncer.announce('Agent trace cleared.');
  }

  private async runPrompt(prompt: string): Promise<void> {
    this.liveAnnouncer.announce('Running agent prompt.');
    try {
      await this.agent.run(prompt);
      this.liveAnnouncer.announce('Agent run complete.');
    } catch {
      // Captured reactively in agent.error()
    }
  }
}
