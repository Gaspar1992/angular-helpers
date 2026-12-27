# `@angular-helpers/ai`

Unified browser-native AI utilities for Angular 20–22: inbound LLM prompting (`window.LanguageModel` or a pluggable fallback provider) and outbound tool exposure via Angular 22 WebMCP.

## Compatibility

- `@angular-helpers/ai`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0`
- `@angular-helpers/ai/webmcp`: Angular `>=22.0.0` (uses Angular 22's experimental WebMCP APIs)

## Installation

```bash
ng add @angular-helpers/ai
```

## Quick Start

```typescript
import { ApplicationConfig, inject } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '@angular-helpers/ai';
import { provideAiTools, withWebMcpBridge } from '@angular-helpers/ai/webmcp';
```

See the [design proposal](../../docs/design-proposals/ai-package-prompt-api-webmcp.md) for architecture details and roadmap.
