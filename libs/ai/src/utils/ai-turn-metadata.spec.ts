import { describe, expect, it, vi } from 'vitest';
import type { AiCitation, AiSession } from '../models/ai.types';
import { createAiTurnMetadata } from './ai-turn-metadata';

function makeSession(overrides: Partial<AiSession> = {}): AiSession {
  return {
    prompt: vi.fn(),
    promptStreaming: vi.fn(),
    promptStructured: vi.fn(),
    destroy: vi.fn(),
    ...overrides,
  };
}

describe('createAiTurnMetadata', () => {
  it('starts empty and accumulates reasoning deltas and deduplicated citations via prompt options', () => {
    const metadata = createAiTurnMetadata();
    expect(metadata.reasoning()).toBe('');
    expect(metadata.citations()).toEqual([]);

    const controller = new AbortController();
    let current = true;
    const opts = metadata.createPromptOptions(controller.signal, () => current);

    expect(opts.signal).toBe(controller.signal);

    opts.onReasoningDelta?.('');
    opts.onReasoningDelta?.('Step 1. ');
    opts.onReasoningDelta?.('Step 2.');
    expect(metadata.reasoning()).toBe('Step 1. Step 2.');

    const spanA: AiCitation = {
      id: 'grounding-0',
      title: 'Angular Signals',
      url: 'https://angular.dev/guide/signals',
      snippet: 'First sentence.',
      startIndex: 0,
      endIndex: 15,
    };
    const spanB: AiCitation = {
      id: 'grounding-0',
      title: 'Angular Signals',
      url: 'https://angular.dev/guide/signals',
      snippet: 'Second sentence.',
      startIndex: 20,
      endIndex: 36,
    };

    opts.onCitation?.(spanA);
    opts.onCitation?.({ ...spanA });
    opts.onCitation?.(spanB);
    expect(metadata.citations()).toEqual([spanA, spanB]);

    // Stale callbacks must be ignored
    current = false;
    opts.onReasoningDelta?.(' Stale');
    opts.onCitation?.({ id: 'grounding-1', url: 'https://example.com' });
    expect(metadata.reasoning()).toBe('Step 1. Step 2.');
    expect(metadata.citations()).toEqual([spanA, spanB]);

    metadata.reset();
    expect(metadata.reasoning()).toBe('');
    expect(metadata.citations()).toEqual([]);
  });

  it('syncs reasoning and citations from session metadata without duplicating streamed values', () => {
    const metadata = createAiTurnMetadata();
    const citation1: AiCitation = { id: 'c-1', url: 'https://a.test', title: 'A' };
    const citation2: AiCitation = { id: 'c-2', url: 'https://b.test', title: 'B' };

    metadata.syncFromSession(null);
    expect(metadata.reasoning()).toBe('');
    expect(metadata.citations()).toEqual([]);

    // Unary fallback: populates both reasoning and citations from session
    metadata.syncFromSession(
      makeSession({
        lastTurnReasoning: 'Unary thought',
        lastTurnCitations: [citation1],
      }),
    );
    expect(metadata.reasoning()).toBe('Unary thought');
    expect(metadata.citations()).toEqual([citation1]);

    // If reasoning is already populated, syncFromSession preserves it and merges only new citations
    metadata.syncFromSession(
      makeSession({
        lastTurnReasoning: 'Should not overwrite',
        lastTurnCitations: [citation1, citation2],
      }),
    );
    expect(metadata.reasoning()).toBe('Unary thought');
    expect(metadata.citations()).toEqual([citation1, citation2]);
  });

  it('restores reasoning and deduplicated citations from a TransferState snapshot', () => {
    const metadata = createAiTurnMetadata();
    const citation: AiCitation = {
      id: 'grounding-0',
      title: 'Docs',
      url: 'https://angular.dev',
      startIndex: 0,
      endIndex: 10,
    };

    metadata.restore({
      reasoning: 'Hydrated thought',
      citations: [citation, { ...citation }],
    });

    expect(metadata.reasoning()).toBe('Hydrated thought');
    expect(metadata.citations()).toEqual([citation]);
  });
});
