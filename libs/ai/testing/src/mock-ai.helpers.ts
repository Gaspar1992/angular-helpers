import type {
  AiAgentTurnResult,
  AiAvailability,
  AiAvailabilityOptions,
  AiPromptInput,
  AiPromptOptions,
  AiSession,
  AiSessionOptions,
  AiToolTurnInput,
  DeepPartial,
} from '@angular-helpers/ai';
import type {
  MockAiProvider,
  MockAiProviderOptions,
  MockAiSession,
  MockAiSessionCall,
  MockAiSessionOptions,
} from './ai-testing.types';

async function* yieldItems<T>(items: readonly T[]): AsyncIterable<T> {
  for (const item of items) {
    yield item;
  }
}

/**
 * Creates a test-runner-agnostic mock `AiSession` with zero Vitest, Jest, or Jasmine coupling.
 * Records all method invocations in `calls` and tracks lifecycle state via `destroyed` / `destroyCount`.
 */
export function createMockAiSession(options: MockAiSessionOptions = {}): MockAiSession {
  const {
    promptResponse = 'Mock reply',
    streamChunks = ['Hello ', 'world'],
    structuredResponse = { ok: true },
    structuredStreamPartials,
    toolTurnResponse,
    toolTurnStream,
    prompt: promptOverride,
    promptStreaming: promptStreamingOverride,
    promptStructured: promptStructuredOverride,
    promptStructuredStreaming: promptStructuredStreamingOverride,
    promptToolTurn: promptToolTurnOverride,
    promptToolTurnStreaming: promptToolTurnStreamingOverride,
    measureContextUsage: measureContextUsageOverride,
    append: appendOverride,
    onContextOverflow: onContextOverflowOverride,
    clone: cloneOverride,
    destroy: destroyOverride,
    contextUsage,
    contextWindow,
    lastTurnUsage,
    cumulativeUsage,
    inputTokens,
    outputTokens,
    totalTokens,
    finishReason,
    lastTurnReasoning,
    lastTurnCitations,
    reasoningDeltas,
    citations,
  } = options;

  const calls: MockAiSessionCall[] = [];
  let destroyed = false;
  let destroyCount = 0;

  const resolvedLastTurnReasoning =
    lastTurnReasoning !== undefined
      ? lastTurnReasoning
      : reasoningDeltas && reasoningDeltas.length > 0
        ? reasoningDeltas.join('')
        : undefined;
  const resolvedLastTurnCitations =
    lastTurnCitations !== undefined
      ? [...lastTurnCitations]
      : citations && citations.length > 0
        ? [...citations]
        : undefined;

  const hasCallbacksToDispatch =
    (reasoningDeltas !== undefined && reasoningDeltas.length > 0) ||
    (citations !== undefined && citations.length > 0);

  function dispatchReasoningDeltas(promptOptions?: AiPromptOptions): void {
    if (reasoningDeltas && promptOptions?.onReasoningDelta) {
      for (const delta of reasoningDeltas) {
        promptOptions.onReasoningDelta(delta);
      }
    }
  }

  function dispatchCitations(promptOptions?: AiPromptOptions): void {
    if (citations && promptOptions?.onCitation) {
      for (const citation of citations) {
        promptOptions.onCitation(citation);
      }
    }
  }

  function dispatchReasoningAndCitations(promptOptions?: AiPromptOptions): void {
    dispatchReasoningDeltas(promptOptions);
    dispatchCitations(promptOptions);
  }

  async function* yieldWithCallbacks<T>(
    source: readonly T[] | AsyncIterable<T>,
    promptOptions?: AiPromptOptions,
  ): AsyncIterable<T> {
    dispatchReasoningDeltas(promptOptions);
    if (Array.isArray(source)) {
      for (const item of source) {
        yield item;
      }
    } else {
      for await (const item of source) {
        yield item;
      }
    }
    dispatchCitations(promptOptions);
  }

  const session: MockAiSession = {
    ...(contextUsage !== undefined ? { contextUsage } : {}),
    ...(contextWindow !== undefined ? { contextWindow } : {}),
    ...(lastTurnUsage !== undefined ? { lastTurnUsage } : {}),
    ...(cumulativeUsage !== undefined ? { cumulativeUsage } : {}),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(finishReason !== undefined ? { finishReason } : {}),
    ...(resolvedLastTurnReasoning !== undefined
      ? { lastTurnReasoning: resolvedLastTurnReasoning }
      : {}),
    ...(resolvedLastTurnCitations !== undefined
      ? { lastTurnCitations: resolvedLastTurnCitations }
      : {}),
    get destroyed(): boolean {
      return destroyed;
    },
    get destroyCount(): number {
      return destroyCount;
    },
    get calls(): readonly MockAiSessionCall[] {
      return calls;
    },
    prompt: async (input: AiPromptInput, promptOptions?: AiPromptOptions): Promise<string> => {
      calls.push({ method: 'prompt', input, options: promptOptions });
      if (promptOverride) {
        return promptOverride(input, promptOptions);
      }
      dispatchReasoningAndCitations(promptOptions);
      if (typeof promptResponse === 'function') {
        return promptResponse(input, promptOptions);
      }
      return promptResponse;
    },
    promptStreaming: (
      input: AiPromptInput,
      promptOptions?: AiPromptOptions,
    ): AsyncIterable<string> => {
      calls.push({ method: 'promptStreaming', input, options: promptOptions });
      if (promptStreamingOverride) {
        return promptStreamingOverride(input, promptOptions);
      }
      if (typeof streamChunks === 'function') {
        const iterable = streamChunks(input, promptOptions);
        return hasCallbacksToDispatch ? yieldWithCallbacks(iterable, promptOptions) : iterable;
      }
      return hasCallbacksToDispatch
        ? yieldWithCallbacks(streamChunks, promptOptions)
        : yieldItems(streamChunks);
    },
    promptStructured: async <T>(
      input: AiPromptInput,
      responseConstraint: object,
      promptOptions?: AiPromptOptions,
    ): Promise<T> => {
      calls.push({
        method: 'promptStructured',
        input,
        schema: responseConstraint,
        options: promptOptions,
      });
      if (promptStructuredOverride) {
        return promptStructuredOverride<T>(input, responseConstraint, promptOptions);
      }
      dispatchReasoningAndCitations(promptOptions);
      if (typeof structuredResponse === 'function') {
        return (await structuredResponse(input, responseConstraint, promptOptions)) as T;
      }
      return structuredResponse as T;
    },
    destroy: (): void => {
      destroyed = true;
      destroyCount += 1;
      calls.push({ method: 'destroy' });
      destroyOverride?.();
    },
  };

  if (promptStructuredStreamingOverride || structuredStreamPartials !== undefined) {
    session.promptStructuredStreaming = <T>(
      input: AiPromptInput,
      responseConstraint: object,
      promptOptions?: AiPromptOptions,
    ): AsyncIterable<DeepPartial<T>> => {
      calls.push({
        method: 'promptStructuredStreaming',
        input,
        schema: responseConstraint,
        options: promptOptions,
      });
      if (promptStructuredStreamingOverride) {
        return promptStructuredStreamingOverride<T>(input, responseConstraint, promptOptions);
      }
      if (typeof structuredStreamPartials === 'function') {
        const iterable = structuredStreamPartials(
          input,
          responseConstraint,
          promptOptions,
        ) as AsyncIterable<DeepPartial<T>>;
        return hasCallbacksToDispatch ? yieldWithCallbacks(iterable, promptOptions) : iterable;
      }
      const partials = structuredStreamPartials as readonly DeepPartial<T>[];
      return hasCallbacksToDispatch
        ? yieldWithCallbacks(partials, promptOptions)
        : yieldItems(partials);
    };
  }

  if (promptToolTurnOverride || toolTurnResponse !== undefined) {
    session.promptToolTurn = async (
      input: AiToolTurnInput,
      promptOptions?: AiPromptOptions,
    ): Promise<AiAgentTurnResult> => {
      calls.push({
        method: 'promptToolTurn',
        toolTurnInput: input,
        options: promptOptions,
      });
      if (promptToolTurnOverride) {
        return promptToolTurnOverride(input, promptOptions);
      }
      dispatchReasoningAndCitations(promptOptions);
      if (typeof toolTurnResponse === 'function') {
        return toolTurnResponse(input, promptOptions);
      }
      return toolTurnResponse as AiAgentTurnResult;
    };
  }

  if (promptToolTurnStreamingOverride || toolTurnStream !== undefined) {
    session.promptToolTurnStreaming = (
      input: AiToolTurnInput,
      promptOptions?: AiPromptOptions,
    ): AsyncIterable<AiAgentTurnResult> => {
      calls.push({
        method: 'promptToolTurnStreaming',
        toolTurnInput: input,
        options: promptOptions,
      });
      if (promptToolTurnStreamingOverride) {
        return promptToolTurnStreamingOverride(input, promptOptions);
      }
      if (typeof toolTurnStream === 'function') {
        const iterable = toolTurnStream(input, promptOptions);
        return hasCallbacksToDispatch ? yieldWithCallbacks(iterable, promptOptions) : iterable;
      }
      const stream = toolTurnStream as readonly AiAgentTurnResult[];
      return hasCallbacksToDispatch
        ? yieldWithCallbacks(stream, promptOptions)
        : yieldItems(stream);
    };
  }

  if (measureContextUsageOverride) {
    session.measureContextUsage = (input: AiPromptInput, promptOptions?: AiPromptOptions) => {
      calls.push({ method: 'measureContextUsage', input, options: promptOptions });
      return measureContextUsageOverride(input, promptOptions);
    };
  }

  if (appendOverride) {
    session.append = (input: AiPromptInput, promptOptions?: AiPromptOptions) => {
      calls.push({ method: 'append', input, options: promptOptions });
      return appendOverride(input, promptOptions);
    };
  }

  if (onContextOverflowOverride) {
    session.onContextOverflow = onContextOverflowOverride;
  }

  if (cloneOverride) {
    session.clone = (promptOptions?: AiPromptOptions) => {
      calls.push({ method: 'clone', options: promptOptions });
      return cloneOverride(promptOptions);
    };
  }

  return session;
}

/**
 * Creates a test-runner-agnostic mock `AiProvider` with zero Vitest, Jest, or Jasmine coupling.
 * Records all `availability()` and `createSession()` calls and supports dynamic availability updates.
 */
export function createMockAiProvider(options: MockAiProviderOptions = {}): MockAiProvider {
  const {
    id,
    model,
    kind = 'fallback',
    availability: initialAvailability = 'available',
    session: sessionOption,
    downloadProgressSteps,
    createSession: createSessionOverride,
  } = options;

  let currentAvailability:
    | AiAvailability
    | ((opts?: AiAvailabilityOptions) => AiAvailability | Promise<AiAvailability>) =
    initialAvailability;

  const availabilityCalls: (AiAvailabilityOptions | undefined)[] = [];
  const createSessionCalls: AiSessionOptions[] = [];

  return {
    ...(id !== undefined ? { id } : {}),
    ...(model !== undefined ? { model } : {}),
    kind,
    get availabilityCalls(): readonly (AiAvailabilityOptions | undefined)[] {
      return availabilityCalls;
    },
    get createSessionCalls(): readonly AiSessionOptions[] {
      return createSessionCalls;
    },
    setAvailability(next: AiAvailability): void {
      currentAvailability = next;
    },
    availability: async (availabilityOptions?: AiAvailabilityOptions): Promise<AiAvailability> => {
      availabilityCalls.push(availabilityOptions);
      if (typeof currentAvailability === 'function') {
        return currentAvailability(availabilityOptions);
      }
      return currentAvailability;
    },
    createSession: async (
      sessionOptions: AiSessionOptions,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiSession> => {
      createSessionCalls.push(sessionOptions);
      if (downloadProgressSteps && onDownloadProgress) {
        for (const step of downloadProgressSteps) {
          onDownloadProgress(step);
        }
      }
      if (createSessionOverride) {
        return createSessionOverride(sessionOptions, onDownloadProgress);
      }
      if (typeof sessionOption === 'function') {
        return sessionOption(sessionOptions, onDownloadProgress);
      }
      return sessionOption ?? createMockAiSession();
    },
  };
}
