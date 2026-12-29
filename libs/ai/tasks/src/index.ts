export type {
  AiLanguageDetectionResult,
  AiLanguageDetectorAdapter,
  AiLanguageDetectorHandle,
  AiLanguageDetectorOptions,
  AiLanguageDetectorSession,
  AiRewriterAdapter,
  AiRewriterFormat,
  AiRewriterHandle,
  AiRewriterLength,
  AiRewriterOptions,
  AiRewriterSession,
  AiRewriterTone,
  AiSummarizerAdapter,
  AiSummarizerFormat,
  AiSummarizerHandle,
  AiSummarizerLength,
  AiSummarizerOptions,
  AiSummarizerSession,
  AiSummarizerType,
  AiTaskAdapter,
  AiTaskBaseOptions,
  AiTaskCallOptions,
  AiTaskFallbackMode,
  AiTaskHandleBase,
  AiTaskSession,
  AiTaskSessionCallOptions,
  AiTextTaskHandle,
  AiTranslatorAdapter,
  AiTranslatorHandle,
  AiTranslatorOptions,
  AiTranslatorSession,
  AiWriterAdapter,
  AiWriterFormat,
  AiWriterHandle,
  AiWriterLength,
  AiWriterOptions,
  AiWriterSession,
  AiWriterTone,
} from './tasks.types';

export {
  AI_LANGUAGE_DETECTOR_ADAPTER,
  AI_REWRITER_ADAPTER,
  AI_SUMMARIZER_ADAPTER,
  AI_TASK_PROMPT_FALLBACK,
  AI_TRANSLATOR_ADAPTER,
  AI_WRITER_ADAPTER,
  withTaskPromptFallback,
} from './tasks.providers';

export { injectSummarizer } from './fns/inject-summarizer';
export { injectTranslator } from './fns/inject-translator';
export { injectLanguageDetector } from './fns/inject-language-detector';
export { injectWriter } from './fns/inject-writer';
export { injectRewriter } from './fns/inject-rewriter';
