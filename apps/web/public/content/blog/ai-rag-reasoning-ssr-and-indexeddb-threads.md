---
title: 'RAG & Embeddings, Reasoning Traces, SSR Hydration, and IndexedDB Threads in @angular-helpers/ai'
publishedAt: '2027-01-01'
channel: 'next'
tags: ['ai', 'angular', 'rag', 'embeddings', 'ssr', 'indexeddb', 'signals']
package: 'ai'
excerpt: 'Adopt tree-shakeable RAG retrieval with @angular-helpers/ai/rag, streaming reasoning deltas and citations, SSR TransferState hydration via withSsrSupport(), IndexedDB multi-thread persistence with injectChatThreads(), and the ai-adk-handler schematic in @angular-helpers/ai@22.0.0-next.3.'
---

# RAG & Embeddings, Reasoning Traces, SSR Hydration, and IndexedDB Threads in `@angular-helpers/ai`

> **Preview channel (`@next` — `22.0.0-next.3`):** Install `@angular-helpers/ai@next` (`22.0.0-next.3`) to access all eight entry points (`.`, `./providers`, `./tasks`, `./testing`, `./webmcp`, `./adk`, `./forms`, `./rag`), `withSsrSupport()`, streaming reasoning & citations, IndexedDB thread management (`createIndexedDbChatPersistenceAdapter()` + `injectChatThreads()`), and the `ai-adk-handler` schematic.

Release **`22.0.0-next.3`** completes the end-to-end Angular 20–22 AI toolkit with local and remote retrieval-augmented generation, SSR hydration primitives, and browser-native IndexedDB thread storage:

- **Tree-shakeable RAG & embeddings (`@angular-helpers/ai/rag`)**: Deterministic text chunking (`chunkText()`), vector math, an SSR-safe in-memory vector store with optional IndexedDB persistence (`createInMemoryVectorStore()`), `withEmbeddingProvider()`, `injectEmbedding()`, `injectRagRetriever()`, and `createRagRetrievalTool()`.
- **Streaming reasoning traces & grounded citations**: Providers emit incremental `onReasoningDelta` chunks and `onCitation` sources surfaced directly through `chat.streamingReasoning()`, `chat.streamingCitations()`, and finalized `AiChatMessage` entries.
- **Opt-in Angular SSR hydration (`withSsrSupport()`)**: Run `aiResource()` and `injectRagRetriever()` safely on the server with `PendingTasks` and automatic `TransferState` hydration so the browser skips duplicate requests.
- **IndexedDB multi-thread persistence (`createIndexedDbChatPersistenceAdapter()` & `injectChatThreads()`)**: Store rich conversations (including binary multimodal parts) in IndexedDB and reactively list, switch, refresh, or delete persisted threads.
- **Server-only ADK scaffolding (`ai-adk-handler`)**: Generate Express or Web Fetch `@angular-helpers/ai/adk` endpoints with secure session-token verification and unit tests.

---

## 1. Semantic Retrieval with `@angular-helpers/ai/rag`

Configure an embedding provider via `withEmbeddingProvider()` and combine `chunkText()`, `createInMemoryVectorStore()`, and `injectRagRetriever()` inside any standalone Angular component:

```typescript
import { Component, signal } from '@angular/core';
import { provideAi } from '@angular-helpers/ai';
import { createHttpProxyEmbeddingProvider } from '@angular-helpers/ai/providers';
import {
  chunkText,
  createInMemoryVectorStore,
  injectRagRetriever,
  withEmbeddingProvider,
} from '@angular-helpers/ai/rag';

export const ragProviders = [
  provideAi(
    withEmbeddingProvider(() =>
      createHttpProxyEmbeddingProvider({ url: '/api/ai/embed', model: 'text-embedding-3-small' }),
    ),
  ),
];

@Component({
  selector: 'app-knowledge-search',
  template: `
    @for (match of retriever.results(); track match.document.id) {
      <p>[{{ match.score.toFixed(3) }}] {{ match.document.content }}</p>
    }
  `,
})
export class KnowledgeSearchComponent {
  readonly query = signal('SSR hydration with TransferState');
  readonly store = createInMemoryVectorStore<{ topic: string }>();
  readonly retriever = injectRagRetriever({
    store: this.store,
    query: this.query,
    topK: 3,
  });

  async indexGuide(rawText: string): Promise<void> {
    const chunks = chunkText(rawText, { chunkSize: 180, overlap: 32 });
    await this.retriever.indexText('ssr-guide', chunks.map((c) => c.content).join(' '), {
      metadata: { topic: 'SSR' },
    });
  }
}
```

---

## 2. Opt-In Angular SSR Support (`withSsrSupport()`)

By default, `AI_SSR_SUPPORT` is `false` so server-side renders never trigger unexpected remote LLM or embedding calls. Opt in explicitly with `withSsrSupport({ timeoutMs })`:

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withProvider, withSsrSupport } from '@angular-helpers/ai';
import { createHttpProxyProvider } from '@angular-helpers/ai/providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('bff', () => createHttpProxyProvider({ url: '/api/ai' })),
      withSsrSupport({ timeoutMs: 8_000 }),
    ),
  ],
};
```

During SSR, `aiResource()` and `injectRagRetriever()` coordinate with Angular's `PendingTasks` and serialize results into `TransferState` so client hydration reuses server output immediately.

---

## 3. Reasoning Traces & Grounded Citations in `injectChat()`

`injectChat()` exposes `streamingReasoning()` and `streamingCitations()` signals while a turn is in flight and persists the finalized `reasoning` and `citations` fields on the completed assistant `AiChatMessage`.

---

## 4. IndexedDB Multi-Thread Persistence (`injectChatThreads()`)

Switch from Web Storage to IndexedDB with `createIndexedDbChatPersistenceAdapter()` and manage stored conversation threads reactively with `injectChatThreads()`:

```typescript
import { Component, signal } from '@angular/core';
import {
  createIndexedDbChatPersistenceAdapter,
  injectChat,
  injectChatThreads,
} from '@angular-helpers/ai';

@Component({
  selector: 'app-thread-chat',
  template: '',
})
export class ThreadChatComponent {
  readonly adapter = createIndexedDbChatPersistenceAdapter({ dbName: 'my-app-ai' });
  readonly activeThreadId = signal('signals-thread');

  readonly threads = injectChatThreads({ adapter: this.adapter });
  readonly chat = injectChat({
    threadId: this.activeThreadId,
    persistence: this.adapter,
  });
}
```

---

## 5. Scaffold Secure ADK Handlers with `ai-adk-handler`

Generate a server-only Express or Web Fetch handler with verified server-side session token resolution:

```bash
ng generate @angular-helpers/ai:ai-adk-handler assistant --runtime=express
```

---

## Explore More

- Try the deferred **RAG & SSR** tab, reasoning traces, source citations, and IndexedDB thread switching live in the [AI Playground](/demo/ai).
- Read the full API documentation for [@angular-helpers/ai/rag](/docs/ai/ai-rag), [provideAi](/docs/ai/provide-ai), and [injectChat](/docs/ai/inject-chat).
