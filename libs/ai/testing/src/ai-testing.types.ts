import type {
  AiAgentTurnResult,
  AiAvailability,
  AiAvailabilityOptions,
  AiPromptInput,
  AiPromptOptions,
  AiProvider,
  AiProviderKind,
  AiSession,
  AiSessionOptions,
  AiToolTurnInput,
  DeepPartial,
} from '@angular-helpers/ai';
import type { AiTestRequest } from './ai-test-request';

/** AI session method intercepted by `AiTestingController`. */
export type AiTestRequestMethod =
  | 'prompt'
  | 'promptStreaming'
  | 'promptStructured'
  | 'promptStructuredStreaming'
  | 'promptToolTurn'
  | 'promptToolTurnStreaming'
  | 'measureContextUsage'
  | 'append';

/** Object matcher for filtering pending AI requests in `AiTestingController`. */
export interface AiTestRequestMatchObject {
  readonly method?: AiTestRequestMethod;
  readonly input?: string | RegExp;
  readonly schema?: object;
}

/** Matcher accepted by `AiTestingController.expectOne()`, `expectNone()`, and `match()`. */
export type AiTestRequestMatcher =
  | string
  | RegExp
  | AiTestRequestMatchObject
  | ((request: AiTestRequest) => boolean);

/** Configuration options for `provideAiTesting()`. */
export interface AiTestingConfig {
  /** Initial availability reported by the testing provider (defaults to `'available'`). */
  readonly availability?: AiAvailability;
  /**
   * Provider token registered in DI: `'fallback'` registers `AI_FALLBACK_PROVIDER` (default),
   * while `'built-in'` registers `AI_BUILT_IN_PROVIDER`.
   */
  readonly providerKind?: Exclude<AiProviderKind, 'none'>;
  /** Initial `contextUsage` exposed on created testing sessions. */
  readonly contextUsage?: number;
  /** Initial `contextWindow` exposed on created testing sessions. */
  readonly contextWindow?: number;
  /**
   * Whether created testing sessions implement `promptStructuredStreaming()`
   * (defaults to `true`). Set to `false` to test fallback to `promptStructured()`.
   */
  readonly supportsStructuredStreaming?: boolean;
  /**
   * Whether created testing sessions implement `promptToolTurn()` and `promptToolTurnStreaming()`
   * (defaults to `true`). Set to `false` to test fallback to `promptStructured()`.
   */
  readonly supportsToolCalling?: boolean;
  /**
   * Whether created testing sessions implement `promptToolTurnStreaming()` when
   * `supportsToolCalling` is enabled (defaults to `true`). Set to `false` to test
   * fallback to non-streaming `promptToolTurn()`.
   */
  readonly supportsToolTurnStreaming?: boolean;
  /**
   * When `true`, `createSession()` remains pending until `controller.flushSession()`
   * or `controller.emitDownloadProgress(100)` is called. Defaults to `false`.
   */
  readonly deferSessionCreation?: boolean;
}

/** Recorded call entry on a `MockAiSession`. */
export interface MockAiSessionCall {
  readonly method: AiTestRequestMethod | 'clone' | 'destroy';
  readonly input?: AiPromptInput;
  readonly toolTurnInput?: AiToolTurnInput;
  readonly schema?: object;
  readonly options?: AiPromptOptions;
}

/** Options for `createMockAiSession()`. */
export interface MockAiSessionOptions extends Partial<AiSession> {
  /** Default reply or handler for `prompt()` (defaults to `'Mock reply'`). */
  readonly promptResponse?:
    | string
    | ((input: AiPromptInput, options?: AiPromptOptions) => string | Promise<string>);
  /** Default chunks or handler for `promptStreaming()` (defaults to `['Hello ', 'world']`). */
  readonly streamChunks?:
    | readonly string[]
    | ((input: AiPromptInput, options?: AiPromptOptions) => AsyncIterable<string>);
  /** Default value or handler for `promptStructured()` (defaults to `{ ok: true }`). */
  readonly structuredResponse?:
    | unknown
    | ((
        input: AiPromptInput,
        schema: object,
        options?: AiPromptOptions,
      ) => unknown | Promise<unknown>);
  /**
   * Optional progressive partials or handler for `promptStructuredStreaming()`.
   * When omitted (and `promptStructuredStreaming` override is not provided),
   * `promptStructuredStreaming` is left undefined so fallback behavior can be tested.
   */
  readonly structuredStreamPartials?:
    | readonly DeepPartial<unknown>[]
    | ((
        input: AiPromptInput,
        schema: object,
        options?: AiPromptOptions,
      ) => AsyncIterable<DeepPartial<unknown>>);
  /**
   * Optional turn result or handler for `promptToolTurn()`.
   * When omitted (and `promptToolTurn` override is not provided),
   * `promptToolTurn` is left undefined so fallback behavior can be tested.
   */
  readonly toolTurnResponse?:
    | AiAgentTurnResult
    | ((
        input: AiToolTurnInput,
        options?: AiPromptOptions,
      ) => AiAgentTurnResult | Promise<AiAgentTurnResult>);
  /**
   * Optional progressive turn results or handler for `promptToolTurnStreaming()`.
   * When omitted (and `promptToolTurnStreaming` override is not provided),
   * `promptToolTurnStreaming` is left undefined so fallback behavior can be tested.
   */
  readonly toolTurnStream?:
    | readonly AiAgentTurnResult[]
    | ((input: AiToolTurnInput, options?: AiPromptOptions) => AsyncIterable<AiAgentTurnResult>);
}

/** Runner-agnostic mock `AiSession` returned by `createMockAiSession()`. */
export interface MockAiSession extends AiSession {
  readonly destroyed: boolean;
  readonly destroyCount: number;
  readonly calls: readonly MockAiSessionCall[];
  contextUsage?: number;
  contextWindow?: number;
}

/** Options for `createMockAiProvider()`. */
export interface MockAiProviderOptions {
  /** Provider kind (`'fallback'` by default). */
  readonly kind?: Exclude<AiProviderKind, 'none'>;
  /** Initial availability or custom availability resolver (defaults to `'available'`). */
  readonly availability?:
    | AiAvailability
    | ((options?: AiAvailabilityOptions) => AiAvailability | Promise<AiAvailability>);
  /** Session instance or factory returned by `createSession()`. */
  readonly session?:
    | AiSession
    | ((
        options: AiSessionOptions,
        onDownloadProgress?: (percent: number) => void,
      ) => AiSession | Promise<AiSession>);
  /**
   * Optional sequence of download progress percentages emitted synchronously
   * during `createSession()` (e.g. `[40, 100]`).
   */
  readonly downloadProgressSteps?: readonly number[];
  /** Custom `createSession` override (takes precedence over `session`). */
  readonly createSession?: AiProvider['createSession'];
}

/** Runner-agnostic mock `AiProvider` returned by `createMockAiProvider()`. */
export interface MockAiProvider extends AiProvider {
  readonly availabilityCalls: readonly (AiAvailabilityOptions | undefined)[];
  readonly createSessionCalls: readonly AiSessionOptions[];
  setAvailability(availability: AiAvailability): void;
}
