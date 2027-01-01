---
title: 'IA nativa en el navegador, chat en streaming, agentes, tareas y WebMCP en Angular: @angular-helpers/ai'
publishedAt: '2026-12-29'
lang: 'es'
channel: 'experimental'
tags: ['ai', 'angular', 'signals', 'prompt-api', 'webmcp', 'ssr', 'zoneless']
package: 'ai'
excerpt: 'Integra la Prompt API nativa de Chrome con proveedores en streaming integrados, enrutamiento multi-proveedor, chat con Signals, agentes, aiResource reactivo, tareas W3C, WebMCP en Angular 22 y provideAiTesting con @angular-helpers/ai.'
---

# IA nativa en el navegador, chat en streaming, agentes, tareas y WebMCP en Angular: `@angular-helpers/ai`

> **Vista previa experimental:** Este artículo cubre APIs experimentales del navegador (la Prompt API `window.LanguageModel` de Chrome, las APIs de tareas W3C Built-in AI y WebMCP en Angular 22). Instala `@angular-helpers/ai@0.1.0` (`ng add @angular-helpers/ai`) para las APIs base de `.` y `./webmcp`, o `@angular-helpers/ai@next` (`22.0.0-next.2`) para usar proveedores integrados en streaming (`@angular-helpers/ai/providers`), enrutamiento multi-proveedor, `injectAiAgent()`, `aiResource()`, tareas W3C (`@angular-helpers/ai/tasks`), `@angular-helpers/ai/forms`, `@angular-helpers/ai/adk`, middleware/telemetría y `provideAiTesting()` (`@angular-helpers/ai/testing`).

Integrar flujos de IA en una aplicación Angular suele obligar a elegir entre acoplar los componentes a un SDK concreto en la nube o escribir comprobaciones frágiles para la Prompt API nativa de Chrome (`window.LanguageModel`). Además, el prerenderizado SSR, la detección de cambios zoneless, la cancelación de streams y las pruebas unitarias añaden mucho código repetitivo.

`@angular-helpers/ai` resuelve este problema con una arquitectura componible y orientada a Signals para Angular 20–22 (junto con el punto de entrada secundario `@angular-helpers/ai/webmcp` para Angular 22+):

- **Proveedores en streaming y enrutamiento multi-proveedor**: prioriza la inferencia local con `withBuiltInPrompt()` y recurre automáticamente a drivers sin dependencias (`createHttpProxyProvider()`, `createOpenAiCompatibleProvider()`, `createGeminiProvider()`, `createAnthropicProvider()`, `createOllamaProvider()`) registrados con `withProvider()` y ordenados mediante `withRoutingPolicy()`.
- **Primitivas orientadas a Signals**: `injectLanguageModel()`, `injectChat()`, `injectStructuredObject()`, `injectAiAgent()`, `aiResource()` y las tareas W3C (`@angular-helpers/ai/tasks`) gestionan sesiones, cancelación con `AbortController`, métricas de ventana de contexto y limpieza automática con `DestroyRef`.
- **Pruebas deterministas y seguro para SSR**: se puede inyectar en SSR sin lanzar errores (`availability()` reporta `'unavailable'`), respeta el requisito de gesto de usuario de Chrome para modelos descargables e incluye `provideAiTesting()` + `AiTestingController` para pruebas limpias en `TestBed`.

---

## 1. Configuración híbrida: Prompt API nativa + proveedores integrados y enrutamiento

Configura `provideAi()` en `app.config.ts` con `withBuiltInPrompt()`, `withProvider()`, `withRoutingPolicy()` y `withTaskPromptFallback()`. Para aplicaciones de navegador en producción, usa `createHttpProxyProvider()` para mantener las claves API en tu servidor BFF:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withProvider,
  withRoutingPolicy,
  withToolRegistry,
} from '@angular-helpers/ai';
import { createHttpProxyProvider, createOllamaProvider } from '@angular-helpers/ai/providers';
import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('bff', () => createHttpProxyProvider({ url: '/api/ai' })),
      withProvider('local-ollama', () =>
        createOllamaProvider({ baseUrl: 'http://localhost:11434', model: 'llama3.2' }),
      ),
      withRoutingPolicy('ready-first'),
      withTaskPromptFallback(),
      withToolRegistry(),
    ),
  ],
};
```

Cuando la Prompt API nativa está disponible en Chrome, la inferencia se ejecuta en el dispositivo. En Firefox, Safari o equipos sin soporte local, `withRoutingPolicy('ready-first')` redirige automáticamente al primer proveedor en estado `'available'`—como tu proxy BFF en streaming—y cualquier primitiva también puede fijar un proveedor concreto con `{ provider: 'bff' }`.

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

Pasa un JSON Schema declarado con `as const` (o cualquier validador Standard Schema v1 como Zod o Valibot) a `injectStructuredObject()` para que TypeScript infiera automáticamente el tipo de salida mediante `InferAiSchema<Schema>`. Al recibir el resultado, actualiza tu `FormGroup` directamente:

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

## 4. Prompts reactivos y declarativos con `aiResource()`

Cuando la salida de IA depende de señales reactivas (como un filtro o registro seleccionado), `aiResource()` vuelve a ejecutarse automáticamente y cancela peticiones anteriores en curso, manteniendo cada ejecución aislada en modo sin estado por defecto:

```typescript
import { Component, signal } from '@angular/core';
import { aiResource } from '@angular-helpers/ai';

@Component({
  selector: 'app-release-summary',
  template: `
    <input [value]="releaseTag()" (input)="releaseTag.set($any($event.target).value)" />
    @if (summary.isLoading()) {
      <p>Resumiendo…</p>
    }
    @if (summary.value(); as text) {
      <p>{{ text }}</p>
    }
  `,
})
export class ReleaseSummaryComponent {
  readonly releaseTag = signal('Angular 22');

  readonly summary = aiResource({
    systemPrompt: 'Resume las novedades de la versión en 2 frases.',
    request: () => {
      const tag = this.releaseTag().trim();
      return tag ? `Resume las principales características de ${tag}.` : undefined;
    },
  });
}
```

---

## 5. Agentes con ejecución de herramientas mediante `injectAiAgent()`

`injectAiAgent()` orquesta bucles multi-paso de llamadas a herramientas con señales reactivas (`steps()`, `activeToolCalls()`) y aprobaciones humanas opcionales con `needsApproval` y `respondToToolApproval()`:

```typescript
import { Component } from '@angular/core';
import { defineAiTool, injectAiAgent } from '@angular-helpers/ai';

const lookupInvoiceTool = defineAiTool({
  name: 'lookup_invoice',
  description: 'Consulta el estado de una factura por su ID',
  inputSchema: {
    type: 'object',
    properties: { invoiceId: { type: 'string' } },
    required: ['invoiceId'],
  } as const,
  needsApproval: true,
  execute: ({ invoiceId }) => ({ invoiceId, status: 'paid', total: 149 }),
});

@Component({
  selector: 'app-billing-agent',
  template: `
    <p>Estado: {{ agent.status() }} · Pasos: {{ agent.steps().length }}</p>
    @for (approval of agent.pendingApprovals(); track approval.toolCallId) {
      <button
        type="button"
        (click)="agent.respondToToolApproval({ toolCallId: approval.toolCallId, approved: true })"
      >
        Aprobar {{ approval.toolCall.name }}
      </button>
    }
    <button type="button" (click)="ask()">Consultar factura</button>
  `,
})
export class BillingAgentComponent {
  readonly agent = injectAiAgent({
    systemPrompt: 'Eres un asistente conciso de facturación.',
    tools: [lookupInvoiceTool],
    maxSteps: 4,
  });

  async ask(): Promise<void> {
    await this.agent.run('¿Se ha pagado la factura INV-2026?');
  }
}
```

---

## 6. Primitivas de tareas W3C Built-in AI (`@angular-helpers/ai/tasks`)

Usa primitivas dedicadas basadas en Signals para resumir, traducir, detectar idioma, redactar y reescribir—respaldadas por las APIs nativas del navegador con fallback opcional por prompt mediante `withTaskPromptFallback()`:

```typescript
import { Component } from '@angular/core';
import {
  injectLanguageDetector,
  injectRewriter,
  injectSummarizer,
  injectTranslator,
  injectWriter,
} from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-content-workbench',
  template: `
    <button type="button" (click)="process()">Procesar texto</button>
    <p>Resumen: {{ summarizer.text() }}</p>
    <p>Idioma: {{ detector.topLanguage()?.detectedLanguage }}</p>
    <p>Español: {{ translator.text() }}</p>
    <p>Borrador: {{ writer.text() }}</p>
    <p>Reescrito: {{ rewriter.text() }}</p>
  `,
})
export class ContentWorkbenchComponent {
  readonly summarizer = injectSummarizer({ type: 'tldr', length: 'short' });
  readonly detector = injectLanguageDetector();
  readonly translator = injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' });
  readonly writer = injectWriter({ tone: 'neutral', length: 'short' });
  readonly rewriter = injectRewriter({ tone: 'more-formal', length: 'shorter' });

  async process(): Promise<void> {
    const input = 'Angular signals simplify reactive state management across zoneless apps.';
    await this.summarizer.summarizeStreaming(input);
    await this.detector.detect(input);
    await this.translator.translateStreaming(input);
    await this.writer.writeStreaming('Redacta una nota breve de versión sobre Angular Signals.');
    await this.rewriter.rewriteStreaming(input);
  }
}
```

---

## 7. Exposición de herramientas WebMCP en Angular 22 (`@angular-helpers/ai/webmcp`)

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

## 8. Pruebas unitarias deterministas con `provideAiTesting()` y `AiTestingController`

En lugar de escribir objetos `AiProvider` simulados a mano, utiliza `provideAiTesting()` y `AiTestingController` desde `@angular-helpers/ai/testing`—inspirados en `HttpTestingController` de Angular—para verificar prompts, emitir fragmentos en streaming, simular errores y asegurar que no queden peticiones abiertas:

```typescript
import { TestBed } from '@angular/core/testing';
import { injectLanguageModel } from '@angular-helpers/ai';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';

TestBed.configureTestingModule({
  providers: [provideAiTesting()],
});

const controller = TestBed.inject(AiTestingController);
const model = TestBed.runInInjectionContext(() => injectLanguageModel());

const pending = model.promptStreaming('Resume Angular Signals');
const req = controller.expectOne('Resume Angular Signals');
req.emitChunk('Resumen ');
req.emitChunk('determinista');
req.complete();

await pending;
// expect(model.text()).toBe('Resumen determinista');
controller.verify();
```

---

## Siguientes pasos

- Explora la referencia completa y las guías multi-archivo en la [documentación de `@angular-helpers/ai`](/docs/ai) (incluyendo [withFallbackProvider](/docs/ai/with-fallback-provider), [injectChat](/docs/ai/inject-chat), [injectStructuredObject](/docs/ai/inject-structured-object), [injectLanguageModel](/docs/ai/inject-language-model) y [withWebMcpBridge](/docs/ai/with-web-mcp-bridge)).
- Lee la guía complementaria sobre `@angular-helpers/ai/forms`, Google ADK SSR (`@angular-helpers/ai/adk`), persistencia de chat, `editMessage()`, middleware y telemetría: [Formularios con IA, Google ADK, persistencia, middleware y telemetría en `@angular-helpers/ai`](/blog/ai-forms-adk-persistence-middleware-and-telemetry-es).
- Prueba el chat en streaming, la extracción estructurada, los formularios con IA, la persistencia y la telemetría en el [playground interactivo de IA](https://gaspar1992.github.io/angular-helpers/demo/ai).
