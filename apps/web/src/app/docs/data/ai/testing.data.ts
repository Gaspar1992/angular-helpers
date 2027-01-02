import type { ServiceDoc } from '../../models/doc-meta.model';

export const AI_TESTING_SERVICES: ServiceDoc[] = [
  {
    id: 'provide-ai-testing',
    name: 'provideAiTesting',
    symbolKind: 'function',
    apiName: 'AI Testing Harness',
    description: `Configures Angular \`TestBed\` with a deterministic testing \`AiProvider\` and an injectable \`AiTestingController\` — modeled on \`provideHttpClientTesting()\` — with zero reliance on \`window.LanguageModel\` or live network calls.`,
    scope: 'provided',
    importPath: '@angular-helpers/ai/testing',
    releaseChannel: 'next',
    category: 'ai-testing',
    ssrSupport: 'ssr-safe',
    related: [
      'ai-testing-controller',
      'ai-test-request',
      'mock-ai-helpers',
      'inject-language-model',
      'inject-chat',
    ],
    methods: [
      {
        name: 'provideAiTesting',
        signature: 'provideAiTesting(config?: AiTestingConfig): EnvironmentProviders',
        description: `Registers \`AiTestingController\` and wires either a single provider (\`AI_FALLBACK_PROVIDER\` or \`AI_BUILT_IN_PROVIDER\`) or multiple named \`AI_PROVIDERS\` with optional \`routingPolicy\` (\`AI_ROUTING_POLICY\`). Supports \`availability\`, \`model\`, \`contextUsage\`, \`contextWindow\`, \`supportsStructuredStreaming\`, and \`deferSessionCreation\`.`,
        returns: 'EnvironmentProviders',
      },
      {
        name: 'provideAiTasksTesting',
        signature: 'provideAiTasksTesting(config?: AiTasksTestingConfig): EnvironmentProviders',
        description: `Registers mock task adapters (instances or inline options) for \`AI_SUMMARIZER_ADAPTER\`, \`AI_TRANSLATOR_ADAPTER\`, \`AI_LANGUAGE_DETECTOR_ADAPTER\`, \`AI_WRITER_ADAPTER\`, and \`AI_REWRITER_ADAPTER\`, and optionally enables \`AI_TASK_PROMPT_FALLBACK\`.`,
        returns: 'EnvironmentProviders',
      },
      {
        name: 'provideAiChatPersistenceTesting',
        signature:
          'provideAiChatPersistenceTesting(config?: AiChatPersistenceAdapter | MockChatPersistenceAdapterOptions): EnvironmentProviders',
        description: `Registers an in-memory \`AiChatPersistenceAdapter\` for \`AI_CHAT_PERSISTENCE\` in \`TestBed\`. Accepts either a pre-created adapter instance or \`MockChatPersistenceAdapterOptions\` to create one automatically.`,
        returns: 'EnvironmentProviders',
      },
      {
        name: 'provideAiRagTesting',
        signature: 'provideAiRagTesting(config?: AiRagTestingConfig): EnvironmentProviders',
        description: `Registers \`AiEmbeddingTestingController\` and binds \`AI_EMBEDDING_PROVIDER\` in \`TestBed\` so \`injectEmbedding()\` and \`injectRagRetriever()\` can be tested deterministically with \`expectOne()\`, \`expectNone()\`, \`match()\`, \`flush()\`, \`error()\`, and \`verify()\`.`,
        returns: 'EnvironmentProviders',
      },
      {
        name: 'AiEmbeddingTestingController',
        signature: 'TestBed.inject(AiEmbeddingTestingController)',
        description: `Deterministic \`TestBed\` controller for \`AI_EMBEDDING_PROVIDER\` requests registered by \`provideAiRagTesting()\`, exposing \`expectOne()\`, \`expectNone()\`, \`match()\`, and \`verify()\`.`,
        returns: 'AiEmbeddingTestingController',
      },
      {
        name: 'AiEmbeddingTestRequest',
        signature: 'AiEmbeddingTestRequest',
        description: `Pending embedding request handle returned by \`AiEmbeddingTestingController.expectOne()\` and \`match()\`, supporting deterministic \`flush()\`, \`error()\`, and \`AbortSignal\` cancellation.`,
        returns: 'AiEmbeddingTestRequest',
      },
    ],
    example: `import { TestBed } from '@angular/core/testing';
import { injectLanguageModel } from '@angular-helpers/ai';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';

export async function runPromptTest(): Promise<string> {
  TestBed.configureTestingModule({
    providers: [
      provideAiTesting({
        availability: 'available',
        providerKind: 'fallback',
        contextUsage: 148,
        contextWindow: 4096,
      }),
    ],
  });

  const controller = TestBed.inject(AiTestingController);
  const model = TestBed.runInInjectionContext(() => injectLanguageModel());

  const pending = model.prompt('Summarize Angular signals');
  await Promise.resolve();

  controller.expectOne('Summarize Angular signals').flush('Fine-grained reactivity.');
  const result = await pending;
  controller.verify();
  return result;
}`,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    requiresSecureContext: false,
    notes: [
      `By default registers \`AI_FALLBACK_PROVIDER\` with \`availability: "available"\`; pass \`{ providerKind: "built-in" }\` to simulate \`AI_BUILT_IN_PROVIDER\`, or pass \`providers\` + \`routingPolicy\` to register multiple named \`AI_PROVIDERS\` for failover testing.`,
      `Set \`deferSessionCreation: true\` to test model download progress UIs with \`controller.emitDownloadProgress(percent, providerId?)\`, \`controller.flushSession(providerId?)\`, and \`controller.rejectSession(error, providerId?)\`.`,
      `Set \`supportsStructuredStreaming: false\` to verify fallback behavior from \`promptStructuredStreaming()\` to \`promptStructured()\`.`,
      `Combine \`provideAiTesting()\` with \`provideAiTasksTesting({ promptFallback: true })\` to test \`@angular-helpers/ai/tasks\` prompt fallback deterministically.`,
    ],
  },
  {
    id: 'ai-testing-controller',
    name: 'AiTestingController',
    symbolKind: 'service',
    apiName: 'AI Testing Controller',
    description: `Deterministic \`TestBed\` controller for \`@angular-helpers/ai\`, modeled on Angular \`HttpTestingController\`. Intercepts pending prompt, streaming, structured, context measurement, and append requests and controls availability, download progress, failover rejection, and context overflow events.`,
    scope: 'provided',
    importPath: '@angular-helpers/ai/testing',
    releaseChannel: 'next',
    category: 'ai-testing',
    ssrSupport: 'ssr-safe',
    related: [
      'provide-ai-testing',
      'ai-test-request',
      'mock-ai-helpers',
      'inject-language-model',
      'inject-chat',
    ],
    methods: [
      {
        name: 'setAvailability',
        signature: 'setAvailability(availability: AiAvailability, providerId?: string): void',
        description: `Updates the availability returned by subsequent \`provider.availability()\` probes.
Pass \`providerId\` to target a specific provider in multi-provider setups; omit to update all.`,
        returns: 'void',
      },
      {
        name: 'emitDownloadProgress',
        signature: 'emitDownloadProgress(percent: number, providerId?: string): void',
        description: `Emits a model download progress percentage (\`0\`–\`100\`) to active or pending session
creation listeners. When \`deferSessionCreation\` is enabled and \`percent >= 100\`,
pending \`createSession()\` calls are automatically resolved.
Pass \`providerId\` to target a specific provider in multi-provider setups.`,
        returns: 'void',
      },
      {
        name: 'flushSession',
        signature: 'flushSession(providerId?: string): void',
        description: `Resolves any pending deferred \`createSession()\` calls immediately.
Pass \`providerId\` to resolve only deferred sessions for a specific provider.`,
        returns: 'void',
      },
      {
        name: 'rejectSession',
        signature: 'rejectSession(error: unknown, providerId?: string): void',
        description: `Rejects any pending deferred \`createSession()\` calls with \`error\`, enabling deterministic
testing of \`createAiSessionWithFailover()\` and session creation error paths.
Pass \`providerId\` to reject only deferred sessions for a specific provider.`,
        returns: 'void',
      },
      {
        name: 'setContextUsage',
        signature: 'setContextUsage(usage: number | undefined, window?: number | undefined): void',
        description: `Updates \`contextUsage\` (and optionally \`contextWindow\`) on all active testing sessions
as well as future sessions created by this controller.`,
        returns: 'void',
      },
      {
        name: 'triggerContextOverflow',
        signature: 'triggerContextOverflow(): void',
        description: `Triggers \`onContextOverflow\` listeners registered on active testing sessions.`,
        returns: 'void',
      },
      {
        name: 'match',
        signature: 'match(matcher?: AiTestRequestMatcher): AiTestRequest[]',
        description: `Searches open unmatched requests matching \`matcher\`, removes them from the unmatched
queue, and returns them.`,
        returns: 'AiTestRequest[]',
      },
      {
        name: 'expectOne',
        signature: 'expectOne(matcher?: AiTestRequestMatcher, description?: string): AiTestRequest',
        description: `Expects that exactly one open request matches \`matcher\` and returns its handle.
Throws an error if zero or multiple requests match.`,
        returns: 'AiTestRequest',
      },
      {
        name: 'expectNone',
        signature: 'expectNone(matcher?: AiTestRequestMatcher, description?: string): void',
        description: `Expects that no open requests match \`matcher\`.
Throws an error if any matching requests are found.`,
        returns: 'void',
      },
      {
        name: 'verify',
        signature: 'verify(): void',
        description: `Verifies that no unmatched or unfulfilled (unsettled) AI requests remain open.
Call in \`afterEach()\` or at the end of a test to catch unexpected or dangling requests.`,
        returns: 'void',
      },
    ],
    example: `import { TestBed } from '@angular/core/testing';
import { injectLanguageModel } from '@angular-helpers/ai';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';

export async function verifyDownloadAndStreaming(): Promise<string> {
  TestBed.configureTestingModule({
    providers: [provideAiTesting({ deferSessionCreation: true })],
  });

  const controller = TestBed.inject(AiTestingController);
  const model = TestBed.runInInjectionContext(() => injectLanguageModel());

  const runPromise = model.promptStreaming('Stream a greeting');
  await Promise.resolve();

  controller.emitDownloadProgress(50);
  controller.emitDownloadProgress(100);
  await Promise.resolve();

  const req = controller.expectOne({ method: 'promptStreaming', input: /greeting/ });
  req.emitChunk('Hello ');
  req.emitChunk('world!');
  req.complete();

  await runPromise;
  controller.verify();
  return model.text();
}`,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    requiresSecureContext: false,
    notes: [
      `Register via \`provideAiTesting(config?)\` and inject with \`TestBed.inject(AiTestingController)\`.`,
      `Supports matching by exact prompt string, \`RegExp\`, \`{ method, input, schema, providerId }\`, or a custom \`(request: AiTestRequest) => boolean\` predicate.`,
    ],
  },
  {
    id: 'ai-test-request',
    name: 'AiTestRequest',
    symbolKind: 'class',
    apiName: 'AI Test Request Handle',
    description: `Pending AI request handle returned by \`AiTestingController.expectOne()\` and \`match()\`. Controls response flushing, incremental text and structured partial streaming, stream completion, error injection, and \`AbortSignal\` cancellation checks.`,
    scope: 'helper',
    importPath: '@angular-helpers/ai/testing',
    releaseChannel: 'next',
    category: 'ai-testing',
    ssrSupport: 'ssr-safe',
    related: [
      'ai-testing-controller',
      'provide-ai-testing',
      'mock-ai-helpers',
      'inject-structured-object',
    ],
    methods: [
      {
        name: 'flush',
        signature: 'flush(response?: string | number, metadata?: AiTestRequestFlushMetadata): void',
        description: `Resolves a \`prompt()\`, \`measureContextUsage()\`, or \`append()\` request,
or emits a final chunk and completes a \`promptStreaming()\` request. Pass optional \`metadata\` to record token usage and \`finishReason\` on the active session before settlement.`,
        returns: 'void',
      },
      {
        name: 'emitChunk',
        signature: 'emitChunk(chunk: string): void',
        description: `Emits an incremental text chunk for a \`promptStreaming()\` request without closing the stream.
Call \`complete()\` when finished, or \`error()\` to fail the stream.`,
        returns: 'void',
      },
      {
        name: 'emitPartial',
        signature: 'emitPartial(partial: DeepPartial<T>): void',
        description: `Emits a progressive partial object for a \`promptStructuredStreaming()\` request
without closing the stream. Call \`complete()\` or \`flushStructured()\` when finished.`,
        returns: 'void',
      },
      {
        name: 'emitReasoningDelta',
        signature: 'emitReasoningDelta(delta: string): void',
        description: `Emits an incremental reasoning/thinking text delta to \`options.onReasoningDelta\` without settling the request, and populates \`session.lastTurnReasoning\` on settlement unless overridden in flush metadata.`,
        returns: 'void',
      },
      {
        name: 'emitCitation',
        signature: 'emitCitation(citation: AiCitation): void',
        description: `Emits a grounded source citation to \`options.onCitation\` without settling the request, and populates \`session.lastTurnCitations\` on settlement unless overridden in flush metadata.`,
        returns: 'void',
      },
      {
        name: 'flushStructured',
        signature: 'flushStructured(value: T, metadata?: AiTestRequestFlushMetadata): void',
        description: `Resolves a \`promptStructured()\` request with \`value\`, or emits \`value\` and completes
a \`promptStructuredStreaming()\` request. Pass optional \`metadata\` to record token usage and \`finishReason\` before settlement.`,
        returns: 'void',
      },
      {
        name: 'emitToolTurn',
        signature: 'emitToolTurn(partial: AiAgentTurnResult): void',
        description: `Emits a progressive turn snapshot for a \`promptToolTurnStreaming()\` request
without closing the stream. Call \`complete()\` or \`flushToolTurn()\` when finished.`,
        returns: 'void',
      },
      {
        name: 'flushToolTurn',
        signature:
          'flushToolTurn(result: AiAgentTurnResult, metadata?: AiTestRequestFlushMetadata): void',
        description: `Resolves a \`promptToolTurn()\` request with \`result\`, or emits \`result\` and completes
a \`promptToolTurnStreaming()\` request. Pass optional \`metadata\` to record token usage and \`finishReason\` before settlement.`,
        returns: 'void',
      },
      {
        name: 'complete',
        signature: 'complete(metadata?: AiTestRequestFlushMetadata): void',
        description: `Completes a \`promptStreaming()\`, \`promptStructuredStreaming()\`, or \`append()\` request cleanly. Pass optional \`metadata\` to record token usage and \`finishReason\` before closing.`,
        returns: 'void',
      },
      {
        name: 'error',
        signature: 'error(err: unknown): void',
        description: `Fails the request with \`err\` (rejecting the promise or throwing inside the async iterator).`,
        returns: 'void',
      },
    ],
    example: `import { TestBed } from '@angular/core/testing';
import { injectStructuredObject } from '@angular-helpers/ai';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';

const summarySchema = {
  type: 'object',
  properties: { title: { type: 'string' }, score: { type: 'number' } },
  required: ['title', 'score'],
} as const;

export async function testStructuredStreaming() {
  TestBed.configureTestingModule({
    providers: [provideAiTesting()],
  });

  const controller = TestBed.inject(AiTestingController);
  const handle = TestBed.runInInjectionContext(() =>
    injectStructuredObject({ schema: summarySchema }),
  );

  const pending = handle.submit('Rate this release');
  await Promise.resolve();

  const req = controller.expectOne({ method: 'promptStructuredStreaming' });
  req.emitPartial<{ title: string; score: number }>({ title: 'v22' });
  req.flushStructured({ title: 'v22', score: 10 });

  await pending;
  controller.verify();
  return handle.object();
}`,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    requiresSecureContext: false,
    notes: [
      `Exposes readonly properties \`method\`, \`input\`, \`promptText\`, \`schema\`, \`providerId\`, \`options\`, \`sessionOptions\`, \`signal\`, \`aborted\`, and \`settled\` for assertions.`,
      `When the caller invokes \`handle.abort()\`, \`req.aborted\` flips to \`true\` and the request settles automatically.`,
    ],
  },
  {
    id: 'mock-ai-helpers',
    name: 'createMockAiProvider & createMockAiSession',
    symbolKind: 'utility',
    apiName: 'Mock AI Helpers',
    description: `Test-runner-agnostic factories (\`createMockAiProvider\`, \`createMockAiSession\`, \`createMockChatPersistenceAdapter\`, \`createMockAdkRunner\`, and the five \`@angular-helpers/ai/tasks\` adapter mocks: \`createMockSummarizerAdapter\`, \`createMockTranslatorAdapter\`, \`createMockLanguageDetectorAdapter\`, \`createMockWriterAdapter\`, and \`createMockRewriterAdapter\`) with zero Vitest, Jest, or Jasmine coupling.`,
    scope: 'helper',
    importPath: '@angular-helpers/ai/testing',
    releaseChannel: 'next',
    category: 'ai-testing',
    ssrSupport: 'ssr-safe',
    related: [
      'provide-ai-testing',
      'ai-testing-controller',
      'with-provider',
      'with-fallback-provider',
    ],
    methods: [
      {
        name: 'createMockAiProvider',
        signature: 'createMockAiProvider(options?: MockAiProviderOptions): MockAiProvider',
        description: `Creates a mock \`AiProvider\` recording \`availabilityCalls\` and \`createSessionCalls\`, with optional \`id\`, \`model\`, \`setAvailability()\`, and \`downloadProgressSteps\`.`,
        returns: 'MockAiProvider',
      },
      {
        name: 'createMockAiSession',
        signature: 'createMockAiSession(options?: MockAiSessionOptions): MockAiSession',
        description: `Creates a mock \`AiSession\` recording all invocations in \`calls\` and tracking \`destroyed\` / \`destroyCount\`, with configurable \`promptResponse\`, \`streamChunks\`, \`structuredResponse\`, \`structuredStreamPartials\`, token usage, and \`finishReason\`.`,
        returns: 'MockAiSession',
      },
      {
        name: 'createMockChatPersistenceAdapter',
        signature:
          'createMockChatPersistenceAdapter(options?: MockChatPersistenceAdapterOptions): MockChatPersistenceAdapter',
        description: `Creates a runner-agnostic in-memory \`AiChatPersistenceAdapter\` recording \`calls\`, \`loadCalls\`, \`saveCalls\`, and \`deleteCalls\`, with thread seeding (\`initialThreads\`, \`setThread\`, \`getThread\`, \`snapshot\`) and error injection.`,
        returns: 'MockChatPersistenceAdapter',
      },
      {
        name: 'createMockAdkRunner',
        signature:
          'createMockAdkRunner<TEvent = never>(options?: MockAdkRunnerOptions<TEvent>): MockAdkRunner<TEvent>',
        description: `Creates a runner-agnostic mock \`AdkRunnerLike\` with zero runtime \`@google/adk\` imports, recording \`calls\`, \`runAsyncCalls\`, and \`runEphemeralCalls\` and replaying deterministic scripted event sequences or FIFO \`eventQueue\` batches.`,
        returns: 'MockAdkRunner<TEvent>',
      },
      {
        name: 'createMockSummarizerAdapter',
        signature:
          'createMockSummarizerAdapter(options?: MockSummarizerAdapterOptions): MockSummarizerAdapter',
        description: `Creates a runner-agnostic mock \`AiSummarizerAdapter\` for \`AI_SUMMARIZER_ADAPTER\` recording \`availabilityCalls\`, \`createSessionCalls\`, \`calls\`, and \`destroyCount\`.`,
        returns: 'MockSummarizerAdapter',
      },
      {
        name: 'createMockTranslatorAdapter',
        signature:
          'createMockTranslatorAdapter(options?: MockTranslatorAdapterOptions): MockTranslatorAdapter',
        description: `Creates a runner-agnostic mock \`AiTranslatorAdapter\` for \`AI_TRANSLATOR_ADAPTER\` recording \`availabilityCalls\`, \`createSessionCalls\`, \`calls\`, and \`destroyCount\`.`,
        returns: 'MockTranslatorAdapter',
      },
      {
        name: 'createMockLanguageDetectorAdapter',
        signature:
          'createMockLanguageDetectorAdapter(options?: MockLanguageDetectorAdapterOptions): MockLanguageDetectorAdapter',
        description: `Creates a runner-agnostic mock \`AiLanguageDetectorAdapter\` for \`AI_LANGUAGE_DETECTOR_ADAPTER\` returning configurable \`AiLanguageDetectionResult[]\` entries.`,
        returns: 'MockLanguageDetectorAdapter',
      },
      {
        name: 'createMockWriterAdapter',
        signature: 'createMockWriterAdapter(options?: MockWriterAdapterOptions): MockWriterAdapter',
        description: `Creates a runner-agnostic mock \`AiWriterAdapter\` for \`AI_WRITER_ADAPTER\` recording \`availabilityCalls\`, \`createSessionCalls\`, \`calls\`, and \`destroyCount\`.`,
        returns: 'MockWriterAdapter',
      },
      {
        name: 'createMockRewriterAdapter',
        signature:
          'createMockRewriterAdapter(options?: MockRewriterAdapterOptions): MockRewriterAdapter',
        description: `Creates a runner-agnostic mock \`AiRewriterAdapter\` for \`AI_REWRITER_ADAPTER\` recording \`availabilityCalls\`, \`createSessionCalls\`, \`calls\`, and \`destroyCount\`.`,
        returns: 'MockRewriterAdapter',
      },
      {
        name: 'createMockEmbeddingProvider',
        signature:
          'createMockEmbeddingProvider(options?: MockEmbeddingProviderOptions): MockEmbeddingProvider',
        description: `Creates a deterministic, test-runner-agnostic mock \`AiEmbeddingProvider\` recording \`calls\` with configurable \`vectors\`, \`embedFn\`, \`delayMs\`, and \`failWith\` for offline RAG unit tests.`,
        returns: 'MockEmbeddingProvider',
      },
      {
        name: 'createDeterministicEmbeddingVector',
        signature:
          'createDeterministicEmbeddingVector(text: string, dimensions?: number, outputFormat?: AiEmbeddingOutputFormat): Float32Array | number[]',
        description: `Generates a deterministic, L2-normalized embedding vector from \`text\` via token-level FNV-1a feature hashing so texts sharing words yield higher cosine similarity.`,
        returns: 'Float32Array | number[]',
      },
      {
        name: 'createMockVectorStore',
        signature:
          'createMockVectorStore<TMetadata extends Record<string, unknown> = Record<string, unknown>>(options?: MockVectorStoreOptions<TMetadata>): MockVectorStore<TMetadata>',
        description: `Creates a test-runner-agnostic mock \`AiVectorStore\` recording \`calls\`, \`upsertCalls\`, \`queryCalls\`, and \`deleteCalls\` with configurable \`searchResults\`, custom \`scoreFn\`, deterministic cosine ranking, and error injection.`,
        returns: 'MockVectorStore<TMetadata>',
      },
    ],
    example: `import { provideAi, withProvider } from '@angular-helpers/ai';
import { createMockAiProvider, createMockAiSession } from '@angular-helpers/ai/testing';

export async function runStandaloneMock() {
  const session = createMockAiSession({
    promptResponse: 'Deterministic reply',
    streamChunks: ['Chunk 1 ', 'Chunk 2'],
    structuredResponse: { ok: true },
  });

  const provider = createMockAiProvider({
    kind: 'fallback',
    availability: 'available',
    downloadProgressSteps: [50, 100],
    session,
  });

  const envProviders = provideAi(withProvider('mock', () => provider));
  const activeSession = await provider.createSession({});
  const reply = await activeSession.prompt('Hello');
  activeSession.destroy();

  return { envProviders, reply, calls: session.calls.length, destroyed: session.destroyed };
}`,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine / Node)',
    requiresSecureContext: false,
    notes: [
      `Prefer \`provideAiTesting()\` + \`AiTestingController\` for \`TestBed\` component tests; use \`createMockAiProvider()\` / \`createMockAiSession()\` when testing lower-level providers or multi-provider \`withProvider()\` setups directly.`,
      `Zero dependency on Vitest, Jest, or Jasmine spy APIs — inspects calls via plain readonly arrays (\`session.calls\`, \`provider.availabilityCalls\`, \`provider.createSessionCalls\`).`,
    ],
  },
];
