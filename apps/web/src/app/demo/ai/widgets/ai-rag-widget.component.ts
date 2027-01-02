import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { AI_SSR_SUPPORT, AI_SSR_TIMEOUT_MS } from '@angular-helpers/ai';
import { chunkText, createInMemoryVectorStore, injectRagRetriever } from '@angular-helpers/ai/rag';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { AI_SNIPPETS } from '../ai.snippets';

interface RagDocMetadata extends Record<string, unknown> {
  readonly topic: string;
  readonly source: string;
}

interface SeedDocument {
  readonly id: string;
  readonly topic: string;
  readonly source: string;
  readonly text: string;
}

const SEED_DOCUMENTS: readonly SeedDocument[] = [
  {
    id: 'rag-chunking',
    topic: 'RAG & Vector Store',
    source: '@angular-helpers/ai/rag',
    text: 'chunkText() splits long documents deterministically with configurable chunkSize and overlap while preserving word boundaries. createInMemoryVectorStore() ranks embedded chunks using cosine similarity and supports optional SSR-safe IndexedDB persistence.',
  },
  {
    id: 'ssr-support',
    topic: 'SSR & TransferState',
    source: 'withSsrSupport()',
    text: 'withSsrSupport({ timeoutMs }) opts remote AI providers into Angular SSR execution. aiResource() and injectRagRetriever() register PendingTasks on the server and serialize results into TransferState so hydration skips duplicate client requests.',
  },
  {
    id: 'indexeddb-threads',
    topic: 'IndexedDB Threads',
    source: 'injectChatThreads()',
    text: 'createIndexedDbChatPersistenceAdapter() stores multi-turn chat histories and binary multimodal parts natively in IndexedDB. injectChatThreads() tracks persisted thread IDs reactively and refreshes whenever threads are saved or deleted.',
  },
  {
    id: 'reasoning-citations',
    topic: 'Reasoning & Citations',
    source: 'injectChat()',
    text: 'Providers emit incremental onReasoningDelta chunks and grounded onCitation sources during streaming. injectChat() surfaces live streamingReasoning() and streamingCitations() signals and attaches finalized metadata to each assistant message.',
  },
];

const QUERY_PRESETS: readonly string[] = [
  'How does chunkText and cosine similarity work?',
  'SSR hydration with TransferState and PendingTasks',
  'IndexedDB multi-thread chat persistence',
  'Streaming reasoning deltas and grounded citations',
];

@Component({
  selector: 'app-ai-rag-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, ScrollableRegionDirective],
  host: { class: 'block' },
  template: `
    <div
      class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
      data-testid="ai-rag-workspace"
    >
      <div class="lg:col-span-8 min-w-0 flex flex-col">
        <app-demo-card class="h-full" [demo]="demo">
          <ng-container demo-badges>
            <span class="badge badge-sm badge-primary font-mono">@ANGULAR-HELPERS/AI/RAG</span>
          </ng-container>

          <div class="flex-1 flex flex-col gap-4" data-testid="ai-rag-widget">
            <!-- Knowledge base status bar -->
            <div
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-base-content/10 bg-base-200/50 px-3.5 py-2 text-xs"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-semibold text-base-content">In-Memory Vector Store</span>
                <span
                  class="badge badge-xs badge-primary font-mono"
                  data-testid="ai-rag-vector-count"
                >
                  {{ indexedCount() }} vectors
                </span>
                <span class="badge badge-xs badge-outline font-mono" data-testid="ai-rag-chunk-cfg">
                  chunkSize: {{ chunkSize() }} · overlap: {{ chunkOverlap() }}
                </span>
              </div>
              <button
                type="button"
                class="btn btn-xs btn-ghost"
                (click)="resetKnowledgeBase()"
                data-testid="ai-rag-reset-btn"
              >
                Re-index Seed Docs
              </button>
            </div>

            <!-- Query presets -->
            <div
              class="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Semantic search presets"
              data-testid="ai-rag-presets"
            >
              <span class="text-xs font-semibold text-base-content/65 mr-1">Queries:</span>
              @for (preset of presets; track preset) {
                <button
                  type="button"
                  class="rounded-full border border-border-control bg-base-200/70 px-2.5 py-1 text-xs font-medium text-base-content hover:border-primary hover:bg-primary/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-50"
                  [disabled]="retriever.isLoading()"
                  (click)="runQuery(preset)"
                >
                  {{ preset }}
                </button>
              }
            </div>

            <!-- Search form -->
            <form class="flex flex-wrap gap-2" (submit)="onSearchSubmit($event)">
              <label for="ai-rag-query-input" class="sr-only">Semantic search query</label>
              <input
                id="ai-rag-query-input"
                type="text"
                class="input input-bordered input-sm flex-1 min-w-48"
                placeholder="Query embedded knowledge base..."
                [value]="queryDraft()"
                (input)="onQueryInput($event)"
                data-testid="ai-rag-query-input"
              />
              <button
                type="submit"
                class="btn btn-sm btn-primary"
                [disabled]="retriever.isLoading() || !queryDraft().trim()"
                data-testid="ai-rag-search-btn"
              >
                Retrieve Top-K
              </button>
            </form>

            <!-- Ranked results -->
            <div
              class="min-h-48 max-h-72 overflow-y-auto rounded-xl border border-base-content/10 bg-base-200/30 p-3.5 space-y-2.5"
              [appScrollableRegion]="'Retrieved RAG vector matches'"
              data-testid="ai-rag-results"
            >
              @if (retriever.results().length === 0) {
                <p class="text-xs text-base-content/65 m-0">
                  Run a semantic query above to rank indexed chunks with
                  <code>injectRagRetriever()</code> and cosine similarity.
                </p>
              } @else {
                <ul aria-label="Ranked RAG search results" class="list-none p-0 m-0 space-y-2.5">
                  @for (match of retriever.results(); track match.document.id) {
                    <li
                      class="rounded-xl border border-base-content/10 bg-base-100 p-3 text-xs space-y-1.5"
                      data-testid="ai-rag-result-item"
                    >
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="font-semibold text-base-content">
                          {{ match.document.metadata?.topic ?? match.document.id }}
                        </span>
                        <div class="flex items-center gap-1.5">
                          <span class="badge badge-xs badge-outline font-mono">
                            {{ match.document.metadata?.source ?? 'custom' }}
                          </span>
                          <span
                            class="badge badge-xs badge-success font-mono"
                            data-testid="ai-rag-result-score"
                          >
                            score: {{ match.score.toFixed(3) }}
                          </span>
                        </div>
                      </div>
                      <p class="text-base-content/85 leading-relaxed m-0">
                        {{ match.document.content }}
                      </p>
                    </li>
                  }
                </ul>
              }
            </div>

            <!-- Index custom note with chunkText() preview -->
            <div
              class="rounded-xl border border-base-content/10 bg-base-200/35 p-3.5 space-y-2.5 text-xs"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label for="ai-rag-custom-doc" class="font-semibold text-base-content/85">
                  Index Custom Document via <code>chunkText()</code>
                </label>
                <span class="font-mono text-base-content/70" data-testid="ai-rag-chunk-preview">
                  {{ previewChunks().length }} chunk(s)
                </span>
              </div>
              <textarea
                id="ai-rag-custom-doc"
                rows="2"
                class="textarea textarea-bordered textarea-xs w-full bg-base-100"
                placeholder="Paste text to split with chunkText() and upsert into the vector store..."
                [value]="customDocDraft()"
                (input)="onCustomDocInput($event)"
                data-testid="ai-rag-custom-doc-input"
              ></textarea>
              <div class="flex justify-end">
                <button
                  type="button"
                  class="btn btn-xs btn-secondary"
                  [disabled]="retriever.isLoading() || !customDocDraft().trim()"
                  (click)="indexCustomDocument()"
                  data-testid="ai-rag-index-btn"
                >
                  Chunk &amp; Index
                </button>
              </div>
            </div>
          </div>
        </app-demo-card>
      </div>

      <!-- Right Card: withSsrSupport() Diagnostics & Grounded Context -->
      <div class="lg:col-span-4 min-w-0 flex flex-col">
        <div
          class="demo-card h-full p-5 sm:p-6 flex flex-col gap-4 text-xs"
          data-testid="ai-rag-ssr-diagnostics"
        >
          <div
            class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-base-content/10"
          >
            <h2 class="text-sm font-bold text-base-content">SSR &amp; TransferState Diagnostics</h2>
            <span
              class="badge badge-xs font-mono shrink-0"
              [class.badge-success]="ssrEnabled"
              [class.badge-ghost]="!ssrEnabled"
              data-testid="ai-ssr-support-badge"
            >
              {{ ssrEnabled ? 'withSsrSupport() ON' : 'SSR OFF' }}
            </span>
          </div>

          <dl class="space-y-2.5 m-0">
            <div
              class="flex items-center justify-between gap-3 rounded-xl border border-base-content/10 bg-base-200/40 px-3.5 py-2.5"
            >
              <dt class="font-mono text-base-content/75">AI_SSR_SUPPORT</dt>
              <dd class="font-mono font-semibold text-base-content m-0" data-testid="ai-ssr-token">
                {{ ssrEnabled }}
              </dd>
            </div>
            <div
              class="flex items-center justify-between gap-3 rounded-xl border border-base-content/10 bg-base-200/40 px-3.5 py-2.5"
            >
              <dt class="font-mono text-base-content/75">AI_SSR_TIMEOUT_MS</dt>
              <dd
                class="font-mono font-semibold text-base-content m-0"
                data-testid="ai-ssr-timeout"
              >
                {{ ssrTimeoutLabel }}
              </dd>
            </div>
            <div
              class="flex items-center justify-between gap-3 rounded-xl border border-base-content/10 bg-base-200/40 px-3.5 py-2.5"
            >
              <dt class="font-mono text-base-content/75">Active Platform</dt>
              <dd
                class="font-mono font-semibold text-base-content m-0"
                data-testid="ai-ssr-platform"
              >
                {{ platformLabel }}
              </dd>
            </div>
          </dl>

          <p class="text-base-content/75 leading-relaxed m-0">
            With <code>withSsrSupport()</code> enabled in <code>provideAi()</code>,
            <code>injectRagRetriever()</code> and <code>aiResource()</code> register
            <code>PendingTasks</code> during Angular SSR and hydrate from
            <code>TransferState</code> on the client without repeating remote embedding calls.
          </p>

          <div class="mt-auto space-y-1.5">
            <div class="font-semibold text-base-content">Grounded Prompt Context</div>
            <pre
              class="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-base-content/10 bg-base-200/40 p-3 font-mono text-[11px] text-base-content/85 m-0"
              [appScrollableRegion]="'Formatted RAG context preview'"
              data-testid="ai-rag-context-preview"
              >{{
                retriever.context() ||
                  'Retrieved chunks formatted by retriever.context() appear here.'
              }}</pre>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class AiRagWidgetComponent {
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly platformId = inject(PLATFORM_ID);

  protected readonly demo = AI_SNIPPETS.rag;
  protected readonly presets = QUERY_PRESETS;
  protected readonly ssrEnabled = inject(AI_SSR_SUPPORT);
  private readonly ssrTimeoutMs = inject(AI_SSR_TIMEOUT_MS, { optional: true });
  protected readonly ssrTimeoutLabel =
    this.ssrTimeoutMs !== null ? `${this.ssrTimeoutMs} ms` : '10000 ms (default)';
  protected readonly platformLabel = isPlatformBrowser(this.platformId) ? 'browser' : 'server';

  protected readonly chunkSize = signal(180);
  protected readonly chunkOverlap = signal(32);
  protected readonly queryDraft = signal(QUERY_PRESETS[0]);
  protected readonly customDocDraft = signal('');
  protected readonly indexedCount = signal(0);
  private customDocSeq = 0;

  readonly store = createInMemoryVectorStore<RagDocMetadata>();
  readonly retriever = injectRagRetriever<RagDocMetadata>({
    store: this.store,
    topK: 3,
  });

  protected readonly previewChunks = computed(() => {
    const text = this.customDocDraft().trim();
    if (!text) return [];
    return chunkText(text, {
      chunkSize: this.chunkSize(),
      overlap: this.chunkOverlap(),
    });
  });

  constructor() {
    void this.seedKnowledgeBase(false, true).catch(() => undefined);
  }

  protected onQueryInput(event: Event): void {
    this.queryDraft.set((event.target as HTMLInputElement).value);
  }

  protected onCustomDocInput(event: Event): void {
    this.customDocDraft.set((event.target as HTMLTextAreaElement).value);
  }

  protected async onSearchSubmit(event: Event): Promise<void> {
    event.preventDefault();
    const query = this.queryDraft().trim();
    if (!query || this.retriever.isLoading()) {
      return;
    }
    await this.runQuery(query);
  }

  protected async runQuery(query: string): Promise<void> {
    this.queryDraft.set(query);
    if (this.indexedCount() === 0) {
      await this.seedKnowledgeBase(false);
    } else {
      this.retriever.clear();
    }
    const matches = await this.retriever.retrieve(query, { topK: 3 });
    this.liveAnnouncer.announce(
      `Retrieved ${matches.length} matching ${matches.length === 1 ? 'chunk' : 'chunks'} for query.`,
    );
  }

  protected async indexCustomDocument(): Promise<void> {
    const text = this.customDocDraft().trim();
    if (!text || this.retriever.isLoading()) {
      return;
    }
    const id = `custom-doc-${++this.customDocSeq}`;
    const chunks = await this.retriever.indexText(id, text, {
      metadata: { topic: `Custom Doc #${this.customDocSeq}`, source: 'user-input' },
      chunking: {
        chunkSize: this.chunkSize(),
        overlap: this.chunkOverlap(),
      },
    });
    this.indexedCount.set(await this.store.count());
    this.customDocDraft.set('');
    this.liveAnnouncer.announce(
      `Indexed ${chunks.length} ${chunks.length === 1 ? 'chunk' : 'chunks'} into the vector store.`,
    );
  }

  protected async resetKnowledgeBase(): Promise<void> {
    await this.seedKnowledgeBase(true);
  }

  private async seedKnowledgeBase(announce: boolean, runInitialQuery = false): Promise<void> {
    await this.store.clear();
    this.retriever.clear();
    for (const doc of SEED_DOCUMENTS) {
      await this.retriever.indexText(doc.id, doc.text, {
        metadata: { topic: doc.topic, source: doc.source },
        chunking: {
          chunkSize: this.chunkSize(),
          overlap: this.chunkOverlap(),
        },
      });
    }
    const total = await this.store.count();
    if (runInitialQuery) {
      await this.retriever.retrieve(QUERY_PRESETS[0], { topK: 3 });
    }
    this.indexedCount.set(total);
    if (announce) {
      this.liveAnnouncer.announce(`Re-indexed ${total} seed vectors.`);
    }
  }
}
