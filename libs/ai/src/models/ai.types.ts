import type { EnvironmentProviders, Provider, Signal } from '@angular/core';

/**
 * Normalized availability state across Chrome Prompt API generations
 * and custom fallback providers.
 */
export type AiAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

/** Active provider backing an AI handle. */
export type AiProviderKind = 'built-in' | 'fallback' | 'none';

/** Discriminator for `provideAi()` feature providers. */
export type AiFeatureKind = 'built-in-prompt' | 'fallback-provider' | 'tool-registry' | 'webmcp';

/** Feature configuration returned by `with*()` helpers passed to `provideAi()`. */
export interface AiFeature {
  readonly kind: AiFeatureKind;
  readonly providers: (Provider | EnvironmentProviders)[];
}

/**
 * Recursively infers a TypeScript type from a `const` JSON Schema object.
 * Matches the ergonomics of Angular 22's `ModelContextToolFromSchema`.
 */
export type InferJsonSchema<Schema> = Schema extends { readonly enum: readonly (infer E)[] }
  ? E
  : Schema extends { readonly type: 'string' }
    ? string
    : Schema extends { readonly type: 'number' | 'integer' }
      ? number
      : Schema extends { readonly type: 'boolean' }
        ? boolean
        : Schema extends { readonly type: 'null' }
          ? null
          : Schema extends { readonly type: 'array'; readonly items: infer Items }
            ? InferJsonSchema<Items>[]
            : Schema extends { readonly type: 'array' }
              ? unknown[]
              : Schema extends {
                    readonly type: 'object';
                    readonly properties: infer Props extends Record<string, object>;
                  }
                ? Schema extends { readonly required: readonly (infer Req extends keyof Props)[] }
                  ? {
                      -readonly [K in Req]: InferJsonSchema<Props[K]>;
                    } & {
                      -readonly [K in Exclude<keyof Props, Req>]?: InferJsonSchema<Props[K]>;
                    }
                  : {
                      -readonly [K in keyof Props]?: InferJsonSchema<Props[K]>;
                    }
                : Record<string, unknown>;

/**
 * Unified tool descriptor shared between in-page prompting (`AiToolRegistry`)
 * and outbound Angular 22 WebMCP exposure (`@angular-helpers/ai/webmcp`).
 */
export interface AiToolDescriptor<
  InputSchema extends object = object,
  OutputSchema extends object = object,
> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema?: InputSchema;
  readonly outputSchema?: OutputSchema;
  readonly execute: (args: InferJsonSchema<InputSchema>, client?: unknown) => unknown;
}

/** Type-erased tool descriptor stored inside `AiToolRegistry`. */
export interface AnyAiToolDescriptor {
  readonly name: string;
  readonly description: string;
  readonly inputSchema?: object;
  readonly outputSchema?: object;
  readonly execute: (args: never, client?: unknown) => unknown;
}

/** Options for creating an `AiSession`. */
export interface AiSessionOptions {
  readonly systemPrompt?: string;
  readonly tools?: 'registered' | readonly AnyAiToolDescriptor[];
  readonly signal?: AbortSignal;
}

/** Options for an individual prompt call. */
export interface AiPromptOptions {
  readonly signal?: AbortSignal;
}

/** Active inference session backed by a built-in or fallback provider. */
export interface AiSession {
  prompt(input: string, options?: AiPromptOptions): Promise<string>;
  promptStreaming(input: string, options?: AiPromptOptions): AsyncIterable<string>;
  promptStructured<T>(
    input: string,
    responseConstraint: object,
    options?: AiPromptOptions,
  ): Promise<T>;
  destroy(): void;
}

/** Provider contract implemented by the built-in Prompt API adapter and custom fallbacks. */
export interface AiProvider {
  readonly kind: Exclude<AiProviderKind, 'none'>;
  availability(): Promise<AiAvailability>;
  createSession(
    options: AiSessionOptions,
    onDownloadProgress?: (percent: number) => void,
  ): Promise<AiSession>;
}

/** Options for `injectLanguageModel()`. */
export interface LanguageModelOptions {
  readonly systemPrompt?: string;
  readonly tools?: 'registered' | readonly AnyAiToolDescriptor[];
}

/** Signal-first handle returned by `injectLanguageModel()`. */
export interface LanguageModelHandle {
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly downloadProgress: Signal<number | null>;
  readonly isGenerating: Signal<boolean>;
  readonly text: Signal<string>;
  readonly error: Signal<unknown>;
  prepare(): Promise<void>;
  prompt(input: string): Promise<string>;
  promptStreaming(input: string): Promise<string>;
  promptStructured<T>(input: string, responseConstraint: object): Promise<T>;
  abort(): void;
  destroy(): void;
}
