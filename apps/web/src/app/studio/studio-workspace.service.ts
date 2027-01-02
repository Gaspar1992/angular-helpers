import { Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  AI_EMBEDDING_PROVIDER,
  chunkMarkdown,
  createInMemoryVectorStore,
} from '@angular-helpers/ai/rag';
import { injectStorageSignal } from '@angular-helpers/storage';
import { YjsDocService, yjsSignal } from '@angular-helpers/yjs';
import { injectYjsBroadcastChannel } from '@angular-helpers/yjs/broadcast-channel';
import { PACKAGES } from '../core/config/packages.data';
import { DOCS_NAV_LIBRARIES } from '../docs/config/docs-nav.data';
import {
  getRegisteredDocsDemoEntries,
  type DocsDemoSection,
} from '../docs/services/docs-demo-registry';
import { buildAngularHelpersKnowledgeEntries } from './studio-docs-knowledge';
import type {
  StudioChatThread,
  StudioDocument,
  StudioFieldReport,
  StudioItemKind,
  StudioMapPin,
  StudioMapPinCategory,
  StudioPane,
  StudioReportSeverity,
  StudioSearchHit,
  StudioSidebarView,
  StudioTab,
  StudioTaskItem,
  StudioTaskList,
  StudioTaskPriority,
  StudioWorkbenchLayout,
} from './studio.models';

export const STUDIO_AI_ITEM_ID = 'copilot';
export const STUDIO_DEFAULT_THREAD_ID = 'studio-thread-main';
export const STUDIO_MAP_ITEM_ID = 'field-map';
export const STUDIO_FORM_ITEM_ID = 'field-report';
export const STUDIO_STORAGE_KEY = 'angular-helpers:studio:layout:v1';
export const STUDIO_YJS_CHANNEL = 'angular-helpers-studio-v1';
export const STUDIO_MAX_PANES = 3;
export const STUDIO_SIDEBAR_MIN_PX = 180;
export const STUDIO_SIDEBAR_MAX_PX = 420;
export const STUDIO_SIDEBAR_DEFAULT_PX = 240;
export const STUDIO_PANE_MIN_PERCENT = 20;

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function equalPaneSizes(count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor((100 / count) * 100) / 100;
  const sizes = Array.from<number>({ length: count }).fill(base);
  const remainder = Math.round((100 - base * count) * 100) / 100;
  sizes[count - 1] = Math.round((sizes[count - 1] + remainder) * 100) / 100;
  return sizes;
}

function normalizePaneSizes(raw: readonly number[] | undefined, count: number): readonly number[] {
  if (count <= 0) return [];
  if (count === 1) return [100];
  if (!raw || raw.length !== count || raw.some((v) => !Number.isFinite(v) || v <= 0)) {
    return equalPaneSizes(count);
  }
  const total = raw.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return equalPaneSizes(count);
  const scaled = raw.map((v) => Math.round((v / total) * 10000) / 100);
  const drift = Math.round((100 - scaled.reduce((sum, v) => sum + v, 0)) * 100) / 100;
  scaled[count - 1] = Math.round((scaled[count - 1] + drift) * 100) / 100;
  return scaled;
}

const SEED_DOC_1_ID = 'doc-v22-architecture';
const SEED_DOC_2_ID = 'doc-release-brief';
const SEED_LIST_1_ID = 'list-release-readiness';

function createId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isDefaultChatThreadTitle(title: string): boolean {
  const trimmed = title.trim();
  return trimmed === 'General Copilot' || /^Chat \d+$/.test(trimmed);
}

export function buildTabId(kind: StudioItemKind, itemId: string): string {
  return `${kind}:${itemId}`;
}

export function parseTabId(tabId: string): { kind: StudioItemKind; itemId: string } | null {
  const separator = tabId.indexOf(':');
  if (separator === -1) {
    return null;
  }
  const kind = tabId.slice(0, separator);
  const itemId = tabId.slice(separator + 1);
  if (
    (kind === 'doc' ||
      kind === 'list' ||
      kind === 'ai' ||
      kind === 'map' ||
      kind === 'form' ||
      kind === 'docs' ||
      kind === 'demo') &&
    itemId.length > 0
  ) {
    return { kind, itemId };
  }
  return null;
}

const INITIAL_DOCS: readonly StudioDocument[] = [
  {
    id: SEED_DOC_1_ID,
    title: 'Angular Helpers v22 Architecture',
    tags: ['ai', 'architecture', 'signals'],
    updatedAt: 1_735_824_000_000,
    content: `# Angular Helpers v22 Architecture

AI Studio dogfoods our Angular 20–22 libraries inside a single VS Code-style multi-pane workbench.

## Core Layers
- **@angular-helpers/ai**: Prompt API routing, tool-calling agents (\`injectAiAgent\`), streaming chat, and W3C task fallbacks.
- **@angular-helpers/ai/rag**: Markdown chunking (\`chunkMarkdown\`) and cosine similarity retrieval (\`createInMemoryVectorStore\`).
- **@angular-helpers/yjs**: CRDT document and list arrays synced across browser tabs via \`BroadcastChannel\`.
- **@angular-helpers/storage**: Persisted workbench layout across reloads with SSR-safe signals.

## Dogfooding Goals
- Validate real DX ergonomics across all eleven AI entry points before promoting \`22.0.0\` stable.
- Keep zero external runtime dependencies for browser-native workflows.`,
  },
  {
    id: SEED_DOC_2_ID,
    title: 'Field Release Checklist Brief',
    tags: ['release', 'rc'],
    updatedAt: 1_735_824_100_000,
    content: `# Field Release Checklist Brief

Before promoting \`@angular-helpers/ai\` from \`22.0.0-rc.0\` to \`22.0.0\`, verify every surface in a real multi-pane app.

## Verification Highlights
1. Multi-tab sync: open \`/studio\` in two tabs and toggle a task item.
2. Offline resilience: reload the page and confirm pane layout is restored from storage.
3. Local RAG retrieval: ask the AI Copilot to search workspace documents for architecture notes.
4. W3C AI tasks: run Summarize, Translate (EN → ES), and Proofread directly from any document pane.`,
  },
];

const INITIAL_LISTS: readonly StudioTaskList[] = [
  {
    id: SEED_LIST_1_ID,
    title: 'Release Readiness',
    items: [
      {
        id: 'task-rc-published',
        title: 'Publish @angular-helpers/ai@22.0.0-rc.0 on npm --tag rc',
        done: true,
        priority: 'high',
        docId: SEED_DOC_2_ID,
      },
      {
        id: 'task-rag-verify',
        title: 'Verify local RAG chunk search inside AI Studio',
        done: false,
        priority: 'high',
        docId: SEED_DOC_1_ID,
      },
      {
        id: 'task-yjs-sync',
        title: 'Test cross-tab Yjs BroadcastChannel sync for docs & lists',
        done: false,
        priority: 'medium',
        docId: SEED_DOC_2_ID,
      },
      {
        id: 'task-phase-2',
        title: 'Plan Phase 2 panes: OpenLayers map & AI Forms',
        done: false,
        priority: 'low',
      },
    ],
  },
];

const INITIAL_PINS: readonly StudioMapPin[] = [
  {
    id: 'pin-madrid-hq',
    title: 'Madrid HQ',
    category: 'site',
    lon: -3.7038,
    lat: 40.4168,
    notes: 'Core engineering hub coordinating @angular-helpers/ai v22 release readiness.',
    docId: SEED_DOC_1_ID,
  },
  {
    id: 'pin-buenos-aires-hub',
    title: 'Buenos Aires Hub',
    category: 'note',
    lon: -58.3816,
    lat: -34.6037,
    notes: 'DX dogfooding and Spanish documentation review team.',
    docId: SEED_DOC_2_ID,
  },
  {
    id: 'pin-san-francisco-lab',
    title: 'San Francisco Lab',
    category: 'incident',
    lon: -122.4194,
    lat: 37.7749,
    notes: 'Tracking WebGPU & Built-in Prompt API browser availability flags.',
  },
];

const INITIAL_REPORTS: readonly StudioFieldReport[] = [
  {
    id: 'report-rc-baseline',
    title: 'AI Studio Phase 1 Dogfooding Snapshot',
    locationName: 'Madrid HQ',
    severity: 'low',
    summary:
      'Multi-pane layout persistence, cross-tab Yjs BroadcastChannel sync, and local RAG search are verified on desktop and mobile.',
    submittedAt: 1_735_824_200_000,
  },
];

export const DEFAULT_STUDIO_LAYOUT: StudioWorkbenchLayout = {
  panes: [
    {
      id: 'pane-1',
      tabIds: [buildTabId('doc', SEED_DOC_1_ID), buildTabId('doc', SEED_DOC_2_ID)],
      activeTabId: buildTabId('doc', SEED_DOC_1_ID),
    },
    {
      id: 'pane-2',
      tabIds: [buildTabId('list', SEED_LIST_1_ID)],
      activeTabId: buildTabId('list', SEED_LIST_1_ID),
    },
  ],
  activePaneId: 'pane-1',
  splitDirection: 'horizontal',
  sidebarOpen: true,
  sidebarView: 'explorer',
  sidebarWidth: STUDIO_SIDEBAR_DEFAULT_PX,
  paneSizes: [50, 50],
};

interface StudioChunkMetadata extends Record<string, unknown> {
  readonly docId: string;
  readonly title: string;
  readonly source: 'workspace' | 'angular-helpers-docs';
  readonly route?: string;
}

const INITIAL_THREADS: readonly StudioChatThread[] = [
  {
    id: STUDIO_DEFAULT_THREAD_ID,
    title: 'General Copilot',
    createdAt: 1_735_824_300_000,
  },
];

@Injectable()
export class StudioWorkspaceService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly yjsDocService = inject(YjsDocService);
  private readonly embeddingProvider = inject(AI_EMBEDDING_PROVIDER, { optional: true });

  private readonly docsArray = this.yjsDocService.getArray<StudioDocument>('studio-docs');
  private readonly listsArray = this.yjsDocService.getArray<StudioTaskList>('studio-lists');
  private readonly pinsArray = this.yjsDocService.getArray<StudioMapPin>('studio-pins');
  private readonly reportsArray = this.yjsDocService.getArray<StudioFieldReport>('studio-reports');
  private readonly threadsArray = this.yjsDocService.getArray<StudioChatThread>('studio-threads');
  private readonly docsKnowledgeEntries = buildAngularHelpersKnowledgeEntries();
  private readonly vectorStore = createInMemoryVectorStore<StudioChunkMetadata>();
  private indexGeneration = 0;

  readonly broadcastSync = injectYjsBroadcastChannel(STUDIO_YJS_CHANNEL, this.yjsDocService.doc);

  readonly docs = yjsSignal<readonly StudioDocument[]>(this.docsArray, {
    initialValue: INITIAL_DOCS,
  });

  readonly lists = yjsSignal<readonly StudioTaskList[]>(this.listsArray, {
    initialValue: INITIAL_LISTS,
  });

  readonly pins = yjsSignal<readonly StudioMapPin[]>(this.pinsArray, {
    initialValue: INITIAL_PINS,
  });

  readonly reports = yjsSignal<readonly StudioFieldReport[]>(this.reportsArray, {
    initialValue: INITIAL_REPORTS,
  });

  readonly chatThreads = yjsSignal<readonly StudioChatThread[]>(this.threadsArray, {
    initialValue: INITIAL_THREADS,
  });

  readonly activeChatThreadId = signal<string>(STUDIO_DEFAULT_THREAD_ID);

  readonly mapCenter = signal<[number, number]>([-3.7038, 40.4168]);
  readonly mapZoom = signal<number>(3);
  readonly selectedPinId = signal<string | null>(null);

  readonly layout = injectStorageSignal<StudioWorkbenchLayout>(
    STUDIO_STORAGE_KEY,
    DEFAULT_STUDIO_LAYOUT,
  );

  readonly indexedChunkCount = signal(0);
  readonly isIndexing = signal(false);

  readonly panes = computed(() => this.layout().panes);
  readonly activePaneId = computed(() => this.layout().activePaneId);
  readonly splitDirection = computed(() => this.layout().splitDirection);
  readonly sidebarOpen = computed(() => this.layout().sidebarOpen);
  readonly sidebarView = computed<StudioSidebarView>(() => this.layout().sidebarView ?? 'explorer');
  readonly sidebarWidth = computed(() =>
    clampNumber(
      this.layout().sidebarWidth ?? STUDIO_SIDEBAR_DEFAULT_PX,
      STUDIO_SIDEBAR_MIN_PX,
      STUDIO_SIDEBAR_MAX_PX,
    ),
  );
  readonly paneSizes = computed(() =>
    normalizePaneSizes(this.layout().paneSizes, this.panes().length),
  );

  readonly resolvedTabs = computed(() => {
    const docsById = new Map(this.docs().map((d) => [d.id, d]));
    const listsById = new Map(this.lists().map((l) => [l.id, l]));
    const map = new Map<string, StudioTab>();

    for (const pane of this.panes()) {
      for (const tabId of pane.tabIds) {
        const parsed = parseTabId(tabId);
        if (!parsed) continue;
        if (parsed.kind === 'ai') {
          map.set(tabId, { id: tabId, kind: 'ai', itemId: STUDIO_AI_ITEM_ID, title: 'AI Copilot' });
        } else if (parsed.kind === 'map') {
          map.set(tabId, {
            id: tabId,
            kind: 'map',
            itemId: STUDIO_MAP_ITEM_ID,
            title: 'Field Map',
          });
        } else if (parsed.kind === 'form') {
          map.set(tabId, {
            id: tabId,
            kind: 'form',
            itemId: STUDIO_FORM_ITEM_ID,
            title: 'AI Field Report',
          });
        } else if (parsed.kind === 'docs') {
          const resolved = this.resolveDocRoute(parsed.itemId);
          map.set(tabId, {
            id: tabId,
            kind: 'docs',
            itemId: parsed.itemId,
            title: resolved?.title ?? parsed.itemId.split('/').pop() ?? 'Docs',
          });
        } else if (parsed.kind === 'demo') {
          const parts = parsed.itemId.split('/');
          const serviceId = parts[1] || parsed.itemId;
          map.set(tabId, {
            id: tabId,
            kind: 'demo',
            itemId: parsed.itemId,
            title: `Demo: ${serviceId}`,
          });
        } else if (parsed.kind === 'doc') {
          const doc = docsById.get(parsed.itemId);
          if (doc) {
            map.set(tabId, { id: tabId, kind: 'doc', itemId: doc.id, title: doc.title });
          }
        } else {
          const list = listsById.get(parsed.itemId);
          if (list) {
            map.set(tabId, { id: tabId, kind: 'list', itemId: list.id, title: list.title });
          }
        }
      }
    }

    return map;
  });

  readonly syncStatusLabel = computed(() => {
    if (!this.isBrowser) return 'SSR';
    if (!this.broadcastSync.isSupported) return 'Local';
    return this.broadcastSync.isConnected() ? 'Synced' : 'Offline';
  });

  constructor() {
    this.seedYjsIfEmpty();

    effect(() => {
      const currentDocs = this.docs();
      void this.reindexDocuments(currentDocs);
    });
  }

  private seedYjsIfEmpty(): void {
    this.yjsDocService.doc.transact(() => {
      if (this.docsArray.length === 0) {
        this.docsArray.insert(0, [...INITIAL_DOCS]);
      }
      if (this.listsArray.length === 0) {
        this.listsArray.insert(0, [...INITIAL_LISTS]);
      }
      if (this.pinsArray.length === 0) {
        this.pinsArray.insert(0, [...INITIAL_PINS]);
      }
      if (this.reportsArray.length === 0) {
        this.reportsArray.insert(0, [...INITIAL_REPORTS]);
      }
      if (this.threadsArray.length === 0) {
        this.threadsArray.insert(0, [...INITIAL_THREADS]);
      }
    }, 'studio-seed');
  }

  private async reindexDocuments(docs: readonly StudioDocument[]): Promise<void> {
    const generation = ++this.indexGeneration;
    this.isIndexing.set(true);

    try {
      const workspaceChunks = docs.flatMap((doc) =>
        chunkMarkdown(`# ${doc.title}\n\n${doc.content}`, { chunkSize: 360, overlap: 40 }).map(
          (chunk) => ({
            id: `${doc.id}#${chunk.index}`,
            content: chunk.content,
            metadata: {
              docId: doc.id,
              title: doc.title,
              source: 'workspace' as const,
            },
          }),
        ),
      );
      const knowledgeChunks = this.docsKnowledgeEntries.flatMap((entry) =>
        chunkMarkdown(entry.content, { chunkSize: 420, overlap: 40 }).map((chunk) => ({
          id: `${entry.id}#${chunk.index}`,
          content: chunk.content,
          metadata: {
            docId: entry.id,
            title: entry.title,
            source: entry.source,
            route: entry.route,
          },
        })),
      );
      const chunks = [...workspaceChunks, ...knowledgeChunks];

      if (generation !== this.indexGeneration) {
        return;
      }

      if (chunks.length === 0) {
        await this.vectorStore.clear();
        this.indexedChunkCount.set(0);
        return;
      }

      const provider = this.embeddingProvider;
      if (!provider) {
        // Fallback lightweight lexical vector so search works even without an embedding provider
        await this.vectorStore.clear();
        for (const chunk of chunks) {
          await this.vectorStore.upsert([
            {
              id: chunk.id,
              content: chunk.content,
              vector: this.computeFallbackVector(chunk.content),
              metadata: chunk.metadata,
            },
          ]);
        }
        if (generation === this.indexGeneration) {
          this.indexedChunkCount.set(chunks.length);
        }
        return;
      }

      const batch = await provider.embedBatch(chunks.map((c) => c.content));
      if (generation !== this.indexGeneration) {
        return;
      }

      await this.vectorStore.clear();
      await this.vectorStore.upsert(
        chunks.map((chunk, idx) => ({
          id: chunk.id,
          content: chunk.content,
          vector: batch.vectors[idx] ?? [],
          metadata: chunk.metadata,
        })),
      );
      this.indexedChunkCount.set(chunks.length);
    } catch {
      // Keep studio usable even if embedding fails in a restricted runtime
    } finally {
      if (generation === this.indexGeneration) {
        this.isIndexing.set(false);
      }
    }
  }

  private computeFallbackVector(text: string): number[] {
    const dim = 32;
    const vec = Array.from<number>({ length: dim }).fill(0);
    const normalized = text.toLowerCase();
    for (let i = 0; i < normalized.length; i += 1) {
      vec[normalized.charCodeAt(i) % dim] += 1;
    }
    return vec;
  }

  async searchDocs(
    query: string,
    topK = 4,
    sourceFilter?: 'workspace' | 'angular-helpers-docs',
  ): Promise<readonly StudioSearchHit[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      return [];
    }

    const provider = this.embeddingProvider;
    const vector = provider
      ? (await provider.embed(trimmed)).vector
      : this.computeFallbackVector(trimmed);

    const results = await this.vectorStore.query(vector, {
      topK,
      queryText: trimmed,
      ...(sourceFilter ? { filter: { source: sourceFilter } } : {}),
    });

    return results.map((res) => ({
      docId: String(res.document.metadata?.docId ?? ''),
      title: String(res.document.metadata?.title ?? 'Untitled'),
      snippet: res.document.content.slice(0, 220),
      score: Math.round(res.score * 1000) / 1000,
      source: res.document.metadata?.source,
      route: res.document.metadata?.route,
    }));
  }

  createChatThread(title?: string): StudioChatThread {
    const nextNumber = this.chatThreads().length + 1;
    const thread: StudioChatThread = {
      id: createId('studio-thread'),
      title: title?.trim() || `Chat ${nextNumber}`,
      createdAt: Date.now(),
    };
    this.threadsArray.push([thread]);
    this.activeChatThreadId.set(thread.id);
    return thread;
  }

  selectChatThread(threadId: string): void {
    if (this.chatThreads().some((t) => t.id === threadId)) {
      this.activeChatThreadId.set(threadId);
    }
  }

  renameChatThread(threadId: string, rawTitle: string): void {
    const cleaned = rawTitle
      .replace(/[\r\n]+/g, ' ')
      .replace(/^["'`#\s]+|["'`\s.]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 42)
      .trim();
    if (!cleaned) return;
    const current = this.threadsArray.toArray();
    const index = current.findIndex((t) => t.id === threadId);
    if (index === -1) return;
    const existing = current[index];
    if (existing.title === cleaned) return;
    this.yjsDocService.doc.transact(() => {
      this.threadsArray.delete(index, 1);
      this.threadsArray.insert(index, [{ ...existing, title: cleaned }]);
    }, 'studio-thread-rename');
  }

  deleteChatThread(threadId: string): void {
    const current = this.threadsArray.toArray();
    if (current.length <= 1) return;
    const index = current.findIndex((t) => t.id === threadId);
    if (index === -1) return;
    this.threadsArray.delete(index, 1);
    if (this.activeChatThreadId() === threadId) {
      const fallback = this.threadsArray.toArray()[0];
      if (fallback) {
        this.activeChatThreadId.set(fallback.id);
      }
    }
  }

  getDocumentById(id: string): StudioDocument | undefined {
    return this.docs().find((d) => d.id === id);
  }

  getListById(id: string): StudioTaskList | undefined {
    return this.lists().find((l) => l.id === id);
  }

  resolveDemoTarget(query: string): {
    readonly key: string;
    readonly section: DocsDemoSection;
    readonly serviceId: string;
    readonly title: string;
    readonly docsRoute: string;
    readonly demoRoute: string;
  } | null {
    const raw = query.trim();
    if (!raw) return null;

    const normalized = raw
      .replace(/^\/?(demo|docs)\//i, '')
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/[\s_]+/g, '-')
      .toLowerCase();

    const entries = getRegisteredDocsDemoEntries();
    const toTarget = (entry: (typeof entries)[number]) => ({
      key: `${entry.section}/${entry.id}`,
      section: entry.section,
      serviceId: entry.id,
      title: `Demo: ${entry.id}`,
      docsRoute: `/docs/${entry.section}/${entry.id}`,
      demoRoute: entry.demoRoute,
    });

    const exactKey = entries.find((e) => `${e.section}/${e.id}`.toLowerCase() === normalized);
    if (exactKey) return toTarget(exactKey);

    const exactId = entries.find(
      (e) => e.id.toLowerCase() === normalized || e.anchorId.toLowerCase() === normalized,
    );
    if (exactId) return toTarget(exactId);

    const partial = entries.find(
      (e) =>
        e.id.toLowerCase().includes(normalized) ||
        e.anchorId.toLowerCase().includes(normalized) ||
        e.section.toLowerCase().includes(normalized),
    );
    if (partial) return toTarget(partial);

    const contained = entries
      .filter((e) => e.id.length >= 4 && normalized.includes(e.id.toLowerCase()))
      .sort((a, b) => b.id.length - a.id.length)[0];
    return contained ? toTarget(contained) : null;
  }

  resolveDocRoute(query: string): { readonly route: string; readonly title: string } | null {
    const trimmed = query.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();

    for (const lib of DOCS_NAV_LIBRARIES) {
      if (lib.overviewRoute.toLowerCase() === lower || lib.id.toLowerCase() === lower) {
        return { route: lib.overviewRoute, title: lib.label };
      }
      for (const section of lib.sections) {
        for (const item of section.items) {
          if (item.route.toLowerCase() === lower || item.label.toLowerCase() === lower) {
            return { route: item.route, title: item.label };
          }
        }
      }
    }

    for (const pkg of PACKAGES) {
      if (
        pkg.name.toLowerCase() === lower ||
        pkg.npmPackage.toLowerCase() === lower ||
        pkg.title?.toLowerCase() === lower
      ) {
        return { route: pkg.docsLink, title: pkg.npmPackage };
      }
    }

    for (const lib of DOCS_NAV_LIBRARIES) {
      if (lib.label.toLowerCase().includes(lower) || lib.id.toLowerCase().includes(lower)) {
        return { route: lib.overviewRoute, title: lib.label };
      }
      for (const section of lib.sections) {
        for (const item of section.items) {
          if (
            item.label.toLowerCase().includes(lower) ||
            item.route.toLowerCase().includes(lower)
          ) {
            return { route: item.route, title: item.label };
          }
        }
      }
    }

    return null;
  }

  addMapPin(input: {
    readonly title: string;
    readonly category?: StudioMapPinCategory;
    readonly lon: number;
    readonly lat: number;
    readonly notes?: string;
    readonly docId?: string;
  }): StudioMapPin {
    const pin: StudioMapPin = {
      id: createId('pin'),
      title: input.title.trim() || 'Untitled Pin',
      category: input.category ?? 'note',
      lon: Math.round(input.lon * 10_000) / 10_000,
      lat: Math.round(input.lat * 10_000) / 10_000,
      notes: input.notes?.trim() ?? '',
      ...(input.docId ? { docId: input.docId } : {}),
    };
    this.pinsArray.push([pin]);
    this.selectedPinId.set(pin.id);
    this.mapCenter.set([pin.lon, pin.lat]);
    this.mapZoom.set(Math.max(this.mapZoom(), 5));
    return pin;
  }

  focusMapPin(queryOrId: string): StudioMapPin | null {
    const normalized = queryOrId.trim().toLowerCase();
    if (!normalized) return null;
    const match = this.pins().find(
      (pin) => pin.id === queryOrId || pin.title.toLowerCase().includes(normalized),
    );
    if (!match) return null;
    this.selectedPinId.set(match.id);
    this.mapCenter.set([match.lon, match.lat]);
    this.mapZoom.set(6);
    return match;
  }

  deleteMapPin(id: string): void {
    const index = this.pinsArray.toArray().findIndex((pin) => pin.id === id);
    if (index === -1) return;
    this.pinsArray.delete(index, 1);
    if (this.selectedPinId() === id) {
      this.selectedPinId.set(null);
    }
  }

  saveFieldReport(input: {
    readonly title: string;
    readonly locationName: string;
    readonly severity: StudioReportSeverity;
    readonly summary: string;
  }): StudioFieldReport {
    const report: StudioFieldReport = {
      id: createId('report'),
      title: input.title.trim() || 'Untitled Report',
      locationName: input.locationName.trim() || 'Unspecified',
      severity: input.severity,
      summary: input.summary.trim(),
      submittedAt: Date.now(),
    };
    this.reportsArray.insert(0, [report]);
    return report;
  }

  createDocument(title: string, content = ''): StudioDocument {
    const doc: StudioDocument = {
      id: createId('doc'),
      title: title.trim() || 'Untitled Note',
      content: content || `# ${title.trim() || 'Untitled Note'}\n\nStart writing…`,
      tags: ['note'],
      updatedAt: Date.now(),
    };
    this.docsArray.push([doc]);
    this.openItem('doc', doc.id);
    return doc;
  }

  updateDocument(
    id: string,
    patch: Partial<Pick<StudioDocument, 'title' | 'content' | 'tags'>>,
  ): void {
    const index = this.docsArray.toArray().findIndex((d) => d.id === id);
    if (index === -1) return;
    const current = this.docsArray.get(index);
    const updated: StudioDocument = {
      ...current,
      ...patch,
      updatedAt: Date.now(),
    };
    this.yjsDocService.doc.transact(() => {
      this.docsArray.delete(index, 1);
      this.docsArray.insert(index, [updated]);
    }, 'studio-doc-update');
  }

  deleteDocument(id: string): void {
    const index = this.docsArray.toArray().findIndex((d) => d.id === id);
    if (index === -1) return;
    this.docsArray.delete(index, 1);
    const tabId = buildTabId('doc', id);
    for (const pane of this.panes()) {
      if (pane.tabIds.includes(tabId)) {
        this.closeTab(pane.id, tabId);
      }
    }
  }

  createList(title: string): StudioTaskList {
    const list: StudioTaskList = {
      id: createId('list'),
      title: title.trim() || 'New Checklist',
      items: [],
    };
    this.listsArray.push([list]);
    this.openItem('list', list.id);
    return list;
  }

  addTask(
    listId: string,
    title: string,
    priority: StudioTaskPriority = 'medium',
    docId?: string,
  ): StudioTaskItem | null {
    const trimmed = title.trim();
    if (!trimmed) return null;

    const lists = this.listsArray.toArray();
    const index = lists.findIndex((l) => l.id === listId);
    const targetIndex = index !== -1 ? index : 0;
    const target = lists[targetIndex];
    if (!target) return null;

    const newItem: StudioTaskItem = {
      id: createId('task'),
      title: trimmed,
      done: false,
      priority,
      ...(docId ? { docId } : {}),
    };
    const updated: StudioTaskList = {
      ...target,
      items: [...target.items, newItem],
    };
    this.yjsDocService.doc.transact(() => {
      this.listsArray.delete(targetIndex, 1);
      this.listsArray.insert(targetIndex, [updated]);
    }, 'studio-task-add');
    return newItem;
  }

  toggleTask(listId: string, taskId: string): boolean {
    const lists = this.listsArray.toArray();
    const index = lists.findIndex((l) => l.id === listId);
    if (index === -1) return false;
    const target = lists[index];
    let found = false;
    const updatedItems = target.items.map((item) => {
      if (item.id === taskId) {
        found = true;
        return { ...item, done: !item.done };
      }
      return item;
    });
    if (!found) return false;

    this.yjsDocService.doc.transact(() => {
      this.listsArray.delete(index, 1);
      this.listsArray.insert(index, [{ ...target, items: updatedItems }]);
    }, 'studio-task-toggle');
    return true;
  }

  toggleTaskByQuery(query: string): { listTitle: string; taskTitle: string; done: boolean } | null {
    const lower = query.trim().toLowerCase();
    if (!lower) return null;
    const lists = this.listsArray.toArray();
    for (let i = 0; i < lists.length; i += 1) {
      const list = lists[i];
      const match = list.items.find(
        (item) => item.id === query || item.title.toLowerCase().includes(lower),
      );
      if (match) {
        this.toggleTask(list.id, match.id);
        return { listTitle: list.title, taskTitle: match.title, done: !match.done };
      }
    }
    return null;
  }

  deleteTask(listId: string, taskId: string): void {
    const lists = this.listsArray.toArray();
    const index = lists.findIndex((l) => l.id === listId);
    if (index === -1) return;
    const target = lists[index];
    const updated: StudioTaskList = {
      ...target,
      items: target.items.filter((item) => item.id !== taskId),
    };
    this.yjsDocService.doc.transact(() => {
      this.listsArray.delete(index, 1);
      this.listsArray.insert(index, [updated]);
    }, 'studio-task-delete');
  }

  openItem(kind: StudioItemKind, itemId: string, options?: { readonly split?: boolean }): void {
    const tabId = buildTabId(kind, itemId);
    this.layout.update((current) => {
      const existingPaneWithTab = current.panes.find((p) => p.tabIds.includes(tabId));
      if (!options?.split && existingPaneWithTab) {
        return {
          ...current,
          activePaneId: existingPaneWithTab.id,
          panes: current.panes.map((p) =>
            p.id === existingPaneWithTab.id ? { ...p, activeTabId: tabId } : p,
          ),
        };
      }

      if (options?.split && current.panes.length < STUDIO_MAX_PANES) {
        const newPaneId = createId('pane');
        const newPane: StudioPane = {
          id: newPaneId,
          tabIds: [tabId],
          activeTabId: tabId,
        };
        const nextPanes = [...current.panes, newPane];
        return {
          ...current,
          activePaneId: newPaneId,
          panes: nextPanes,
          paneSizes: equalPaneSizes(nextPanes.length),
        };
      }

      const targetPaneId =
        current.panes.find((p) => p.id === current.activePaneId)?.id ?? current.panes[0]?.id;
      if (!targetPaneId) {
        const newPane: StudioPane = { id: 'pane-1', tabIds: [tabId], activeTabId: tabId };
        return { ...current, activePaneId: 'pane-1', panes: [newPane] };
      }

      return {
        ...current,
        activePaneId: targetPaneId,
        panes: current.panes.map((p) => {
          if (p.id !== targetPaneId) return p;
          return {
            ...p,
            tabIds: p.tabIds.includes(tabId) ? p.tabIds : [...p.tabIds, tabId],
            activeTabId: tabId,
          };
        }),
      };
    });
  }

  selectTab(paneId: string, tabId: string): void {
    this.layout.update((current) => ({
      ...current,
      activePaneId: paneId,
      panes: current.panes.map((p) => (p.id === paneId ? { ...p, activeTabId: tabId } : p)),
    }));
  }

  focusPane(paneId: string): void {
    this.layout.update((current) => ({
      ...current,
      activePaneId: paneId,
    }));
  }

  closeTab(paneId: string, tabId: string): void {
    this.layout.update((current) => {
      const nextPanes: StudioPane[] = [];
      for (const pane of current.panes) {
        if (pane.id !== paneId) {
          nextPanes.push(pane);
          continue;
        }
        const remaining = pane.tabIds.filter((id) => id !== tabId);
        if (remaining.length === 0 && current.panes.length > 1) {
          continue;
        }
        const nextActive =
          pane.activeTabId === tabId ? (remaining[remaining.length - 1] ?? null) : pane.activeTabId;
        nextPanes.push({ ...pane, tabIds: remaining, activeTabId: nextActive });
      }

      const activeStillExists = nextPanes.some((p) => p.id === current.activePaneId);
      const countChanged = nextPanes.length !== current.panes.length;
      return {
        ...current,
        panes: nextPanes,
        activePaneId: activeStillExists ? current.activePaneId : (nextPanes[0]?.id ?? 'pane-1'),
        ...(countChanged ? { paneSizes: equalPaneSizes(nextPanes.length) } : {}),
      };
    });
  }

  splitActivePane(): void {
    const current = this.layout();
    if (current.panes.length >= STUDIO_MAX_PANES) {
      return;
    }
    const activePane = current.panes.find((p) => p.id === current.activePaneId) ?? current.panes[0];
    const seedTab = activePane?.activeTabId ?? buildTabId('ai', STUDIO_AI_ITEM_ID);
    const parsed = parseTabId(seedTab) ?? { kind: 'ai' as const, itemId: STUDIO_AI_ITEM_ID };
    this.openItem(parsed.kind, parsed.itemId, { split: true });
  }

  toggleSplitDirection(): void {
    this.layout.update((current) => ({
      ...current,
      splitDirection: current.splitDirection === 'horizontal' ? 'vertical' : 'horizontal',
    }));
  }

  toggleSidebar(): void {
    this.layout.update((current) => ({
      ...current,
      sidebarOpen: !current.sidebarOpen,
    }));
  }

  activateSidebarView(view: StudioSidebarView): void {
    this.layout.update((current) => {
      const currentView = current.sidebarView ?? 'explorer';
      if (current.sidebarOpen && currentView === view) {
        return { ...current, sidebarOpen: false };
      }
      return { ...current, sidebarOpen: true, sidebarView: view };
    });
  }

  setSidebarView(view: StudioSidebarView): void {
    this.layout.update((current) => ({
      ...current,
      sidebarOpen: true,
      sidebarView: view,
    }));
  }

  moveTab(fromPaneId: string, tabId: string, targetPaneId: string, targetIndex?: number): void {
    this.layout.update((current) => {
      const sourcePane = current.panes.find((p) => p.id === fromPaneId);
      const targetPane = current.panes.find((p) => p.id === targetPaneId);
      if (!sourcePane || !targetPane || !sourcePane.tabIds.includes(tabId)) {
        return current;
      }

      if (fromPaneId === targetPaneId) {
        const without = sourcePane.tabIds.filter((id) => id !== tabId);
        const clampedIdx =
          targetIndex === undefined ? without.length : clampNumber(targetIndex, 0, without.length);
        const reordered = [...without.slice(0, clampedIdx), tabId, ...without.slice(clampedIdx)];
        return {
          ...current,
          activePaneId: targetPaneId,
          panes: current.panes.map((p) =>
            p.id === targetPaneId ? { ...p, tabIds: reordered, activeTabId: tabId } : p,
          ),
        };
      }

      const nextPanes: StudioPane[] = [];
      for (const pane of current.panes) {
        if (pane.id === fromPaneId) {
          const removedIndex = pane.tabIds.indexOf(tabId);
          const remaining = pane.tabIds.filter((id) => id !== tabId);
          if (remaining.length === 0 && current.panes.length > 1) {
            continue;
          }
          const nextActive =
            pane.activeTabId && remaining.includes(pane.activeTabId)
              ? pane.activeTabId
              : (remaining[Math.min(Math.max(0, removedIndex), remaining.length - 1)] ?? null);
          nextPanes.push({ ...pane, tabIds: remaining, activeTabId: nextActive });
        } else if (pane.id === targetPaneId) {
          const withoutDup = pane.tabIds.filter((id) => id !== tabId);
          const clampedIdx =
            targetIndex === undefined
              ? withoutDup.length
              : clampNumber(targetIndex, 0, withoutDup.length);
          const inserted = [
            ...withoutDup.slice(0, clampedIdx),
            tabId,
            ...withoutDup.slice(clampedIdx),
          ];
          nextPanes.push({ ...pane, tabIds: inserted, activeTabId: tabId });
        } else {
          nextPanes.push(pane);
        }
      }

      const countChanged = nextPanes.length !== current.panes.length;
      const targetStillExists = nextPanes.some((p) => p.id === targetPaneId);
      return {
        ...current,
        activePaneId: targetStillExists ? targetPaneId : (nextPanes[0]?.id ?? 'pane-1'),
        panes: nextPanes,
        ...(countChanged ? { paneSizes: equalPaneSizes(nextPanes.length) } : {}),
      };
    });
  }

  splitTabToPane(
    fromPaneId: string,
    tabId: string,
    targetPaneId: string,
    side: 'left' | 'right',
  ): void {
    const current = this.layout();
    if (current.panes.length >= STUDIO_MAX_PANES) {
      this.moveTab(fromPaneId, tabId, targetPaneId);
      return;
    }

    this.layout.update((state) => {
      const sourcePane = state.panes.find((p) => p.id === fromPaneId);
      if (!sourcePane || !sourcePane.tabIds.includes(tabId)) {
        return state;
      }

      const newPaneId = createId('pane');
      const newPane: StudioPane = {
        id: newPaneId,
        tabIds: [tabId],
        activeTabId: tabId,
      };

      const updated: StudioPane[] = [];
      for (const pane of state.panes) {
        let nextPane = pane;
        if (pane.id === fromPaneId) {
          const removedIndex = pane.tabIds.indexOf(tabId);
          const remaining = pane.tabIds.filter((id) => id !== tabId);
          if (remaining.length === 0 && state.panes.length > 1) {
            if (pane.id === targetPaneId) {
              updated.push(newPane);
            }
            continue;
          }
          const nextActive =
            pane.activeTabId && remaining.includes(pane.activeTabId)
              ? pane.activeTabId
              : (remaining[Math.min(Math.max(0, removedIndex), remaining.length - 1)] ?? null);
          nextPane = { ...pane, tabIds: remaining, activeTabId: nextActive };
        }

        if (pane.id === targetPaneId && side === 'left') {
          updated.push(newPane, nextPane);
        } else if (pane.id === targetPaneId && side === 'right') {
          updated.push(nextPane, newPane);
        } else {
          updated.push(nextPane);
        }
      }

      return {
        ...state,
        activePaneId: newPaneId,
        panes: updated,
        paneSizes: equalPaneSizes(updated.length),
      };
    });
  }

  moveTabByStep(paneId: string, tabId: string, direction: -1 | 1): string | null {
    const panes = this.panes();
    const paneIndex = panes.findIndex((p) => p.id === paneId);
    if (paneIndex === -1) return null;
    const pane = panes[paneIndex];
    const tabIndex = pane.tabIds.indexOf(tabId);
    if (tabIndex === -1) return null;

    const nextIndex = tabIndex + direction;
    if (nextIndex >= 0 && nextIndex < pane.tabIds.length) {
      this.moveTab(paneId, tabId, paneId, nextIndex);
      return `Moved tab to position ${nextIndex + 1} in pane ${paneIndex + 1}.`;
    }

    const neighborIndex = paneIndex + direction;
    if (neighborIndex >= 0 && neighborIndex < panes.length) {
      const neighbor = panes[neighborIndex];
      const insertAt = direction === 1 ? 0 : neighbor.tabIds.length;
      this.moveTab(paneId, tabId, neighbor.id, insertAt);
      return `Moved tab to pane ${neighborIndex + 1}.`;
    }

    return null;
  }

  setSidebarWidth(widthPx: number): void {
    const clamped = Math.round(clampNumber(widthPx, STUDIO_SIDEBAR_MIN_PX, STUDIO_SIDEBAR_MAX_PX));
    this.layout.update((current) => ({
      ...current,
      sidebarWidth: clamped,
    }));
  }

  resizePanePair(leftIndex: number, deltaPercent: number): void {
    this.layout.update((current) => {
      const count = current.panes.length;
      if (leftIndex < 0 || leftIndex >= count - 1 || !Number.isFinite(deltaPercent)) {
        return current;
      }
      const sizes = [...normalizePaneSizes(current.paneSizes, count)];
      const pairTotal = sizes[leftIndex] + sizes[leftIndex + 1];
      const nextLeft = clampNumber(
        sizes[leftIndex] + deltaPercent,
        STUDIO_PANE_MIN_PERCENT,
        pairTotal - STUDIO_PANE_MIN_PERCENT,
      );
      sizes[leftIndex] = Math.round(nextLeft * 100) / 100;
      sizes[leftIndex + 1] = Math.round((pairTotal - sizes[leftIndex]) * 100) / 100;
      return { ...current, paneSizes: sizes };
    });
  }

  resetPaneSizes(): void {
    this.layout.update((current) => ({
      ...current,
      sidebarWidth: STUDIO_SIDEBAR_DEFAULT_PX,
      paneSizes: equalPaneSizes(current.panes.length),
    }));
  }

  resetLayout(): void {
    this.layout.set(DEFAULT_STUDIO_LAYOUT);
  }
}
