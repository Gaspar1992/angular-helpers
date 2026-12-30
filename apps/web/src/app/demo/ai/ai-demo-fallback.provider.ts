import { type EnvironmentProviders } from '@angular/core';
import {
  type AiAvailability,
  type AiPromptInput,
  type AiPromptOptions,
  type AiProvider,
  type AiSession,
  type AiSessionOptions,
  type DeepPartial,
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '@angular-helpers/ai';

export interface SimulatedAiProviderOptions {
  /** Delay in milliseconds between streamed chunks (defaults to 32ms for smooth UI streaming). */
  readonly tokenDelayMs?: number;
  /** Delay in milliseconds between progressive partial JSON object snapshots (defaults to 140ms). */
  readonly structuredDelayMs?: number;
  /** Initial simulated context token usage after session creation. */
  readonly initialContextUsage?: number;
  /** Maximum simulated context window in tokens. */
  readonly contextWindow?: number;
}

const DEFAULT_TOKEN_DELAY_MS = 32;
const DEFAULT_STRUCTURED_DELAY_MS = 140;
const DEFAULT_INITIAL_CONTEXT_USAGE = 148;
const DEFAULT_CONTEXT_WINDOW = 4096;

interface CannedChatResponse {
  readonly matcher: RegExp;
  readonly text: string;
}

const CANNED_CHAT_RESPONSES: readonly CannedChatResponse[] = [
  {
    matcher: /signal\s*input|input\(\)/i,
    text: [
      '• Reactive by default: `input()` and `input.required()` expose read-only signals that automatically notify `computed()` and `effect()` when parent bindings change.',
      '• Zero lifecycle boilerplate: Eliminate `ngOnChanges` hooks with built-in `transform` and `alias` options directly on the signal declaration.',
    ].join('\n'),
  },
  {
    matcher: /zoneless|zone\.js/i,
    text: [
      '• Fine-grained scheduling: Zoneless Angular relies on signals, `OnPush`, and explicit event listeners instead of monkey-patching async browser APIs.',
      '• Smaller & faster bundles: Dropping `zone.js` trims ~35 kB gzipped and eliminates unnecessary full-tree change detection passes during high-frequency streams.',
    ].join('\n'),
  },
  {
    matcher: /fallback|provideai|prompt\s*api|on-device/i,
    text: [
      '• Progressive enhancement: `provideAi(withBuiltInPrompt(), withFallbackProvider(...))` probes `window.LanguageModel` passively without triggering model downloads.',
      '• Automatic routing: When Chrome Built-in AI is unavailable (Firefox, Safari, or SSR), `injectChat()` and `injectStructuredObject()` route transparently to the fallback `AiProvider`.',
    ].join('\n'),
  },
  {
    matcher: /webmcp|tool/i,
    text: [
      '• Shared tool registry: Define a tool once with `defineAiTool()` and register it in `AiToolRegistry` for both inbound prompts and outbound Angular 22 WebMCP exposure.',
      '• SSR-safe probing: `injectWebMcpSupport()` checks `document.modelContext`, `window.toolManager`, and `navigator.modelContext` only on browser platforms.',
    ].join('\n'),
  },
];

function createAbortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) {
    return signal.reason;
  }
  return new Error('The simulated AI request was aborted.');
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal));
  }
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function estimateTokens(input: AiPromptInput): number {
  const serialized = typeof input === 'string' ? input : JSON.stringify(input);
  return Math.max(1, Math.ceil(serialized.length / 4));
}

function resolveChatReply(input: string): string {
  const trimmed = input.trim();
  for (const candidate of CANNED_CHAT_RESPONSES) {
    if (candidate.matcher.test(trimmed)) {
      return candidate.text;
    }
  }
  return [
    `• Simulated response for "${trimmed}": \`@angular-helpers/ai\` streams tokens directly into Angular signals with zero Zone.js overhead.`,
    '• Abort-safe & SSR-ready: Click Stop at any point to cancel the `AbortController` mid-stream, or configure `withBuiltInPrompt()` to run on-device in Chrome 138+.',
  ].join('\n');
}

function splitIntoChunks(text: string): readonly string[] {
  const parts = text.match(/\S+\s*|\n/g);
  return parts && parts.length > 0 ? parts : [text];
}

function extractSchemaPropertyNames(schema: object): ReadonlySet<string> {
  const candidate = schema as { properties?: Record<string, unknown> };
  if (!candidate.properties || typeof candidate.properties !== 'object') {
    return new Set<string>();
  }
  return new Set(Object.keys(candidate.properties));
}

const ENTITY_STOPWORDS = new Set([
  'the',
  'this',
  'that',
  'these',
  'those',
  'and',
  'for',
  'with',
  'from',
  'into',
  'about',
  'over',
  'under',
  'between',
  'through',
  'after',
  'before',
  'please',
  'check',
  'review',
  'follow',
  'our',
  'your',
  'their',
  'are',
  'was',
  'were',
  'has',
  'have',
  'had',
  'will',
  'can',
  'should',
  'could',
  'would',
  'not',
  'but',
  'all',
  'any',
  'some',
  'just',
  'only',
  'very',
  'more',
  'most',
  'using',
  'uses',
  'used',
  'bridges',
  'power',
  'powers',
]);

function classifyTaskPriority(input: string): 'high' | 'medium' | 'low' {
  if (/\b(?:urgent|critical|blocker|asap|p0|p1|immediate|emergency|high)\b/i.test(input)) {
    return 'high';
  }
  if (/\b(?:low|minor|later|backlog|nice[- ]to[- ]have|optional|someday|whenever)\b/i.test(input)) {
    return 'low';
  }
  return 'medium';
}

function buildEntityResult(input: string): {
  topic: string;
  entities: readonly { name: string; type: string }[];
  mentionsCount: number;
  requiresFollowUp: boolean;
} {
  if (!input) {
    const fallbackEntities = [
      { name: '@angular-helpers/ai', type: 'package' },
      { name: 'W3C Prompt API', type: 'standard' },
      { name: 'Angular Signals', type: 'framework-feature' },
    ];
    return {
      topic: 'Angular On-Device AI Architecture',
      entities: fallbackEntities,
      mentionsCount: fallbackEntities.length,
      requiresFollowUp: false,
    };
  }

  const entities: { name: string; type: string }[] = [];
  const seen = new Set<string>();
  let remaining = input;

  const addEntity = (rawName: string, type: string): void => {
    const name = rawName.trim().replace(/^[,.;:!?()[\]"']+|[,.;:!?()[\]"']+$/g, '');
    if (!name) return;
    const key = name.toLowerCase();
    if (seen.has(key) || ENTITY_STOPWORDS.has(key)) return;
    seen.add(key);
    entities.push({ name, type });
  };

  // 1. Scoped packages (e.g. @angular-helpers/ai)
  remaining = remaining.replace(/@[a-z0-9-~][a-z0-9-._~]*\/[a-z0-9-._~]+/gi, (match) => {
    addEntity(match, 'package');
    return ' ';
  });

  // 2. Standards & APIs (e.g. W3C Prompt API, GraphQL API, WebMCP SDK)
  remaining = remaining.replace(
    /\b(?:W3C\s+[A-Z][\w-]*(?:\s+[A-Z][\w-]*)*|[A-Z][a-zA-Z0-9]*(?:\s+[A-Z][a-zA-Z0-9]*)*\s+(?:API|SDK|CLI|RFC|SPEC))\b/g,
    (match) => {
      addEntity(match, 'standard');
      return ' ';
    },
  );

  // 3. Capitalized proper nouns / phrases (e.g. Angular Signals, Stripe, Supabase, Chrome 138)
  remaining.replace(/\b[A-Z][a-zA-Z0-9.+-]*(?:\s+(?:[A-Z][a-zA-Z0-9.+-]*|\d+))*\b/g, (match) => {
    const cleaned = match
      .split(/\s+/)
      .filter((part, idx) => idx > 0 || !ENTITY_STOPWORDS.has(part.toLowerCase()))
      .join(' ');
    if (cleaned) {
      addEntity(cleaned, 'concept');
    }
    return ' ';
  });

  // 4. Fallback for all-lowercase prompts: extract meaningful keywords
  if (entities.length === 0) {
    const words = input.match(/[a-z0-9][a-z0-9._-]{2,}/gi) ?? [];
    for (const word of words) {
      addEntity(word, 'keyword');
      if (entities.length >= 5) {
        break;
      }
    }
  }

  const normalizedTopic = input.replace(/\s+/g, ' ').replace(/[.!?]+$/, '');
  const topic =
    normalizedTopic.length <= 64 ? normalizedTopic : `${normalizedTopic.slice(0, 61).trimEnd()}…`;

  const requiresFollowUp =
    /\?|\b(?:follow[- ]?up|todo|action item|investigate|review|pending|urgent|blocker|check)\b/i.test(
      input,
    );

  return {
    topic,
    entities,
    mentionsCount: entities.length,
    requiresFollowUp,
  };
}

function buildStructuredResult(input: string, schema: object): Record<string, unknown> {
  const props = extractSchemaPropertyNames(schema);
  const trimmed = input.trim();

  if (props.has('sentiment') && props.has('confidence')) {
    const lower = trimmed.toLowerCase();
    const isNegative = /slow|bug|broken|error|fail|crash/.test(lower);
    const isNeutral =
      /update|release|version|docs|guide/.test(lower) && !/great|fast|love/.test(lower);
    return {
      sentiment: isNegative ? 'negative' : isNeutral ? 'neutral' : 'positive',
      confidence: isNegative ? 0.89 : isNeutral ? 0.82 : 0.94,
      summary:
        trimmed.length > 0
          ? `Analyzed feedback focusing on ${trimmed.slice(0, 64)}${trimmed.length > 64 ? '…' : ''}.`
          : 'Developer feedback highlights fast zoneless streaming ergonomics.',
      keyPhrases: ['signal-first', 'streaming updates', 'zero-config fallback'],
    };
  }

  if (props.has('entities') && props.has('topic')) {
    return buildEntityResult(trimmed);
  }

  return {
    title:
      trimmed.length > 0 && trimmed.length <= 72 ? trimmed : 'Migrate @angular-helpers/ai demo',
    priority: classifyTaskPriority(trimmed),
    assignee: 'Frontend Team',
    tags: ['signals', 'w3c-prompt-api', 'streaming'],
    completed: false,
  };
}

/**
 * Deterministic, browser-safe fallback `AiProvider` used by the `/demo/ai`
 * playground and embedded `/docs/ai` widgets whenever `window.LanguageModel`
 * is unavailable. Makes zero network calls and requires no API keys.
 */
export function createSimulatedAiProvider(
  providerOptions: SimulatedAiProviderOptions = {},
): AiProvider {
  const tokenDelayMs = providerOptions.tokenDelayMs ?? DEFAULT_TOKEN_DELAY_MS;
  const structuredDelayMs = providerOptions.structuredDelayMs ?? DEFAULT_STRUCTURED_DELAY_MS;
  const initialContextUsage = providerOptions.initialContextUsage ?? DEFAULT_INITIAL_CONTEXT_USAGE;
  const contextWindow = providerOptions.contextWindow ?? DEFAULT_CONTEXT_WINDOW;

  return {
    kind: 'fallback',
    async availability(): Promise<AiAvailability> {
      return 'available';
    },
    async createSession(
      sessionOptions: AiSessionOptions,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiSession> {
      if (sessionOptions.signal?.aborted) {
        throw createAbortError(sessionOptions.signal);
      }

      onDownloadProgress?.(100);

      let destroyed = false;
      let usage = initialContextUsage;
      const overflowListeners = new Set<() => void>();

      const recordTokens = (delta: number) => {
        usage = Math.min(contextWindow, usage + delta);
        if (usage >= contextWindow) {
          for (const listener of overflowListeners) {
            listener();
          }
        }
      };

      const ensureActive = (signal?: AbortSignal) => {
        if (destroyed) {
          throw new Error('Simulated AI session has been destroyed.');
        }
        if (signal?.aborted) {
          throw createAbortError(signal);
        }
      };

      const session: AiSession = {
        get contextUsage(): number {
          return usage;
        },
        get contextWindow(): number {
          return contextWindow;
        },
        async prompt(input: string, options?: AiPromptOptions): Promise<string> {
          ensureActive(options?.signal);
          const reply = resolveChatReply(input);
          await waitWithAbort(tokenDelayMs, options?.signal);
          ensureActive(options?.signal);
          recordTokens(estimateTokens(input) + estimateTokens(reply));
          return reply;
        },
        async *promptStreaming(input: string, options?: AiPromptOptions): AsyncIterable<string> {
          ensureActive(options?.signal);
          const reply = resolveChatReply(input);
          const chunks = splitIntoChunks(reply);
          recordTokens(estimateTokens(input));

          for (const chunk of chunks) {
            await waitWithAbort(tokenDelayMs, options?.signal);
            ensureActive(options?.signal);
            recordTokens(estimateTokens(chunk));
            yield chunk;
          }
        },
        async promptStructured<T>(
          input: string,
          responseConstraint: object,
          options?: AiPromptOptions,
        ): Promise<T> {
          ensureActive(options?.signal);
          await waitWithAbort(structuredDelayMs, options?.signal);
          ensureActive(options?.signal);
          const result = buildStructuredResult(input, responseConstraint);
          recordTokens(estimateTokens(input) + estimateTokens(JSON.stringify(result)));
          return result as T;
        },
        async *promptStructuredStreaming<T>(
          input: string,
          responseConstraint: object,
          options?: AiPromptOptions,
        ): AsyncIterable<DeepPartial<T>> {
          ensureActive(options?.signal);
          const fullResult = buildStructuredResult(input, responseConstraint);
          const entries = Object.entries(fullResult);
          const partial: Record<string, unknown> = {};
          recordTokens(estimateTokens(input));

          for (const [key, value] of entries) {
            await waitWithAbort(structuredDelayMs, options?.signal);
            ensureActive(options?.signal);
            partial[key] = value;
            recordTokens(estimateTokens(JSON.stringify(value)));
            yield { ...partial } as DeepPartial<T>;
          }
        },
        async measureContextUsage(input: AiPromptInput): Promise<number> {
          return estimateTokens(input);
        },
        onContextOverflow(listener: () => void): () => void {
          overflowListeners.add(listener);
          return () => {
            overflowListeners.delete(listener);
          };
        },
        destroy(): void {
          destroyed = true;
          overflowListeners.clear();
        },
      };

      return session;
    },
  };
}

/**
 * Configures `@angular-helpers/ai` for interactive demos with browser-native
 * Prompt API detection (`withBuiltInPrompt()`) and the deterministic simulated
 * fallback provider (`withFallbackProvider()`).
 */
export function provideAiDemo(options?: SimulatedAiProviderOptions): EnvironmentProviders {
  return provideAi(
    withBuiltInPrompt(),
    withFallbackProvider(() => createSimulatedAiProvider(options)),
    withToolRegistry(),
  );
}
