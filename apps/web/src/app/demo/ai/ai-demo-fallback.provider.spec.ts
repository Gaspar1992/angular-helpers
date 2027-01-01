import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { type AiCitation, defineAiTool, injectAiAgent } from '@angular-helpers/ai';
import { injectLanguageDetector, injectSummarizer } from '@angular-helpers/ai/tasks';
import {
  createSimulatedAiProvider,
  createSimulatedEmbeddingProvider,
  provideAiDemo,
} from './ai-demo-fallback.provider';

describe('createSimulatedAiProvider', () => {
  it('reports fallback kind and available status deterministically', async () => {
    const provider = createSimulatedAiProvider({ tokenDelayMs: 0, structuredDelayMs: 0 });
    expect(provider.kind).toBe('fallback');
    await expect(provider.availability()).resolves.toBe('available');
  });

  it('streams tokens deterministically and updates contextUsage', async () => {
    const provider = createSimulatedAiProvider({
      tokenDelayMs: 0,
      initialContextUsage: 100,
      contextWindow: 4096,
    });

    const progressUpdates: number[] = [];
    const session = await provider.createSession({}, (percent) => progressUpdates.push(percent));
    expect(progressUpdates).toEqual([100]);
    expect(session.contextUsage).toBe(100);
    expect(session.contextWindow).toBe(4096);

    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Explain Angular signal inputs')) {
      chunks.push(chunk);
    }

    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.join('')).toContain('Reactive by default');
    expect(session.contextUsage).toBeGreaterThan(100);

    session.destroy();
  });

  it('aborts streaming cleanly mid-stream when AbortSignal fires', async () => {
    const provider = createSimulatedAiProvider({ tokenDelayMs: 25 });
    const session = await provider.createSession({});
    const controller = new AbortController();

    const chunks: string[] = [];
    await expect(async () => {
      for await (const chunk of session.promptStreaming('Compare zoneless Angular vs Zone.js', {
        signal: controller.signal,
      })) {
        chunks.push(chunk);
        controller.abort();
      }
    }).rejects.toThrow();

    expect(chunks.length).toBe(1);
    session.destroy();
  });

  it('streams progressive partial JSON objects for task, sentiment, and entity schemas', async () => {
    const provider = createSimulatedAiProvider({ structuredDelayMs: 0 });
    const session = await provider.createSession({});

    const taskSchema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        priority: { enum: ['low', 'medium', 'high'] },
        assignee: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        completed: { type: 'boolean' },
      },
      required: ['title', 'priority', 'assignee', 'tags', 'completed'],
    } as const;

    const partials: Record<string, unknown>[] = [];
    for await (const partial of session.promptStructuredStreaming!<Record<string, unknown>>(
      'Ship AI demo',
      taskSchema,
    )) {
      partials.push(partial);
    }

    expect(partials.length).toBe(5);
    expect(Object.keys(partials[0])).toEqual(['title']);
    expect(partials[partials.length - 1]).toEqual({
      title: 'Ship AI demo',
      priority: 'medium',
      assignee: 'Frontend Team',
      tags: ['signals', 'w3c-prompt-api', 'streaming'],
      completed: false,
    });

    const urgentTask = await session.promptStructured<{ priority: string }>(
      'Urgent blocker: fix streaming race condition ASAP',
      taskSchema,
    );
    expect(urgentTask.priority).toBe('high');

    const lowTask = await session.promptStructured<{ priority: string }>(
      'Nice to have minor backlog cleanup for later',
      taskSchema,
    );
    expect(lowTask.priority).toBe('low');

    const neutralTask = await session.promptStructured<{ priority: string }>(
      'Document signal-based forms migration steps',
      taskSchema,
    );
    expect(neutralTask.priority).toBe('medium');

    const sentimentSchema = {
      type: 'object',
      properties: {
        sentiment: { enum: ['positive', 'neutral', 'negative'] },
        confidence: { type: 'number' },
        summary: { type: 'string' },
        keyPhrases: { type: 'array', items: { type: 'string' } },
      },
    } as const;

    const sentimentResult = await session.promptStructured<{ sentiment: string }>(
      'This has a slow crash bug',
      sentimentSchema,
    );
    expect(sentimentResult.sentiment).toBe('negative');

    const entitySchema = {
      type: 'object',
      properties: {
        topic: { type: 'string' },
        entities: { type: 'array' },
        mentionsCount: { type: 'number' },
        requiresFollowUp: { type: 'boolean' },
      },
    } as const;

    const customEntityResult = await session.promptStructured<{
      topic: string;
      entities: { name: string; type: string }[];
      mentionsCount: number;
      requiresFollowUp: boolean;
    }>('Follow up on @angular-helpers/storage and GraphQL API with Supabase?', entitySchema);
    expect(customEntityResult.topic).toContain('@angular-helpers/storage');
    expect(customEntityResult.entities.map((e) => e.name)).toEqual([
      '@angular-helpers/storage',
      'GraphQL API',
      'Supabase',
    ]);
    expect(customEntityResult.mentionsCount).toBe(3);
    expect(customEntityResult.requiresFollowUp).toBe(true);

    const lowercaseEntityResult = await session.promptStructured<{
      topic: string;
      entities: { name: string; type: string }[];
      mentionsCount: number;
      requiresFollowUp: boolean;
    }>('redis cache worker', entitySchema);
    expect(lowercaseEntityResult.topic).toBe('redis cache worker');
    expect(lowercaseEntityResult.entities.map((e) => e.name)).toEqual(['redis', 'cache', 'worker']);
    expect(lowercaseEntityResult.mentionsCount).toBe(3);
    expect(lowercaseEntityResult.requiresFollowUp).toBe(false);

    session.destroy();
  });

  it('implements promptToolTurn() and AGENT_TURN_RESPONSE_SCHEMA for multi-step tool loops', async () => {
    const provider = createSimulatedAiProvider({ tokenDelayMs: 0, structuredDelayMs: 0 });
    const session = await provider.createSession({});

    const releaseTool = defineAiTool({
      name: 'getReleaseStatus',
      description: 'Checks release health',
      execute: () => ({ release: 'v2.4.0', status: 'at_risk', blockers: ['Safari timeout'] }),
    });

    const firstTurn = await session.promptToolTurn!({
      messages: [
        {
          id: 'u-1',
          role: 'user',
          content: 'Check release status for v2.4.0',
          createdAt: new Date(),
        },
      ],
      tools: [releaseTool],
    });
    expect(firstTurn.toolCalls).toHaveLength(1);
    expect(firstTurn.toolCalls?.[0]?.name).toBe('getReleaseStatus');
    expect(firstTurn.toolCalls?.[0]?.args).toEqual({ release: 'v2.4.0', includeBlockers: true });

    const finalTurn = await session.promptToolTurn!({
      messages: [
        {
          id: 'u-1',
          role: 'user',
          content: 'Check release status for v2.4.0',
          createdAt: new Date(),
        },
        {
          id: 't-1',
          role: 'tool',
          content: JSON.stringify({
            release: 'v2.4.0',
            status: 'at_risk',
            blockers: ['Safari timeout'],
          }),
          toolResult: { toolCallId: 'c-1', name: 'getReleaseStatus' },
          createdAt: new Date(),
        },
      ],
      tools: [releaseTool],
    });
    expect(finalTurn.text).toContain('v2.4.0');
    expect(finalTurn.text).toContain('at_risk');

    const agentTurnSchema = {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['tool_call', 'final'] },
        toolCalls: { type: 'array' },
        text: { type: 'string' },
      },
      required: ['type'],
    } as const;

    const structuredCall = await session.promptStructured<{
      type: string;
      toolCalls?: { name: string }[];
    }>(
      'Available tools: [{"name":"searchDocs","description":"Search docs"}]\nConversation:\nUSER: Search docs for signals',
      agentTurnSchema,
    );
    expect(structuredCall.type).toBe('tool_call');
    expect(structuredCall.toolCalls?.[0]?.name).toBe('searchDocs');

    const structuredFinal = await session.promptStructured<{ type: string; text?: string }>(
      'TOOL_RESULT(searchDocs, id=1): {"matches":["injectAiAgent"]}',
      agentTurnSchema,
    );
    expect(structuredFinal.type).toBe('final');
    expect(structuredFinal.text).toContain('injectAiAgent');

    session.destroy();
  });

  it('handles LANGUAGE_DETECTION_SCHEMA and task-aware text replies', async () => {
    const provider = createSimulatedAiProvider({ tokenDelayMs: 0, structuredDelayMs: 0 });
    const detectorSession = await provider.createSession({});

    const langSchema = {
      type: 'object',
      properties: {
        detections: { type: 'array' },
      },
      required: ['detections'],
    } as const;

    const spanish = await detectorSession.promptStructured<{
      detections: { detectedLanguage: string; confidence: number }[];
    }>('Hola equipo, las señales de Angular son geniales.', langSchema);
    expect(spanish.detections[0]?.detectedLanguage).toBe('es');
    expect(spanish.detections[0]?.confidence).toBeGreaterThan(0.8);

    const french = await detectorSession.promptStructured<{
      detections: { detectedLanguage: string; confidence: number }[];
    }>('Bonjour, les signaux Angular dans le navigateur.', langSchema);
    expect(french.detections[0]?.detectedLanguage).toBe('fr');

    const japanese = await detectorSession.promptStructured<{
      detections: { detectedLanguage: string; confidence: number }[];
    }>('こんにちは、Angularシグナルです。', langSchema);
    expect(japanese.detections[0]?.detectedLanguage).toBe('ja');

    detectorSession.destroy();

    const summarizerSession = await provider.createSession({
      systemPrompt:
        'You are a precise text summarization engine. Return only the summary without preamble.',
    });
    const summary = await summarizerSession.prompt(
      'Angular signals simplify reactivity. Fallback providers make demos reliable.',
    );
    expect(summary).toContain('• Angular signals simplify reactivity.');
    summarizerSession.destroy();

    const translatorSession = await provider.createSession({
      systemPrompt:
        'You are a precise translator. Translate the user input from "en" to "es". Return only the translated text without explanations.',
    });
    const translation = await translatorSession.prompt('Hello Angular signals');
    expect(translation).toContain('Traducción (es)');
    expect(translation).toContain('Hola');
    translatorSession.destroy();

    const writerSession = await provider.createSession({
      systemPrompt: 'You are a writing assistant. Tone: formal.',
    });
    const draft = await writerSession.prompt('on-device AI');
    expect(draft).toContain('Regarding on-device AI');
    writerSession.destroy();

    const rewriterSession = await provider.createSession({
      systemPrompt: 'You are a text rewriting assistant. Tone adjustment: more-formal.',
    });
    const rewritten = await rewriterSession.prompt("We don't need API keys.");
    expect(rewritten).toContain('do not');
    rewriterSession.destroy();
  });

  it('runs injectAiAgent, injectLanguageDetector, and injectSummarizer end-to-end with provideAiDemo()', async () => {
    TestBed.configureTestingModule({
      providers: [provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [
          defineAiTool({
            name: 'getReleaseStatus',
            description: 'Get release health',
            execute: () => ({
              release: 'v2.4.0',
              status: 'at_risk',
              blockers: ['Safari timeout'],
            }),
          }),
        ],
      }),
    );

    const finalMsg = await agent.run('Check release status for v2.4.0');
    expect(finalMsg?.content).toContain('v2.4.0');
    expect(agent.steps().length).toBeGreaterThanOrEqual(2);
    expect(agent.error()).toBeNull();

    const detector = TestBed.runInInjectionContext(() => injectLanguageDetector());
    const detections = await detector.detect('Hola equipo, bienvenido a Angular.');
    expect(detections[0]?.detectedLanguage).toBe('es');
    expect(detector.topLanguage()?.detectedLanguage).toBe('es');
    expect(detector.error()).toBeNull();

    const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
    const summaryText = await summarizer.summarize(
      'First sentence about signals. Second sentence about fallback.',
    );
    expect(summaryText).toContain('First sentence about signals.');
    expect(summarizer.error()).toBeNull();
  });

  it('emits deterministic onReasoningDelta and onCitation callbacks during promptStreaming()', async () => {
    const provider = createSimulatedAiProvider({ tokenDelayMs: 0, structuredDelayMs: 0 });
    const session = await provider.createSession({});
    const reasoningDeltas: string[] = [];
    const citations: AiCitation[] = [];
    let streamed = '';

    for await (const chunk of session.promptStreaming('How does provideAi() fallback work?', {
      onReasoningDelta: (delta) => reasoningDeltas.push(delta),
      onCitation: (citation) => citations.push(citation),
    })) {
      streamed += chunk;
    }

    expect(streamed).toContain('provideAi');
    expect(reasoningDeltas.join('')).toContain('provideAi()');
    expect(citations.length).toBeGreaterThan(0);
    expect(citations[0]?.title).toContain('provideAi()');
    session.destroy();
  });

  it('produces deterministic normalized vectors from createSimulatedEmbeddingProvider()', async () => {
    const embedder = createSimulatedEmbeddingProvider({ dimensions: 32, delayMs: 0 });
    const single = await embedder.embed('Angular SSR TransferState hydration');
    expect(single.dimensions).toBe(32);
    expect(single.vector).toBeInstanceOf(Float32Array);
    expect(single.vector.length).toBe(32);

    const batch = await embedder.embedBatch(
      ['Angular SSR TransferState hydration', 'IndexedDB chat threads'],
      { outputFormat: 'number-array' },
    );
    expect(batch.vectors).toHaveLength(2);
    expect(batch.results).toHaveLength(2);
    expect(Array.isArray(batch.vectors[0])).toBe(true);
    expect(batch.vectors[0]).toEqual(Array.from(single.vector));
  });
});
