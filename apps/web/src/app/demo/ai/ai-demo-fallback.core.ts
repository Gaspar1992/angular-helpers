import {
  type AiAgentTurnResult,
  type AiAvailability,
  type AiChatMessage,
  type AiCitation,
  type AiEmbeddingBatchResult,
  type AiEmbeddingOptions,
  type AiEmbeddingProvider,
  type AiEmbeddingResult,
  type AiPromptInput,
  type AiPromptOptions,
  type AiProvider,
  type AiSession,
  type AiSessionOptions,
  type AiToolCall,
  type AiToolTurnInput,
  type AnyAiToolDescriptor,
  type DeepPartial,
  promptInputToText,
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
  readonly reasoning: string;
  readonly citations: readonly AiCitation[];
}

const CANNED_CHAT_RESPONSES: readonly CannedChatResponse[] = [
  {
    matcher: /signal\s*input|input\(\)/i,
    text: [
      '• Reactive by default: `input()` and `input.required()` expose read-only signals that automatically notify `computed()` and `effect()` when parent bindings change.',
      '• Zero lifecycle boilerplate: Eliminate `ngOnChanges` hooks with built-in `transform` and `alias` options directly on the signal declaration.',
    ].join('\n'),
    reasoning:
      'Analyzing Angular signal inputs: focusing on reactive graph propagation via computed()/effect() and replacing ngOnChanges with inline transform/alias options.',
    citations: [
      {
        id: 'docs-angular-signals',
        title: 'Angular Signal Inputs & Reactivity',
        url: '/docs/ai/inject-chat',
        snippet:
          'Signal-first primitives compose naturally with input(), computed(), and effect().',
      },
    ],
  },
  {
    matcher: /zoneless|zone\.js/i,
    text: [
      '• Fine-grained scheduling: Zoneless Angular relies on signals, `OnPush`, and explicit event listeners instead of monkey-patching async browser APIs.',
      '• Smaller & faster bundles: Dropping `zone.js` trims ~35 kB gzipped and eliminates unnecessary full-tree change detection passes during high-frequency streams.',
    ].join('\n'),
    reasoning:
      'Comparing zoneless change detection against Zone.js: weighing signal-driven scheduling, OnPush precision, and bundle savings for streaming token updates.',
    citations: [
      {
        id: 'docs-zoneless-streaming',
        title: 'Zoneless Streaming Signals in @angular-helpers/ai',
        url: '/docs/ai',
        snippet: 'All @angular-helpers/ai primitives update signals directly without zone.js.',
      },
    ],
  },
  {
    matcher: /fallback|provideai|prompt\s*api|on-device/i,
    text: [
      '• Progressive enhancement: `provideAi(withBuiltInPrompt(), withFallbackProvider(...))` probes `window.LanguageModel` passively without triggering model downloads.',
      '• Automatic routing: When Chrome Built-in AI is unavailable (Firefox, Safari, or SSR), `injectChat()` and `injectStructuredObject()` route transparently to the fallback `AiProvider`.',
    ].join('\n'),
    reasoning:
      'Tracing provideAi() provider resolution: checking passive window.LanguageModel availability first, then falling back to the configured cloud/BFF or simulated provider.',
    citations: [
      {
        id: 'docs-provide-ai',
        title: 'provideAi() & Provider Routing Reference',
        url: '/docs/ai/provide-ai',
        snippet: 'Configure withBuiltInPrompt(), withFallbackProvider(), and withRoutingPolicy().',
      },
    ],
  },
  {
    matcher: /webmcp|tool/i,
    text: [
      '• Shared tool registry: Define a tool once with `defineAiTool()` and register it in `AiToolRegistry` for both inbound prompts and outbound Angular 22 WebMCP exposure.',
      '• SSR-safe probing: `injectWebMcpSupport()` checks `document.modelContext`, `window.toolManager`, and `navigator.modelContext` only on browser platforms.',
    ].join('\n'),
    reasoning:
      'Evaluating tool-calling and WebMCP bridge: unifying defineAiTool() descriptors between inbound agent loops and outbound Angular 22 WebMCP registration.',
    citations: [
      {
        id: 'docs-webmcp',
        title: '@angular-helpers/ai/webmcp Bridge',
        url: '/docs/ai',
        snippet: 'Expose registered tools and signals to browser agents via WebMCP.',
      },
    ],
  },
  {
    matcher: /rag|embedding|vector|chunk|retrieval/i,
    text: [
      '• Tree-shakeable RAG: `@angular-helpers/ai/rag` provides `chunkText()`, `createInMemoryVectorStore()`, `withEmbeddingProvider()`, and `injectRagRetriever()` with zero required runtime dependencies.',
      '• Grounded prompts: Pair retrieved top-K chunks with `buildGroundedPrompt()` or `createRagRetrievalTool()` to ground `injectChat()` and `injectAiAgent()` responses.',
    ].join('\n'),
    reasoning:
      'Reviewing @angular-helpers/ai/rag retrieval pipeline: chunking documents deterministically, computing normalized embeddings, and ranking cosine similarity matches.',
    citations: [
      {
        id: 'docs-ai-rag',
        title: '@angular-helpers/ai/rag Reference',
        url: '/docs/ai/ai-rag',
        snippet:
          'Semantic search, chunkText(), createInMemoryVectorStore(), and injectRagRetriever().',
      },
    ],
  },
];

interface ResolvedChatMetadata {
  readonly reasoning: string;
  readonly citations: readonly AiCitation[];
}

function resolveChatMetadata(input: AiPromptInput, systemPrompt?: string): ResolvedChatMetadata {
  const raw = promptInputToText(input).trim();
  const matched = CANNED_CHAT_RESPONSES.find((entry) => entry.matcher.test(raw));
  if (matched) {
    return {
      reasoning: matched.reasoning,
      citations: matched.citations,
    };
  }

  const contextHint = systemPrompt?.trim() ? ' using the active system prompt context' : '';
  return {
    reasoning: `Synthesizing a concise Angular 22 response${contextHint} for "${raw.slice(0, 64)}" via the zero-network simulated fallback provider.`,
    citations: [
      {
        id: 'docs-ai-overview',
        title: '@angular-helpers/ai Documentation',
        url: '/docs/ai',
        snippet: 'Unified signal-first AI primitives for Angular 20–22 with progressive fallback.',
      },
    ],
  };
}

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

function stripTaskContextPrefix(text: string): string {
  const marker = '\n\nInput:\n';
  const idx = text.indexOf(marker);
  return idx >= 0 ? text.slice(idx + marker.length).trim() : text.trim();
}

function buildTaskReply(rawText: string, systemPrompt: string): string | null {
  const lowerPrompt = systemPrompt.toLowerCase();
  const cleanInput = stripTaskContextPrefix(rawText);

  if (lowerPrompt.includes('summarization engine')) {
    const sentences = cleanInput
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const lead = sentences[0] ?? (cleanInput || 'Angular Helpers AI enables on-device inference.');
    const second =
      sentences[1] ??
      'Progressive fallback keeps demos deterministic across Chrome, Firefox, and Safari.';
    if (lowerPrompt.includes('headline')) {
      return lead.length <= 96 ? lead : `${lead.slice(0, 93).trimEnd()}…`;
    }
    if (lowerPrompt.includes('tldr') || lowerPrompt.includes('teaser')) {
      return `TL;DR: ${lead}`;
    }
    return [`• ${lead}`, `• ${second}`].join('\n');
  }

  if (lowerPrompt.includes('precise translator')) {
    const match = /from\s+"([^"]+)"\s+to\s+"([^"]+)"/i.exec(systemPrompt);
    const target = (match?.[2] ?? 'es').toLowerCase();
    const snippet = cleanInput || 'Angular signals streamline reactive UI state.';
    const dictionary: Record<string, string> = {
      es: `Traducción (es): ${snippet
        .replace(/\bAngular signals\b/gi, 'Las señales de Angular')
        .replace(/\bHello\b/gi, 'Hola')
        .replace(/\bwelcome\b/gi, 'bienvenido')}`,
      fr: `Traduction (fr) : ${snippet
        .replace(/\bAngular signals\b/gi, 'Les signaux Angular')
        .replace(/\bHello\b/gi, 'Bonjour')
        .replace(/\bwelcome\b/gi, 'bienvenue')}`,
      de: `Übersetzung (de): ${snippet
        .replace(/\bAngular signals\b/gi, 'Angular-Signale')
        .replace(/\bHello\b/gi, 'Hallo')
        .replace(/\bwelcome\b/gi, 'willkommen')}`,
      ja: `翻訳 (ja): ${snippet}`,
      en: `Translation (en): ${snippet}`,
    };
    return dictionary[target] ?? `[${target}] ${snippet}`;
  }

  if (lowerPrompt.includes('text rewriting assistant')) {
    const source = cleanInput || 'We use Angular signals for AI streaming.';
    if (lowerPrompt.includes('more-formal')) {
      return `Formal revision: ${source.replace(/\bcan't\b/gi, 'cannot').replace(/\bdon't\b/gi, 'do not')} This implementation guarantees deterministic, SSR-safe execution.`;
    }
    if (lowerPrompt.includes('more-casual')) {
      return `Casual take: ${source} It stays snappy, readable, and easy to ship.`;
    }
    if (lowerPrompt.includes('shorter')) {
      const compact = source.length <= 80 ? source : `${source.slice(0, 77).trimEnd()}…`;
      return `Concise: ${compact}`;
    }
    return `Polished rewrite: ${source} Engineered for clarity, accessibility, and reactive signal updates.`;
  }

  if (lowerPrompt.includes('writing assistant')) {
    const topic = cleanInput || 'on-device AI with Angular signals';
    if (lowerPrompt.includes('formal')) {
      return `Regarding ${topic}: @angular-helpers/ai provides a signal-first architecture that prioritizes browser-native Built-in AI while ensuring deterministic fallback execution across all modern browsers.`;
    }
    if (lowerPrompt.includes('casual')) {
      return `Here is a quick take on ${topic}: plug in @angular-helpers/ai, bind straight to Angular signals, and enjoy smooth local streaming with zero API-key setup.`;
    }
    return `Draft on ${topic}:\n• Signal-first ergonomics keep templates reactive without Zone.js overhead.\n• Built-in Prompt API detection pairs cleanly with offline fallback providers.`;
  }

  return null;
}

function resolveChatReply(input: AiPromptInput, systemPrompt?: string): string {
  const trimmed = promptInputToText(input).trim();
  if (systemPrompt) {
    const taskReply = buildTaskReply(trimmed, systemPrompt);
    if (taskReply !== null) {
      return taskReply;
    }
  }
  if (/continuation for this bio|complete this bio|bio:/i.test(trimmed)) {
    return 'specializing in zoneless Angular signals, accessible design systems, and on-device AI workflows.';
  }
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

function detectLanguages(text: string): {
  detections: readonly { detectedLanguage: string; confidence: number }[];
} {
  const sample = text.trim();
  if (/[\u3040-\u30ff]/.test(sample)) {
    return {
      detections: [
        { detectedLanguage: 'ja', confidence: 0.96 },
        { detectedLanguage: 'en', confidence: 0.03 },
      ],
    };
  }
  if (/[\uac00-\ud7af]/.test(sample)) {
    return {
      detections: [
        { detectedLanguage: 'ko', confidence: 0.96 },
        { detectedLanguage: 'en', confidence: 0.03 },
      ],
    };
  }
  if (/[\u4e00-\u9fff]/.test(sample)) {
    return {
      detections: [
        { detectedLanguage: 'zh', confidence: 0.95 },
        { detectedLanguage: 'ja', confidence: 0.04 },
      ],
    };
  }
  if (
    /[¿¡ñáéíóú]/i.test(sample) ||
    /\b(?:hola|gracias|señales|reactivo|para|con|aplicación|resumen|idioma)\b/i.test(sample)
  ) {
    return {
      detections: [
        { detectedLanguage: 'es', confidence: 0.94 },
        { detectedLanguage: 'pt', confidence: 0.04 },
        { detectedLanguage: 'en', confidence: 0.02 },
      ],
    };
  }
  if (
    /[çœ]/i.test(sample) ||
    /\b(?:bonjour|merci|avec|pour|signaux|navigateur|français|données)\b/i.test(sample)
  ) {
    return {
      detections: [
        { detectedLanguage: 'fr', confidence: 0.93 },
        { detectedLanguage: 'en', confidence: 0.05 },
      ],
    };
  }
  if (
    /[äöüß]/i.test(sample) ||
    /\b(?:hallo|danke|entwickler|anwendung|signale|sprache|deutsch|und)\b/i.test(sample)
  ) {
    return {
      detections: [
        { detectedLanguage: 'de', confidence: 0.93 },
        { detectedLanguage: 'en', confidence: 0.05 },
      ],
    };
  }
  if (/\b(?:olá|obrigado|aplicação|português|sinais|navegador)\b/i.test(sample)) {
    return {
      detections: [
        { detectedLanguage: 'pt', confidence: 0.92 },
        { detectedLanguage: 'es', confidence: 0.06 },
      ],
    };
  }
  if (/\b(?:ciao|grazie|segnali|sviluppatori|italiano)\b/i.test(sample)) {
    return {
      detections: [
        { detectedLanguage: 'it', confidence: 0.92 },
        { detectedLanguage: 'es', confidence: 0.05 },
      ],
    };
  }
  return {
    detections: [
      { detectedLanguage: 'en', confidence: 0.95 },
      { detectedLanguage: 'es', confidence: 0.03 },
    ],
  };
}

interface ParsedToolDescriptor {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema?: object;
}

function inferToolArgs(tool: ParsedToolDescriptor, userPrompt: string): Record<string, unknown> {
  const lowerName = tool.name.toLowerCase();
  if (lowerName.includes('release')) {
    const versionMatch = /v\d+\.\d+\.\d+/i.exec(userPrompt);
    return {
      release: versionMatch ? versionMatch[0] : 'v2.4.0',
      includeBlockers: true,
    };
  }
  if (lowerName.includes('search') || lowerName.includes('doc')) {
    return {
      query: userPrompt.slice(0, 64) || 'injectAiAgent',
      limit: 3,
    };
  }
  if (lowerName.includes('weather')) {
    const cityMatch = /\bin\s+([A-Z][a-zA-Z\s]{1,24})/.exec(userPrompt);
    return {
      city: cityMatch ? cityMatch[1].trim() : 'Madrid',
    };
  }

  const schema = tool.inputSchema as
    | { properties?: Record<string, { type?: string; enum?: readonly unknown[] }> }
    | undefined;
  const args: Record<string, unknown> = {};
  if (schema?.properties && typeof schema.properties === 'object') {
    for (const [key, prop] of Object.entries(schema.properties)) {
      if (Array.isArray(prop?.enum) && prop.enum.length > 0) {
        args[key] = prop.enum[0];
      } else if (prop?.type === 'number' || prop?.type === 'integer') {
        args[key] = 3;
      } else if (prop?.type === 'boolean') {
        args[key] = true;
      } else {
        args[key] = userPrompt.slice(0, 48) || key;
      }
    }
  }
  return args;
}

function pickToolForPrompt(
  tools: readonly ParsedToolDescriptor[],
  userPrompt: string,
): ParsedToolDescriptor | null {
  if (tools.length === 0) {
    return null;
  }
  const lower = userPrompt.toLowerCase();
  for (const tool of tools) {
    const nameTokens = tool.name
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[\s_-]+/)
      .filter((t) => t.length > 2);
    if (nameTokens.some((token) => lower.includes(token))) {
      return tool;
    }
  }
  if (/doc|search|api|guide|example|signal/i.test(lower)) {
    const docTool = tools.find((t) => /doc|search/i.test(t.name));
    if (docTool) {
      return docTool;
    }
  }
  if (/release|blocker|status|ship|health/i.test(lower)) {
    const releaseTool = tools.find((t) => /release|status/i.test(t.name));
    if (releaseTool) {
      return releaseTool;
    }
  }
  return tools[0];
}

function formatFinalAgentAnswer(
  toolResults: readonly { name: string; content: string; denied?: boolean; isError?: boolean }[],
): string {
  if (toolResults.length === 0) {
    return 'Agent completed with no additional tool calls required.';
  }

  const denied = toolResults.filter((r) => r.denied);
  if (denied.length > 0) {
    return `Execution paused: tool "${denied[0].name}" was denied by human approval. No changes were applied.`;
  }

  const errored = toolResults.filter((r) => r.isError);
  if (errored.length > 0) {
    return `Tool "${errored[0].name}" returned an error: ${errored[0].content}`;
  }

  const first = toolResults[0];
  try {
    const parsed = JSON.parse(first.content) as Record<string, unknown>;
    if (Array.isArray(parsed['blockers']) && typeof parsed['status'] === 'string') {
      const release = typeof parsed['release'] === 'string' ? parsed['release'] : 'v2.4.0';
      const blockers = parsed['blockers'].map((item) => `• ${String(item)}`).join('\n');
      return `Release ${release} is currently ${parsed['status']} with ${parsed['blockers'].length} active blocker(s):\n${blockers}`;
    }
    if (Array.isArray(parsed['matches'])) {
      const matches = parsed['matches'].map((item) => `• ${String(item)}`).join('\n');
      return `Found ${parsed['matches'].length} documentation match(es) via ${first.name}:\n${matches}`;
    }
  } catch {
    // Fall through to plain summary.
  }

  return `Completed ${first.name} and synthesized result: ${first.content}`;
}

function buildStructuredAgentTurn(promptText: string): Record<string, unknown> {
  if (/TOOL_RESULT\(/i.test(promptText)) {
    const resultMatches = Array.from(
      promptText.matchAll(/TOOL_RESULT\(([^,)]+)[^)]*\):\s*(.+)/g),
    ).map((m) => ({
      name: m[1].trim(),
      content: m[2].trim(),
      denied: /"denied"\s*:\s*true/.test(m[2]),
      isError: /"error"\s*:/.test(m[2]),
    }));
    return {
      type: 'final',
      text: formatFinalAgentAnswer(resultMatches),
    };
  }

  let parsedTools: ParsedToolDescriptor[] = [];
  const toolsMatch = /Available tools:\s*(\[[\s\S]*?\])\nConversation:/m.exec(promptText);
  if (toolsMatch) {
    try {
      const raw = JSON.parse(toolsMatch[1]) as unknown;
      if (Array.isArray(raw)) {
        parsedTools = raw.filter(
          (item): item is ParsedToolDescriptor =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as { name?: unknown }).name === 'string',
        );
      }
    } catch {
      parsedTools = [];
    }
  }

  const userLines = Array.from(promptText.matchAll(/^USER:\s*(.+)$/gm));
  const lastUserPrompt = userLines[userLines.length - 1]?.[1]?.trim() ?? promptText;
  const selectedTool = pickToolForPrompt(parsedTools, lastUserPrompt);

  if (selectedTool) {
    return {
      type: 'tool_call',
      toolCalls: [
        {
          id: 'sim-tool-call-1',
          name: selectedTool.name,
          args: inferToolArgs(selectedTool, lastUserPrompt),
        },
      ],
    };
  }

  return {
    type: 'final',
    text: resolveChatReply(lastUserPrompt),
  };
}

function buildNativeToolTurn(
  messages: readonly AiChatMessage[],
  tools: readonly AnyAiToolDescriptor[],
  callCounter: () => number,
): AiAgentTurnResult {
  let lastUserIndex = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') {
      lastUserIndex = i;
      break;
    }
  }

  const trailingToolResults = messages
    .slice(lastUserIndex + 1)
    .filter((msg) => msg.role === 'tool' && msg.toolResult)
    .map((msg) => ({
      name: msg.toolResult!.name,
      content: msg.content,
      denied: msg.toolResult!.denied,
      isError: msg.toolResult!.isError,
    }));

  if (trailingToolResults.length > 0) {
    return {
      text: formatFinalAgentAnswer(trailingToolResults),
    };
  }

  const lastUserPrompt = lastUserIndex >= 0 ? messages[lastUserIndex].content : '';
  const selectedTool = pickToolForPrompt(tools, lastUserPrompt);
  if (selectedTool) {
    const toolCall: AiToolCall = {
      id: `sim-call-${callCounter()}`,
      name: selectedTool.name,
      args: inferToolArgs(selectedTool, lastUserPrompt),
    };
    return {
      toolCalls: [toolCall],
    };
  }

  return {
    text: resolveChatReply(lastUserPrompt),
  };
}

function buildStructuredResult(input: AiPromptInput, schema: object): Record<string, unknown> {
  const keys = extractSchemaPropertyNames(schema);
  const trimmed = promptInputToText(input).trim();

  if (keys.has('type') && keys.has('toolCalls')) {
    return buildStructuredAgentTurn(trimmed);
  }

  if (keys.has('valid') && keys.has('reason')) {
    const valueMatch = /Value:\s*([\s\S]*?)(?:\nRespond with JSON|$)/i.exec(trimmed);
    const evaluated = (valueMatch?.[1] ?? trimmed).trim();
    const hasPhone = /(?:\+?\d[\d\s().-]{6,}\d|\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b)/.test(evaluated);
    const hasDisallowed = /\b(?:call me|phone number|whatsapp|spam|invalid)\b/i.test(evaluated);
    if (hasPhone || hasDisallowed) {
      return {
        valid: false,
        reason: 'Bio must not include personal phone numbers or direct contact digits.',
      };
    }
    if (evaluated.length < 12) {
      return {
        valid: false,
        reason: 'Provide a concise professional bio (at least 12 characters).',
      };
    }
    return {
      valid: true,
      reason: 'Professional bio satisfies semantic validation criteria.',
    };
  }

  if (keys.has('name') && keys.has('bio')) {
    const nameMatch = /\b([A-Z][a-z]+\s+[A-Z][a-z]+)\b/.exec(trimmed);
    const name = nameMatch?.[1] ?? 'Elena Vance';
    const bio =
      trimmed.length > 24
        ? `${name} is a senior Angular engineer specializing in zoneless signals, accessible UI architecture, and on-device AI workflows.`
        : 'Staff Angular engineer building signal-first, zoneless web applications with browser-native AI.';
    return { name, bio };
  }

  if (keys.has('detections')) {
    return detectLanguages(trimmed);
  }

  if (keys.has('highlights')) {
    return {
      title:
        trimmed.length > 0 && trimmed.length <= 72 ? trimmed : 'Angular Signals & Zoneless Summary',
      highlights: [
        'Fine-grained reactivity without Zone.js overhead',
        'Progressive streaming into Angular signals',
        'Automatic fallback when window.LanguageModel is unavailable',
      ],
    };
  }

  if (keys.has('sentiment') && keys.has('confidence')) {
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

  if (keys.has('entities') && keys.has('topic')) {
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

  const buildSession = (sessionOptions: AiSessionOptions, startUsage: number): AiSession => {
    let destroyed = false;
    let usage = startUsage;
    let toolCallSeq = 0;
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

    return {
      get contextUsage(): number {
        return usage;
      },
      get contextWindow(): number {
        return contextWindow;
      },
      async prompt(input: AiPromptInput, options?: AiPromptOptions): Promise<string> {
        ensureActive(options?.signal);
        const reply = resolveChatReply(input, sessionOptions.systemPrompt);
        const metadata = resolveChatMetadata(input, sessionOptions.systemPrompt);
        await waitWithAbort(tokenDelayMs, options?.signal);
        ensureActive(options?.signal);
        options?.onReasoningDelta?.(metadata.reasoning);
        for (const citation of metadata.citations) {
          options?.onCitation?.(citation);
        }
        recordTokens(estimateTokens(input) + estimateTokens(reply));
        return reply;
      },
      async *promptStreaming(
        input: AiPromptInput,
        options?: AiPromptOptions,
      ): AsyncIterable<string> {
        ensureActive(options?.signal);
        const reply = resolveChatReply(input, sessionOptions.systemPrompt);
        const metadata = resolveChatMetadata(input, sessionOptions.systemPrompt);
        const chunks = splitIntoChunks(reply);
        recordTokens(estimateTokens(input));

        if (options?.onReasoningDelta) {
          const reasoningSegments = metadata.reasoning.match(/.{1,64}(?:\s|$)/g) ?? [
            metadata.reasoning,
          ];
          for (const segment of reasoningSegments) {
            await waitWithAbort(tokenDelayMs, options.signal);
            ensureActive(options.signal);
            options.onReasoningDelta(segment);
          }
        }

        if (options?.onCitation) {
          for (const citation of metadata.citations) {
            options.onCitation(citation);
          }
        }

        for (const chunk of chunks) {
          await waitWithAbort(tokenDelayMs, options?.signal);
          ensureActive(options?.signal);
          recordTokens(estimateTokens(chunk));
          yield chunk;
        }
      },
      async promptStructured<T>(
        input: AiPromptInput,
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
        input: AiPromptInput,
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
      async promptToolTurn(
        input: AiToolTurnInput,
        options?: AiPromptOptions,
      ): Promise<AiAgentTurnResult> {
        ensureActive(options?.signal);
        await waitWithAbort(structuredDelayMs, options?.signal);
        ensureActive(options?.signal);
        const turn = buildNativeToolTurn(input.messages, input.tools, () => ++toolCallSeq);
        recordTokens(estimateTokens(JSON.stringify(turn)));
        return turn;
      },
      async clone(options?: AiPromptOptions): Promise<AiSession> {
        ensureActive(options?.signal);
        return buildSession(sessionOptions, usage);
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
  };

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
      return buildSession(sessionOptions, initialContextUsage);
    },
  };
}

/**
 * Zero-argument factory wired into exported StackBlitz sandboxes via
 * `withFallbackProvider(createDemoFallbackProvider)`.
 */
export function createDemoFallbackProvider(): AiProvider {
  return createSimulatedAiProvider();
}

export interface SimulatedEmbeddingProviderOptions {
  /** Embedding vector dimensions (defaults to 64). */
  readonly dimensions?: number;
  /** Optional artificial delay in milliseconds (defaults to 0). */
  readonly delayMs?: number;
  /** Optional model identifier reported in results. */
  readonly model?: string;
}

const DEFAULT_EMBEDDING_DIMENSIONS = 64;
const DEFAULT_EMBEDDING_MODEL = 'simulated-hash-embed-v1';

function fnv1aHash(token: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function buildDeterministicVector(
  text: string,
  dimensions: number,
  outputFormat: AiEmbeddingOptions['outputFormat'],
): Float32Array | number[] {
  const raw = new Float32Array(dimensions);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1);

  if (tokens.length === 0) {
    raw[0] = 1;
  } else {
    for (const token of tokens) {
      const hash = fnv1aHash(token);
      const bucket = hash % dimensions;
      const sign = (hash & 1) === 0 ? 1 : -1;
      raw[bucket] += sign;

      // Also hash character trigrams for partial-word semantic overlap
      if (token.length >= 4) {
        const trigramHash = fnv1aHash(token.slice(0, 4));
        const triBucket = trigramHash % dimensions;
        raw[triBucket] += 0.5 * ((trigramHash & 1) === 0 ? 1 : -1);
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < dimensions; i += 1) {
    normSq += raw[i] * raw[i];
  }
  const magnitude = Math.sqrt(normSq);
  if (magnitude > 0) {
    for (let i = 0; i < dimensions; i += 1) {
      raw[i] = raw[i] / magnitude;
    }
  }

  return outputFormat === 'number-array' ? Array.from(raw) : raw;
}

/**
 * Deterministic, zero-network `AiEmbeddingProvider` used by `/demo/ai` RAG
 * playgrounds and exported StackBlitz sandboxes.
 */
export function createSimulatedEmbeddingProvider(
  providerOptions: SimulatedEmbeddingProviderOptions = {},
): AiEmbeddingProvider {
  const defaultDimensions = Math.max(8, providerOptions.dimensions ?? DEFAULT_EMBEDDING_DIMENSIONS);
  const delayMs = providerOptions.delayMs ?? 0;
  const model = providerOptions.model ?? DEFAULT_EMBEDDING_MODEL;

  const embedOne = async (
    input: string,
    options?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingResult> => {
    if (options?.signal?.aborted) {
      throw createAbortError(options.signal);
    }
    await waitWithAbort(delayMs, options?.signal);
    if (options?.signal?.aborted) {
      throw createAbortError(options.signal);
    }
    const dimensions = Math.max(8, options?.dimensions ?? defaultDimensions);
    const vector = buildDeterministicVector(input, dimensions, options?.outputFormat);
    const tokens = estimateTokens(input);
    return {
      vector,
      dimensions,
      model: options?.model ?? model,
      usage: { inputTokens: tokens, totalTokens: tokens },
    };
  };

  return {
    id: 'simulated-embedding',
    model,
    embed: embedOne,
    async embedBatch(
      inputs: readonly string[],
      options?: AiEmbeddingOptions,
    ): Promise<AiEmbeddingBatchResult> {
      if (options?.signal?.aborted) {
        throw createAbortError(options.signal);
      }
      await waitWithAbort(delayMs, options?.signal);
      if (options?.signal?.aborted) {
        throw createAbortError(options.signal);
      }
      const dimensions = Math.max(8, options?.dimensions ?? defaultDimensions);
      let totalTokens = 0;
      const results: AiEmbeddingResult[] = inputs.map((input) => {
        const vector = buildDeterministicVector(input, dimensions, options?.outputFormat);
        const tokens = estimateTokens(input);
        totalTokens += tokens;
        return {
          vector,
          dimensions,
          model: options?.model ?? model,
          usage: { inputTokens: tokens, totalTokens: tokens },
        };
      });
      return {
        vectors: results.map((r) => r.vector),
        results,
        model: options?.model ?? model,
        usage: { inputTokens: totalTokens, totalTokens },
      };
    },
  };
}

/**
 * Zero-argument embedding provider factory wired into exported StackBlitz
 * sandboxes via `withEmbeddingProvider(createDemoEmbeddingProvider)`.
 */
export function createDemoEmbeddingProvider(): AiEmbeddingProvider {
  return createSimulatedEmbeddingProvider();
}
