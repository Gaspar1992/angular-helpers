import type { ServiceDoc } from '../../models/doc-meta.model';

export const AI_ADK_SERVICES: ServiceDoc[] = [
  {
    id: 'adk-ssr',
    name: 'Google ADK SSR Integration',
    symbolKind: 'utility',
    apiName: '@angular-helpers/ai/adk',
    description:
      'Server-only secondary entry point (`@angular-helpers/ai/adk`) that bridges Google ADK (`@google/adk`) `Runner` instances to Angular SSR via Web Fetch (`createAdkWebHandler`) and Express (`createAdkExpressHandler`) SSE handlers, adapts `AiToolDescriptor` tools (`toAdkFunctionTool`), and adds multi-model `BaseLlm` support for Anthropic, OpenAI / OpenAI-compatible endpoints (LM Studio, vLLM, Groq, Together), and local Ollama via `AdkWireDriverLlm` and `LLMRegistry` helpers.',
    scope: 'helper',
    importPath: '@angular-helpers/ai/adk',
    releaseChannel: 'next',
    category: 'ai-providers',
    ssrSupport: 'ssr-safe',
    related: ['builtin-ai-providers', 'create-ai-provider', 'inject-chat', 'define-ai-tool'],
    methods: [
      {
        name: 'createAdkWebHandler',
        signature: 'createAdkWebHandler(config: AdkHandlerConfig): AdkWebHandler',
        description:
          'Creates a Web Fetch `(req: Request) => Promise<Response>` handler backed by `runner.runAsync` (stateful) or `runner.runEphemeral` (stateless) with SSE streaming and `AbortSignal` cancellation.',
        returns: 'AdkWebHandler',
      },
      {
        name: 'createAdkExpressHandler',
        signature: 'createAdkExpressHandler(config: AdkHandlerConfig): RequestHandler',
        description:
          'Thin Express `RequestHandler` adapter over `createAdkWebHandler()` that flushes SSE headers immediately and aborts the ADK runner on client disconnect.',
        returns: 'RequestHandler',
      },
      {
        name: 'toAdkFunctionTool',
        signature:
          'toAdkFunctionTool<TInput, TOutput>(descriptor: AiToolDescriptor<TInput, TOutput>): FunctionTool<AdkToolParametersSchema>',
        description:
          'Adapts an `@angular-helpers/ai` `AiToolDescriptor` (JSON Schema or Standard Schema v1) into a Google ADK `FunctionTool` with runtime argument validation.',
        returns: 'FunctionTool<AdkToolParametersSchema>',
      },
      {
        name: 'AdkWireDriverLlm',
        signature:
          'new AdkWireDriverLlm<TConfig>(params: AdkWireDriverLlmParams<TConfig>): BaseLlm',
        description:
          'Google ADK `BaseLlm` subclass adapting any `@angular-helpers/ai/providers` `AiWireDriver` to `generateContentAsync(llmRequest, stream, abortSignal)` with tool calling, streaming/non-streaming translation, usage metadata, and `AbortSignal` cancellation.',
        returns: 'AdkWireDriverLlm<TConfig>',
      },
      {
        name: 'createAdkAnthropicModel',
        signature:
          'createAdkAnthropicModel(config: AdkAnthropicModelConfig): AdkWireDriverLlm<AnthropicProviderConfig>',
        description:
          'Creates a Google ADK `BaseLlm` backed by Anthropic Messages API (`/v1/messages`) via `anthropicWireDriver`.',
        returns: 'AdkWireDriverLlm<AnthropicProviderConfig>',
      },
      {
        name: 'createAdkOpenAiModel',
        signature:
          'createAdkOpenAiModel(config: AdkOpenAiModelConfig): AdkWireDriverLlm<OpenAiCompatibleProviderConfig>',
        description:
          'Creates a Google ADK `BaseLlm` backed by OpenAI or any OpenAI-compatible endpoint (LM Studio, vLLM, Groq, Together, OpenRouter) via `openAiWireDriver`.',
        returns: 'AdkWireDriverLlm<OpenAiCompatibleProviderConfig>',
      },
      {
        name: 'createAdkOpenAiResponsesModel',
        signature:
          'createAdkOpenAiResponsesModel(config: AdkOpenAiResponsesModelConfig): AdkWireDriverLlm<OpenAiResponsesProviderConfig>',
        description:
          'Creates a Google ADK `BaseLlm` backed by the OpenAI Responses API (`/v1/responses`) via `openAiResponsesWireDriver`.',
        returns: 'AdkWireDriverLlm<OpenAiResponsesProviderConfig>',
      },
      {
        name: 'createAdkOllamaModel',
        signature:
          'createAdkOllamaModel(config: AdkOllamaModelConfig): AdkWireDriverLlm<OllamaProviderConfig>',
        description:
          'Creates a Google ADK `BaseLlm` backed by a local Ollama instance (`http://localhost:11434/api/chat` NDJSON, no API key required) via `ollamaWireDriver`.',
        returns: 'AdkWireDriverLlm<OllamaProviderConfig>',
      },
      {
        name: 'createAdkWireModel',
        signature:
          'createAdkWireModel<TConfig>(driver: AiWireDriver<TConfig>, config: TConfig & { model: string }): AdkWireDriverLlm<TConfig>',
        description: 'Creates a Google ADK `BaseLlm` backed by any custom `AiWireDriver`.',
        returns: 'AdkWireDriverLlm<TConfig>',
      },
      {
        name: 'registerAdkAnthropicModels',
        signature:
          'registerAdkAnthropicModels(options?: RegisterAdkAnthropicModelsOptions): BaseLlmType',
        description:
          'Registers Anthropic Claude model patterns (`claude-*`, `anthropic/*`) with `@google/adk` `LLMRegistry`.',
        returns: 'BaseLlmType',
      },
      {
        name: 'registerAdkOpenAiModels',
        signature: 'registerAdkOpenAiModels(options?: RegisterAdkOpenAiModelsOptions): BaseLlmType',
        description:
          'Registers OpenAI / OpenAI-compatible model patterns (`openai/*`, `gpt-*`, `o1*`, `o3*`, `o4*`, `chatgpt-*`) with `@google/adk` `LLMRegistry`.',
        returns: 'BaseLlmType',
      },
      {
        name: 'registerAdkOpenAiResponsesModels',
        signature:
          'registerAdkOpenAiResponsesModels(options?: RegisterAdkOpenAiResponsesModelsOptions): BaseLlmType',
        description:
          'Registers OpenAI Responses API model patterns (`openai-responses/*`) with `@google/adk` `LLMRegistry`.',
        returns: 'BaseLlmType',
      },
      {
        name: 'registerAdkOllamaModels',
        signature: 'registerAdkOllamaModels(options?: RegisterAdkOllamaModelsOptions): BaseLlmType',
        description:
          'Registers local Ollama model patterns (`ollama/*`) with `@google/adk` `LLMRegistry`.',
        returns: 'BaseLlmType',
      },
      {
        name: 'registerAdkWireModel',
        signature:
          'registerAdkWireModel<TConfig>(options: RegisterAdkWireModelOptions<TConfig>): BaseLlmType',
        description:
          'Registers any `AiWireDriver` with custom regex patterns and optional prefix stripping in `@google/adk` `LLMRegistry`.',
        returns: 'BaseLlmType',
      },
    ],
    example: `import type { ApplicationConfig } from '@angular/core';
import { InMemoryRunner, LlmAgent } from '@google/adk';
import { defineAiTool, provideAi, withBuiltInPrompt, withProvider } from '@angular-helpers/ai';
import {
  createAdkAnthropicModel,
  createAdkExpressHandler,
  createAdkOllamaModel,
  createAdkOpenAiModel,
  createAdkWebHandler,
  registerAdkAnthropicModels,
  registerAdkOllamaModels,
  registerAdkOpenAiModels,
  toAdkFunctionTool,
} from '@angular-helpers/ai/adk';
import { createAdkProxyProvider } from '@angular-helpers/ai/providers';

declare const ANTHROPIC_API_KEY: string;
declare const OPENAI_API_KEY: string;
declare const GROQ_API_KEY: string;

// 1. Server (server.ts): mount ADK agent with Anthropic, OpenAI/compatible, or local Ollama
const weatherTool = toAdkFunctionTool(
  defineAiTool({
    name: 'get_weather',
    description: 'Returns the current weather for a city',
    inputSchema: {
      type: 'object',
      properties: { city: { type: 'string' } },
      required: ['city'],
    } as const,
    execute: ({ city }) => ({ city, tempC: 22 }),
  }),
);

// Option A: Pass a BaseLlm instance directly (Anthropic, OpenAI/Groq/LM Studio/vLLM/Together, or Ollama)
export const anthropicModel = createAdkAnthropicModel({
  model: 'claude-sonnet-4-5',
  apiKey: ANTHROPIC_API_KEY,
});

export const groqOrLocalOpenAiModel = createAdkOpenAiModel({
  model: 'llama-3.3-70b-versatile',
  baseUrl: 'https://api.groq.com/openai/v1', // or http://localhost:1234/v1 (LM Studio), vLLM, Together
  apiKey: GROQ_API_KEY,
});

export const ollamaModel = createAdkOllamaModel({
  model: 'llama3.2', // defaults to http://localhost:11434 (no API key required)
});

const runner = new InMemoryRunner({
  appName: 'my-angular-app',
  agent: new LlmAgent({
    name: 'assistant',
    model: anthropicModel,
    instruction: 'You are a concise Angular assistant.',
    tools: [weatherTool],
  }),
});

declare function verifySessionToken(authHeader: string | null): Promise<string>;

export const adkRouteHandler = createAdkExpressHandler({
  runner,
  // Resolve from a verified server-side session cookie or signed token;
  // never trust raw headers like x-user-id or 'anonymous' fallbacks for stateful sessions.
  resolveUserId: (req) => verifySessionToken(req.headers.get('authorization')),
  maxLlmCalls: 8,
});

// Option B: Register patterns with LLMRegistry so LlmAgent resolves models by string
registerAdkAnthropicModels({ apiKey: ANTHROPIC_API_KEY });
registerAdkOpenAiModels({ apiKey: OPENAI_API_KEY });
registerAdkOllamaModels({ baseUrl: 'http://localhost:11434' });

export const adkWebHandler = createAdkWebHandler({
  runner: new InMemoryRunner({
    appName: 'my-angular-app',
    agent: new LlmAgent({
      name: 'local_assistant',
      model: 'ollama/llama3.2', // or 'claude-sonnet-4-5' or 'openai/gpt-4o-mini'
      instruction: 'You are a helpful local assistant.',
    }),
  }),
});

// 2. Client (app.config.ts): zero @google/adk imports in browser bundle
export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('adk', () => createAdkProxyProvider({ url: '/api/ai/adk' })),
    ),
  ],
};`,
    browserSupport:
      'Server: Node.js 20+ / Angular SSR; Client: all modern browsers via createAdkProxyProvider()',
    requiresSecureContext: false,
    notes: [
      'Keep `@angular-helpers/ai/adk` imports strictly in server files (`server.ts`, route handlers) so `@google/adk` never enters browser bundles.',
      'Resolve `userId` and provider credentials (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) strictly on the server; client-supplied `userId` or `apiKey` fields are ignored.',
      'Use `createAdkOpenAiModel({ model, baseUrl })` to target LM Studio, vLLM, Groq, Together, OpenRouter, or any OpenAI-compatible `/v1/chat/completions` server.',
      'Omit `sessionId` (or set `stateless: true` on `createAdkProxyProvider`) to run single-turn requests via `runner.runEphemeral()`.',
    ],
    guides: [
      {
        title: 'Angular SSR BFF Endpoint with Multi-Model ADK Agent & Browser Proxy',
        description:
          'Keep `@google/adk` and model API keys strictly on the Angular SSR server while streaming multi-turn agent responses to `injectChat()` in the browser via `createAdkProxyProvider()`.',
        files: [
          {
            name: 'server.ts',
            language: 'ts',
            content: `import express from 'express';
import { InMemoryRunner, LlmAgent } from '@google/adk';
import { defineAiTool } from '@angular-helpers/ai';
import {
  createAdkAnthropicModel,
  createAdkExpressHandler,
  toAdkFunctionTool,
} from '@angular-helpers/ai/adk';

const releaseStatusTool = toAdkFunctionTool(
  defineAiTool({
    name: 'get_release_status',
    description: 'Returns release health and open blockers for a package.',
    inputSchema: {
      type: 'object',
      properties: { pkg: { type: 'string' } },
      required: ['pkg'],
    } as const,
    execute: ({ pkg }) => ({ pkg, version: '22.0.0-next.2', status: 'green', blockers: [] }),
  }),
);

const runner = new InMemoryRunner({
  appName: 'angular-helpers-ssr',
  agent: new LlmAgent({
    name: 'release_assistant',
    model: createAdkAnthropicModel({
      model: 'claude-sonnet-4-5',
      apiKey: process.env['ANTHROPIC_API_KEY'],
    }),
    instruction: 'Answer Angular release questions concisely using available tools.',
    tools: [releaseStatusTool],
  }),
});

declare function verifySessionToken(authHeader: string | null): Promise<string>;

export function mountAdkRoutes(app: express.Express): void {
  app.post(
    '/api/ai/adk',
    express.json(),
    createAdkExpressHandler({
      runner,
      // Verify a signed session cookie or auth token server-side; never trust raw
      // client headers or fall back to an anonymous user ID for stateful sessions.
      resolveUserId: (req) => verifySessionToken(req.headers.get('authorization')),
      maxLlmCalls: 6,
    }),
  );
}`,
          },
          {
            name: 'app.config.ts',
            language: 'ts',
            content: `import type { ApplicationConfig } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withProvider,
  withRoutingPolicy,
} from '@angular-helpers/ai';
import { createAdkProxyProvider } from '@angular-helpers/ai/providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('adk', () => createAdkProxyProvider({ url: '/api/ai/adk' })),
      withRoutingPolicy(['adk', 'built-in']),
    ),
  ],
};`,
          },
        ],
      },
    ],
  },
];
