import {
  type AiAgentTurnResult,
  type AiCitation,
  type AiPromptInput,
  type AiPromptOptions,
  type AiSessionOptions,
  type AiToolTurnInput,
  type DeepPartial,
  promptInputToText,
} from '@angular-helpers/ai';
import type { AiTestRequestFlushMetadata, AiTestRequestMethod } from './ai-testing.types';

interface StreamWaiter<T> {
  resolve(result: IteratorResult<T>): void;
  reject(reason?: unknown): void;
}

function createAbortError(signal?: AbortSignal): unknown {
  return signal?.reason ?? new Error('The operation was aborted.');
}

/** @internal */
export interface AiTestRequestInternalOptions {
  readonly method: AiTestRequestMethod;
  readonly input: AiPromptInput;
  readonly toolTurnInput?: AiToolTurnInput;
  readonly schema?: object;
  readonly options?: AiPromptOptions;
  readonly sessionOptions?: Readonly<AiSessionOptions>;
  readonly signal?: AbortSignal;
  readonly providerId?: string;
  readonly onMetadata?: (metadata: AiTestRequestFlushMetadata) => void;
  readonly onSettled: (request: AiTestRequest) => void;
}

/**
 * Pending AI request handle returned by `AiTestingController.expectOne()` and `match()`.
 * Allows tests to deterministically emit chunks, flush responses, complete streams,
 * inject errors, and inspect `AbortSignal` cancellation.
 */
export class AiTestRequest {
  readonly method: AiTestRequestMethod;
  readonly input: AiPromptInput;
  readonly toolTurnInput?: AiToolTurnInput;
  readonly promptText: string;
  readonly schema?: object;
  readonly options?: AiPromptOptions;
  readonly sessionOptions?: Readonly<AiSessionOptions>;
  readonly signal?: AbortSignal;
  readonly providerId?: string;

  private readonly onMetadata?: (metadata: AiTestRequestFlushMetadata) => void;
  private readonly onSettled: (request: AiTestRequest) => void;
  private readonly isStreaming: boolean;

  private _settled = false;
  private _aborted = false;
  private readonly emittedReasoningDeltas: string[] = [];
  private readonly emittedCitations: AiCitation[] = [];

  // Promise-based request state
  private resolvePromise?: (value: unknown) => void;
  private rejectPromise?: (reason?: unknown) => void;
  private readonly pendingPromise?: Promise<unknown>;

  // Streaming request state
  private readonly chunkQueue: unknown[] = [];
  private readonly waiters: StreamWaiter<unknown>[] = [];
  private streamDone = false;
  private hasStreamError = false;
  private streamErrorValue: unknown;
  private readonly abortListener?: () => void;

  /** @internal */
  constructor(options: AiTestRequestInternalOptions) {
    this.method = options.method;
    this.input = options.input;
    this.toolTurnInput = options.toolTurnInput;
    this.promptText = promptInputToText(options.input);
    this.schema = options.schema;
    this.options = options.options;
    this.sessionOptions = options.sessionOptions;
    this.signal = options.signal ?? options.options?.signal;
    this.providerId = options.providerId;
    this.onMetadata = options.onMetadata;
    this.onSettled = options.onSettled;
    this.isStreaming =
      options.method === 'promptStreaming' ||
      options.method === 'promptStructuredStreaming' ||
      options.method === 'promptToolTurnStreaming';

    if (!this.isStreaming) {
      this.pendingPromise = new Promise<unknown>((resolve, reject) => {
        this.resolvePromise = resolve;
        this.rejectPromise = reject;
      });
    }

    if (this.signal) {
      if (this.signal.aborted) {
        this.handleAbort();
      } else {
        this.abortListener = () => this.handleAbort();
        this.signal.addEventListener('abort', this.abortListener, { once: true });
      }
    }
  }

  /** Whether this request's `AbortSignal` has been aborted. */
  get aborted(): boolean {
    return this._aborted || Boolean(this.signal?.aborted);
  }

  /** Whether this request has been flushed, completed, errored, or aborted. */
  get settled(): boolean {
    return this._settled;
  }

  /** @internal */
  getPromise<T>(): Promise<T> {
    return this.pendingPromise as Promise<T>;
  }

  /** @internal */
  getAsyncIterable<T>(): AsyncIterable<T> {
    return {
      [Symbol.asyncIterator]: (): AsyncIterator<T> => ({
        next: (): Promise<IteratorResult<T>> => this.nextStreamResult<T>(),
        return: (): Promise<IteratorResult<T>> => {
          this.markStreamClosed();
          return Promise.resolve({ done: true, value: undefined });
        },
      }),
    };
  }

  /**
   * Resolves a `prompt()`, `measureContextUsage()`, or `append()` request,
   * or emits a final chunk and completes a `promptStreaming()` request.
   */
  flush(response?: string | number, metadata?: AiTestRequestFlushMetadata): void {
    this.assertOpen('flush');

    if (this.method === 'promptStructured' || this.method === 'promptStructuredStreaming') {
      throw new Error(
        `AiTestRequest.flush() cannot be used with "${this.method}". Use flushStructured() instead.`,
      );
    }

    if (this.method === 'promptToolTurn' || this.method === 'promptToolTurnStreaming') {
      throw new Error(
        `AiTestRequest.flush() cannot be used with "${this.method}". Use flushToolTurn() instead.`,
      );
    }

    if (this.method === 'promptStreaming') {
      if (typeof response === 'string' && response.length > 0) {
        this.pushStreamItem(response);
      }
      this.applyMetadata(metadata);
      this.finishStream();
      return;
    }

    if (this.method === 'append') {
      this.applyMetadata(metadata);
      this.markSettled();
      this.resolvePromise?.(undefined);
      return;
    }

    this.applyMetadata(metadata);
    this.markSettled();
    this.resolvePromise?.(response ?? '');
  }

  /**
   * Emits an incremental text chunk for a `promptStreaming()` request without closing the stream.
   * Call `complete()` when finished, or `error()` to fail the stream.
   */
  emitChunk(chunk: string): void {
    this.assertOpen('emitChunk');

    if (this.method !== 'promptStreaming') {
      throw new Error(
        `AiTestRequest.emitChunk() is only supported for "promptStreaming" requests (received "${this.method}").`,
      );
    }

    this.pushStreamItem(chunk);
  }

  /**
   * Emits a progressive partial object for a `promptStructuredStreaming()` request
   * without closing the stream. Call `complete()` or `flushStructured()` when finished.
   */
  emitPartial<T>(partial: DeepPartial<T>): void {
    this.assertOpen('emitPartial');

    if (this.method !== 'promptStructuredStreaming') {
      throw new Error(
        `AiTestRequest.emitPartial() is only supported for "promptStructuredStreaming" requests (received "${this.method}").`,
      );
    }

    this.pushStreamItem(partial);
  }

  /**
   * Emits an incremental reasoning/thinking text delta to `options.onReasoningDelta`
   * without settling the request. Emitted deltas also populate `session.lastTurnReasoning`
   * when the request is flushed or completed unless overridden by explicit flush metadata.
   */
  emitReasoningDelta(delta: string): void {
    this.assertOpen('emitReasoningDelta');
    this.emittedReasoningDeltas.push(delta);
    this.options?.onReasoningDelta?.(delta);
  }

  /**
   * Emits a grounded source citation to `options.onCitation` without settling the request.
   * Emitted citations also populate `session.lastTurnCitations` when the request is flushed
   * or completed unless overridden by explicit flush metadata.
   */
  emitCitation(citation: AiCitation): void {
    this.assertOpen('emitCitation');
    this.emittedCitations.push(citation);
    this.options?.onCitation?.(citation);
  }

  /**
   * Resolves a `promptStructured()` request with `value`, or emits `value` and completes
   * a `promptStructuredStreaming()` request.
   */
  flushStructured<T>(value: T, metadata?: AiTestRequestFlushMetadata): void {
    this.assertOpen('flushStructured');

    if (this.method === 'promptStructuredStreaming') {
      this.pushStreamItem(value);
      this.applyMetadata(metadata);
      this.finishStream();
      return;
    }

    if (this.method !== 'promptStructured') {
      throw new Error(
        `AiTestRequest.flushStructured() is only supported for structured requests (received "${this.method}").`,
      );
    }

    this.applyMetadata(metadata);
    this.markSettled();
    this.resolvePromise?.(value);
  }

  /**
   * Emits a progressive turn snapshot for a `promptToolTurnStreaming()` request
   * without closing the stream. Call `complete()` or `flushToolTurn()` when finished.
   */
  emitToolTurn(partial: AiAgentTurnResult): void {
    this.assertOpen('emitToolTurn');

    if (this.method !== 'promptToolTurnStreaming') {
      throw new Error(
        `AiTestRequest.emitToolTurn() is only supported for "promptToolTurnStreaming" requests (received "${this.method}").`,
      );
    }

    this.pushStreamItem(partial);
  }

  /**
   * Resolves a `promptToolTurn()` request with `result`, or emits `result` and completes
   * a `promptToolTurnStreaming()` request.
   */
  flushToolTurn(result: AiAgentTurnResult, metadata?: AiTestRequestFlushMetadata): void {
    this.assertOpen('flushToolTurn');

    if (this.method === 'promptToolTurnStreaming') {
      this.pushStreamItem(result);
      this.applyMetadata(metadata);
      this.finishStream();
      return;
    }

    if (this.method !== 'promptToolTurn') {
      throw new Error(
        `AiTestRequest.flushToolTurn() is only supported for "promptToolTurn" requests (received "${this.method}").`,
      );
    }

    this.applyMetadata(metadata);
    this.markSettled();
    this.resolvePromise?.(result);
  }

  /**
   * Completes a `promptStreaming()`, `promptStructuredStreaming()`, or `append()` request cleanly.
   */
  complete(metadata?: AiTestRequestFlushMetadata): void {
    this.assertOpen('complete');

    if (this.method === 'append') {
      this.applyMetadata(metadata);
      this.markSettled();
      this.resolvePromise?.(undefined);
      return;
    }

    if (!this.isStreaming) {
      throw new Error(
        `AiTestRequest.complete() is only supported for streaming or append requests (received "${this.method}").`,
      );
    }

    this.applyMetadata(metadata);
    this.finishStream();
  }

  /**
   * Fails the request with `err` (rejecting the promise or throwing inside the async iterator).
   */
  error(err: unknown): void {
    this.assertOpen('error');
    const errorValue = err instanceof Error ? err : new Error(String(err));

    if (this.isStreaming) {
      this.markSettled();
      this.streamDone = true;
      this.hasStreamError = true;
      this.streamErrorValue = errorValue;
      const pendingWaiter = this.waiters.shift();
      if (pendingWaiter) {
        pendingWaiter.reject(errorValue);
      }
      while (this.waiters.length > 0) {
        this.waiters.shift()?.resolve({ done: true, value: undefined });
      }
      return;
    }

    this.markSettled();
    this.rejectPromise?.(errorValue);
  }

  private applyMetadata(metadata?: AiTestRequestFlushMetadata): void {
    const hasEmittedReasoning = this.emittedReasoningDeltas.length > 0;
    const hasEmittedCitations = this.emittedCitations.length > 0;
    if (metadata === undefined && !hasEmittedReasoning && !hasEmittedCitations) {
      return;
    }

    const reasoning =
      metadata?.reasoning !== undefined
        ? metadata.reasoning
        : hasEmittedReasoning
          ? this.emittedReasoningDeltas.join('')
          : undefined;
    const citations =
      metadata?.citations !== undefined
        ? metadata.citations
        : hasEmittedCitations
          ? [...this.emittedCitations]
          : undefined;

    this.onMetadata?.({
      ...metadata,
      ...(reasoning !== undefined ? { reasoning } : {}),
      ...(citations !== undefined ? { citations } : {}),
    });
  }

  private assertOpen(action: string): void {
    if (this._settled) {
      throw new Error(
        `Cannot call ${action}() on an already settled AI request (${this.method}: "${this.promptText}").`,
      );
    }
  }

  private handleAbort(): void {
    this._aborted = true;
    if (this._settled) {
      return;
    }
    this.markSettled();
    if (this.isStreaming) {
      this.streamDone = true;
      while (this.waiters.length > 0) {
        this.waiters.shift()?.resolve({ done: true, value: undefined });
      }
    } else {
      this.rejectPromise?.(createAbortError(this.signal));
    }
  }

  private markStreamClosed(): void {
    if (!this._settled) {
      this.markSettled();
    }
    this.streamDone = true;
    while (this.waiters.length > 0) {
      this.waiters.shift()?.resolve({ done: true, value: undefined });
    }
  }

  private markSettled(): void {
    if (this._settled) {
      return;
    }
    this._settled = true;
    if (this.signal && this.abortListener) {
      this.signal.removeEventListener('abort', this.abortListener);
    }
    this.onSettled(this);
  }

  private pushStreamItem(item: unknown): void {
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter.resolve({ done: false, value: item });
      return;
    }
    this.chunkQueue.push(item);
  }

  private finishStream(): void {
    this.markSettled();
    this.streamDone = true;
    while (this.waiters.length > 0) {
      this.waiters.shift()?.resolve({ done: true, value: undefined });
    }
  }

  private nextStreamResult<T>(): Promise<IteratorResult<T>> {
    if (this.chunkQueue.length > 0) {
      const value = this.chunkQueue.shift() as T;
      return Promise.resolve({ done: false, value });
    }

    if (this.hasStreamError) {
      const err = this.streamErrorValue;
      this.hasStreamError = false;
      this.streamErrorValue = undefined;
      return Promise.reject(err);
    }

    if (this.streamDone) {
      return Promise.resolve({ done: true, value: undefined });
    }

    return new Promise<IteratorResult<T>>((resolve, reject) => {
      this.waiters.push({
        resolve: resolve as (result: IteratorResult<unknown>) => void,
        reject,
      });
    });
  }
}
