---
package: ai
release: 0.1.0
lang: es
title: 'Prompts de IA nativos del navegador y registro de herramientas en Angular 20–22 con @angular-helpers/ai'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/ai?utm_source=linkedin&utm_medium=social&utm_campaign=ai-v0.1.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/ai.png'
tags: ['Angular', 'AI', 'PromptAPI', 'Signals', 'TypeScript']
---

Integrar modelos de lenguaje nativos del navegador (`window.LanguageModel`) en aplicaciones Angular suele implicar repetir validaciones de SSR, comprobaciones de disponibilidad y limpieza manual de sesiones en cada componente.

`@angular-helpers/ai@0.1.0` ofrece una configuración DI componible y basada en Signals para Angular 20–22 con `provideAi()`, funciones tree-shakable `with*()` e `injectLanguageModel()`:

```typescript
import { Component } from '@angular/core';
import type { ApplicationConfig } from '@angular/core';
import {
  injectLanguageModel,
  provideAi,
  withBuiltInPrompt,
  withToolRegistry,
} from '@angular-helpers/ai';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withBuiltInPrompt(), withToolRegistry())],
};

@Component({
  selector: 'app-ai-assistant',
  template: `
    <p>Estado: {{ llm.availability() }}</p>
    <button (click)="ask()">Resumir</button>
    <p>{{ llm.text() }}</p>
  `,
})
export class AiAssistantComponent {
  readonly llm = injectLanguageModel({
    systemPrompt: 'Resume notas técnicas en dos puntos concisos.',
  });

  async ask(): Promise<void> {
    await this.llm.prompt('Explica Angular signals y la detección de cambios zoneless.');
  }
}
```

Claves de arquitectura:

- Instalación en un solo comando con `ng add @angular-helpers/ai`, registrando `provideAi(withBuiltInPrompt(), withToolRegistry())` automáticamente en `app.config.ts`.
- Seguro en SSR por defecto: devuelve `'unavailable'` en servidor y permite proveedores alternativos mediante `withFallbackProvider()`.
- `defineAiTool()` y `AiToolRegistry` comparten definiciones tipadas de herramientas con JSON Schema para prompting en página.

Explora la documentación y guía de inicio:
https://gaspar1992.github.io/angular-helpers/docs/ai?utm_source=linkedin&utm_medium=social&utm_campaign=ai-v0.1.0&utm_content=es

#Angular #AI #PromptAPI #Signals #TypeScript
