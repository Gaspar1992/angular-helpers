---
title: 'IA nativa en el navegador, chat en streaming, formularios tipados y WebMCP en Angular: @angular-helpers/ai'
publishedAt: '2026-12-29'
lang: 'es'
channel: 'experimental'
tags: ['ai', 'angular', 'signals', 'prompt-api', 'webmcp', 'ssr', 'zoneless']
package: 'ai'
excerpt: 'Integra la Prompt API nativa de Chrome con fallback automático vía HttpClient de Angular, chat en streaming con Signals, extracción JSON tipada hacia Reactive Forms, WebMCP en Angular 22 y pruebas deterministas con @angular-helpers/ai.'
---

# IA nativa en el navegador, chat en streaming, formularios tipados y WebMCP en Angular: `@angular-helpers/ai`

> **Vista previa experimental:** Este artículo cubre APIs experimentales del navegador (la Prompt API `window.LanguageModel` de Chrome y WebMCP en Angular 22). Instala `@angular-helpers/ai@0.1.0` (`ng add @angular-helpers/ai`) para las APIs de `.` y `./webmcp` mostradas abajo, o `@angular-helpers/ai@next` (`22.0.0-next.0`) para probar los próximos puntos de entrada (`/tasks`, `/providers`, `/testing`) y utilidades como `contextUtilization()`.

Integrar flujos de IA en una aplicación Angular suele obligar a elegir entre acoplar los componentes a un SDK concreto en la nube o escribir comprobaciones frágiles para la Prompt API nativa de Chrome (`window.LanguageModel`). Además, el prerenderizado SSR, la detección de cambios zoneless, la cancelación de streams y las pruebas unitarias añaden mucho código repetitivo.

`@angular-helpers/ai` resuelve este problema con una arquitectura componible y orientada a Signals para Angular 20–22 (junto con el punto de entrada secundario `@angular-helpers/ai/webmcp` para Angular 22+):

- **Enrutamiento híbrido de proveedores**: prioriza la inferencia local en el dispositivo con `withBuiltInPrompt()` y recurre automáticamente a tu backend existente con `HttpClient` mediante `withFallbackProvider()`.
- **Primitivas orientadas a Signals**: `injectLanguageModel()`, `injectChat()` e `injectStructuredObject()` gestionan sesiones, cancelación con `AbortController`, métricas de ventana de contexto y limpieza automática con `DestroyRef`.
- **Seguro para SSR y zoneless**: se puede inyectar en SSR sin lanzar errores (`availability()` reporta `'unavailable'`) y nunca crea sesiones automáticamente en constructores ni en `effect()`, respetando el requisito de gesto de usuario de Chrome para modelos descargables.

---

## 1. Configuración híbrida: Prompt API nativa + fallback con `HttpClient`

Configura `provideAi()` en `app.config.ts`. Como la fábrica de `withFallbackProvider()` se ejecuta dentro del contexto de inyección de Angular, puedes usar `inject(HttpClient)` directamente para conectar tu endpoint:

```typescript
import { HttpClient, provideHttpClient, withFetch } from '@angular/common/http';
import { type ApplicationConfig, inject } from '@angular/core';
import {
  type AiProvider,
  promptInputToText,
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '@angular-helpers/ai';
import { firstValueFrom } from 'rxjs';

function createCloudAiProvider(): AiProvider {
  const http = inject(HttpClient);

  return {
    kind: 'fallback',
    availability: async () => 'available',
    createSession: async (sessionOptions) => ({
      prompt: async (input) => {
        const res = await firstValueFrom(
          http.post<{ text: string }>('/api/ai/prompt', {
            systemPrompt: sessionOptions.systemPrompt,
            prompt: promptInputToText(input),
          }),
        );
        return res.text;
      },
      async *promptStreaming(input) {
        const res = await firstValueFrom(
          http.post<{ text: string }>('/api/ai/prompt', {
            systemPrompt: sessionOptions.systemPrompt,
            prompt: promptInputToText(input),
          }),
        );
        yield res.text;
      },
      promptStructured: async <T>(input: Parameters<typeof promptInputToText>[0], schema: object) =>
        firstValueFrom(
          http.post<T>('/api/ai/structured', {
            systemPrompt: sessionOptions.systemPrompt,
            prompt: promptInputToText(input),
            schema,
          }),
        ),
      destroy: () => undefined,
    }),
  };
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(withFetch()),
    provideAi(withBuiltInPrompt(), withFallbackProvider(createCloudAiProvider), withToolRegistry()),
  ],
};
```

Cuando la Prompt API nativa está disponible en Chrome, la inferencia se ejecuta en el dispositivo. En Firefox, Safari o equipos sin soporte local, `injectLanguageModel()`, `injectChat()` e `injectStructuredObject()` redirigen las peticiones de forma transparente a tu proveedor `HttpClient`.

---

## 2. Chat en streaming con cancelación y control de contexto

`injectChat()` gestiona el historial multi-turno, el estado del stream (`'ready' | 'submitted' | 'streaming' | 'error'`), la cancelación inmediata con `stop()` y las métricas de la ventana de contexto (`contextUsage()`, `contextWindow()`):

```typescript
import { Component, computed, signal } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';

@Component({
  selector: 'app-assistant-chat',
  template: `
    <p>Proveedor: {{ chat.providerKind() }} · Estado: {{ chat.status() }}</p>
    @if (contextPercent(); as pct) {
      <p>Uso de contexto: {{ pct }}%</p>
    }
    @for (msg of chat.messages(); track msg.id) {
      <article>
        <strong>{{ msg.role }}:</strong> {{ msg.content }}
      </article>
    }
    <input [value]="draft()" (input)="draft.set($any($event.target).value)" />
    @if (chat.status() === 'streaming' || chat.status() === 'submitted') {
      <button type="button" (click)="chat.stop()">Detener</button>
    } @else {
      <button type="button" (click)="send()">Enviar</button>
    }
  `,
})
export class AssistantChatComponent {
  readonly draft = signal('');
  readonly chat = injectChat({
    systemPrompt: 'Eres un asistente conciso de arquitectura Angular.',
  });

  readonly contextPercent = computed(() => {
    const used = this.chat.contextUsage();
    const total = this.chat.contextWindow();
    return used === null || !total ? null : Math.round((used / total) * 100);
  });

  async send(): Promise<void> {
    const text = this.draft().trim();
    if (!text) return;
    this.draft.set('');
    await this.chat.sendMessage(text);
  }
}
```

---

## 3. Extracción JSON tipada hacia formularios de Angular

Pasa un JSON Schema declarado con `as const` a `injectStructuredObject()` para que TypeScript infiera automáticamente el tipo de salida mediante `InferJsonSchema<Schema>`, sin librerías externas de validación. Al recibir el resultado, actualiza tu `FormGroup` directamente:

```typescript
import { Component } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { injectStructuredObject } from '@angular-helpers/ai';

const EXPENSE_SCHEMA = {
  type: 'object',
  properties: {
    merchant: { type: 'string' },
    amount: { type: 'number' },
    currency: { type: 'string' },
  },
  required: ['merchant', 'amount', 'currency'],
} as const;

@Component({
  selector: 'app-expense-extractor',
  imports: [ReactiveFormsModule],
  template: `
    <button type="button" (click)="parseReceipt('Café en Blue Bottle 6.50 EUR')">
      Extraer al formulario
    </button>
    <form [formGroup]="form">
      <input formControlName="merchant" />
      <input type="number" formControlName="amount" />
      <input formControlName="currency" />
    </form>
  `,
})
export class ExpenseExtractorComponent {
  readonly extractor = injectStructuredObject({ schema: EXPENSE_SCHEMA });
  readonly form = new FormGroup({
    merchant: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    amount: new FormControl(0, { nonNullable: true }),
    currency: new FormControl('EUR', { nonNullable: true }),
  });

  async parseReceipt(notes: string): Promise<void> {
    const extracted = await this.extractor.submit(notes);
    if (extracted) {
      this.form.patchValue(extracted);
    }
  }
}
```

---

## 4. Exposición de herramientas WebMCP en Angular 22 (`@angular-helpers/ai/webmcp`)

En Angular 22+, usa `@angular-helpers/ai/webmcp` para exponer acciones de componentes y señales de solo lectura como herramientas WebMCP hacia agentes externos del navegador, compartiendo el mismo `AiToolRegistry` con los prompts internos:

```typescript
import { Component, signal } from '@angular/core';
import {
  exposeSignalAsTool,
  injectWebMcpSupport,
  registerAiTool,
} from '@angular-helpers/ai/webmcp';

@Component({
  selector: 'app-catalog-agent',
  template: `
    <p>WebMCP: {{ webmcp.isSupported() ? 'disponible' : 'no disponible' }}</p>
    <p>Categoría activa: {{ category() }}</p>
  `,
})
export class CatalogAgentComponent {
  readonly category = signal('all');
  readonly webmcp = injectWebMcpSupport();

  constructor() {
    exposeSignalAsTool({
      name: 'get_catalog_category',
      description: 'Devuelve la categoría seleccionada actualmente en el catálogo',
      source: this.category,
    });

    registerAiTool({
      name: 'set_catalog_category',
      description: 'Actualiza el filtro de categoría activo en el catálogo',
      inputSchema: {
        type: 'object',
        properties: { category: { type: 'string' } },
        required: ['category'],
      } as const,
      execute: ({ category }) => {
        this.category.set(category);
        return { category };
      },
    });
  }
}
```

Tanto `registerAiTool()` como `exposeSignalAsTool()` se desregistran automáticamente en `DestroyRef.onDestroy()` y actúan como no-op seguro en SSR.

---

## 5. Pruebas unitarias deterministas con un `AiProvider` simulado

Como los componentes solo dependen de `provideAi()`, las pruebas unitarias pueden inyectar un `AiProvider` determinista con `withFallbackProvider()` sin descargas de modelos ni llamadas de red:

```typescript
import { TestBed } from '@angular/core/testing';
import { type AiProvider, provideAi, withFallbackProvider } from '@angular-helpers/ai';

const mockProvider: AiProvider = {
  kind: 'fallback',
  availability: async () => 'available',
  createSession: async () => ({
    prompt: async () => 'Resumen determinista',
    async *promptStreaming() {
      yield 'Resumen ';
      yield 'determinista';
    },
    promptStructured: async <T>() => ({ title: 'Resumen' }) as T,
    destroy: () => undefined,
  }),
};

TestBed.configureTestingModule({
  providers: [provideAi(withFallbackProvider(() => mockProvider))],
});
```

---

## Siguientes pasos

- Explora la referencia completa y las guías multi-archivo en la [documentación de `@angular-helpers/ai`](/docs/ai) (incluyendo [withFallbackProvider](/docs/ai/with-fallback-provider), [injectChat](/docs/ai/inject-chat), [injectStructuredObject](/docs/ai/inject-structured-object), [injectLanguageModel](/docs/ai/inject-language-model) y [withWebMcpBridge](/docs/ai/with-web-mcp-bridge)).
- Prueba el chat en streaming, la extracción estructurada y las herramientas WebMCP en el [playground interactivo de IA](https://gaspar1992.github.io/angular-helpers/demo/ai).
