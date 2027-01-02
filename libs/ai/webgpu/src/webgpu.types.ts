import type { AiProviderKind } from '@angular-helpers/ai';

/** Supported local WebGPU inference runtimes for `@angular-helpers/ai/webgpu`. */
export type WebGpuRuntime = 'webllm' | 'transformers';

/** Minimal structural representation of `navigator.gpu` for SSR-safe detection and testing. */
export interface WebGpuNavigatorGpuLike {
  requestAdapter(options?: Record<string, unknown>): Promise<unknown | null>;
}

/** Minimal structural representation of `navigator` with optional WebGPU support. */
export interface WebGpuNavigatorLike {
  readonly gpu?: WebGpuNavigatorGpuLike;
}

/** Progress report emitted by `@mlc-ai/web-llm` during model initialization. */
export interface WebLlmInitProgressReport {
  readonly progress?: number;
  readonly text?: string;
  readonly timeElapsed?: number;
}

/** Chat message shape accepted by `@mlc-ai/web-llm` OpenAI-compatible completions API. */
export interface WebLlmChatMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

/** Minimal completion chunk shape emitted by `@mlc-ai/web-llm` streaming completions. */
export interface WebLlmCompletionChunk {
  readonly choices?: ReadonlyArray<{
    readonly delta?: { readonly content?: string | null };
    readonly message?: { readonly content?: string | null };
    readonly finish_reason?: string | null;
  }>;
  readonly usage?: {
    readonly prompt_tokens?: number;
    readonly completion_tokens?: number;
    readonly total_tokens?: number;
  };
}

/** Structural contract for an initialized `@mlc-ai/web-llm` `MLCEngine` instance. */
export interface WebLlmEngineLike {
  readonly chat: {
    readonly completions: {
      create(
        request: Record<string, unknown>,
      ): Promise<WebLlmCompletionChunk | AsyncIterable<WebLlmCompletionChunk>>;
    };
  };
  interruptGenerate?(): void;
  unload?(): Promise<void> | void;
}

/** Structural contract for the dynamically imported `@mlc-ai/web-llm` module. */
export interface WebLlmModuleLike {
  CreateMLCEngine(
    model: string,
    engineConfig?: {
      readonly initProgressCallback?: (report: WebLlmInitProgressReport) => void;
      readonly [key: string]: unknown;
    },
  ): Promise<WebLlmEngineLike>;
}

/** Progress event emitted by `@huggingface/transformers` during model download/initialization. */
export interface TransformersProgressInfo {
  readonly status?: string;
  readonly progress?: number;
  readonly loaded?: number;
  readonly total?: number;
}

/** Structural contract for a `@huggingface/transformers` text-generation pipeline function. */
export interface TransformersTextGenerationPipelineLike {
  (
    input: string | readonly WebLlmChatMessage[],
    options?: Record<string, unknown>,
  ): Promise<unknown> | AsyncIterable<string>;
  dispose?(): Promise<void> | void;
}

/** Structural contract for the dynamically imported `@huggingface/transformers` module. */
export interface TransformersModuleLike {
  pipeline(
    task: 'text-generation',
    model: string,
    options?: {
      readonly device?: string;
      readonly dtype?: string;
      readonly progress_callback?: (info: TransformersProgressInfo) => void;
      readonly [key: string]: unknown;
    },
  ): Promise<TransformersTextGenerationPipelineLike>;
}

/** Configuration for `createWebGpuProvider()`. */
export interface WebGpuProviderConfig {
  /** Model identifier for the chosen WebGPU runtime (e.g. `'Llama-3.2-1B-Instruct-q4f16_1-MLC'`). */
  readonly model: string;
  /**
   * Local WebGPU inference runtime to load dynamically.
   * - `'webllm'` (default): dynamically imports `@mlc-ai/web-llm`
   * - `'transformers'`: dynamically imports `@huggingface/transformers`
   */
  readonly runtime?: WebGpuRuntime;
  /** Provider identifier exposed on `AiProvider.id`. Default: `'webgpu'`. */
  readonly id?: string;
  /** Provider kind exposed on `AiProvider.kind`. Default: `'fallback'`. */
  readonly kind?: Exclude<AiProviderKind, 'none'>;
  /** Optional known context window size (in tokens) reported on `session.contextWindow`. */
  readonly contextWindow?: number;
  /** Transformers.js execution device (`'webgpu'`, `'wasm'`, or `'auto'`). Default: `'webgpu'`. */
  readonly device?: 'webgpu' | 'wasm' | 'auto';
  /** Optional Transformers.js quantization dtype (e.g. `'q4f16'`, `'q4'`). */
  readonly dtype?: string;
  /** Optional maximum generated tokens for Transformers.js pipelines. Default: `512`. */
  readonly maxNewTokens?: number;
  /**
   * When `true` (default), `availability()` calls `navigator.gpu.requestAdapter()` to verify
   * a usable WebGPU adapter exists on the host browser.
   */
  readonly checkAdapter?: boolean;
  /**
   * Optional custom dynamic runtime loader overriding default `import('@mlc-ai/web-llm')`
   * or `import('@huggingface/transformers')` calls (useful for tests or custom bundlers).
   */
  readonly loadRuntime?: () => Promise<WebLlmModuleLike | TransformersModuleLike>;
  /** Optional pre-initialized WebLLM engine instance (skips dynamic module loading). */
  readonly engine?: WebLlmEngineLike;
  /** Optional pre-initialized Transformers.js pipeline instance (skips dynamic module loading). */
  readonly pipeline?: TransformersTextGenerationPipelineLike;
  /** Optional `navigator` override (useful for unit tests and SSR verification). */
  readonly navigator?: WebGpuNavigatorLike | null;
}
