import { type Signal, signal } from '@angular/core';
import type { AiCitation, AiPromptOptions, AiSession } from '../models/ai.types';
import { mergeUniqueCitations } from './ai-chat-helpers';

/** Snapshot of turn metadata used for SSR TransferState hydration. */
export interface AiTurnMetadataSnapshot {
  readonly reasoning?: string;
  readonly citations?: readonly AiCitation[];
}

/** Shared turn-metadata state and callback builder for core AI primitives. */
export interface AiTurnMetadata {
  readonly reasoning: Signal<string>;
  readonly citations: Signal<readonly AiCitation[]>;
  reset(): void;
  createPromptOptions(abortSignal: AbortSignal, isCurrent: () => boolean): AiPromptOptions;
  syncFromSession(session: AiSession | null): void;
  restore(snapshot: AiTurnMetadataSnapshot): void;
}

/**
 * Manages readonly `reasoning` and `citations` signals for a single AI handle
 * and builds guarded `AiPromptOptions` (`onReasoningDelta`, `onCitation`) callbacks.
 */
export function createAiTurnMetadata(): AiTurnMetadata {
  const reasoning = signal('');
  const citations = signal<readonly AiCitation[]>([]);

  function reset(): void {
    reasoning.set('');
    citations.set([]);
  }

  function createPromptOptions(
    abortSignal: AbortSignal,
    isCurrent: () => boolean,
  ): AiPromptOptions {
    return {
      signal: abortSignal,
      onReasoningDelta: (delta) => {
        if (!isCurrent() || delta.length === 0) {
          return;
        }
        reasoning.update((prev) => prev + delta);
      },
      onCitation: (citation) => {
        if (!isCurrent()) {
          return;
        }
        citations.update((current) => mergeUniqueCitations(current, [citation]));
      },
    };
  }

  function syncFromSession(session: AiSession | null): void {
    if (!session) {
      return;
    }
    if (
      reasoning().length === 0 &&
      typeof session.lastTurnReasoning === 'string' &&
      session.lastTurnReasoning.length > 0
    ) {
      reasoning.set(session.lastTurnReasoning);
    }
    if (session.lastTurnCitations && session.lastTurnCitations.length > 0) {
      const sessionCitations = session.lastTurnCitations;
      citations.update((current) => mergeUniqueCitations(current, sessionCitations));
    }
  }

  function restore(snapshot: AiTurnMetadataSnapshot): void {
    if (typeof snapshot.reasoning === 'string') {
      reasoning.set(snapshot.reasoning);
    }
    if (Array.isArray(snapshot.citations)) {
      citations.set(mergeUniqueCitations([], snapshot.citations));
    }
  }

  return {
    reasoning: reasoning.asReadonly(),
    citations: citations.asReadonly(),
    reset,
    createPromptOptions,
    syncFromSession,
    restore,
  };
}
