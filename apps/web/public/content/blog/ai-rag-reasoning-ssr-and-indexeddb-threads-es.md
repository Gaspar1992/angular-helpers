---
title: 'RAG y embeddings, trazas de razonamiento, hidratación SSR e hilos en IndexedDB en @angular-helpers/ai'
publishedAt: '2027-01-01'
lang: 'es'
channel: 'next'
tags: ['ai', 'angular', 'rag', 'embeddings', 'ssr', 'indexeddb', 'signals']
package: 'ai'
excerpt: 'Adopta recuperación RAG con tree-shaking en @angular-helpers/ai/rag, trazas de razonamiento y citas en streaming, hidratación SSR con TransferState mediante withSsrSupport(), persistencia multi-hilo en IndexedDB con injectChatThreads() y el generador ai-adk-handler en @angular-helpers/ai@22.0.0-next.3.'
---

# RAG y embeddings, trazas de razonamiento, hidratación SSR e hilos en IndexedDB en `@angular-helpers/ai`

> **Canal de vista previa (`@next` — `22.0.0-next.3`):** Instala `@angular-helpers/ai@next` (`22.0.0-next.3`) para acceder a los ocho puntos de entrada (`.`, `./providers`, `./tasks`, `./testing`, `./webmcp`, `./adk`, `./forms`, `./rag`), `withSsrSupport()`, razonamiento y citas en streaming, gestión de hilos en IndexedDB (`createIndexedDbChatPersistenceAdapter()` + `injectChatThreads()`) y el generador `ai-adk-handler`.

La versión **`22.0.0-next.3`** completa el conjunto de herramientas de IA para Angular 20–22 con recuperación aumentada (RAG), hidratación SSR y almacenamiento multi-hilo en IndexedDB:

- **RAG y embeddings con tree-shaking (`@angular-helpers/ai/rag`)**: fragmentación determinista (`chunkText()`), utilidades vectoriales, almacén en memoria con persistencia opcional en IndexedDB segura para SSR (`createInMemoryVectorStore()`), `withEmbeddingProvider()`, `injectEmbedding()`, `injectRagRetriever()` y `createRagRetrievalTool()`.
- **Trazas de razonamiento y citas en streaming**: los proveedores emiten deltas `onReasoningDelta` y fuentes `onCitation` expuestas mediante `chat.streamingReasoning()`, `chat.streamingCitations()` y cada `AiChatMessage` completado.
- **Hidratación SSR opcional (`withSsrSupport()`)**: ejecuta `aiResource()` e `injectRagRetriever()` en el servidor con `PendingTasks` y `TransferState` para evitar llamadas duplicadas al hidratar en el cliente.
- **Persistencia multi-hilo en IndexedDB (`createIndexedDbChatPersistenceAdapter()` e `injectChatThreads()`)**: guarda conversaciones completas (incluidas partes binarias multimodales) en IndexedDB y lista, cambia, actualiza o elimina hilos de forma reactiva.
- **Generador ADK exclusivo de servidor (`ai-adk-handler`)**: crea endpoints Express o Web Fetch de `@angular-helpers/ai/adk` con verificación de token en servidor y pruebas unitarias.

---

## 1. Búsqueda semántica con `@angular-helpers/ai/rag`

Registra un proveedor de embeddings con `withEmbeddingProvider()` y combina `chunkText()`, `createInMemoryVectorStore()` e `injectRagRetriever()` en cualquier componente standalone:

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
  readonly query = signal('Hidratación SSR con TransferState');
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

## 2. Soporte SSR opcional (`withSsrSupport()`)

Por defecto, `AI_SSR_SUPPORT` es `false` para que el renderizado en servidor nunca dispare llamadas remotas inesperadas. Actívalo explícitamente con `withSsrSupport({ timeoutMs })`:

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

Durante SSR, `aiResource()` e `injectRagRetriever()` se coordinan con `PendingTasks` y serializan los resultados en `TransferState` para que la hidratación en el cliente reutilice los datos sin repetir peticiones.

---

## 3. Trazas de razonamiento y citas en `injectChat()`

`injectChat()` expone las señales `streamingReasoning()` y `streamingCitations()` mientras se recibe la respuesta y guarda `reasoning` y `citations` en el mensaje final del asistente.

---

## 4. Persistencia multi-hilo en IndexedDB (`injectChatThreads()`)

Cambia de Web Storage a IndexedDB con `createIndexedDbChatPersistenceAdapter()` y gestiona los hilos guardados de forma reactiva con `injectChatThreads()`:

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
  readonly adapter = createIndexedDbChatPersistenceAdapter({ dbName: 'mi-app-ai' });
  readonly activeThreadId = signal('signals-thread');

  readonly threads = injectChatThreads({ adapter: this.adapter });
  readonly chat = injectChat({
    threadId: this.activeThreadId,
    persistence: this.adapter,
  });
}
```

---

## 5. Genera endpoints ADK seguros con `ai-adk-handler`

Genera un manejador Express o Web Fetch exclusivo de servidor con verificación segura de sesión:

```bash
ng generate @angular-helpers/ai:ai-adk-handler assistant --runtime=express
```

---

## Siguientes pasos

- Prueba la pestaña diferida de **RAG & SSR**, las trazas de razonamiento, las citas y el cambio de hilos en IndexedDB en el [playground de IA](/demo/ai).
- Consulta la referencia API de [@angular-helpers/ai/rag](/docs/ai/ai-rag), [provideAi](/docs/ai/provide-ai) e [injectChat](/docs/ai/inject-chat).
