---
title: 'Formularios con IA, Google ADK SSR, persistencia de chat, middleware y telemetría en @angular-helpers/ai'
publishedAt: '2026-12-31'
lang: 'es'
channel: 'next'
tags: ['ai', 'angular', 'forms', 'adk', 'telemetry', 'middleware', 'signals']
package: 'ai'
excerpt: 'Implementa formularios con IA protegidos contra sobrescritura en @angular-helpers/ai/forms, agentes Google ADK en SSR con @angular-helpers/ai/adk, hilos persistentes con editMessage(), telemetría OpenTelemetry GenAI y drivers OpenAI Responses / Vercel AI SDK en @angular-helpers/ai@22.0.0-next.2.'
---

# Formularios con IA, Google ADK SSR, persistencia de chat, middleware y telemetría en `@angular-helpers/ai`

> **Canal de vista previa (`@next` — `22.0.0-next.2`):** Instala `@angular-helpers/ai@next` (`22.0.0-next.2`) para adoptar `@angular-helpers/ai/forms`, `@angular-helpers/ai/adk`, persistencia de chat (`withChatPersistence()`), `editMessage()`, `clearError()`, middleware e interceptores componibles (`withMiddleware()`, `withAiInterceptors()`, `wrapAiProvider()`, `createAiTelemetryMiddleware()`) y los drivers de streaming más recientes (`createOpenAiResponsesProvider()`, `createVercelAiProvider()`, `createAdkProxyProvider()`).

Nuestra [guía inicial de `@angular-helpers/ai`](/blog/ai-browser-native-prompt-api-and-webmcp-es) presentó la Prompt API nativa del navegador, el chat en streaming, las salidas estructuradas, los agentes, las tareas W3C y WebMCP en Angular 22. La versión **`22.0.0-next.2`** amplía el paquete hacia una arquitectura completa de producción para Angular 20–22:

- **Formularios con IA orientados a Signals (`@angular-helpers/ai/forms`)**: autocompletado estructurado con protección de campos editados (`injectAiFormAutofill()`), sugerencias en línea con debounce (`injectAiFieldCompletion()`) y validación semántica asíncrona (`createAiAsyncValidator()`).
- **Google ADK exclusivo de servidor SSR (`@angular-helpers/ai/adk`)**: ejecuta agentes de `@google/adk` únicamente en Node/Angular SSR mediante `createAdkExpressHandler()`, `createAdkWebHandler()`, `toAdkFunctionTool()` y adaptadores multi-modelo para Anthropic, OpenAI/compatibles y Ollama.
- **Hilos persistentes y ramificación (`withChatPersistence()`, `editMessage()`, `clearError()`)**: persiste conversaciones multi-turno en Web Storage o adaptadores propios, edita mensajes anteriores para ramificar el historial y limpia errores sin borrar mensajes.
- **Middleware y telemetría sin dependencias**: compone `withMiddleware()`, `withAiInterceptors()`, `wrapAiProvider()` y `createAiTelemetryMiddleware()` con atributos semánticos OpenTelemetry GenAI (`gen_ai.*`).
- **Nuevos drivers de streaming**: `createOpenAiResponsesProvider()`, `createVercelAiProvider()` y `createAdkProxyProvider()`.

---

## 1. Formularios con IA y protección de campos sucios (`@angular-helpers/ai/forms`)

`@angular-helpers/ai/forms` declara `@angular/forms` como peer dependency opcional para que las aplicaciones que no usen formularios no paguen ningún coste de bundle. Combina `injectAiFormAutofill()`, `injectAiFieldCompletion()` y `createAiAsyncValidator()` en un Reactive Form:

```typescript
import { Component } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import {
  createAiAsyncValidator,
  injectAiFieldCompletion,
  injectAiFormAutofill,
} from '@angular-helpers/ai/forms';

const PROFILE_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    bio: { type: 'string' },
  },
  required: ['name', 'bio'],
} as const;

@Component({
  selector: 'app-profile-form',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" aria-label="Formulario de perfil asistido por IA">
      <label for="name">Nombre completo</label>
      <input id="name" formControlName="name" />

      <label for="bio">Biografía profesional</label>
      <textarea id="bio" rows="3" formControlName="bio"></textarea>

      @if (bioError(); as reason) {
        <p role="alert">{{ reason }}</p>
      }

      @if (bioCompletion.hasSuggestion()) {
        <div role="status" aria-live="polite">
          <p>{{ bioCompletion.suggestion() }}</p>
          <button type="button" (click)="bioCompletion.accept()">Aceptar</button>
          <button type="button" (click)="bioCompletion.dismiss()">Descartar</button>
        </div>
      }

      <button type="button" (click)="autofillFromNotes()">Previsualizar autocompletado</button>
      @if (autofill.hasPreview()) {
        <button type="button" (click)="autofill.apply()">Aplicar campos no editados</button>
        <button type="button" (click)="autofill.discard()">Descartar</button>
      }
      @if (autofill.canRevert()) {
        <button type="button" (click)="autofill.revert()">Revertir cambio</button>
      }
    </form>
  `,
})
export class ProfileFormComponent {
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true }),
    bio: new FormControl('', {
      nonNullable: true,
      asyncValidators: [
        createAiAsyncValidator({
          criteria: 'Debe ser una biografía profesional sin números de teléfono personales.',
        }),
      ],
    }),
  });

  readonly autofill = injectAiFormAutofill({
    form: this.form,
    schema: PROFILE_SCHEMA,
    preserveDirty: true,
  });

  readonly bioCompletion = injectAiFieldCompletion({
    control: this.form.controls.bio,
    applyMode: 'append',
    buildPrompt: (val) => `Sugiere una continuación concisa para esta biografía: ${val}`,
  });

  bioError(): string | null {
    const err = this.form.controls.bio.errors?.['aiSemantic'] as { reason?: string } | undefined;
    return err?.reason ?? null;
  }

  async autofillFromNotes(): Promise<void> {
    await this.autofill.autofill('Elena Vance — Ingeniera Staff de Angular enfocada en Signals.');
  }
}
```

Con `preserveDirty: true` activado por defecto, cualquier control que el usuario haya modificado manualmente nunca se sobrescribe al aplicar la vista previa, y `revert()` restaura el estado previo en un solo clic.

---

## 2. Hilos persistentes, `editMessage()` y `clearError()`

Configura `withChatPersistence()` dentro de `provideAi()` para persistir automáticamente los hilos de `injectChat({ threadId })` e `injectAiAgent({ threadId })` entre recargas:

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withChatPersistence } from '@angular-helpers/ai';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(withBuiltInPrompt(), withChatPersistence({ keyPrefix: 'mi-app:ai-chat:' })),
  ],
};
```

Dentro de tus componentes, llama a `chat.editMessage(messageId, nuevoPrompt)` para editar un turno anterior del usuario, truncar los mensajes posteriores y generar una nueva rama en streaming. Ante un error temporal de red o almacenamiento, `chat.clearError()` (y `structured.clearError()` en `injectStructuredObject()`) limpia el estado de error sin perder los mensajes existentes.

---

## 3. Middleware, interceptores funcionales y telemetría OpenTelemetry GenAI

Instrumenta cada llamada `prompt`, `promptStreaming`, `promptStructured` y turno de herramientas sin dependencias externas de OpenTelemetry usando `withMiddleware()`, `withAiInterceptors()`, `wrapAiProvider()` y `createAiTelemetryMiddleware()`:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  createAiTelemetryMiddleware,
  provideAi,
  withAiInterceptors,
  withBuiltInPrompt,
  withMiddleware,
  withProvider,
  wrapAiProvider,
} from '@angular-helpers/ai';
import {
  createOpenAiResponsesProvider,
  createVercelAiProvider,
} from '@angular-helpers/ai/providers';

const telemetry = createAiTelemetryMiddleware({
  onStart: (event) => console.debug('[ai:start]', event.operation, event.attributes),
  onFinish: (event) =>
    console.info('[ai:finish]', event.operation, `${event.durationMs}ms`, event.totalTokens),
  onError: (event) => console.error('[ai:error]', event.operation, event.error),
});

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('openai-responses', () =>
        wrapAiProvider(
          createOpenAiResponsesProvider({ url: '/api/ai/responses', model: 'gpt-4.1-mini' }),
          [telemetry],
          { providerId: 'openai-responses' },
        ),
      ),
      withProvider('vercel-bff', () =>
        createVercelAiProvider({ url: '/api/chat', protocol: 'auto' }),
      ),
      withMiddleware(telemetry),
      withAiInterceptors(async (request, next) => next(request)),
    ),
  ],
};
```

`createAiTelemetryMiddleware()` emite atributos semánticos estándar (`gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens` y `gen_ai.response.finish_reasons`) listos para enviar a cualquier backend de observabilidad.

---

## 4. Google ADK exclusivo en Angular SSR (`@angular-helpers/ai/adk`)

Mantén `@google/adk` y las claves API fuera del bundle del navegador montando `createAdkExpressHandler()` o `createAdkWebHandler()` en `server.ts`, adaptando herramientas con `toAdkFunctionTool()` y conectando los componentes del cliente con `createAdkProxyProvider()`:

```typescript
// server.ts (Angular SSR)
import { InMemoryRunner, LlmAgent } from '@google/adk';
import { createAdkAnthropicModel, createAdkExpressHandler } from '@angular-helpers/ai/adk';

const runner = new InMemoryRunner({
  appName: 'mi-app-angular',
  agent: new LlmAgent({
    name: 'assistant',
    model: createAdkAnthropicModel({
      model: 'claude-sonnet-4-5',
      apiKey: process.env['ANTHROPIC_API_KEY'],
    }),
    instruction: 'Responde preguntas de Angular de forma concisa.',
  }),
});

declare function verifySessionToken(authHeader: string | null): Promise<string>;

export const adkHandler = createAdkExpressHandler({
  runner,
  // Verifica un token firmado o cookie de sesión en el servidor; nunca confíes en
  // cabeceras sin verificar ni en un ID anónimo compartido para sesiones con estado.
  resolveUserId: (req) => verifySessionToken(req.headers.get('authorization')),
});
```

También puedes conectar OpenAI / Groq / LM Studio / vLLM mediante `createAdkOpenAiModel()`, Ollama local con `createAdkOllamaModel()`, o registrar patrones globales en `LLMRegistry` con `registerAdkAnthropicModels()`, `registerAdkOpenAiModels()` y `registerAdkOllamaModels()`.

---

## Siguientes pasos

- Consulta la referencia API de [provideAi](/docs/ai/provide-ai), [injectChat](/docs/ai/inject-chat), [@angular-helpers/ai/forms](/docs/ai/ai-forms), [@angular-helpers/ai/adk](/docs/ai/adk-ssr) y [Built-In AI Providers](/docs/ai/builtin-ai-providers).
- Prueba los formularios con IA, la persistencia de chat con `editMessage()` y el inspector de telemetría en vivo en el [playground de IA](/demo/ai).
