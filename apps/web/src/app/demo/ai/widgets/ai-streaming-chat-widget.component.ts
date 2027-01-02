import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  linkedSignal,
  PLATFORM_ID,
  SecurityContext,
  signal,
  viewChild,
} from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { marked } from 'marked';
import { type AiChatMessage, defineAiTool, injectChat } from '@angular-helpers/ai';
import {
  exposeSignalAsTool,
  injectWebMcpSupport,
  registerAiTool,
} from '@angular-helpers/ai/webmcp';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { AI_SNIPPETS } from '../ai.snippets';
import { AiPlaygroundStateService } from '../ai-playground-state.service';

export interface ChatPromptPreset {
  readonly label: string;
  readonly prompt: string;
}

interface RenderedUserMessage {
  readonly kind: 'user';
  readonly message: AiChatMessage;
  readonly content: string;
}

interface RenderedAssistantMessage {
  readonly kind: 'assistant';
  readonly message: AiChatMessage;
  readonly content: string;
  readonly html: SafeHtml;
}

type RenderedChatMessage = RenderedUserMessage | RenderedAssistantMessage;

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
    reasoning:
      'Analyzing Angular signal inputs: focusing on reactive graph propagation via computed()/effect() and replacing ngOnChanges with inline transform/alias options.',
    citations: [
      {
        id: 'docs-angular-signals',
        title: 'Angular Signal Inputs & Reactivity',
        url: '/docs/ai/inject-chat',
        snippet:
          'Signal-first primitives compose naturally with input(), computed(), and effect().',
      },
    ],
    createdAt: new Date('2026-01-01T00:00:01.000Z'),
  },
];

@Component({
  selector: 'app-ai-streaming-chat-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, ScrollableRegionDirective],
  host: { class: 'block' },
  styles: [
    `
      :host ::ng-deep .ai-markdown :where(p) {
        margin: 0 0 0.5rem;
      }
      :host ::ng-deep .ai-markdown :where(p:last-child) {
        margin-bottom: 0;
      }
      :host ::ng-deep .ai-markdown :where(h1, h2, h3, h4) {
        margin: 0.75rem 0 0.35rem;
        font-weight: 700;
        color: var(--color-base-content);
      }
      :host ::ng-deep .ai-markdown :where(ul, ol) {
        margin: 0.35rem 0 0.5rem;
        padding-left: 1.25rem;
      }
      :host ::ng-deep .ai-markdown :where(ul) {
        list-style-type: disc;
      }
      :host ::ng-deep .ai-markdown :where(ol) {
        list-style-type: decimal;
      }
      :host ::ng-deep .ai-markdown :where(li) {
        margin: 0.2rem 0;
      }
      :host ::ng-deep .ai-markdown :where(blockquote) {
        margin: 0.5rem 0;
        padding: 0.35rem 0.75rem;
        border-left: 3px solid color-mix(in oklch, var(--color-primary) 60%, transparent);
        background: color-mix(in oklch, var(--color-base-content) 4%, transparent);
        border-radius: 0 0.375rem 0.375rem 0;
      }
      :host ::ng-deep .ai-markdown :where(code) {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.8125rem;
        padding: 0.125rem 0.375rem;
        border-radius: 0.375rem;
        background: color-mix(in oklch, var(--color-base-content) 10%, transparent);
        color: var(--color-base-content);
      }
      :host ::ng-deep .ai-markdown :where(pre) {
        overflow-x: auto;
        padding: 0.75rem 0.875rem;
        margin: 0.625rem 0;
        border-radius: 0.625rem;
        background: color-mix(in oklch, var(--color-base-content) 8%, var(--color-base-100));
        border: 1px solid color-mix(in oklch, var(--color-base-content) 14%, transparent);
        font-size: 0.8125rem;
        line-height: 1.55;
      }
      :host ::ng-deep .ai-markdown :where(pre code) {
        padding: 0;
        background: transparent;
        white-space: pre;
      }
      :host ::ng-deep .ai-markdown :where(strong) {
        font-weight: 700;
        color: var(--color-base-content);
      }
    `,
  ],
  template: `
    <app-demo-card [demo]="demo">
      <ng-container demo-badges>
        <span class="badge badge-sm badge-primary font-mono">INJECTCHAT</span>
      </ng-container>

      <div class="space-y-4" data-testid="ai-streaming-chat-widget">
        <!-- Antigravity-style Model & Context Window Status Bar -->
        <div
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-base-content/10 bg-base-200/50 px-3 py-2 text-xs"
          data-testid="ai-chat-status-bar"
        >
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5 min-w-0">
            <span
              class="w-2 h-2 rounded-full shrink-0"
              [class.bg-success]="chat.availability() === 'available'"
              [class.bg-warning]="
                chat.availability() === 'downloadable' || chat.availability() === 'downloading'
              "
              [class.bg-base-content]="chat.availability() === 'unavailable'"
              aria-hidden="true"
            ></span>
            <span class="font-semibold text-base-content" data-testid="ai-chat-model-label">
              {{ modelLabel() }}
            </span>
            <span class="badge badge-xs badge-outline font-mono">{{ chat.availability() }}</span>
            <span
              class="badge badge-xs font-mono"
              [class.badge-accent]="webMcp.isSupported()"
              [class.badge-ghost]="!webMcp.isSupported()"
              data-testid="ai-chat-webmcp-badge"
            >
              WebMCP: {{ webMcp.registeredTools().length }} tools
            </span>
          </div>

          <div class="flex items-center gap-2" data-testid="ai-chat-context-meter">
            @let pct = contextPercent();
            @if (pct !== null) {
              <span class="font-mono text-base-content/80">
                {{ chat.contextUsage() }} / {{ chat.contextWindow() }} tok ({{ pct }}%)
              </span>
              <div
                class="w-20 h-2 rounded-full bg-base-100 border border-border-control overflow-hidden"
                role="progressbar"
                aria-label="Context window utilization"
                [attr.aria-valuenow]="pct"
                aria-valuemin="0"
                aria-valuemax="100"
              >
                <div
                  class="h-full rounded-full transition-all duration-200"
                  [class.bg-primary]="pct < 75"
                  [class.bg-warning]="pct >= 75 && pct < 90"
                  [class.bg-error]="pct >= 90"
                  [style.width.%]="pct"
                ></div>
              </div>
            } @else if (seededMessageLabel(); as seededLabel) {
              <span class="font-mono text-base-content/70">{{ seededLabel }}</span>
            } @else {
              <span class="font-mono text-base-content/60">Context: idle</span>
            }
          </div>
        </div>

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
              class="rounded-full border border-border-control bg-base-200/70 px-2.5 py-1 text-xs font-medium text-base-content not-aria-disabled:hover:border-primary not-aria-disabled:hover:bg-primary/10 not-aria-disabled:hover:text-primary transition-colors cursor-pointer aria-disabled:opacity-50 aria-disabled:cursor-not-allowed"
              [attr.aria-disabled]="isBusy() ? 'true' : null"
              (click)="runPreset(preset.prompt, $event)"
            >
              {{ preset.label }}
            </button>
          }
        </div>

        <!-- Conversation Thread -->
        <div
          #chatScrollContainer
          class="min-h-[160px] max-h-[420px] overflow-y-auto rounded-xl border border-base-content/10 bg-base-100/70 p-4"
          [appScrollableRegion]="'Streaming chat conversation'"
          data-testid="ai-chat-messages"
          (scroll)="onMessagesScroll()"
        >
          @if (renderedMessages().length === 0) {
            <p class="text-xs text-base-content/60 text-center py-8 m-0">
              Conversation cleared. Select a preset or send a prompt to start streaming.
            </p>
          } @else {
            <ul aria-label="Chat conversation" class="list-none p-0 m-0 space-y-3">
              @for (item of renderedMessages(); track item.message.id) {
                @if (item.kind === 'user') {
                  <li class="flex justify-end">
                    <div
                      class="max-w-[85%] rounded-2xl rounded-br-sm bg-primary text-primary-content px-3.5 py-2.5 text-sm font-medium shadow-sm whitespace-pre-wrap"
                      data-testid="ai-chat-user-message"
                    >
                      <span class="sr-only">You: </span>{{ item.message.content }}
                    </div>
                  </li>
                } @else {
                  <li class="flex justify-start">
                    <div
                      class="max-w-[92%] min-w-0 overflow-hidden rounded-2xl rounded-bl-sm bg-base-200/80 border border-base-content/10 text-base-content px-4 py-3 text-sm space-y-1.5"
                      data-testid="ai-chat-assistant-message"
                    >
                      <div class="flex items-center gap-1.5 text-xs font-semibold text-primary">
                        <span
                          class="w-1.5 h-1.5 rounded-full bg-primary shrink-0"
                          [class.animate-pulse]="isBusy() && $last"
                          aria-hidden="true"
                          data-testid="ai-chat-assistant-indicator"
                        ></span>
                        <span>{{ assistantLabel() }}</span>
                      </div>
                      @let reasoningText =
                        item.message.reasoning ||
                        (isBusy() && $last ? chat.streamingReasoning() : '');
                      @if (reasoningText) {
                        <details
                          class="rounded-lg border border-base-content/10 bg-base-100/70 px-3 py-1.5 text-xs"
                          data-testid="ai-chat-reasoning"
                        >
                          <summary
                            class="cursor-pointer font-semibold text-base-content/75 select-none"
                          >
                            Reasoning trace
                          </summary>
                          <p
                            class="mt-1.5 whitespace-pre-wrap text-base-content/75 leading-relaxed m-0"
                            data-testid="ai-chat-reasoning-text"
                          >
                            {{ reasoningText }}
                          </p>
                        </details>
                      }
                      <div
                        class="ai-markdown leading-relaxed text-base-content/90"
                        data-testid="ai-chat-assistant-markdown"
                        [innerHTML]="item.html"
                      ></div>
                      @let citationList =
                        item.message.citations?.length
                          ? item.message.citations
                          : isBusy() && $last
                            ? chat.streamingCitations()
                            : [];
                      @if (citationList.length > 0) {
                        <div
                          class="pt-2 border-t border-base-content/10 space-y-1"
                          data-testid="ai-chat-citations"
                        >
                          <div class="text-[11px] font-semibold text-base-content/70">Sources</div>
                          <ul
                            aria-label="Source citations"
                            class="list-none p-0 m-0 flex flex-wrap gap-1.5"
                          >
                            @for (
                              citation of citationList;
                              track citation.id ?? citation.title ?? $index
                            ) {
                              <li
                                class="inline-flex items-center gap-1 rounded-md border border-base-content/15 bg-base-100/80 px-2 py-0.5 text-[11px] text-base-content/85"
                                data-testid="ai-chat-citation-item"
                              >
                                <span class="font-medium">
                                  {{ citation.title ?? citation.url ?? 'Source' }}
                                </span>
                              </li>
                            }
                          </ul>
                        </div>
                      }
                    </div>
                  </li>
                }
              }
            </ul>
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
            [attr.aria-disabled]="isSendDisabled() ? 'true' : null"
            (click)="onSendClick($event)"
            data-testid="ai-chat-send-btn"
          >
            Send
          </button>
          <button
            type="button"
            class="btn btn-outline btn-sm font-semibold"
            [attr.aria-disabled]="!isBusy() ? 'true' : null"
            (click)="stop($event)"
            data-testid="ai-chat-stop-btn"
          >
            Stop
          </button>
          <button
            type="button"
            class="btn btn-outline btn-error btn-sm font-semibold"
            [attr.aria-disabled]="isClearDisabled() ? 'true' : null"
            (click)="clear($event)"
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
  private readonly sanitizer = inject(DomSanitizer);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly playgroundState = inject(AiPlaygroundStateService, { optional: true });
  private pendingCodeBlockFrameId: number | null = null;
  protected readonly demo = AI_SNIPPETS.streamingChat;
  protected readonly presets = CHAT_PROMPT_PRESETS;
  private activeSendId = 0;

  readonly chat = injectChat({
    systemPrompt: 'You are a concise Angular 22 and @angular-helpers/ai assistant.',
    initialMessages: INITIAL_CHAT_MESSAGES,
  });

  readonly webMcp = injectWebMcpSupport();
  private readonly chatScrollContainer =
    viewChild<ElementRef<HTMLDivElement>>('chatScrollContainer');
  private readonly stickToBottom = signal(true);

  private readonly chatContextSnapshot = computed(() => ({
    status: this.chat.status(),
    providerKind: this.chat.providerKind(),
    messageCount: this.chat.messages().length,
    contextUsage: this.chat.contextUsage(),
    contextWindow: this.chat.contextWindow(),
  }));

  constructor() {
    exposeSignalAsTool({
      name: 'get_chat_context',
      description: 'Returns the current chat status, message count, and context window usage.',
      source: this.chatContextSnapshot,
    });

    registerAiTool(
      defineAiTool({
        name: 'send_chat_prompt',
        description: 'Sends a prompt to the streaming AI chat widget.',
        inputSchema: {
          type: 'object',
          properties: {
            prompt: { type: 'string', description: 'Prompt text to send.' },
          },
          required: ['prompt'],
        } as const,
        execute: async (input) => {
          const prompt = typeof input?.prompt === 'string' ? input.prompt.trim() : '';
          if (prompt) {
            await this.send(prompt);
          }
          return { ok: Boolean(prompt), messageCount: this.chat.messages().length };
        },
      }),
    );

    registerAiTool(
      defineAiTool({
        name: 'clear_chat',
        description: 'Clears the active AI chat conversation and resets context metrics.',
        inputSchema: {
          type: 'object',
          properties: {},
        } as const,
        execute: () => {
          this.clear();
          return { cleared: true };
        },
      }),
    );

    effect(() => {
      this.chat.messages();
      this.chat.status();
      this.scheduleCodeBlockSync();
      if (!this.stickToBottom()) {
        return;
      }
      this.scheduleScrollToBottom();
    });

    if (this.playgroundState) {
      const state = this.playgroundState;
      effect(() => {
        state.updateContextMetrics(this.chat.contextUsage(), this.chat.contextWindow());
      });
      this.destroyRef.onDestroy(() => {
        state.resetContextMetrics();
      });
    }

    effect((onCleanup) => {
      const container = this.chatScrollContainer()?.nativeElement;
      if (
        !container ||
        !isPlatformBrowser(this.platformId) ||
        typeof ResizeObserver === 'undefined'
      ) {
        return;
      }
      const observer = new ResizeObserver(() => {
        this.scheduleCodeBlockSync();
      });
      observer.observe(container);
      onCleanup(() => observer.disconnect());
    });

    this.destroyRef.onDestroy(() => {
      if (this.pendingCodeBlockFrameId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.pendingCodeBlockFrameId);
        this.pendingCodeBlockFrameId = null;
      }
    });
  }

  protected readonly promptDraft = signal('');
  protected readonly isBusy = computed(
    () => this.chat.status() === 'submitted' || this.chat.status() === 'streaming',
  );
  protected readonly isSendDisabled = computed(() => this.isBusy() || !this.promptDraft().trim());
  protected readonly isClearDisabled = computed(
    () => this.chat.messages().length === 0 && !this.isBusy(),
  );
  protected readonly modelLabel = computed(() =>
    this.chat.providerKind() === 'built-in'
      ? 'Built-in Prompt API'
      : this.chat.providerKind() === 'fallback'
        ? 'Fallback Provider (Stream)'
        : 'AI Model (Initializing)',
  );
  protected readonly contextPercent = computed<number | null>(() => {
    const ratio = this.chat.contextUtilization();
    return ratio === null ? null : Math.round(ratio * 100);
  });
  protected readonly seededMessageLabel = computed<string | null>(() => {
    const count = this.chat.messages().length;
    if (count === 0) {
      return null;
    }
    return `${count} seeded ${count === 1 ? 'message' : 'messages'}`;
  });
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

  protected readonly renderedMessages = linkedSignal<
    readonly AiChatMessage[],
    readonly RenderedChatMessage[]
  >({
    source: this.chat.messages,
    computation: (messages, previous) => {
      const prevById = new Map<string, RenderedChatMessage>();
      if (previous) {
        for (const entry of previous.value) {
          prevById.set(entry.message.id, entry);
        }
      }

      return messages.map((message) => {
        const kind = message.role === 'user' ? 'user' : 'assistant';
        const cached = prevById.get(message.id);
        if (
          cached &&
          cached.kind === kind &&
          cached.content === message.content &&
          cached.message.reasoning === message.reasoning &&
          cached.message.citations === message.citations
        ) {
          return cached;
        }

        if (kind === 'user') {
          return {
            kind: 'user',
            message,
            content: message.content,
          };
        }

        const sanitizedHtml = this.renderMarkdown(message.content);
        return {
          kind: 'assistant',
          message,
          content: message.content,
          html: this.sanitizer.bypassSecurityTrustHtml(sanitizedHtml),
        };
      });
    },
  });

  renderMarkdown(content: string): string {
    const rawHtml = marked.parse(content, {
      async: false,
      gfm: true,
      breaks: true,
    }) as string;
    return this.sanitizer.sanitize(SecurityContext.HTML, rawHtml) ?? '';
  }

  protected onMessagesScroll(): void {
    const el = this.chatScrollContainer()?.nativeElement;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    this.stickToBottom.set(distanceFromBottom <= 32);
  }

  private scheduleScrollToBottom(): void {
    const scroll = () => {
      const el = this.chatScrollContainer()?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(scroll);
    } else {
      scroll();
    }
  }

  private scheduleCodeBlockSync(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    if (typeof requestAnimationFrame === 'function') {
      if (this.pendingCodeBlockFrameId !== null) {
        return;
      }
      this.pendingCodeBlockFrameId = requestAnimationFrame(() => {
        this.pendingCodeBlockFrameId = null;
        this.syncMarkdownCodeBlocks();
      });
      return;
    }
    this.syncMarkdownCodeBlocks();
  }

  private syncMarkdownCodeBlocks(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    const container = this.chatScrollContainer()?.nativeElement;
    if (!container) {
      return;
    }
    const preElements = container.querySelectorAll<HTMLPreElement>('.ai-markdown pre');
    let overflowingIndex = 0;

    for (const pre of preElements) {
      const isOverflowing = pre.scrollWidth > pre.clientWidth + 1;
      if (isOverflowing) {
        overflowingIndex += 1;
        const label = `Chat code block ${overflowingIndex}`;
        if (pre.getAttribute('tabindex') !== '0') {
          pre.setAttribute('tabindex', '0');
        }
        if (pre.getAttribute('role') !== 'region') {
          pre.setAttribute('role', 'region');
        }
        if (pre.getAttribute('aria-label') !== label) {
          pre.setAttribute('aria-label', label);
        }
      } else {
        if (pre.hasAttribute('tabindex')) {
          pre.removeAttribute('tabindex');
        }
        if (pre.hasAttribute('role')) {
          pre.removeAttribute('role');
        }
        if (pre.hasAttribute('aria-label')) {
          pre.removeAttribute('aria-label');
        }
      }
    }
  }

  protected onPromptInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    if (target) {
      this.promptDraft.set(target.value);
    }
  }

  protected onSendClick(event: Event): void {
    if (this.isSendDisabled()) {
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
    await this.send(text);
  }

  protected async runPreset(prompt: string, event?: Event): Promise<void> {
    if (this.isBusy()) {
      event?.preventDefault();
      return;
    }
    this.promptDraft.set('');
    await this.send(prompt);
  }

  protected stop(event?: Event): void {
    if (!this.isBusy()) {
      event?.preventDefault();
      return;
    }
    this.activeSendId += 1;
    this.chat.stop();
    this.liveAnnouncer.announce('Streaming stopped.');
  }

  protected clear(event?: Event): void {
    if (this.isClearDisabled()) {
      event?.preventDefault();
      return;
    }
    const hadContentOrBusy = this.chat.messages().length > 0 || this.isBusy();
    this.activeSendId += 1;
    this.chat.clear();
    if (hadContentOrBusy) {
      this.liveAnnouncer.announce('Conversation cleared.');
    }
  }

  private async send(prompt: string): Promise<void> {
    const sendId = ++this.activeSendId;
    this.stickToBottom.set(true);
    this.liveAnnouncer.announce('Prompt submitted. Generating response.');
    try {
      await this.chat.sendMessage(prompt);
      if (this.activeSendId === sendId && this.chat.status() === 'ready' && !this.chat.error()) {
        this.liveAnnouncer.announce('Assistant response complete.');
      }
    } catch {
      // Error state is already captured reactively in chat.error() and announced via role="alert".
    }
  }
}
