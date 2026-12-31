import type { ReleaseChannel } from '../../core/config/release-channel';

export type { ReleaseChannel };

export interface DemoProviderConfig {
  readonly importFrom: string;
  readonly imports: readonly string[];
  readonly extraImports?: readonly {
    readonly importFrom: string;
    readonly imports: readonly string[];
  }[];
  readonly expression: string;
}

export interface StackBlitzDemoOptions {
  title: string;
  description?: string;
  packageName: string;
  releaseChannel?: ReleaseChannel;
  tsCode: string;
  htmlCode: string;
  extraDependencies?: Readonly<Record<string, string>>;
  providers?: readonly DemoProviderConfig[];
  extraFiles?: Readonly<Record<string, string>>;
}

export interface StackBlitzPayload {
  title: string;
  description: string;
  template: 'node';
  dependencies: Record<string, string>;
  files: Record<string, string>;
}

export const BASE_ANGULAR_DEPENDENCIES: Readonly<Record<string, string>> = {
  '@angular/common': '^22.3.3',
  '@angular/compiler': '^22.3.3',
  '@angular/core': '^22.3.3',
  '@angular/forms': '^22.3.3',
  '@angular/platform-browser': '^22.3.3',
  '@angular/router': '^22.3.3',
  rxjs: '~7.8.2',
  tslib: '^2.9.1',
};

const BASE_ANGULAR_DEV_DEPENDENCIES: Readonly<Record<string, string>> = {
  '@angular/build': '^22.3.1',
  '@angular/cli': '^22.3.1',
  '@angular/compiler-cli': '^22.3.3',
  typescript: '~6.0.3',
};

// Pin lru-cache 11.x to 11.2.5 (last unminified release) to avoid a StackBlitz
// WebContainers crash where lru-cache@11.2.6+ minified private fields throw
// "Cannot write private member #e to an object whose class did not declare it"
// when @angular/cli loads hosted-git-info.
const STACKBLITZ_PACKAGE_OVERRIDES: Readonly<Record<string, string>> = {
  'lru-cache@^11.0.0': '11.2.5',
};

const PACKAGE_PEER_DEPENDENCIES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  '@angular-helpers/browser-web-apis': {
    '@angular-helpers/core': 'latest',
  },
  '@angular-helpers/openlayers': {
    ol: '^10.11.0',
  },
  '@angular-helpers/security': {
    '@angular-helpers/core': 'latest',
  },
  '@angular-helpers/storage': {
    '@angular-helpers/core': 'latest',
    '@toon-format/toon': '^2.3.1',
  },
  '@angular-helpers/testing': {
    '@angular-helpers/core': 'latest',
    vitest: '^4.1.12',
  },
  '@angular-helpers/worker-http': {
    '@angular-helpers/core': 'latest',
    seroval: '^1.7.6',
    '@toon-format/toon': '^2.3.1',
    'web-streams-polyfill': '^4.3.0',
  },
  '@angular-helpers/yjs': {
    yjs: '^13.6.31',
    'y-indexeddb': '^9.0.12',
    'y-protocols': '^1.0.7',
    'y-websocket': '^3.0.0',
  },
};

const ECHO_WORKER_SOURCE = `/// <reference lib="webworker" />

addEventListener('message', ({ data }) => {
  postMessage({ id: data?.id, payload: data?.payload ?? data });
});
`;

const AI_FALLBACK_PROVIDER_PATH = 'src/app/ai-demo-fallback.provider.ts';
const AI_FALLBACK_PROVIDER_IMPORT = './app/ai-demo-fallback.provider';

const AI_DEMO_FALLBACK_PROVIDER_SOURCE = `import {
  promptInputToText,
  type AiAgentTurnResult,
  type AiAvailability,
  type AiChatMessage,
  type AiPromptInput,
  type AiPromptOptions,
  type AiProvider,
  type AiSession,
  type AiSessionOptions,
  type AiToolCall,
  type AiToolTurnInput,
  type AnyAiToolDescriptor,
  type DeepPartial,
} from '@angular-helpers/ai';

const TOKEN_DELAY_MS = 28;
const STRUCTURED_DELAY_MS = 120;
const CONTEXT_WINDOW = 4096;

function createAbortError(signal?: AbortSignal): Error {
  return signal?.reason instanceof Error
    ? signal.reason
    : new Error('The simulated AI request was aborted.');
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal));
  }
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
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
  const text = typeof input === 'string' ? input : JSON.stringify(input);
  return Math.max(1, Math.ceil(text.length / 4));
}

function stripTaskContextPrefix(text: string): string {
  const marker = '\\n\\nInput:\\n';
  const idx = text.indexOf(marker);
  return idx >= 0 ? text.slice(idx + marker.length).trim() : text.trim();
}

function buildTaskReply(rawText: string, systemPrompt: string): string | null {
  const lowerPrompt = systemPrompt.toLowerCase();
  const cleanInput = stripTaskContextPrefix(rawText);

  if (lowerPrompt.includes('summarization engine')) {
    const sentences = cleanInput
      .split(/(?<=[.!?])\\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const lead = sentences[0] ?? (cleanInput || 'Angular Helpers AI enables on-device inference.');
    const second =
      sentences[1] ??
      'Progressive fallback keeps demos deterministic across Chrome, Firefox, and Safari.';
    if (lowerPrompt.includes('headline')) {
      return lead.length <= 96 ? lead : \`\${lead.slice(0, 93).trimEnd()}…\`;
    }
    if (lowerPrompt.includes('tldr') || lowerPrompt.includes('teaser')) {
      return \`TL;DR: \${lead}\`;
    }
    return [\`• \${lead}\`, \`• \${second}\`].join('\\n');
  }

  if (lowerPrompt.includes('precise translator')) {
    const match = /from\\s+"([^"]+)"\\s+to\\s+"([^"]+)"/i.exec(systemPrompt);
    const target = (match?.[2] ?? 'es').toLowerCase();
    const snippet = cleanInput || 'Angular signals streamline reactive UI state.';
    const dictionary: Record<string, string> = {
      es: \`Traducción (es): \${snippet
        .replace(/\\bAngular signals\\b/gi, 'Las señales de Angular')
        .replace(/\\bHello\\b/gi, 'Hola')
        .replace(/\\bwelcome\\b/gi, 'bienvenido')}\`,
      fr: \`Traduction (fr) : \${snippet
        .replace(/\\bAngular signals\\b/gi, 'Les signaux Angular')
        .replace(/\\bHello\\b/gi, 'Bonjour')
        .replace(/\\bwelcome\\b/gi, 'bienvenue')}\`,
      de: \`Übersetzung (de): \${snippet
        .replace(/\\bAngular signals\\b/gi, 'Angular-Signale')
        .replace(/\\bHello\\b/gi, 'Hallo')
        .replace(/\\bwelcome\\b/gi, 'willkommen')}\`,
      ja: \`翻訳 (ja): \${snippet}\`,
      en: \`Translation (en): \${snippet}\`,
    };
    return dictionary[target] ?? \`[\${target}] \${snippet}\`;
  }

  if (lowerPrompt.includes('text rewriting assistant')) {
    const source = cleanInput || 'We use Angular signals for AI streaming.';
    if (lowerPrompt.includes('more-formal')) {
      return \`Formal revision: \${source.replace(/\\bcan't\\b/gi, 'cannot').replace(/\\bdon't\\b/gi, 'do not')} This implementation guarantees deterministic, SSR-safe execution.\`;
    }
    if (lowerPrompt.includes('more-casual')) {
      return \`Casual take: \${source} It stays snappy, readable, and easy to ship.\`;
    }
    if (lowerPrompt.includes('shorter')) {
      const compact = source.length <= 80 ? source : \`\${source.slice(0, 77).trimEnd()}…\`;
      return \`Concise: \${compact}\`;
    }
    return \`Polished rewrite: \${source} Engineered for clarity, accessibility, and reactive signal updates.\`;
  }

  if (lowerPrompt.includes('writing assistant')) {
    const topic = cleanInput || 'on-device AI with Angular signals';
    if (lowerPrompt.includes('formal')) {
      return \`Regarding \${topic}: @angular-helpers/ai provides a signal-first architecture that prioritizes browser-native Built-in AI while ensuring deterministic fallback execution across all modern browsers.\`;
    }
    if (lowerPrompt.includes('casual')) {
      return \`Here is a quick take on \${topic}: plug in @angular-helpers/ai, bind straight to Angular signals, and enjoy smooth local streaming with zero API-key setup.\`;
    }
    return \`Draft on \${topic}:\\n• Signal-first ergonomics keep templates reactive without Zone.js overhead.\\n• Built-in Prompt API detection pairs cleanly with offline fallback providers.\`;
  }

  return null;
}

function buildReply(input: AiPromptInput, systemPrompt?: string): string {
  const text = promptInputToText(input).trim();
  if (systemPrompt) {
    const taskReply = buildTaskReply(text, systemPrompt);
    if (taskReply !== null) {
      return taskReply;
    }
  }
  if (/signal\\s*input|input\\(\\)/i.test(text)) {
    return [
      '• Reactive by default: \`input()\` and \`input.required()\` expose read-only signals that automatically notify \`computed()\` and \`effect()\` when parent bindings change.',
      '• Zero lifecycle boilerplate: Eliminate \`ngOnChanges\` hooks with built-in \`transform\` and \`alias\` options directly on the signal declaration.',
    ].join('\\n');
  }
  if (/signal/i.test(text)) {
    return [
      '• Angular signals track reactive dependencies automatically with fine-grained updates.',
      '• Combine @angular-helpers/ai with zoneless change detection for smooth token streaming.',
    ].join('\\n');
  }
  return [
    \`• Simulated response for "\${text || 'your prompt'}": @angular-helpers/ai streams tokens directly into Angular signals.\`,
    '• Native Chrome Prompt API (window.LanguageModel) is prioritized automatically whenever available.',
  ].join('\\n');
}

function classifyTaskPriority(input: string): 'high' | 'medium' | 'low' {
  if (/\\b(?:urgent|critical|blocker|asap|p0|p1|immediate|emergency|high)\\b/i.test(input)) {
    return 'high';
  }
  if (/\\b(?:low|minor|later|backlog|nice[- ]to[- ]have|optional|someday|whenever)\\b/i.test(input)) {
    return 'low';
  }
  return 'medium';
}

function detectLanguages(text: string): {
  detections: readonly { detectedLanguage: string; confidence: number }[];
} {
  const sample = text.trim();
  if (/[\\u3040-\\u30ff]/.test(sample)) {
    return {
      detections: [
        { detectedLanguage: 'ja', confidence: 0.96 },
        { detectedLanguage: 'en', confidence: 0.03 },
      ],
    };
  }
  if (/[\\uac00-\\ud7af]/.test(sample)) {
    return {
      detections: [
        { detectedLanguage: 'ko', confidence: 0.96 },
        { detectedLanguage: 'en', confidence: 0.03 },
      ],
    };
  }
  if (/[\\u4e00-\\u9fff]/.test(sample)) {
    return {
      detections: [
        { detectedLanguage: 'zh', confidence: 0.95 },
        { detectedLanguage: 'ja', confidence: 0.04 },
      ],
    };
  }
  if (
    /[¿¡ñáéíóú]/i.test(sample) ||
    /\\b(?:hola|gracias|señales|reactivo|para|con|aplicación|resumen|idioma)\\b/i.test(sample)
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
    /\\b(?:bonjour|merci|avec|pour|signaux|navigateur|français|données)\\b/i.test(sample)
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
    /\\b(?:hallo|danke|entwickler|anwendung|signale|sprache|deutsch|und)\\b/i.test(sample)
  ) {
    return {
      detections: [
        { detectedLanguage: 'de', confidence: 0.93 },
        { detectedLanguage: 'en', confidence: 0.05 },
      ],
    };
  }
  if (/\\b(?:olá|obrigado|aplicação|português|sinais|navegador)\\b/i.test(sample)) {
    return {
      detections: [
        { detectedLanguage: 'pt', confidence: 0.92 },
        { detectedLanguage: 'es', confidence: 0.06 },
      ],
    };
  }
  if (/\\b(?:ciao|grazie|segnali|sviluppatori|italiano)\\b/i.test(sample)) {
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
    const versionMatch = /v\\d+\\.\\d+\\.\\d+/i.exec(userPrompt);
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
    const cityMatch = /\\bin\\s+([A-Z][a-zA-Z\\s]{1,24})/.exec(userPrompt);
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
      .split(/[\\s_-]+/)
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
    return \`Execution paused: tool "\${denied[0].name}" was denied by human approval. No changes were applied.\`;
  }
  const errored = toolResults.filter((r) => r.isError);
  if (errored.length > 0) {
    return \`Tool "\${errored[0].name}" returned an error: \${errored[0].content}\`;
  }
  const first = toolResults[0];
  try {
    const parsed = JSON.parse(first.content) as Record<string, unknown>;
    if (Array.isArray(parsed['blockers']) && typeof parsed['status'] === 'string') {
      const release = typeof parsed['release'] === 'string' ? parsed['release'] : 'v2.4.0';
      const blockers = parsed['blockers'].map((item) => \`• \${String(item)}\`).join('\\n');
      return \`Release \${release} is currently \${parsed['status']} with \${parsed['blockers'].length} active blocker(s):\\n\${blockers}\`;
    }
    if (Array.isArray(parsed['matches'])) {
      const matches = parsed['matches'].map((item) => \`• \${String(item)}\`).join('\\n');
      return \`Found \${parsed['matches'].length} documentation match(es) via \${first.name}:\\n\${matches}\`;
    }
  } catch {
    // Fall through to plain summary.
  }
  return \`Completed \${first.name} and synthesized result: \${first.content}\`;
}

function buildStructuredAgentTurn(promptText: string): Record<string, unknown> {
  if (/TOOL_RESULT\\(/i.test(promptText)) {
    const resultMatches = Array.from(
      promptText.matchAll(/TOOL_RESULT\\(([^,)]+)[^)]*\\):\\s*(.+)/g),
    ).map((m) => ({
      name: m[1].trim(),
      content: m[2].trim(),
      denied: /"denied"\\s*:\\s*true/.test(m[2]),
      isError: /"error"\\s*:/.test(m[2]),
    }));
    return {
      type: 'final',
      text: formatFinalAgentAnswer(resultMatches),
    };
  }

  let parsedTools: ParsedToolDescriptor[] = [];
  const toolsMatch = /Available tools:\\s*(\\[[\\s\\S]*?\\])\\nConversation:/m.exec(promptText);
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

  const userLines = Array.from(promptText.matchAll(/^USER:\\s*(.+)$/gm));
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
    text: buildReply(lastUserPrompt),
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
      id: \`sim-call-\${callCounter()}\`,
      name: selectedTool.name,
      args: inferToolArgs(selectedTool, lastUserPrompt),
    };
    return {
      toolCalls: [toolCall],
    };
  }

  return {
    text: buildReply(lastUserPrompt),
  };
}

function buildStructured(input: AiPromptInput, schema: object): Record<string, unknown> {
  const text = promptInputToText(input).trim();
  const properties = (schema as { properties?: Record<string, unknown> }).properties ?? {};
  const keys = new Set(Object.keys(properties));

  if (keys.has('type') && keys.has('toolCalls')) {
    return buildStructuredAgentTurn(text);
  }

  if (keys.has('valid') && keys.has('reason')) {
    const valueMatch = /Value:\\s*([\\s\\S]*?)(?:\\nRespond with JSON|$)/i.exec(text);
    const evaluated = (valueMatch?.[1] ?? text).trim();
    const hasPhone = /(?:\\+?\\d[\\d\\s().-]{6,}\\d|\\b\\d{3}[-.\\s]?\\d{3}[-.\\s]?\\d{4}\\b)/.test(evaluated);
    const hasDisallowed = /\\b(?:call me|phone number|whatsapp|spam|invalid)\\b/i.test(evaluated);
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
    const nameMatch = /\\b([A-Z][a-z]+\\s+[A-Z][a-z]+)\\b/.exec(text);
    const name = nameMatch?.[1] ?? 'Elena Vance';
    const bio =
      text.length > 24
        ? \`\${name} is a senior Angular engineer specializing in zoneless signals, accessible UI architecture, and on-device AI workflows.\`
        : 'Staff Angular engineer building signal-first, zoneless web applications with browser-native AI.';
    return { name, bio };
  }

  if (keys.has('detections')) {
    return detectLanguages(text);
  }

  if (keys.has('highlights')) {
    return {
      title: text.length > 0 && text.length <= 72 ? text : 'Angular Signals & Zoneless Summary',
      highlights: [
        'Fine-grained reactivity without Zone.js overhead',
        'Progressive streaming into Angular signals',
        'Automatic fallback when window.LanguageModel is unavailable',
      ],
    };
  }

  if (keys.has('sentiment') && keys.has('confidence')) {
    const lower = text.toLowerCase();
    const isNegative = /slow|bug|broken|error|fail|crash/.test(lower);
    const isNeutral =
      /update|release|version|docs|guide/.test(lower) && !/great|fast|love/.test(lower);
    return {
      sentiment: isNegative ? 'negative' : isNeutral ? 'neutral' : 'positive',
      confidence: isNegative ? 0.89 : isNeutral ? 0.82 : 0.94,
      summary: text ? \`Analyzed: \${text.slice(0, 64)}\` : 'Positive developer feedback.',
      keyPhrases: ['signal-first', 'streaming', 'fallback-ready'],
    };
  }

  if (keys.has('entities') && keys.has('topic')) {
    const fallbackEntities = [
      { name: '@angular-helpers/ai', type: 'package' },
      { name: 'W3C Prompt API', type: 'standard' },
      { name: 'Angular Signals', type: 'framework-feature' },
    ];
    return {
      topic: text || 'Angular On-Device AI Architecture',
      entities: fallbackEntities,
      mentionsCount: fallbackEntities.length,
      requiresFollowUp: /\\?|follow[- ]?up|todo|urgent|blocker/i.test(text),
    };
  }

  return {
    title: text.length > 0 && text.length <= 72 ? text : 'Migrate @angular-helpers/ai demo',
    priority: classifyTaskPriority(text),
    assignee: 'Frontend Team',
    tags: ['signals', 'w3c-prompt-api', 'streaming'],
    completed: false,
  };
}

/**
 * Deterministic client-side fallback AiProvider bundled into StackBlitz demos
 * so @angular-helpers/ai playgrounds work across Chrome, Firefox, and Safari
 * without API keys or Chrome Prompt API flags.
 */
export function createDemoFallbackProvider(): AiProvider {
  const buildSession = (sessionOptions: AiSessionOptions, startUsage: number): AiSession => {
    let destroyed = false;
    let usage = startUsage;
    let toolCallSeq = 0;
    const overflowListeners = new Set<() => void>();

    const recordTokens = (delta: number) => {
      usage = Math.min(CONTEXT_WINDOW, usage + delta);
      if (usage >= CONTEXT_WINDOW) {
        overflowListeners.forEach((listener) => listener());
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
        return CONTEXT_WINDOW;
      },
      async prompt(input: AiPromptInput, options?: AiPromptOptions): Promise<string> {
        ensureActive(options?.signal);
        const reply = buildReply(input, sessionOptions.systemPrompt);
        await wait(TOKEN_DELAY_MS, options?.signal);
        ensureActive(options?.signal);
        recordTokens(estimateTokens(input) + estimateTokens(reply));
        return reply;
      },
      async *promptStreaming(
        input: AiPromptInput,
        options?: AiPromptOptions,
      ): AsyncIterable<string> {
        ensureActive(options?.signal);
        const reply = buildReply(input, sessionOptions.systemPrompt);
        const chunks = reply.match(/\\S+\\s*|\\n/g) ?? [reply];
        recordTokens(estimateTokens(input));
        for (const chunk of chunks) {
          await wait(TOKEN_DELAY_MS, options?.signal);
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
        await wait(STRUCTURED_DELAY_MS, options?.signal);
        ensureActive(options?.signal);
        const result = buildStructured(input, responseConstraint);
        recordTokens(estimateTokens(input) + estimateTokens(JSON.stringify(result)));
        return result as T;
      },
      async *promptStructuredStreaming<T>(
        input: AiPromptInput,
        responseConstraint: object,
        options?: AiPromptOptions,
      ): AsyncIterable<DeepPartial<T>> {
        ensureActive(options?.signal);
        const full = buildStructured(input, responseConstraint);
        const partial: Record<string, unknown> = {};
        recordTokens(estimateTokens(input));
        for (const [key, value] of Object.entries(full)) {
          await wait(STRUCTURED_DELAY_MS, options?.signal);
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
        await wait(STRUCTURED_DELAY_MS, options?.signal);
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
        return () => overflowListeners.delete(listener);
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
      return buildSession(sessionOptions, 128);
    },
  };
}
`;

function resolveRootPackageName(packageName: string): string {
  const trimmed = packageName.trim();
  if (!trimmed) {
    return '';
  }
  const parts = trimmed.split('/');
  if (trimmed.startsWith('@')) {
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : trimmed;
  }
  return parts[0] ?? '';
}

export interface StackBlitzSnippetValidation {
  readonly valid: boolean;
  readonly issues: readonly string[];
}

const COMPONENT_DECORATOR_RE = /@Component\s*\(/;
const EXPORTED_CLASS_RE = /export\s+class\s+([A-Za-z0-9_]+)/;
const SELECTOR_PROPERTY_RE = /selector\s*:\s*['"`]([^'"`]+)['"`]/;
const TEMPLATE_PROPERTY_RE = /(?:^|[\s,{])template(?:Url)?\s*:\s*['"`]/;
const TEMPLATE_URL_PROPERTY_RE = /templateUrl\s*:\s*['"`][^'"`]+['"`]/;
const ANGULAR_CORE_COMPONENT_IMPORT_RE =
  /import\s*\{[^}]*\bComponent\b[^}]*\}\s*from\s*['"]@angular\/core['"]/;

export function validateRunnableComponentSnippet(code: string): StackBlitzSnippetValidation {
  const issues: string[] = [];

  if (!COMPONENT_DECORATOR_RE.test(code)) {
    issues.push('Missing @Component decorator');
  }
  if (!EXPORTED_CLASS_RE.test(code)) {
    issues.push('Missing exported component class');
  }
  if (!SELECTOR_PROPERTY_RE.test(code)) {
    issues.push('Missing selector property');
  }
  if (!TEMPLATE_PROPERTY_RE.test(code)) {
    issues.push('Missing template or templateUrl property');
  }
  if (!ANGULAR_CORE_COMPONENT_IMPORT_RE.test(code)) {
    issues.push('Missing Component import from @angular/core');
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

export function isRunnableComponentSnippet(code: string): boolean {
  return validateRunnableComponentSnippet(code).valid;
}

function extractExportedClassName(tsCode: string): string | null {
  const match = EXPORTED_CLASS_RE.exec(tsCode);
  return match ? match[1] : null;
}

function extractSelector(tsCode: string): string | null {
  const match = SELECTOR_PROPERTY_RE.exec(tsCode);
  return match ? match[1] : null;
}

function escapeSingleQuotedTs(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function normalizeComponentTs(
  tsCode: string,
  htmlCode: string,
  title: string,
  selector: string,
): string {
  let normalized = tsCode;

  if (TEMPLATE_URL_PROPERTY_RE.test(normalized)) {
    normalized = normalized.replace(
      TEMPLATE_URL_PROPERTY_RE,
      "templateUrl: './app.component.html'",
    );
  }

  const decoratorMatch = /@Component\s*\(\s*\{/.exec(normalized);
  if (!decoratorMatch) {
    return normalized;
  }

  const injectedProps: string[] = [];
  if (!SELECTOR_PROPERTY_RE.test(normalized)) {
    injectedProps.push(`selector: '${escapeSingleQuotedTs(selector)}'`);
  }
  if (!TEMPLATE_PROPERTY_RE.test(normalized)) {
    if (htmlCode.trim().length > 0) {
      injectedProps.push("templateUrl: './app.component.html'");
    } else {
      const safeTitle = escapeSingleQuotedTs(escapeHtml(title));
      injectedProps.push(`template: '<p>${safeTitle}</p>'`);
    }
  }

  if (injectedProps.length > 0) {
    const insertAt = decoratorMatch.index + decoratorMatch[0].length;
    const prefix = normalized.slice(0, insertAt);
    const suffix = normalized.slice(insertAt);
    const hasTrailingContent = !/^\s*\}/.test(suffix);
    const separator = hasTrailingContent ? ', ' : ' ';
    normalized = `${prefix} ${injectedProps.join(', ')}${separator}${suffix.trimStart()}`;
  }

  return normalized;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildStackBlitzPayload(options: StackBlitzDemoOptions): StackBlitzPayload {
  const rootPackageName = resolveRootPackageName(options.packageName);
  const rootPackageDistTag = options.releaseChannel === 'next' ? 'next' : 'latest';
  const dependencies: Record<string, string> = {
    ...BASE_ANGULAR_DEPENDENCIES,
    ...PACKAGE_PEER_DEPENDENCIES[rootPackageName],
    ...(rootPackageName ? { [rootPackageName]: rootPackageDistTag } : {}),
    ...options.extraDependencies,
  };

  const className = extractExportedClassName(options.tsCode) ?? 'AppComponent';
  const selector = extractSelector(options.tsCode) ?? 'app-root';
  const normalizedTs = normalizeComponentTs(
    options.tsCode,
    options.htmlCode,
    options.title,
    selector,
  );
  const resolvedHtml =
    TEMPLATE_URL_PROPERTY_RE.test(normalizedTs) && options.htmlCode.trim().length === 0
      ? `<p>${escapeHtml(options.title)}</p>\n`
      : options.htmlCode;

  const providerImports = new Map<string, Set<string>>();
  const providerExpressions: string[] = [];
  const seenExpressions = new Set<string>();

  const addImportSymbols = (importFrom: string, symbols: readonly string[]): void => {
    const existing = providerImports.get(importFrom) ?? new Set<string>();
    for (const symbol of symbols) {
      existing.add(symbol);
    }
    providerImports.set(importFrom, existing);
  };

  const addProvider = (provider: DemoProviderConfig): void => {
    if (seenExpressions.has(provider.expression)) {
      return;
    }
    seenExpressions.add(provider.expression);
    addImportSymbols(provider.importFrom, provider.imports);
    for (const extra of provider.extraImports ?? []) {
      addImportSymbols(extra.importFrom, extra.imports);
    }
    providerExpressions.push(provider.expression);
  };

  for (const provider of options.providers ?? []) {
    addProvider(provider);
  }

  const hasHttpProvider = providerExpressions.some(
    (expr) => expr.includes('provideHttpClient') || expr.includes('provideWorkerHttpClient'),
  );
  if (/\b(?:HttpClient|httpResource)\b/.test(options.tsCode) && !hasHttpProvider) {
    addProvider({
      importFrom: '@angular/common/http',
      imports: ['provideHttpClient'],
      expression: 'provideHttpClient()',
    });
  }

  const hasRouterProvider = providerExpressions.some((expr) => expr.includes('provideRouter'));
  if (options.tsCode.includes('@angular-helpers/core/router') && !hasRouterProvider) {
    addProvider({
      importFrom: '@angular/router',
      imports: ['provideRouter'],
      expression: 'provideRouter([])',
    });
  }

  const referencesDemoFallback = providerExpressions.some((expr) =>
    expr.includes('createDemoFallbackProvider'),
  );
  if (referencesDemoFallback) {
    addImportSymbols(AI_FALLBACK_PROVIDER_IMPORT, ['createDemoFallbackProvider']);
  }

  const importLines = Array.from(providerImports.entries()).map(
    ([modulePath, symbols]) => `import { ${Array.from(symbols).join(', ')} } from '${modulePath}';`,
  );

  const bootstrapCall =
    providerExpressions.length > 0
      ? `bootstrapApplication(${className}, {\n  providers: [${providerExpressions.join(', ')}],\n}).catch((err) => console.error(err));`
      : `bootstrapApplication(${className}).catch((err) => console.error(err));`;

  const mainTs = [
    "import { bootstrapApplication } from '@angular/platform-browser';",
    ...importLines,
    `import { ${className} } from './app/app.component';`,
    '',
    bootstrapCall,
    '',
  ].join('\n');

  const indexHtml = [
    '<!doctype html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="utf-8" />',
    `    <title>${escapeHtml(options.title)} — Angular Helpers</title>`,
    '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
    '  </head>',
    '  <body>',
    `    <${selector}></${selector}>`,
    '  </body>',
    '</html>',
    '',
  ].join('\n');

  const stylesCss = [
    ':root {',
    '  color-scheme: dark;',
    '  font-family: Inter, system-ui, -apple-system, sans-serif;',
    '}',
    'body {',
    '  margin: 0;',
    '  padding: 1.5rem;',
    '  background: rgb(6 9 14);',
    '  color: rgb(243 244 246);',
    '}',
    'button {',
    '  cursor: pointer;',
    '  padding: 0.5rem 1rem;',
    '  border-radius: 0.5rem;',
    '  border: 1px solid rgba(255, 255, 255, 0.15);',
    '  background: rgb(14 165 233);',
    '  color: rgb(6 9 14);',
    '  font-weight: 600;',
    '}',
    'pre {',
    '  background: rgb(15 20 28);',
    '  padding: 1rem;',
    '  border-radius: 0.75rem;',
    '  overflow-x: auto;',
    '}',
    '',
  ].join('\n');

  const packageJson = JSON.stringify(
    {
      name: `angular-helpers-demo-${slugify(options.title)}`,
      version: '0.0.0',
      private: true,
      scripts: {
        ng: 'ng',
        start: 'ng serve',
        build: 'ng build',
      },
      dependencies,
      devDependencies: BASE_ANGULAR_DEV_DEPENDENCIES,
      overrides: STACKBLITZ_PACKAGE_OVERRIDES,
    },
    null,
    2,
  );

  const tsconfigJson = JSON.stringify(
    {
      compileOnSave: false,
      compilerOptions: {
        outDir: './dist/out-tsc',
        strict: true,
        target: 'ES2022',
        module: 'ES2022',
        lib: ['ES2022', 'DOM'],
        moduleResolution: 'bundler',
        skipLibCheck: true,
        experimentalDecorators: true,
      },
    },
    null,
    2,
  );

  const angularJson = JSON.stringify(
    {
      $schema: './node_modules/@angular/cli/lib/config/schema.json',
      version: 1,
      newProjectRoot: 'projects',
      projects: {
        demo: {
          projectType: 'application',
          root: '',
          sourceRoot: 'src',
          architect: {
            build: {
              builder: '@angular/build:application',
              options: {
                outputPath: 'dist/demo',
                index: 'src/index.html',
                browser: 'src/main.ts',
                tsConfig: 'tsconfig.json',
                styles: ['src/styles.css'],
              },
              configurations: {
                production: {
                  outputHashing: 'all',
                },
                development: {
                  optimization: false,
                  extractLicenses: false,
                  sourceMap: true,
                },
              },
              defaultConfiguration: 'production',
            },
            serve: {
              builder: '@angular/build:dev-server',
              options: {
                buildTarget: 'demo:build',
              },
              configurations: {
                production: {
                  buildTarget: 'demo:build:production',
                },
                development: {
                  buildTarget: 'demo:build:development',
                },
              },
              defaultConfiguration: 'development',
            },
          },
        },
      },
    },
    null,
    2,
  );

  const files: Record<string, string> = {
    'package.json': packageJson,
    'angular.json': angularJson,
    'tsconfig.json': tsconfigJson,
    'src/index.html': indexHtml,
    'src/styles.css': stylesCss,
    'src/main.ts': mainTs,
    'src/app/app.component.ts': normalizedTs,
    'src/app/app.component.html': resolvedHtml,
    ...options.extraFiles,
  };

  if (options.tsCode.includes('./echo.worker') && !files['src/app/echo.worker.ts']) {
    files['src/app/echo.worker.ts'] = ECHO_WORKER_SOURCE;
  }

  if (
    (rootPackageName === '@angular-helpers/ai' || referencesDemoFallback) &&
    !files[AI_FALLBACK_PROVIDER_PATH]
  ) {
    files[AI_FALLBACK_PROVIDER_PATH] = AI_DEMO_FALLBACK_PROVIDER_SOURCE;
  }

  return {
    title: `${options.title} — Angular Helpers`,
    description:
      options.description ?? `Interactive Angular Helpers demo for ${options.packageName}`,
    template: 'node',
    dependencies,
    files,
  };
}
