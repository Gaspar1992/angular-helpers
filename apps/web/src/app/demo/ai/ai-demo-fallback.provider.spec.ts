import { describe, expect, it } from 'vitest';
import { createSimulatedAiProvider } from './ai-demo-fallback.provider';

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
      priority: 'high',
      assignee: 'Frontend Team',
      tags: ['signals', 'w3c-prompt-api', 'streaming'],
      completed: false,
    });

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

    const entityResult = await session.promptStructured<{ mentionsCount: number }>(
      'Angular AI',
      entitySchema,
    );
    expect(entityResult.mentionsCount).toBe(3);

    session.destroy();
  });
});
