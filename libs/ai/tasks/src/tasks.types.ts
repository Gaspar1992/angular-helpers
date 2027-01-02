import type { Signal } from '@angular/core';
import type { AiAvailability, AiProviderKind, AiRoutingPolicy } from '@angular-helpers/ai';

/** Fallback mode controlling whether a task may degrade to an `AiProvider` prompt bridge. */
export type AiTaskFallbackMode = 'none' | 'prompt';

/** Base options shared by all `@angular-helpers/ai/tasks` primitives. */
export interface AiTaskBaseOptions {
  /**
   * Controls opt-in prompt fallback when the native browser API and custom task adapter
   * are unavailable. Defaults to `'none'` unless `withTaskPromptFallback()` is provided.
   */
  readonly fallback?: AiTaskFallbackMode;
  /**
   * Shorthand boolean alias for `fallback: 'prompt'` (`true`) or `fallback: 'none'` (`false`).
   */
  readonly fallbackToPrompt?: boolean;
  /**
   * Pins a specific named provider registered via `withProvider()` for opt-in prompt fallback.
   * When set, native and custom task adapters are bypassed and failover to other providers is disabled.
   */
  readonly provider?: string;
  /**
   * Optional model hint forwarded to the underlying `AiProvider` during prompt fallback.
   */
  readonly model?: string;
  /**
   * Per-handle routing policy overriding the global `withRoutingPolicy()` during prompt fallback.
   */
  readonly routingPolicy?: AiRoutingPolicy;
  /**
   * Opts this task handle into or out of server-side (SSR) execution for custom and remote
   * prompt-fallback adapters. Defaults to the DI-configured `AI_SSR_SUPPORT` token (`false`).
   * Native browser task APIs and `'built-in'` providers always remain `'unavailable'` on SSR.
   */
  readonly ssr?: boolean;
}

/** Per-invocation options for context-aware task methods. */
export interface AiTaskCallOptions {
  readonly context?: string;
}

/** Internal call options forwarded to task sessions including an `AbortSignal`. */
export interface AiTaskSessionCallOptions extends AiTaskCallOptions {
  readonly signal?: AbortSignal;
}

/** Base session contract implemented by all task sessions. */
export interface AiTaskSession {
  destroy(): void;
}

/** Generic adapter contract for a task-specific AI implementation. */
export interface AiTaskAdapter<Options, Session extends AiTaskSession> {
  readonly kind?: Exclude<AiProviderKind, 'none'>;
  availability(options: Options, signal?: AbortSignal): Promise<AiAvailability>;
  createSession(
    options: Options,
    signal?: AbortSignal,
    onDownloadProgress?: (percent: number) => void,
  ): Promise<Session>;
}

/** Common readonly signals and lifecycle controls exposed by all task handles. */
export interface AiTaskHandleBase {
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly activeProviderId?: Signal<string | null>;
  readonly downloadProgress: Signal<number | null>;
  readonly isGenerating: Signal<boolean>;
  readonly error: Signal<unknown>;
  prepare(): Promise<void>;
  abort(): void;
  reset(): void;
  destroy(): void;
}

/** Common handle shape for text-producing tasks (`Summarizer`, `Translator`, `Writer`, `Rewriter`). */
export interface AiTextTaskHandle extends AiTaskHandleBase {
  readonly text: Signal<string>;
}

// ---------------------------------------------------------------------------
// Summarizer
// ---------------------------------------------------------------------------

/** Output style supported by the W3C Summarizer API. */
export type AiSummarizerType = 'key-points' | 'tldr' | 'teaser' | 'headline';

/** Output format supported by the W3C Summarizer API. */
export type AiSummarizerFormat = 'markdown' | 'plain-text';

/** Output length supported by the W3C Summarizer API. */
export type AiSummarizerLength = 'short' | 'medium' | 'long';

/** Options for `injectSummarizer()`. */
export interface AiSummarizerOptions extends AiTaskBaseOptions {
  readonly type?: AiSummarizerType;
  readonly format?: AiSummarizerFormat;
  readonly length?: AiSummarizerLength;
  readonly sharedContext?: string;
  readonly expectedInputLanguages?: readonly string[];
  readonly expectedContextLanguages?: readonly string[];
  readonly outputLanguage?: string;
}

/** Active summarizer session backed by `window.Summarizer`, a custom adapter, or prompt fallback. */
export interface AiSummarizerSession extends AiTaskSession {
  summarize(input: string, options?: AiTaskSessionCallOptions): Promise<string>;
  summarizeStreaming?(input: string, options?: AiTaskSessionCallOptions): AsyncIterable<string>;
}

/** Custom DI adapter contract for `AI_SUMMARIZER_ADAPTER`. */
export type AiSummarizerAdapter = AiTaskAdapter<AiSummarizerOptions, AiSummarizerSession>;

/** Signal-first handle returned by `injectSummarizer()`. */
export interface AiSummarizerHandle extends AiTextTaskHandle {
  summarize(input: string, options?: AiTaskCallOptions): Promise<string>;
  summarizeStreaming(input: string, options?: AiTaskCallOptions): Promise<string>;
}

// ---------------------------------------------------------------------------
// Translator
// ---------------------------------------------------------------------------

/** Options for `injectTranslator()`. */
export interface AiTranslatorOptions extends AiTaskBaseOptions {
  readonly sourceLanguage: string;
  readonly targetLanguage: string;
}

/** Active translator session backed by `window.Translator`, a custom adapter, or prompt fallback. */
export interface AiTranslatorSession extends AiTaskSession {
  translate(input: string, options?: { readonly signal?: AbortSignal }): Promise<string>;
  translateStreaming?(
    input: string,
    options?: { readonly signal?: AbortSignal },
  ): AsyncIterable<string>;
}

/** Custom DI adapter contract for `AI_TRANSLATOR_ADAPTER`. */
export type AiTranslatorAdapter = AiTaskAdapter<AiTranslatorOptions, AiTranslatorSession>;

/** Signal-first handle returned by `injectTranslator()`. */
export interface AiTranslatorHandle extends AiTextTaskHandle {
  translate(input: string): Promise<string>;
  translateStreaming(input: string): Promise<string>;
}

// ---------------------------------------------------------------------------
// Language Detector
// ---------------------------------------------------------------------------

/** Single detected language candidate returned by the W3C LanguageDetector API. */
export interface AiLanguageDetectionResult {
  readonly detectedLanguage: string;
  readonly confidence: number;
}

/** Options for `injectLanguageDetector()`. */
export interface AiLanguageDetectorOptions extends AiTaskBaseOptions {
  readonly expectedInputLanguages?: readonly string[];
}

/** Active language detector session backed by `window.LanguageDetector`, a custom adapter, or prompt fallback. */
export interface AiLanguageDetectorSession extends AiTaskSession {
  detect(
    input: string,
    options?: { readonly signal?: AbortSignal },
  ): Promise<readonly AiLanguageDetectionResult[]>;
}

/** Custom DI adapter contract for `AI_LANGUAGE_DETECTOR_ADAPTER`. */
export type AiLanguageDetectorAdapter = AiTaskAdapter<
  AiLanguageDetectorOptions,
  AiLanguageDetectorSession
>;

/** Signal-first handle returned by `injectLanguageDetector()`. */
export interface AiLanguageDetectorHandle extends AiTaskHandleBase {
  readonly results: Signal<readonly AiLanguageDetectionResult[]>;
  readonly topLanguage: Signal<AiLanguageDetectionResult | null>;
  detect(input: string): Promise<readonly AiLanguageDetectionResult[]>;
}

// ---------------------------------------------------------------------------
// Writer
// ---------------------------------------------------------------------------

/** Tone supported by the W3C Writer API. */
export type AiWriterTone = 'formal' | 'neutral' | 'casual';

/** Output format supported by the W3C Writer API. */
export type AiWriterFormat = 'markdown' | 'plain-text';

/** Output length supported by the W3C Writer API. */
export type AiWriterLength = 'short' | 'medium' | 'long';

/** Options for `injectWriter()`. */
export interface AiWriterOptions extends AiTaskBaseOptions {
  readonly tone?: AiWriterTone;
  readonly format?: AiWriterFormat;
  readonly length?: AiWriterLength;
  readonly sharedContext?: string;
  readonly expectedInputLanguages?: readonly string[];
  readonly expectedContextLanguages?: readonly string[];
  readonly outputLanguage?: string;
}

/** Active writer session backed by `window.Writer`, a custom adapter, or prompt fallback. */
export interface AiWriterSession extends AiTaskSession {
  write(input: string, options?: AiTaskSessionCallOptions): Promise<string>;
  writeStreaming?(input: string, options?: AiTaskSessionCallOptions): AsyncIterable<string>;
}

/** Custom DI adapter contract for `AI_WRITER_ADAPTER`. */
export type AiWriterAdapter = AiTaskAdapter<AiWriterOptions, AiWriterSession>;

/** Signal-first handle returned by `injectWriter()`. */
export interface AiWriterHandle extends AiTextTaskHandle {
  write(input: string, options?: AiTaskCallOptions): Promise<string>;
  writeStreaming(input: string, options?: AiTaskCallOptions): Promise<string>;
}

// ---------------------------------------------------------------------------
// Rewriter
// ---------------------------------------------------------------------------

/** Tone adjustment supported by the W3C Rewriter API. */
export type AiRewriterTone = 'more-formal' | 'as-is' | 'more-casual';

/** Output format supported by the W3C Rewriter API. */
export type AiRewriterFormat = 'as-is' | 'markdown' | 'plain-text';

/** Length adjustment supported by the W3C Rewriter API. */
export type AiRewriterLength = 'shorter' | 'as-is' | 'longer';

/** Options for `injectRewriter()`. */
export interface AiRewriterOptions extends AiTaskBaseOptions {
  readonly tone?: AiRewriterTone;
  readonly format?: AiRewriterFormat;
  readonly length?: AiRewriterLength;
  readonly sharedContext?: string;
  readonly expectedInputLanguages?: readonly string[];
  readonly expectedContextLanguages?: readonly string[];
  readonly outputLanguage?: string;
}

/** Active rewriter session backed by `window.Rewriter`, a custom adapter, or prompt fallback. */
export interface AiRewriterSession extends AiTaskSession {
  rewrite(input: string, options?: AiTaskSessionCallOptions): Promise<string>;
  rewriteStreaming?(input: string, options?: AiTaskSessionCallOptions): AsyncIterable<string>;
}

/** Custom DI adapter contract for `AI_REWRITER_ADAPTER`. */
export type AiRewriterAdapter = AiTaskAdapter<AiRewriterOptions, AiRewriterSession>;

/** Signal-first handle returned by `injectRewriter()`. */
export interface AiRewriterHandle extends AiTextTaskHandle {
  rewrite(input: string, options?: AiTaskCallOptions): Promise<string>;
  rewriteStreaming(input: string, options?: AiTaskCallOptions): Promise<string>;
}

// ---------------------------------------------------------------------------
// Proofreader
// ---------------------------------------------------------------------------

/** Correction category reported by the W3C Proofreader API. */
export type AiProofreadCorrectionType =
  | 'spelling'
  | 'punctuation'
  | 'capitalization'
  | 'preposition'
  | 'missing-words'
  | 'grammar';

/** Single correction span returned by the W3C Proofreader API. */
export interface AiProofreadCorrection {
  readonly startIndex: number;
  readonly endIndex: number;
  readonly correction: string;
  readonly type?: AiProofreadCorrectionType | (string & {});
  readonly explanation?: string;
}

/** Structured proofreading result returned by the W3C Proofreader API. */
export interface AiProofreadResult {
  readonly correctedInput: string;
  readonly corrections: readonly AiProofreadCorrection[];
}

/** Options for `injectProofreader()`. */
export interface AiProofreaderOptions extends AiTaskBaseOptions {
  readonly expectedInputLanguages?: readonly string[];
  readonly includeCorrectionTypes?: boolean;
  readonly includeCorrectionExplanations?: boolean;
  readonly correctionExplanationLanguage?: string;
}

/** Active proofreader session backed by `window.Proofreader`, a custom adapter, or prompt fallback. */
export interface AiProofreaderSession extends AiTaskSession {
  proofread(input: string, options?: { readonly signal?: AbortSignal }): Promise<AiProofreadResult>;
}

/** Custom DI adapter contract for `AI_PROOFREADER_ADAPTER`. */
export type AiProofreaderAdapter = AiTaskAdapter<AiProofreaderOptions, AiProofreaderSession>;

/** Signal-first handle returned by `injectProofreader()`. */
export interface AiProofreaderHandle extends AiTaskHandleBase {
  readonly result: Signal<AiProofreadResult | null>;
  readonly correctedInput: Signal<string>;
  readonly corrections: Signal<readonly AiProofreadCorrection[]>;
  proofread(input: string): Promise<AiProofreadResult>;
}
