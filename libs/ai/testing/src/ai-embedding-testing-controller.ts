import {
  type EnvironmentProviders,
  Injectable,
  InjectionToken,
  inject,
  makeEnvironmentProviders,
} from '@angular/core';
import type {
  AiEmbeddingBatchResult,
  AiEmbeddingOptions,
  AiEmbeddingOutputFormat,
  AiEmbeddingProvider,
  AiEmbeddingResult,
} from '@angular-helpers/ai';
import { AI_EMBEDDING_PROVIDER } from '@angular-helpers/ai/rag';
import {
  AiEmbeddingTestRequest,
  type AiEmbeddingTestRequestMethod,
} from './ai-embedding-test-request';

/** @internal */
export const AI_RAG_TESTING_CONFIG = new InjectionToken<AiRagTestingConfig>(
  'AI_RAG_TESTING_CONFIG',
);

/** Configuration options for `provideAiRagTesting()`. */
export interface AiRagTestingConfig {
  /** Provider identifier exposed as `provider.id`. Default: `'testing-embedding'`. */
  readonly id?: string;
  /** Default model identifier exposed on the testing provider and flushed results. Default: `'testing-embedding-v1'`. */
  readonly model?: string;
  /** Default dimensionality used when auto-generating deterministic vectors on `flush()`. Default: `16`. */
  readonly dimensions?: number;
  /** Default output vector format used when auto-generating deterministic vectors on `flush()`. Default: `'float32'`. */
  readonly outputFormat?: AiEmbeddingOutputFormat;
}

/** Object matcher for filtering pending embedding requests in `AiEmbeddingTestingController`. */
export interface AiEmbeddingTestRequestMatchObject {
  readonly method?: AiEmbeddingTestRequestMethod;
  readonly input?: string | RegExp;
  readonly inputs?: readonly string[];
  readonly model?: string;
}

/** Matcher accepted by `AiEmbeddingTestingController.expectOne()`, `expectNone()`, and `match()`. */
export type AiEmbeddingTestRequestMatcher =
  | string
  | RegExp
  | AiEmbeddingTestRequestMatchObject
  | ((request: AiEmbeddingTestRequest) => boolean);

function matchesEmbeddingRequest(
  request: AiEmbeddingTestRequest,
  matcher?: AiEmbeddingTestRequestMatcher,
): boolean {
  if (matcher === undefined) {
    return true;
  }
  if (typeof matcher === 'string') {
    return request.inputs.includes(matcher);
  }
  if (matcher instanceof RegExp) {
    return request.inputs.some((text) => matcher.test(text));
  }
  if (typeof matcher === 'function') {
    return matcher(request);
  }
  if (matcher.method !== undefined && request.method !== matcher.method) {
    return false;
  }
  if (matcher.model !== undefined && request.model !== matcher.model) {
    return false;
  }
  if (matcher.input !== undefined) {
    const expectedInput = matcher.input;
    if (typeof expectedInput === 'string' && !request.inputs.includes(expectedInput)) {
      return false;
    }
    if (
      expectedInput instanceof RegExp &&
      !request.inputs.some((text) => expectedInput.test(text))
    ) {
      return false;
    }
  }
  if (matcher.inputs !== undefined) {
    if (request.inputs.length !== matcher.inputs.length) {
      return false;
    }
    for (let i = 0; i < matcher.inputs.length; i += 1) {
      if (request.inputs[i] !== matcher.inputs[i]) {
        return false;
      }
    }
  }
  return true;
}

function describeEmbeddingMatcher(
  matcher?: AiEmbeddingTestRequestMatcher,
  description?: string,
): string {
  if (description) {
    return description;
  }
  if (matcher === undefined) {
    return 'any embedding request';
  }
  if (typeof matcher === 'string') {
    return `input "${matcher}"`;
  }
  if (matcher instanceof RegExp) {
    return `input matching ${matcher.toString()}`;
  }
  if (typeof matcher === 'function') {
    return 'predicate matcher';
  }
  const parts: string[] = [];
  if (matcher.method) {
    parts.push(`method=${matcher.method}`);
  }
  if (matcher.model !== undefined) {
    parts.push(`model=${matcher.model}`);
  }
  if (matcher.input !== undefined) {
    parts.push(`input=${String(matcher.input)}`);
  }
  if (matcher.inputs !== undefined) {
    parts.push(`inputs=[${matcher.inputs.join(', ')}]`);
  }
  return parts.length > 0 ? parts.join(', ') : 'any embedding request';
}

function formatEmbeddingRequestSummary(request: AiEmbeddingTestRequest): string {
  if (request.method === 'embed') {
    return `embed("${request.inputs[0] ?? ''}")`;
  }
  return `embedBatch([${request.inputs.map((item) => `"${item}"`).join(', ')}])`;
}

/**
 * Deterministic `TestBed` controller for `@angular-helpers/ai/rag` embeddings,
 * modeled on Angular's `HttpTestingController` and `AiTestingController`.
 *
 * Register via `provideAiRagTesting(config?)` and inject with
 * `TestBed.inject(AiEmbeddingTestingController)`.
 */
@Injectable()
export class AiEmbeddingTestingController {
  private readonly providerId: string;
  private readonly defaultModel: string;
  private readonly defaultDimensions: number;
  private readonly defaultOutputFormat: AiEmbeddingOutputFormat;

  private readonly unmatchedRequests: AiEmbeddingTestRequest[] = [];
  private readonly unsettledRequests = new Set<AiEmbeddingTestRequest>();

  constructor() {
    const config = inject(AI_RAG_TESTING_CONFIG, { optional: true }) ?? {};
    this.providerId = config.id ?? 'testing-embedding';
    this.defaultModel = config.model ?? 'testing-embedding-v1';
    this.defaultDimensions = config.dimensions ?? 16;
    this.defaultOutputFormat = config.outputFormat ?? 'float32';
  }

  /**
   * Searches open unmatched embedding requests matching `matcher`, removes them
   * from the unmatched queue, and returns them.
   */
  match(matcher?: AiEmbeddingTestRequestMatcher): AiEmbeddingTestRequest[] {
    const matched: AiEmbeddingTestRequest[] = [];
    for (let i = this.unmatchedRequests.length - 1; i >= 0; i -= 1) {
      const request = this.unmatchedRequests[i];
      if (matchesEmbeddingRequest(request, matcher)) {
        matched.unshift(request);
        this.unmatchedRequests.splice(i, 1);
      }
    }
    return matched;
  }

  /**
   * Expects that exactly one open embedding request matches `matcher` and returns its handle.
   * Throws an error if zero or multiple requests match.
   */
  expectOne(matcher?: AiEmbeddingTestRequestMatcher, description?: string): AiEmbeddingTestRequest {
    const matches = this.unmatchedRequests.filter((request) =>
      matchesEmbeddingRequest(request, matcher),
    );
    if (matches.length !== 1) {
      const target = describeEmbeddingMatcher(matcher, description);
      throw new Error(
        `Expected one matching embedding request for ${target}, found ${matches.length}.`,
      );
    }
    const matched = matches[0];
    const index = this.unmatchedRequests.indexOf(matched);
    if (index !== -1) {
      this.unmatchedRequests.splice(index, 1);
    }
    return matched;
  }

  /**
   * Expects that no open embedding requests match `matcher`.
   * Throws an error if any matching requests are found.
   */
  expectNone(matcher?: AiEmbeddingTestRequestMatcher, description?: string): void {
    const matches = this.unmatchedRequests.filter((request) =>
      matchesEmbeddingRequest(request, matcher),
    );
    if (matches.length > 0) {
      const target = describeEmbeddingMatcher(matcher, description);
      const summary = matches.map(formatEmbeddingRequestSummary).join(', ');
      throw new Error(
        `Expected zero matching embedding requests for ${target}, found ${matches.length}: ${summary}.`,
      );
    }
  }

  /**
   * Verifies that no unmatched or unfulfilled (unsettled) embedding requests remain open.
   * Call in `afterEach()` or at the end of a test to catch unexpected or dangling requests.
   */
  verify(): void {
    const openUnmatched = this.unmatchedRequests.filter((req) => !req.settled);
    if (openUnmatched.length > 0) {
      const summary = openUnmatched.map(formatEmbeddingRequestSummary).join(', ');
      throw new Error(
        `Expected no open embedding requests, found ${openUnmatched.length} unmatched request(s): ${summary}.`,
      );
    }

    const openUnfulfilled = [...this.unsettledRequests].filter((req) => !req.settled);
    if (openUnfulfilled.length > 0) {
      const summary = openUnfulfilled.map(formatEmbeddingRequestSummary).join(', ');
      throw new Error(
        `Expected all embedding requests to be fulfilled, found ${openUnfulfilled.length} unfulfilled request(s): ${summary}.`,
      );
    }
  }

  /** @internal */
  createTestingProvider(): AiEmbeddingProvider {
    return {
      id: this.providerId,
      model: this.defaultModel,
      embed: (input: string, options?: AiEmbeddingOptions): Promise<AiEmbeddingResult> => {
        const req = this.enqueueRequest('embed', [input], options);
        return req.getPromise<AiEmbeddingResult>();
      },
      embedBatch: (
        inputs: readonly string[],
        options?: AiEmbeddingOptions,
      ): Promise<AiEmbeddingBatchResult> => {
        const req = this.enqueueRequest('embedBatch', inputs, options);
        return req.getPromise<AiEmbeddingBatchResult>();
      },
    };
  }

  private enqueueRequest(
    method: AiEmbeddingTestRequestMethod,
    inputs: readonly string[],
    options?: AiEmbeddingOptions,
  ): AiEmbeddingTestRequest {
    const request = new AiEmbeddingTestRequest({
      method,
      inputs,
      ...(options !== undefined ? { options } : {}),
      providerId: this.providerId,
      model: this.defaultModel,
      defaultDimensions: this.defaultDimensions,
      defaultOutputFormat: this.defaultOutputFormat,
      onSettled: (settledReq) => {
        this.unsettledRequests.delete(settledReq);
        const idx = this.unmatchedRequests.indexOf(settledReq);
        if (idx !== -1) {
          this.unmatchedRequests.splice(idx, 1);
        }
      },
    });

    if (!request.settled) {
      this.unmatchedRequests.push(request);
      this.unsettledRequests.add(request);
    }

    return request;
  }
}

/**
 * Configures `TestBed` with a deterministic `AI_EMBEDDING_PROVIDER` and an injectable
 * `AiEmbeddingTestingController` for testing `injectEmbedding()` and `injectRagRetriever()`
 * without network calls or manual DI boilerplate.
 */
export function provideAiRagTesting(config: AiRagTestingConfig = {}): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: AI_RAG_TESTING_CONFIG,
      useValue: config,
    },
    AiEmbeddingTestingController,
    {
      provide: AI_EMBEDDING_PROVIDER,
      useFactory: () => inject(AiEmbeddingTestingController).createTestingProvider(),
    },
  ]);
}
