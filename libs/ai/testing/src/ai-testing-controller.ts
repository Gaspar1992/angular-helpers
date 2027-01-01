import { Injectable, InjectionToken, inject } from '@angular/core';
import type {
  AiAgentTurnResult,
  AiAvailability,
  AiCitation,
  AiCumulativeUsage,
  AiFinishReason,
  AiPromptInput,
  AiPromptOptions,
  AiProvider,
  AiSession,
  AiSessionOptions,
  AiToolTurnInput,
  AiTurnUsage,
  DeepPartial,
} from '@angular-helpers/ai';
import { AiTestRequest } from './ai-test-request';
import type {
  AiTestingConfig,
  AiTestRequestFlushMetadata,
  AiTestRequestMatcher,
  AiTestRequestMethod,
} from './ai-testing.types';

/** @internal */
export const AI_TESTING_CONFIG = new InjectionToken<AiTestingConfig>('AI_TESTING_CONFIG');

interface TestingProviderState {
  readonly id: string;
  readonly kind: 'built-in' | 'fallback';
  readonly model?: string;
  availability: AiAvailability;
  contextUsage?: number;
  contextWindow?: number;
  readonly supportsStructuredStreaming: boolean;
  readonly supportsToolCalling: boolean;
  readonly supportsToolTurnStreaming: boolean;
  readonly deferSessionCreation: boolean;
  readonly queuedDownloadProgress: number[];
}

interface ActiveSessionRecord {
  readonly providerId: string;
  readonly sessionOptions: Readonly<AiSessionOptions>;
  readonly session: AiSession;
  readonly onDownloadProgress?: (percent: number) => void;
  readonly overflowListeners: Set<() => void>;
  contextUsage?: number;
  contextWindow?: number;
  lastTurnUsage?: AiTurnUsage;
  cumulativeUsage?: AiCumulativeUsage;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  finishReason?: AiFinishReason;
  lastTurnReasoning?: string;
  lastTurnCitations?: readonly AiCitation[];
  destroyed: boolean;
}

interface DeferredSessionCreation {
  readonly providerId: string;
  readonly record: ActiveSessionRecord;
  resolve(session: AiSession): void;
  reject(reason?: unknown): void;
}

function normalizeError(err: unknown): unknown {
  if (
    err instanceof Error ||
    (typeof DOMException !== 'undefined' && err instanceof DOMException)
  ) {
    return err;
  }
  return new Error(String(err));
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
  if (matcher.providerId !== undefined && request.providerId !== matcher.providerId) {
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
  if (matcher.providerId !== undefined) {
    parts.push(`providerId=${matcher.providerId}`);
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
  private readonly defaultProviderId: string;
  private readonly providerStates = new Map<string, TestingProviderState>();

  private readonly unmatchedRequests: AiTestRequest[] = [];
  private readonly unsettledRequests = new Set<AiTestRequest>();
  private readonly sessions = new Set<ActiveSessionRecord>();
  private readonly deferredSessions: DeferredSessionCreation[] = [];

  constructor() {
    const config = inject(AI_TESTING_CONFIG, { optional: true }) ?? {};
    const defaultAvailability = config.availability ?? 'available';
    const defaultKind = config.providerKind ?? 'fallback';
    const defaultStructuredStreaming = config.supportsStructuredStreaming ?? true;
    const defaultToolCalling = config.supportsToolCalling ?? true;
    const defaultToolTurnStreaming = config.supportsToolTurnStreaming ?? true;
    const defaultDefer = config.deferSessionCreation ?? false;

    if (config.providers && config.providers.length > 0) {
      this.defaultProviderId = config.providers[0].id;
      for (const entry of config.providers) {
        this.providerStates.set(entry.id, {
          id: entry.id,
          kind: entry.kind ?? 'fallback',
          model: entry.model ?? config.model,
          availability: entry.availability ?? defaultAvailability,
          contextUsage: entry.contextUsage ?? config.contextUsage,
          contextWindow: entry.contextWindow ?? config.contextWindow,
          supportsStructuredStreaming:
            entry.supportsStructuredStreaming ?? defaultStructuredStreaming,
          supportsToolCalling: entry.supportsToolCalling ?? defaultToolCalling,
          supportsToolTurnStreaming: entry.supportsToolTurnStreaming ?? defaultToolTurnStreaming,
          deferSessionCreation: entry.deferSessionCreation ?? defaultDefer,
          queuedDownloadProgress: [],
        });
      }
    } else {
      this.defaultProviderId = defaultKind;
      this.providerStates.set(defaultKind, {
        id: defaultKind,
        kind: defaultKind,
        model: config.model,
        availability: defaultAvailability,
        contextUsage: config.contextUsage,
        contextWindow: config.contextWindow,
        supportsStructuredStreaming: defaultStructuredStreaming,
        supportsToolCalling: defaultToolCalling,
        supportsToolTurnStreaming: defaultToolTurnStreaming,
        deferSessionCreation: defaultDefer,
        queuedDownloadProgress: [],
      });
    }
  }

  /**
   * Updates the availability returned by subsequent `provider.availability()` probes.
   * Pass `providerId` to target a specific provider in multi-provider setups; omit to update all.
   */
  setAvailability(availability: AiAvailability, providerId?: string): void {
    if (providerId !== undefined) {
      this.requireProviderState(providerId).availability = availability;
      return;
    }
    for (const state of this.providerStates.values()) {
      state.availability = availability;
    }
  }

  /**
   * Emits a model download progress percentage (`0`–`100`) to active or pending session
   * creation listeners. When `deferSessionCreation` is enabled and `percent >= 100`,
   * pending `createSession()` calls are automatically resolved.
   * Pass `providerId` to target a specific provider in multi-provider setups.
   */
  emitDownloadProgress(percent: number, providerId?: string): void {
    if (providerId !== undefined) {
      this.requireProviderState(providerId);
    }

    const matchingDeferred = this.deferredSessions.filter(
      (deferred) => providerId === undefined || deferred.providerId === providerId,
    );
    if (matchingDeferred.length > 0) {
      for (const deferred of matchingDeferred) {
        deferred.record.onDownloadProgress?.(percent);
      }
      if (percent >= 100) {
        this.flushSession(providerId);
      }
      return;
    }

    const activeRecords = [...this.sessions].filter(
      (record) =>
        !record.destroyed && (providerId === undefined || record.providerId === providerId),
    );
    if (activeRecords.length > 0) {
      for (const record of activeRecords) {
        record.onDownloadProgress?.(percent);
      }
      return;
    }

    if (providerId !== undefined) {
      this.requireProviderState(providerId).queuedDownloadProgress.push(percent);
      return;
    }
    for (const state of this.providerStates.values()) {
      state.queuedDownloadProgress.push(percent);
    }
  }

  /**
   * Resolves any pending deferred `createSession()` calls immediately.
   * Pass `providerId` to resolve only deferred sessions for a specific provider.
   */
  flushSession(providerId?: string): void {
    if (providerId !== undefined) {
      this.requireProviderState(providerId);
    }

    const toResolve = this.extractDeferredSessions(providerId);
    for (const deferred of toResolve) {
      this.sessions.add(deferred.record);
      deferred.resolve(deferred.record.session);
    }
  }

  /**
   * Rejects any pending deferred `createSession()` calls with `error`, enabling deterministic
   * testing of `createAiSessionWithFailover()` and session creation error paths.
   * Pass `providerId` to reject only deferred sessions for a specific provider.
   */
  rejectSession(error: unknown, providerId?: string): void {
    if (providerId !== undefined) {
      this.requireProviderState(providerId);
    }

    const errorValue = normalizeError(error);
    const toReject = this.extractDeferredSessions(providerId);
    for (const deferred of toReject) {
      deferred.reject(errorValue);
    }
  }

  /**
   * Updates `contextUsage` (and optionally `contextWindow`) on all active testing sessions
   * as well as future sessions created by this controller.
   */
  setContextUsage(usage: number | undefined, window?: number | undefined): void {
    const hasWindow = arguments.length >= 2;
    for (const state of this.providerStates.values()) {
      state.contextUsage = usage;
      if (hasWindow) {
        state.contextWindow = window;
      }
    }
    for (const record of this.sessions) {
      if (!record.destroyed) {
        record.contextUsage = usage;
        if (hasWindow) {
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
  createTestingProvider(providerId?: string): AiProvider {
    const state = this.requireProviderState(providerId ?? this.defaultProviderId);
    return {
      id: state.id,
      ...(state.model !== undefined ? { model: state.model } : {}),
      kind: state.kind,
      availability: async () => state.availability,
      createSession: async (
        options: AiSessionOptions = {},
        onDownloadProgress?: (percent: number) => void,
      ): Promise<AiSession> => {
        const record = this.createSessionRecord(state, { ...options }, onDownloadProgress);

        if (state.queuedDownloadProgress.length > 0 && onDownloadProgress) {
          const steps = state.queuedDownloadProgress.splice(0);
          for (const step of steps) {
            onDownloadProgress(step);
          }
        }

        if (state.deferSessionCreation) {
          return new Promise<AiSession>((resolve, reject) => {
            this.deferredSessions.push({
              providerId: state.id,
              record,
              resolve,
              reject,
            });
          });
        }

        this.sessions.add(record);
        return record.session;
      },
    };
  }

  private requireProviderState(providerId: string): TestingProviderState {
    const state = this.providerStates.get(providerId);
    if (!state) {
      throw new Error(`Unknown AI testing provider "${providerId}".`);
    }
    return state;
  }

  private extractDeferredSessions(providerId?: string): DeferredSessionCreation[] {
    if (providerId === undefined) {
      return this.deferredSessions.splice(0);
    }
    const matched: DeferredSessionCreation[] = [];
    for (let i = this.deferredSessions.length - 1; i >= 0; i -= 1) {
      if (this.deferredSessions[i].providerId === providerId) {
        matched.unshift(this.deferredSessions[i]);
        this.deferredSessions.splice(i, 1);
      }
    }
    return matched;
  }

  private createSessionRecord(
    state: TestingProviderState,
    sessionOptions: Readonly<AiSessionOptions>,
    onDownloadProgress?: (percent: number) => void,
  ): ActiveSessionRecord {
    const overflowListeners = new Set<() => void>();

    const record: ActiveSessionRecord = {
      providerId: state.id,
      sessionOptions,
      session: undefined as unknown as AiSession,
      onDownloadProgress,
      overflowListeners,
      contextUsage: state.contextUsage,
      contextWindow: state.contextWindow,
      destroyed: false,
    };

    const session: AiSession = {
      get contextUsage(): number | undefined {
        return record.contextUsage;
      },
      get contextWindow(): number | undefined {
        return record.contextWindow;
      },
      get lastTurnUsage(): AiTurnUsage | undefined {
        return record.lastTurnUsage;
      },
      get cumulativeUsage(): AiCumulativeUsage | undefined {
        return record.cumulativeUsage;
      },
      get inputTokens(): number | undefined {
        return record.inputTokens;
      },
      get outputTokens(): number | undefined {
        return record.outputTokens;
      },
      get totalTokens(): number | undefined {
        return record.totalTokens;
      },
      get finishReason(): AiFinishReason | undefined {
        return record.finishReason;
      },
      get lastTurnReasoning(): string | undefined {
        return record.lastTurnReasoning;
      },
      get lastTurnCitations(): readonly AiCitation[] | undefined {
        return record.lastTurnCitations;
      },
      prompt: (input: AiPromptInput, options?: AiPromptOptions): Promise<string> => {
        const req = this.enqueueRequest('prompt', input, record, undefined, options);
        return req.getPromise<string>();
      },
      promptStreaming: (input: AiPromptInput, options?: AiPromptOptions): AsyncIterable<string> => {
        const req = this.enqueueRequest('promptStreaming', input, record, undefined, options);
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
          record,
          responseConstraint,
          options,
        );
        return req.getPromise<T>();
      },
      measureContextUsage: (input: AiPromptInput, options?: AiPromptOptions): Promise<number> => {
        const req = this.enqueueRequest('measureContextUsage', input, record, undefined, options);
        return req.getPromise<number>();
      },
      append: (input: AiPromptInput, options?: AiPromptOptions): Promise<void> => {
        const req = this.enqueueRequest('append', input, record, undefined, options);
        return req.getPromise<void>();
      },
      onContextOverflow: (listener: () => void): (() => void) => {
        overflowListeners.add(listener);
        return () => {
          overflowListeners.delete(listener);
        };
      },
      clone: async (): Promise<AiSession> => {
        const clonedRecord = this.createSessionRecord(
          state,
          { ...record.sessionOptions },
          onDownloadProgress,
        );
        this.sessions.add(clonedRecord);
        return clonedRecord.session;
      },
      destroy: (): void => {
        record.destroyed = true;
        overflowListeners.clear();
        this.sessions.delete(record);
      },
    };

    if (state.supportsStructuredStreaming) {
      session.promptStructuredStreaming = <T>(
        input: AiPromptInput,
        responseConstraint: object,
        options?: AiPromptOptions,
      ): AsyncIterable<DeepPartial<T>> => {
        const req = this.enqueueRequest(
          'promptStructuredStreaming',
          input,
          record,
          responseConstraint,
          options,
        );
        return req.getAsyncIterable<DeepPartial<T>>();
      };
    }

    if (state.supportsToolCalling) {
      session.promptToolTurn = (
        input: AiToolTurnInput,
        options?: AiPromptOptions,
      ): Promise<AiAgentTurnResult> => {
        const lastMessage = input.messages[input.messages.length - 1];
        const req = this.enqueueRequest(
          'promptToolTurn',
          lastMessage?.content ?? '',
          record,
          undefined,
          options,
          input,
        );
        return req.getPromise<AiAgentTurnResult>();
      };

      if (state.supportsToolTurnStreaming) {
        session.promptToolTurnStreaming = (
          input: AiToolTurnInput,
          options?: AiPromptOptions,
        ): AsyncIterable<AiAgentTurnResult> => {
          const lastMessage = input.messages[input.messages.length - 1];
          const req = this.enqueueRequest(
            'promptToolTurnStreaming',
            lastMessage?.content ?? '',
            record,
            undefined,
            options,
            input,
          );
          return req.getAsyncIterable<AiAgentTurnResult>();
        };
      }
    }

    (record as { session: AiSession }).session = session;
    return record;
  }

  private applyTurnMetadata(
    record: ActiveSessionRecord,
    metadata: AiTestRequestFlushMetadata,
  ): void {
    const inputTokens = metadata.usage?.inputTokens ?? metadata.inputTokens;
    const outputTokens = metadata.usage?.outputTokens ?? metadata.outputTokens;
    const totalTokens =
      metadata.usage?.totalTokens ??
      metadata.totalTokens ??
      (inputTokens !== undefined && outputTokens !== undefined
        ? inputTokens + outputTokens
        : undefined);

    const hasTurnUsage =
      metadata.usage !== undefined ||
      inputTokens !== undefined ||
      outputTokens !== undefined ||
      totalTokens !== undefined;

    if (hasTurnUsage) {
      const turnUsage: AiTurnUsage = {
        ...metadata.usage,
        ...(inputTokens !== undefined ? { inputTokens } : {}),
        ...(outputTokens !== undefined ? { outputTokens } : {}),
        ...(totalTokens !== undefined ? { totalTokens } : {}),
      };
      record.lastTurnUsage = turnUsage;
      record.inputTokens = inputTokens;
      record.outputTokens = outputTokens;
      record.totalTokens = totalTokens;

      const prev = record.cumulativeUsage;
      record.cumulativeUsage = {
        inputTokens: (prev?.inputTokens ?? 0) + (inputTokens ?? 0),
        outputTokens: (prev?.outputTokens ?? 0) + (outputTokens ?? 0),
        totalTokens: (prev?.totalTokens ?? 0) + (totalTokens ?? 0),
        turnCount: (prev?.turnCount ?? 0) + 1,
      };
    }

    if (metadata.finishReason !== undefined) {
      record.finishReason = metadata.finishReason;
    }

    if (metadata.contextUsage !== undefined) {
      record.contextUsage = metadata.contextUsage;
    }

    if (metadata.contextWindow !== undefined) {
      record.contextWindow = metadata.contextWindow;
    }

    if (metadata.reasoning !== undefined) {
      record.lastTurnReasoning = metadata.reasoning;
    }

    if (metadata.citations !== undefined) {
      record.lastTurnCitations = [...metadata.citations];
    }
  }

  private enqueueRequest(
    method: AiTestRequestMethod,
    input: AiPromptInput,
    record: ActiveSessionRecord,
    schema?: object,
    options?: AiPromptOptions,
    toolTurnInput?: AiToolTurnInput,
  ): AiTestRequest {
    const request = new AiTestRequest({
      method,
      input,
      providerId: record.providerId,
      ...(toolTurnInput ? { toolTurnInput } : {}),
      schema,
      ...(options !== undefined ? { options } : {}),
      sessionOptions: record.sessionOptions,
      signal: options?.signal,
      onMetadata: (metadata) => {
        this.applyTurnMetadata(record, metadata);
      },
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
