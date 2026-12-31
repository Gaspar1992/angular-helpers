import { Injectable, InjectionToken, inject } from '@angular/core';
import type {
  AiAgentTurnResult,
  AiAvailability,
  AiPromptInput,
  AiPromptOptions,
  AiProvider,
  AiSession,
  AiSessionOptions,
  AiToolTurnInput,
  DeepPartial,
} from '@angular-helpers/ai';
import { AiTestRequest } from './ai-test-request';
import type {
  AiTestingConfig,
  AiTestRequestMatcher,
  AiTestRequestMethod,
} from './ai-testing.types';

/** @internal */
export const AI_TESTING_CONFIG = new InjectionToken<AiTestingConfig>('AI_TESTING_CONFIG');

interface ActiveSessionRecord {
  readonly session: AiSession;
  readonly onDownloadProgress?: (percent: number) => void;
  readonly overflowListeners: Set<() => void>;
  contextUsage?: number;
  contextWindow?: number;
  destroyed: boolean;
}

interface DeferredSessionCreation {
  readonly record: ActiveSessionRecord;
  resolve(session: AiSession): void;
}

function matchesRequest(request: AiTestRequest, matcher?: AiTestRequestMatcher): boolean {
  if (matcher === undefined) {
    return true;
  }
  if (typeof matcher === 'string') {
    return request.promptText === matcher;
  }
  if (matcher instanceof RegExp) {
    return matcher.test(request.promptText);
  }
  if (typeof matcher === 'function') {
    return matcher(request);
  }
  if (matcher.method !== undefined && request.method !== matcher.method) {
    return false;
  }
  if (matcher.schema !== undefined && request.schema !== matcher.schema) {
    return false;
  }
  if (matcher.input !== undefined) {
    if (typeof matcher.input === 'string' && request.promptText !== matcher.input) {
      return false;
    }
    if (matcher.input instanceof RegExp && !matcher.input.test(request.promptText)) {
      return false;
    }
  }
  return true;
}

function describeMatcher(matcher?: AiTestRequestMatcher, description?: string): string {
  if (description) {
    return description;
  }
  if (matcher === undefined) {
    return 'any AI request';
  }
  if (typeof matcher === 'string') {
    return `prompt "${matcher}"`;
  }
  if (matcher instanceof RegExp) {
    return `prompt matching ${matcher.toString()}`;
  }
  if (typeof matcher === 'function') {
    return 'predicate matcher';
  }
  const parts: string[] = [];
  if (matcher.method) {
    parts.push(`method=${matcher.method}`);
  }
  if (matcher.input !== undefined) {
    parts.push(`input=${String(matcher.input)}`);
  }
  if (matcher.schema !== undefined) {
    parts.push('schema=<object>');
  }
  return parts.length > 0 ? parts.join(', ') : 'any AI request';
}

function formatRequestSummary(request: AiTestRequest): string {
  return `${request.method}("${request.promptText}")`;
}

/**
 * Deterministic `TestBed` controller for `@angular-helpers/ai`, modeled on Angular's
 * `HttpTestingController`.
 *
 * Register via `provideAiTesting(config?)` and inject with `TestBed.inject(AiTestingController)`.
 */
@Injectable()
export class AiTestingController {
  private availability: AiAvailability;
  private readonly providerKind: 'built-in' | 'fallback';
  private contextUsage?: number;
  private contextWindow?: number;
  private readonly supportsStructuredStreaming: boolean;
  private readonly supportsToolCalling: boolean;
  private readonly supportsToolTurnStreaming: boolean;
  private readonly deferSessionCreation: boolean;

  private readonly unmatchedRequests: AiTestRequest[] = [];
  private readonly unsettledRequests = new Set<AiTestRequest>();
  private readonly sessions = new Set<ActiveSessionRecord>();
  private readonly deferredSessions: DeferredSessionCreation[] = [];
  private readonly queuedDownloadProgress: number[] = [];

  constructor() {
    const config = inject(AI_TESTING_CONFIG, { optional: true }) ?? {};
    this.availability = config.availability ?? 'available';
    this.providerKind = config.providerKind ?? 'fallback';
    this.contextUsage = config.contextUsage;
    this.contextWindow = config.contextWindow;
    this.supportsStructuredStreaming = config.supportsStructuredStreaming ?? true;
    this.supportsToolCalling = config.supportsToolCalling ?? true;
    this.supportsToolTurnStreaming = config.supportsToolTurnStreaming ?? true;
    this.deferSessionCreation = config.deferSessionCreation ?? false;
  }

  /**
   * Updates the availability returned by subsequent `provider.availability()` probes.
   */
  setAvailability(availability: AiAvailability): void {
    this.availability = availability;
  }

  /**
   * Emits a model download progress percentage (`0`–`100`) to active or pending session
   * creation listeners. When `deferSessionCreation` is enabled and `percent >= 100`,
   * pending `createSession()` calls are automatically resolved.
   */
  emitDownloadProgress(percent: number): void {
    if (this.deferredSessions.length > 0) {
      const pending = [...this.deferredSessions];
      for (const deferred of pending) {
        deferred.record.onDownloadProgress?.(percent);
      }
      if (percent >= 100) {
        this.flushSession();
      }
      return;
    }

    const activeRecords = [...this.sessions].filter((record) => !record.destroyed);
    if (activeRecords.length > 0) {
      for (const record of activeRecords) {
        record.onDownloadProgress?.(percent);
      }
      return;
    }

    this.queuedDownloadProgress.push(percent);
  }

  /**
   * Resolves any pending deferred `createSession()` calls immediately.
   */
  flushSession(): void {
    while (this.deferredSessions.length > 0) {
      const deferred = this.deferredSessions.shift();
      if (deferred) {
        this.sessions.add(deferred.record);
        deferred.resolve(deferred.record.session);
      }
    }
  }

  /**
   * Updates `contextUsage` (and optionally `contextWindow`) on all active testing sessions
   * as well as future sessions created by this controller.
   */
  setContextUsage(usage: number | undefined, window?: number | undefined): void {
    this.contextUsage = usage;
    if (arguments.length >= 2) {
      this.contextWindow = window;
    }
    for (const record of this.sessions) {
      if (!record.destroyed) {
        record.contextUsage = usage;
        if (arguments.length >= 2) {
          record.contextWindow = window;
        }
      }
    }
  }

  /**
   * Triggers `onContextOverflow` listeners registered on active testing sessions.
   */
  triggerContextOverflow(): void {
    for (const record of this.sessions) {
      if (!record.destroyed) {
        for (const listener of record.overflowListeners) {
          listener();
        }
      }
    }
  }

  /**
   * Searches open unmatched requests matching `matcher`, removes them from the unmatched
   * queue, and returns them.
   */
  match(matcher?: AiTestRequestMatcher): AiTestRequest[] {
    const matched: AiTestRequest[] = [];
    for (let i = this.unmatchedRequests.length - 1; i >= 0; i -= 1) {
      const request = this.unmatchedRequests[i];
      if (matchesRequest(request, matcher)) {
        matched.unshift(request);
        this.unmatchedRequests.splice(i, 1);
      }
    }
    return matched;
  }

  /**
   * Expects that exactly one open request matches `matcher` and returns its handle.
   * Throws an error if zero or multiple requests match.
   */
  expectOne(matcher?: AiTestRequestMatcher, description?: string): AiTestRequest {
    const matches = this.unmatchedRequests.filter((request) => matchesRequest(request, matcher));
    if (matches.length !== 1) {
      const target = describeMatcher(matcher, description);
      throw new Error(`Expected one matching AI request for ${target}, found ${matches.length}.`);
    }
    const matched = matches[0];
    const index = this.unmatchedRequests.indexOf(matched);
    if (index !== -1) {
      this.unmatchedRequests.splice(index, 1);
    }
    return matched;
  }

  /**
   * Expects that no open requests match `matcher`.
   * Throws an error if any matching requests are found.
   */
  expectNone(matcher?: AiTestRequestMatcher, description?: string): void {
    const matches = this.unmatchedRequests.filter((request) => matchesRequest(request, matcher));
    if (matches.length > 0) {
      const target = describeMatcher(matcher, description);
      const summary = matches.map(formatRequestSummary).join(', ');
      throw new Error(
        `Expected zero matching AI requests for ${target}, found ${matches.length}: ${summary}.`,
      );
    }
  }

  /**
   * Verifies that no unmatched or unfulfilled (unsettled) AI requests remain open.
   * Call in `afterEach()` or at the end of a test to catch unexpected or dangling requests.
   */
  verify(): void {
    const openUnmatched = this.unmatchedRequests.filter((req) => !req.settled);
    if (openUnmatched.length > 0) {
      const summary = openUnmatched.map(formatRequestSummary).join(', ');
      throw new Error(
        `Expected no open AI requests, found ${openUnmatched.length} unmatched request(s): ${summary}.`,
      );
    }

    const openUnfulfilled = [...this.unsettledRequests].filter((req) => !req.settled);
    if (openUnfulfilled.length > 0) {
      const summary = openUnfulfilled.map(formatRequestSummary).join(', ');
      throw new Error(
        `Expected all AI requests to be fulfilled, found ${openUnfulfilled.length} unfulfilled request(s): ${summary}.`,
      );
    }
  }

  /** @internal */
  createTestingProvider(): AiProvider {
    return {
      kind: this.providerKind,
      availability: async () => this.availability,
      createSession: async (
        _options: AiSessionOptions,
        onDownloadProgress?: (percent: number) => void,
      ): Promise<AiSession> => {
        const record = this.createSessionRecord(onDownloadProgress);

        if (this.queuedDownloadProgress.length > 0 && onDownloadProgress) {
          const steps = this.queuedDownloadProgress.splice(0);
          for (const step of steps) {
            onDownloadProgress(step);
          }
        }

        if (this.deferSessionCreation) {
          return new Promise<AiSession>((resolve) => {
            this.deferredSessions.push({ record, resolve });
          });
        }

        this.sessions.add(record);
        return record.session;
      },
    };
  }

  private createSessionRecord(onDownloadProgress?: (percent: number) => void): ActiveSessionRecord {
    const overflowListeners = new Set<() => void>();

    const record: ActiveSessionRecord = {
      session: undefined as unknown as AiSession,
      onDownloadProgress,
      overflowListeners,
      contextUsage: this.contextUsage,
      contextWindow: this.contextWindow,
      destroyed: false,
    };

    const session: AiSession = {
      get contextUsage(): number | undefined {
        return record.contextUsage;
      },
      get contextWindow(): number | undefined {
        return record.contextWindow;
      },
      prompt: (input: AiPromptInput, options?: AiPromptOptions): Promise<string> => {
        const req = this.enqueueRequest('prompt', input, undefined, options?.signal);
        return req.getPromise<string>();
      },
      promptStreaming: (input: AiPromptInput, options?: AiPromptOptions): AsyncIterable<string> => {
        const req = this.enqueueRequest('promptStreaming', input, undefined, options?.signal);
        return req.getAsyncIterable<string>();
      },
      promptStructured: <T>(
        input: AiPromptInput,
        responseConstraint: object,
        options?: AiPromptOptions,
      ): Promise<T> => {
        const req = this.enqueueRequest(
          'promptStructured',
          input,
          responseConstraint,
          options?.signal,
        );
        return req.getPromise<T>();
      },
      measureContextUsage: (input: AiPromptInput, options?: AiPromptOptions): Promise<number> => {
        const req = this.enqueueRequest('measureContextUsage', input, undefined, options?.signal);
        return req.getPromise<number>();
      },
      append: (input: AiPromptInput, options?: AiPromptOptions): Promise<void> => {
        const req = this.enqueueRequest('append', input, undefined, options?.signal);
        return req.getPromise<void>();
      },
      onContextOverflow: (listener: () => void): (() => void) => {
        overflowListeners.add(listener);
        return () => {
          overflowListeners.delete(listener);
        };
      },
      clone: async (): Promise<AiSession> => {
        const clonedRecord = this.createSessionRecord(onDownloadProgress);
        this.sessions.add(clonedRecord);
        return clonedRecord.session;
      },
      destroy: (): void => {
        record.destroyed = true;
        overflowListeners.clear();
        this.sessions.delete(record);
      },
    };

    if (this.supportsStructuredStreaming) {
      session.promptStructuredStreaming = <T>(
        input: AiPromptInput,
        responseConstraint: object,
        options?: AiPromptOptions,
      ): AsyncIterable<DeepPartial<T>> => {
        const req = this.enqueueRequest(
          'promptStructuredStreaming',
          input,
          responseConstraint,
          options?.signal,
        );
        return req.getAsyncIterable<DeepPartial<T>>();
      };
    }

    if (this.supportsToolCalling) {
      session.promptToolTurn = (
        input: AiToolTurnInput,
        options?: AiPromptOptions,
      ): Promise<AiAgentTurnResult> => {
        const lastMessage = input.messages[input.messages.length - 1];
        const req = this.enqueueRequest(
          'promptToolTurn',
          lastMessage?.content ?? '',
          undefined,
          options?.signal,
          input,
        );
        return req.getPromise<AiAgentTurnResult>();
      };

      if (this.supportsToolTurnStreaming) {
        session.promptToolTurnStreaming = (
          input: AiToolTurnInput,
          options?: AiPromptOptions,
        ): AsyncIterable<AiAgentTurnResult> => {
          const lastMessage = input.messages[input.messages.length - 1];
          const req = this.enqueueRequest(
            'promptToolTurnStreaming',
            lastMessage?.content ?? '',
            undefined,
            options?.signal,
            input,
          );
          return req.getAsyncIterable<AiAgentTurnResult>();
        };
      }
    }

    (record as { session: AiSession }).session = session;
    return record;
  }

  private enqueueRequest(
    method: AiTestRequestMethod,
    input: AiPromptInput,
    schema?: object,
    signal?: AbortSignal,
    toolTurnInput?: AiToolTurnInput,
  ): AiTestRequest {
    const request = new AiTestRequest({
      method,
      input,
      ...(toolTurnInput ? { toolTurnInput } : {}),
      schema,
      signal,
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
