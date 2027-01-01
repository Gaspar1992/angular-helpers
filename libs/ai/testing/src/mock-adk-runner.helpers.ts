import type {
  MockAdkEventScript,
  MockAdkRunAsyncParams,
  MockAdkRunEphemeralParams,
  MockAdkRunner,
  MockAdkRunnerCall,
  MockAdkRunnerOptions,
} from './ai-testing.types';

function normalizeError(err: unknown): unknown {
  if (
    err instanceof Error ||
    (typeof DOMException !== 'undefined' && err instanceof DOMException)
  ) {
    return err;
  }
  return new Error(String(err));
}

function isAsyncIterable<T>(value: unknown): value is AsyncIterable<T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === 'function'
  );
}

/**
 * Creates a test-runner-agnostic mock `AdkRunnerLike` with zero Vitest, Jest, or Jasmine
 * coupling and zero runtime `@google/adk` imports.
 *
 * Records all `runAsync()` and `runEphemeral()` invocations and replays deterministic
 * scripted `AdkEvent` sequences.
 */
export function createMockAdkRunner<TEvent = never>(
  options: MockAdkRunnerOptions<TEvent> = {},
): MockAdkRunner<TEvent> {
  const {
    events: defaultEvents = [],
    runAsyncEvents,
    runEphemeralEvents,
    eventQueue: initialEventQueue,
    error: initialError,
  } = options;

  const calls: MockAdkRunnerCall[] = [];
  const runAsyncCalls: MockAdkRunAsyncParams[] = [];
  const runEphemeralCalls: MockAdkRunEphemeralParams[] = [];
  const queue: (readonly TEvent[])[] = initialEventQueue
    ? initialEventQueue.map((seq) => seq.slice())
    : [];

  let currentError: unknown = initialError;

  async function* replay<Params>(
    params: Params,
    methodScript: MockAdkEventScript<Params, TEvent> | undefined,
  ): AsyncGenerator<TEvent, void, undefined> {
    if (currentError !== undefined && currentError !== null) {
      throw normalizeError(currentError);
    }

    if (queue.length > 0) {
      const queued = queue.shift() ?? [];
      for (const event of queued) {
        yield event;
      }
      return;
    }

    const script = methodScript ?? (defaultEvents as MockAdkEventScript<Params, TEvent>);
    const resolved = typeof script === 'function' ? script(params) : script;

    if (isAsyncIterable<TEvent>(resolved)) {
      for await (const event of resolved) {
        yield event;
      }
      return;
    }

    for (const event of resolved) {
      yield event;
    }
  }

  return {
    get calls(): readonly MockAdkRunnerCall[] {
      return calls;
    },
    get runAsyncCalls(): readonly MockAdkRunAsyncParams[] {
      return runAsyncCalls;
    },
    get runEphemeralCalls(): readonly MockAdkRunEphemeralParams[] {
      return runEphemeralCalls;
    },
    enqueueEvents(events: readonly TEvent[]): void {
      queue.push(events.slice());
    },
    setError(error: unknown): void {
      currentError = error;
    },
    reset(): void {
      calls.length = 0;
      runAsyncCalls.length = 0;
      runEphemeralCalls.length = 0;
      queue.length = 0;
    },
    runAsync(params: MockAdkRunAsyncParams): AsyncGenerator<TEvent, void, undefined> {
      calls.push({ method: 'runAsync', params });
      runAsyncCalls.push(params);
      return replay(params, runAsyncEvents);
    },
    runEphemeral(params: MockAdkRunEphemeralParams): AsyncGenerator<TEvent, void, undefined> {
      calls.push({ method: 'runEphemeral', params });
      runEphemeralCalls.push(params);
      return replay(params, runEphemeralEvents);
    },
  };
}
