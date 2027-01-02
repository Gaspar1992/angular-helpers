import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import {
  AI_CHAT_PERSISTENCE,
  AI_FALLBACK_PROVIDER,
  AI_PROVIDERS,
  AI_ROUTING_POLICY,
  createAiTelemetryMiddleware,
  defineAiTool,
  injectAiAgent,
  injectChat,
  injectLanguageModel,
  injectStructuredObject,
  provideAi,
  withFallbackProvider,
  withMiddleware,
  type AiChatMessage,
  type AiCitation,
  type AiTelemetryFinishEvent,
  type AiTelemetryStartEvent,
} from '@angular-helpers/ai';
import {
  injectLanguageDetector,
  injectRewriter,
  injectSummarizer,
  injectTranslator,
  injectWriter,
} from '@angular-helpers/ai/tasks';
import {
  AiTestingController,
  createMockAiProvider,
  createMockAiSession,
  createMockChatPersistenceAdapter,
  createMockLanguageDetectorAdapter,
  createMockRewriterAdapter,
  createMockSummarizerAdapter,
  createMockTranslatorAdapter,
  createMockWriterAdapter,
  provideAiChatPersistenceTesting,
  provideAiTasksTesting,
  provideAiTesting,
  type MockChatPersistenceAdapter,
} from './index';

const RECIPE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    servings: { type: 'number' },
  },
  required: ['title', 'servings'],
} as const;

async function flushMicrotasks(count = 4): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await Promise.resolve();
  }
}

describe('@angular-helpers/ai/testing', () => {
  describe('provideAiTesting() & AiTestingController', () => {
    it('registers fallback provider by default and flushes prompt() deterministically', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      expect(lm.providerKind()).toBe('fallback');
      expect(lm.availability()).toBe('available');

      const pending = lm.prompt('Hello Angular');
      await flushMicrotasks();

      const req = controller.expectOne('Hello Angular');
      expect(req.method).toBe('prompt');
      expect(req.input).toBe('Hello Angular');
      expect(req.aborted).toBe(false);
      expect(req.settled).toBe(false);

      req.flush('Hello back!');
      expect(req.settled).toBe(true);

      const reply = await pending;
      expect(reply).toBe('Hello back!');
      expect(lm.text()).toBe('Hello back!');

      controller.verify();
    });

    it('registers built-in provider when providerKind is "built-in" without window.LanguageModel', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting({ providerKind: 'built-in', availability: 'available' })],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      expect(lm.providerKind()).toBe('built-in');
      expect(lm.availability()).toBe('available');

      const pending = lm.prompt('Built-in test');
      await flushMicrotasks();

      controller.expectOne({ method: 'prompt', input: /Built-in/ }).flush('Built-in reply');
      expect(await pending).toBe('Built-in reply');
      controller.verify();
    });

    it('drives promptStreaming() with incremental emitChunk() and complete()', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const chat = TestBed.runInInjectionContext(() => injectChat());
      await flushMicrotasks();

      const pending = chat.sendMessage('Stream please');
      await flushMicrotasks();

      const req = controller.expectOne({ method: 'promptStreaming', input: 'Stream please' });
      expect(chat.status()).toBe('submitted');

      req.emitChunk('Hello ');
      await flushMicrotasks();
      expect(chat.status()).toBe('streaming');
      expect(chat.messages()[1]?.content).toBe('Hello ');

      req.emitChunk('world!');
      await flushMicrotasks();
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
      expect(chat.messages()[1]?.content).toBe('Hello world!');

      req.complete();
      const result = await pending;
      expect(result?.content).toBe('Hello world!');
      expect(chat.status()).toBe('ready');

      controller.verify();
    });

    it('supports flush() directly on promptStreaming() requests', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      const pending = lm.promptStreaming('Quick stream');
      await flushMicrotasks();

      const req = controller.expectOne('Quick stream');
      req.flush('One-shot stream');

      expect(await pending).toBe('One-shot stream');
      expect(lm.text()).toBe('One-shot stream');
      controller.verify();
    });

    it('tracks AbortSignal cancellation mid-stream via req.aborted and settles cleanly', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const chat = TestBed.runInInjectionContext(() => injectChat());
      await flushMicrotasks();

      const pending = chat.sendMessage('Long response');
      await flushMicrotasks();

      const req = controller.expectOne('Long response');
      req.emitChunk('Partial ');
      await flushMicrotasks();
      expect(chat.status()).toBe('streaming');
      expect(req.aborted).toBe(false);

      chat.stop();
      expect(req.aborted).toBe(true);
      expect(req.settled).toBe(true);

      const result = await pending;
      expect(result?.content).toBe('Partial ');
      expect(chat.status()).toBe('ready');
      expect(chat.error()).toBeNull();

      // Aborted requests are settled, so verify() passes cleanly.
      controller.verify();
    });

    it('drives promptStructuredStreaming() with emitPartial() and flushStructured()', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const structured = TestBed.runInInjectionContext(() =>
        injectStructuredObject({ schema: RECIPE_SCHEMA }),
      );
      await flushMicrotasks();

      const pending = structured.submit('Make pasta');
      await flushMicrotasks();

      const req = controller.expectOne({
        method: 'promptStructuredStreaming',
        input: 'Make pasta',
        schema: RECIPE_SCHEMA,
      });

      req.emitPartial({ title: 'Pas' });
      await flushMicrotasks();
      expect(structured.status()).toBe('streaming');
      expect(structured.object()).toEqual({ title: 'Pas' });

      req.flushStructured({ title: 'Pasta', servings: 4 });
      const finalValue = await pending;
      expect(finalValue).toEqual({ title: 'Pasta', servings: 4 });
      expect(structured.status()).toBe('ready');

      controller.verify();
    });

    it('drives promptStructured() when supportsStructuredStreaming is false', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting({ supportsStructuredStreaming: false })],
      });

      const controller = TestBed.inject(AiTestingController);
      const structured = TestBed.runInInjectionContext(() =>
        injectStructuredObject({ schema: RECIPE_SCHEMA }),
      );
      await flushMicrotasks();

      const pending = structured.submit('Make salad');
      await flushMicrotasks();

      const req = controller.expectOne({ method: 'promptStructured', input: 'Make salad' });
      req.flushStructured({ title: 'Salad', servings: 2 });

      const finalValue = await pending;
      expect(finalValue).toEqual({ title: 'Salad', servings: 2 });
      controller.verify();
    });

    it('injects errors cleanly for both promise and streaming requests', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      const promptPromise = lm.prompt('fail prompt');
      await flushMicrotasks();
      controller.expectOne('fail prompt').error(new Error('Prompt failed'));
      await expect(promptPromise).rejects.toThrow('Prompt failed');
      expect(lm.error()).toBeInstanceOf(Error);

      const streamPromise = lm.promptStreaming('fail stream');
      await flushMicrotasks();
      const streamReq = controller.expectOne('fail stream');
      streamReq.emitChunk('Before error');
      await flushMicrotasks();
      streamReq.error('Stream exploded');
      await expect(streamPromise).rejects.toThrow('Stream exploded');

      controller.verify();
    });

    it('supports measureContextUsage(), append(), setContextUsage(), and triggerContextOverflow()', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting({ contextUsage: 100, contextWindow: 1000 })],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await lm.prepare();

      expect(lm.contextUsage()).toBe(100);
      expect(lm.contextWindow()).toBe(1000);
      expect(lm.contextOverflow()).toBe(false);

      const measurePromise = lm.measureContextUsage('count me');
      await flushMicrotasks();
      controller.expectOne({ method: 'measureContextUsage', input: 'count me' }).flush(25);
      expect(await measurePromise).toBe(25);

      const appendPromise = lm.append('context message');
      await flushMicrotasks();
      controller.setContextUsage(250, 1000);
      controller.expectOne({ method: 'append', input: 'context message' }).complete();
      await appendPromise;
      expect(lm.contextUsage()).toBe(250);

      controller.triggerContextOverflow();
      expect(lm.contextOverflow()).toBe(true);

      controller.verify();
    });

    it('supports setAvailability() and emitDownloadProgress() with immediate and deferred sessions', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting({ availability: 'downloadable', deferSessionCreation: true })],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      expect(lm.availability()).toBe('downloadable');

      const preparing = lm.prepare();
      await flushMicrotasks();

      controller.emitDownloadProgress(50);
      expect(lm.downloadProgress()).toBe(50);
      expect(lm.availability()).toBe('downloading');

      controller.emitDownloadProgress(100);
      await preparing;
      expect(lm.downloadProgress()).toBe(100);
      expect(lm.availability()).toBe('available');

      // setAvailability() updates subsequent probes on new handles.
      controller.setAvailability('unavailable');
      const secondLm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();
      expect(secondLm.availability()).toBe('unavailable');
      expect(secondLm.providerKind()).toBe('none');

      controller.verify();
    });

    it('supports match() predicates, expectNone(), and fails verify() on unmatched or unfulfilled requests', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await lm.prepare();

      controller.expectNone();

      const p1 = lm.prompt('First prompt');
      await flushMicrotasks();

      // Unmatched request fails verify()
      expect(() => controller.verify()).toThrow(/unmatched request/i);
      expect(() => controller.expectNone('First prompt')).toThrow(/Expected zero/);
      expect(() => controller.expectOne('Does not exist')).toThrow(/Expected one/);

      // Matching without flushing still fails verify() as unfulfilled
      const matched = controller.match((req) => req.promptText.startsWith('First'));
      expect(matched).toHaveLength(1);
      expect(() => controller.verify()).toThrow(/unfulfilled request/i);

      // Flushing settles the request and verify() passes
      matched[0].flush('Done');
      expect(await p1).toBe('Done');
      controller.verify();
    });

    it('throws helpful errors for invalid request method operations or double-settling', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await lm.prepare();

      const p1 = lm.prompt('Hello');
      await flushMicrotasks();
      const req = controller.expectOne('Hello');

      expect(() => req.emitChunk('bad')).toThrow(/promptStreaming/);
      expect(() => req.emitPartial({})).toThrow(/promptStructuredStreaming/);
      expect(() => req.flushStructured({})).toThrow(/structured requests/);
      expect(() => req.complete()).toThrow(/streaming or append/);

      req.flush('ok');
      expect(await p1).toBe('ok');
      expect(() => req.flush('twice')).toThrow(/already settled/);

      const p2 = lm.promptStructured('JSON', RECIPE_SCHEMA);
      await flushMicrotasks();
      const structuredReq = controller.expectOne({ method: 'promptStructured' });
      expect(() => structuredReq.flush('nope')).toThrow(/flushStructured/);
      structuredReq.flushStructured({ title: 'Soup', servings: 1 });
      await p2;

      controller.verify();
    });

    it('handles pre-aborted signals, non-streaming aborts, early iterator break, queued chunks/errors, and append flush', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const provider = controller.createTestingProvider();
      const session = await provider.createSession({});

      // Pre-aborted signal rejects immediately and does not leave an unmatched request
      const preAborted = new AbortController();
      preAborted.abort(new Error('Already aborted'));
      await expect(session.prompt('never', { signal: preAborted.signal })).rejects.toThrow(
        'Already aborted',
      );
      controller.expectNone();

      // Aborting an in-flight non-streaming prompt rejects with abort error
      const inflightAbort = new AbortController();
      const pendingPrompt = session.prompt('cancel me', { signal: inflightAbort.signal });
      const promptReq = controller.expectOne('cancel me');
      inflightAbort.abort();
      expect(promptReq.aborted).toBe(true);
      await expect(pendingPrompt).rejects.toThrow(/abort/i);

      // Queued chunk before consumer reads + early break triggers iterator return()
      const stream = session.promptStreaming('early break');
      const streamReq = controller.expectOne('early break');
      streamReq.emitChunk('first');
      streamReq.emitChunk('second');
      const received: string[] = [];
      for await (const chunk of stream) {
        received.push(chunk);
        break;
      }
      expect(received).toEqual(['first']);
      expect(streamReq.settled).toBe(true);

      // Stream error queued before consumer reads
      const errStream = session.promptStreaming('queued error');
      const errReq = controller.expectOne('queued error');
      errReq.error('boom before read');
      await expect(async () => {
        for await (const _chunk of errStream) {
          // should reject on first next()
        }
      }).rejects.toThrow('boom before read');

      // flush() on append() and empty flush() on prompt() / promptStreaming()
      const appendPending = session.append('extra');
      controller.expectOne({ method: 'append', input: 'extra' }).flush();
      await appendPending;

      const emptyPrompt = session.prompt('empty');
      controller.expectOne('empty').flush();
      expect(await emptyPrompt).toBe('');

      const emptyStream = session.promptStreaming('empty stream');
      controller.expectOne('empty stream').flush();
      const emptyChunks: string[] = [];
      for await (const c of emptyStream) {
        emptyChunks.push(c);
      }
      expect(emptyChunks).toEqual([]);

      session.destroy();
      controller.verify();
    });

    it('supports all matcher forms, custom descriptions, queued/active download progress, flushSession(), and clone()', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting({ availability: 'downloadable', deferSessionCreation: true })],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      // Queue download progress before session creation, then explicitly flushSession()
      controller.emitDownloadProgress(15);
      const preparing = lm.prepare();
      await flushMicrotasks();
      expect(lm.downloadProgress()).toBe(15);
      controller.flushSession();
      await preparing;

      // Active session receives subsequent download progress updates and usage-only updates
      controller.emitDownloadProgress(80);
      expect(lm.downloadProgress()).toBe(80);
      controller.setContextUsage(333);

      // Clone creates a new active session wired to the same controller
      const clonedLm = await lm.clone();
      expect(clonedLm.contextUsage()).toBe(333);
      const clonedPending = clonedLm.prompt('Cloned hello');
      await flushMicrotasks();

      // Matcher edge cases & error descriptions
      expect(() => controller.expectOne(/DoesNotMatch/)).toThrow(/prompt matching/);
      expect(() => controller.expectOne(() => false)).toThrow(/predicate matcher/);
      expect(() =>
        controller.expectOne({ method: 'promptStreaming', input: /Nope/, schema: RECIPE_SCHEMA }),
      ).toThrow(/method=promptStreaming, input=\/Nope\/, schema=<object>/);
      expect(() => controller.expectOne({ method: 'prompt', input: 'Wrong' })).toThrow(
        /input=Wrong/,
      );
      expect(() => controller.expectOne({ method: 'prompt', input: /Wrong/ })).toThrow(
        /input=\/Wrong\//,
      );
      expect(() => controller.expectOne({ method: 'prompt', schema: RECIPE_SCHEMA })).toThrow(
        /schema=<object>/,
      );
      expect(() => controller.expectOne('missing', 'custom prompt desc')).toThrow(
        /custom prompt desc/,
      );
      expect(() => controller.expectNone({}, 'custom empty matcher')).toThrow(
        /custom empty matcher/,
      );
      expect(() => controller.expectNone()).toThrow(/any AI request/);

      controller.expectOne(/Cloned/).flush('Cloned reply');
      expect(await clonedPending).toBe('Cloned reply');

      clonedLm.destroy();
      controller.verify();
    });

    it('intercepts promptToolTurnStreaming() from injectAiAgent and resolves multi-step loops via emitToolTurn() and flushToolTurn()', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const calcTool = defineAiTool({
        name: 'add',
        description: 'Add two numbers.',
        inputSchema: {
          type: 'object',
          properties: { a: { type: 'number' }, b: { type: 'number' } },
          required: ['a', 'b'],
        } as const,
        execute: ({ a, b }) => a + b,
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [calcTool],
        }),
      );
      await flushMicrotasks();

      const pending = agent.run('What is 2 + 3?');
      await flushMicrotasks(12);

      const turn1 = controller.expectOne({ method: 'promptToolTurnStreaming' });
      expect(turn1.toolTurnInput?.tools.map((t) => t.name)).toEqual(['add']);
      expect(turn1.toolTurnInput?.messages).toHaveLength(1);
      expect(turn1.promptText).toBe('What is 2 + 3?');
      expect(() => turn1.flush('nope')).toThrow(/flushToolTurn/);

      turn1.flushToolTurn({
        toolCalls: [{ id: 'tc_1', name: 'add', args: { a: 2, b: 3 } }],
      });
      await flushMicrotasks(20);

      const turn2 = controller.expectOne({ method: 'promptToolTurnStreaming' });
      expect(turn2.toolTurnInput?.messages.map((m) => m.role)).toEqual([
        'user',
        'assistant',
        'tool',
      ]);
      expect(turn2.toolTurnInput?.messages[2].toolResult?.output).toBe(5);

      turn2.emitToolTurn({ text: '2 + 3 ' });
      await flushMicrotasks(6);
      expect(agent.status()).toBe('streaming');

      turn2.flushToolTurn({ text: '2 + 3 is 5.' });
      const finalMsg = await pending;
      expect(finalMsg?.content).toBe('2 + 3 is 5.');
      expect(agent.steps()).toHaveLength(2);
      controller.verify();
    });

    it('falls back to promptToolTurn() when supportsToolTurnStreaming is false and guards emitToolTurn()', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting({ supportsToolTurnStreaming: false })],
      });

      const controller = TestBed.inject(AiTestingController);
      const pingTool = defineAiTool({
        name: 'ping',
        description: 'Ping',
        execute: () => 'pong',
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [pingTool],
        }),
      );
      await flushMicrotasks();

      const pending = agent.run('Ping please');
      await flushMicrotasks(12);

      const req = controller.expectOne({ method: 'promptToolTurn' });
      expect(() => req.emitToolTurn({ text: 'nope' })).toThrow(/promptToolTurnStreaming/);
      req.flushToolTurn({ text: 'Pong!' });

      const finalMsg = await pending;
      expect(finalMsg?.content).toBe('Pong!');
      controller.verify();
    });

    it('falls back to promptStructured when supportsToolCalling is false and guards flushToolTurn()', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideAiTesting({ supportsToolCalling: false, supportsStructuredStreaming: false }),
        ],
      });

      const controller = TestBed.inject(AiTestingController);
      const pingTool = defineAiTool({
        name: 'ping',
        description: 'Ping',
        execute: () => 'pong',
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [pingTool],
        }),
      );
      await flushMicrotasks();

      const pending = agent.run('Ping please');
      await flushMicrotasks(12);

      const req = controller.expectOne({ method: 'promptStructured' });
      expect(() => req.flushToolTurn({ text: 'wrong' })).toThrow(/promptToolTurn/);
      req.flushStructured({ type: 'final', text: 'Fallback answer' });

      const finalMsg = await pending;
      expect(finalMsg?.content).toBe('Fallback answer');
      controller.verify();
    });
  });

  describe('createMockAiSession() & createMockAiProvider() (runner-agnostic)', () => {
    it('tracks calls, destruction, and dynamic availability without Vitest/Jest spies', async () => {
      const session = createMockAiSession({
        promptResponse: (input) => `Echo: ${String(input)}`,
        streamChunks: ['Chunk 1 ', 'Chunk 2'],
        structuredResponse: { title: 'Tacos', servings: 3 },
        contextUsage: 42,
        contextWindow: 2048,
      });

      const provider = createMockAiProvider({
        kind: 'fallback',
        availability: 'downloadable',
        session,
        downloadProgressSteps: [35, 100],
      });

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const lm = TestBed.runInInjectionContext(() => injectLanguageModel({ systemPrompt: 'Chef' }));
      await flushMicrotasks();

      expect(lm.availability()).toBe('downloadable');
      expect(provider.availabilityCalls).toHaveLength(1);
      expect(provider.createSessionCalls).toHaveLength(0);

      await lm.prepare();
      expect(provider.createSessionCalls).toHaveLength(1);
      expect(provider.createSessionCalls[0].systemPrompt).toBe('Chef');
      expect(lm.downloadProgress()).toBe(100);
      expect(lm.contextUsage()).toBe(42);
      expect(lm.contextWindow()).toBe(2048);

      expect(await lm.prompt('Hi')).toBe('Echo: Hi');
      expect(await lm.promptStreaming('Stream')).toBe('Chunk 1 Chunk 2');
      expect(await lm.promptStructured('Recipe', RECIPE_SCHEMA)).toEqual({
        title: 'Tacos',
        servings: 3,
      });

      expect(session.calls.map((c) => c.method)).toEqual([
        'prompt',
        'promptStreaming',
        'promptStructured',
      ]);

      expect(session.destroyed).toBe(false);
      expect(session.destroyCount).toBe(0);
      lm.destroy();
      expect(session.destroyed).toBe(true);
      expect(session.destroyCount).toBe(1);

      provider.setAvailability('unavailable');
      expect(await provider.availability()).toBe('unavailable');
    });

    it('supports default options, callback factories, and optional session method overrides', async () => {
      // Default zero-arg helpers
      const defaultProvider = createMockAiProvider();
      expect(defaultProvider.kind).toBe('fallback');
      expect(await defaultProvider.availability()).toBe('available');
      const defaultSession = await defaultProvider.createSession({});
      expect(await defaultSession.prompt('test')).toBe('Mock reply');
      expect(await defaultSession.promptStructured('test', RECIPE_SCHEMA)).toEqual({ ok: true });

      // Function factories and structured streaming partials
      let overflowTriggered = false;
      const factorySession = createMockAiSession({
        streamChunks: async function* (input) {
          yield `Stream: ${String(input)}`;
        },
        structuredResponse: (input) => ({ title: String(input), servings: 5 }),
        structuredStreamPartials: [{ title: 'Par' }, { title: 'Pasta', servings: 2 }],
        measureContextUsage: async () => 77,
        append: async () => undefined,
        onContextOverflow: (cb) => {
          overflowTriggered = true;
          cb();
          return () => undefined;
        },
        clone: async () => createMockAiSession(),
      });

      const chunks: string[] = [];
      for await (const c of factorySession.promptStreaming('hi')) {
        chunks.push(c);
      }
      expect(chunks).toEqual(['Stream: hi']);
      expect(await factorySession.promptStructured('Soup', RECIPE_SCHEMA)).toEqual({
        title: 'Soup',
        servings: 5,
      });

      const partials: unknown[] = [];
      for await (const p of factorySession.promptStructuredStreaming?.('Pasta', RECIPE_SCHEMA) ??
        []) {
        partials.push(p);
      }
      expect(partials).toEqual([{ title: 'Par' }, { title: 'Pasta', servings: 2 }]);
      expect(await factorySession.measureContextUsage?.('x')).toBe(77);
      await factorySession.append?.('y');
      let cbFired = false;
      factorySession.onContextOverflow?.(() => {
        cbFired = true;
      });
      expect(overflowTriggered).toBe(true);
      expect(cbFired).toBe(true);
      const cloned = await factorySession.clone?.();
      expect(cloned).toBeDefined();

      // Function structuredStreamPartials + provider function availability & session factory
      const dynamicSession = createMockAiSession({
        structuredStreamPartials: async function* () {
          yield { title: 'Dynamic' };
        },
      });
      const dynPartials: unknown[] = [];
      for await (const p of dynamicSession.promptStructuredStreaming?.('x', RECIPE_SCHEMA) ?? []) {
        dynPartials.push(p);
      }
      expect(dynPartials).toEqual([{ title: 'Dynamic' }]);

      const fnProvider = createMockAiProvider({
        availability: async () => 'downloading',
        session: () => dynamicSession,
      });
      expect(await fnProvider.availability()).toBe('downloading');
      expect(await fnProvider.createSession({})).toBe(dynamicSession);

      const overrideProvider = createMockAiProvider({
        createSession: async () => factorySession,
      });
      expect(await overrideProvider.createSession({})).toBe(factorySession);
    });

    it('supports toolTurnResponse (static and callback) and promptToolTurn override on createMockAiSession()', async () => {
      const defaultSession = createMockAiSession();
      expect(defaultSession.promptToolTurn).toBeUndefined();

      const staticSession = createMockAiSession({
        toolTurnResponse: { text: 'Static tool turn reply' },
      });
      const turnInput = {
        messages: [{ id: 'm1', role: 'user' as const, content: 'Hi', createdAt: new Date() }],
        tools: [],
      };
      expect(await staticSession.promptToolTurn?.(turnInput)).toEqual({
        text: 'Static tool turn reply',
      });
      expect(staticSession.calls[0]).toMatchObject({
        method: 'promptToolTurn',
        toolTurnInput: turnInput,
      });

      const dynamicSession = createMockAiSession({
        toolTurnResponse: (input) => ({
          text: `Seen ${input.messages.length} message(s)`,
        }),
      });
      expect(await dynamicSession.promptToolTurn?.(turnInput)).toEqual({
        text: 'Seen 1 message(s)',
      });

      const overrideSession = createMockAiSession({
        promptToolTurn: async () => ({
          toolCalls: [{ id: 'c1', name: 'echo', args: { value: 1 } }],
        }),
      });
      expect(await overrideSession.promptToolTurn?.(turnInput)).toEqual({
        toolCalls: [{ id: 'c1', name: 'echo', args: { value: 1 } }],
      });
    });

    it('supports toolTurnStream (static and callback) and promptToolTurnStreaming override on createMockAiSession()', async () => {
      const defaultSession = createMockAiSession();
      expect(defaultSession.promptToolTurnStreaming).toBeUndefined();

      const turnInput = {
        messages: [{ id: 'm1', role: 'user' as const, content: 'Hi', createdAt: new Date() }],
        tools: [],
      };

      const staticSession = createMockAiSession({
        toolTurnStream: [{ text: 'Hello ' }, { text: 'Hello world' }],
      });
      const staticOut = [];
      for await (const part of staticSession.promptToolTurnStreaming!(turnInput)) {
        staticOut.push(part);
      }
      expect(staticOut).toEqual([{ text: 'Hello ' }, { text: 'Hello world' }]);
      expect(staticSession.calls[0]).toMatchObject({
        method: 'promptToolTurnStreaming',
        toolTurnInput: turnInput,
      });

      const dynamicSession = createMockAiSession({
        toolTurnStream: async function* (input) {
          yield { text: `Messages: ${input.messages.length}` };
        },
      });
      const dynamicOut = [];
      for await (const part of dynamicSession.promptToolTurnStreaming!(turnInput)) {
        dynamicOut.push(part);
      }
      expect(dynamicOut).toEqual([{ text: 'Messages: 1' }]);

      const overrideSession = createMockAiSession({
        promptToolTurnStreaming: async function* () {
          yield { toolCalls: [{ id: 'c2', name: 'ping', args: {} }] };
        },
      });
      const overrideOut = [];
      for await (const part of overrideSession.promptToolTurnStreaming!(turnInput)) {
        overrideOut.push(part);
      }
      expect(overrideOut).toEqual([{ toolCalls: [{ id: 'c2', name: 'ping', args: {} }] }]);
    });
  });

  describe('multi-provider routing, providerId targeting, and failover', () => {
    it('registers AI_PROVIDERS and AI_ROUTING_POLICY and matches requests by providerId', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideAiTesting({
            providers: [
              { id: 'built-in', kind: 'built-in', availability: 'available' },
              { id: 'gemini', kind: 'fallback', availability: 'available' },
              { id: 'openai', kind: 'fallback', availability: 'available' },
            ],
            routingPolicy: ['gemini', 'openai', 'built-in'],
          }),
        ],
      });

      const registered = TestBed.inject(AI_PROVIDERS);
      const routingPolicy = TestBed.inject(AI_ROUTING_POLICY);
      expect(registered.map((entry) => entry.id)).toEqual(['built-in', 'gemini', 'openai']);
      expect(routingPolicy).toEqual(['gemini', 'openai', 'built-in']);

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      expect(lm.activeProviderId()).toBe('gemini');
      expect(lm.providerKind()).toBe('fallback');

      const pending = lm.prompt('Hello multi-provider');
      await flushMicrotasks();

      controller.expectNone({ providerId: 'openai' });
      expect(() => controller.expectOne({ method: 'prompt', providerId: 'built-in' })).toThrow(
        /providerId=built-in/,
      );

      const req = controller.expectOne({
        method: 'prompt',
        providerId: 'gemini',
        input: 'Hello multi-provider',
      });
      expect(req.providerId).toBe('gemini');
      req.flush('Gemini reply');

      expect(await pending).toBe('Gemini reply');
      controller.verify();
    });

    it('supports fallback-first and ready-first routing policies and per-provider setAvailability()', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideAiTesting({
            providers: [
              { id: 'local', kind: 'built-in', availability: 'downloadable' },
              { id: 'cloud', kind: 'fallback', availability: 'available' },
            ],
            routingPolicy: 'ready-first',
          }),
        ],
      });

      const controller = TestBed.inject(AiTestingController);
      const readyFirstLm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      expect(readyFirstLm.activeProviderId()).toBe('cloud');

      // Flip cloud to unavailable and local to available via providerId-targeted setAvailability()
      controller.setAvailability('unavailable', 'cloud');
      controller.setAvailability('available', 'local');

      const localLm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      expect(localLm.activeProviderId()).toBe('local');
      expect(localLm.providerKind()).toBe('built-in');

      const pending = localLm.prompt('Local prompt');
      await flushMicrotasks();

      controller.expectOne({ providerId: 'local', input: 'Local prompt' }).flush('Local reply');
      expect(await pending).toBe('Local reply');

      expect(() => controller.setAvailability('available', 'does-not-exist')).toThrow(
        /Unknown AI testing provider "does-not-exist"/,
      );

      controller.verify();
    });

    it('triggers deterministic failover via rejectSession() on primary provider to secondary provider', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideAiTesting({
            providers: [
              {
                id: 'primary',
                kind: 'built-in',
                availability: 'available',
                deferSessionCreation: true,
              },
              {
                id: 'secondary',
                kind: 'fallback',
                availability: 'available',
              },
            ],
            routingPolicy: ['primary', 'secondary'],
          }),
        ],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      expect(lm.activeProviderId()).toBe('primary');

      const pending = lm.prompt('Failover prompt');
      await flushMicrotasks();

      // Primary session creation is deferred; no prompt has been sent yet.
      controller.expectNone();

      // Reject the primary provider session to trigger createAiSessionWithFailover().
      controller.rejectSession(new Error('Primary GPU OOM'), 'primary');
      await flushMicrotasks(12);

      expect(lm.activeProviderId()).toBe('secondary');
      expect(lm.providerKind()).toBe('fallback');

      const retriedReq = controller.expectOne({
        method: 'prompt',
        providerId: 'secondary',
        input: 'Failover prompt',
      });
      retriedReq.flush('Recovered via secondary');

      expect(await pending).toBe('Recovered via secondary');
      expect(lm.text()).toBe('Recovered via secondary');
      controller.verify();
    });

    it('supports providerId-targeted emitDownloadProgress(), flushSession(), and rejectSession()', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideAiTesting({
            providers: [
              {
                id: 'primary',
                kind: 'built-in',
                availability: 'downloadable',
                deferSessionCreation: true,
              },
              {
                id: 'secondary',
                kind: 'fallback',
                availability: 'downloadable',
                deferSessionCreation: true,
              },
            ],
            routingPolicy: ['primary', 'secondary'],
          }),
        ],
      });

      const controller = TestBed.inject(AiTestingController);
      const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
      await flushMicrotasks();

      const preparing = lm.prepare();
      await flushMicrotasks();

      // Progress on primary updates downloadProgress; rejecting primary fails over to secondary.
      controller.emitDownloadProgress(40, 'primary');
      expect(lm.downloadProgress()).toBe(40);

      controller.rejectSession('Primary download failed', 'primary');
      await flushMicrotasks(12);

      expect(lm.activeProviderId()).toBe('secondary');

      // Now secondary is deferred; emit progress and flush specifically for secondary.
      controller.emitDownloadProgress(65, 'secondary');
      expect(lm.downloadProgress()).toBe(65);
      controller.flushSession('secondary');
      await preparing;

      const pending = lm.prompt('After failover');
      await flushMicrotasks();
      controller.expectOne({ providerId: 'secondary' }).flush('Secondary ready');
      expect(await pending).toBe('Secondary ready');

      expect(() => controller.flushSession('missing')).toThrow(/Unknown AI testing provider/);
      expect(() => controller.rejectSession(new Error('x'), 'missing')).toThrow(
        /Unknown AI testing provider/,
      );
      expect(() => controller.emitDownloadProgress(50, 'missing')).toThrow(
        /Unknown AI testing provider/,
      );

      controller.verify();
    });
  });

  describe('provideAiTasksTesting() & runner-agnostic task mock factories', () => {
    it('mocks injectSummarizer() with call recording, streaming chunks, dynamic availability, errors, and destroy count', async () => {
      const summarizerMock = createMockSummarizerAdapter({
        availability: 'downloadable',
        downloadProgressSteps: [30, 100],
        response: (input, opts) => `Summary(${opts?.context ?? 'none'}): ${input}`,
        streamChunks: ['Part 1 ', 'Part 2'],
      });

      TestBed.configureTestingModule({
        providers: [provideAiTasksTesting({ summarizer: summarizerMock })],
      });

      const summarizer = TestBed.runInInjectionContext(() =>
        injectSummarizer({ type: 'tldr', length: 'short' }),
      );
      await flushMicrotasks();

      expect(summarizer.availability()).toBe('downloadable');
      expect(summarizerMock.availabilityCalls).toHaveLength(1);
      expect(summarizerMock.availabilityCalls[0].type).toBe('tldr');

      const result = await summarizer.summarize('Long article', { context: 'tech' });
      expect(result).toBe('Summary(tech): Long article');
      expect(summarizer.text()).toBe('Summary(tech): Long article');
      expect(summarizer.downloadProgress()).toBe(100);
      expect(summarizerMock.createSessionCalls).toHaveLength(1);
      expect(summarizerMock.createSessionCalls[0].length).toBe('short');

      const streamed = await summarizer.summarizeStreaming('Stream article');
      expect(streamed).toBe('Part 1 Part 2');
      expect(summarizerMock.calls.map((c) => c.method)).toEqual([
        'summarize',
        'summarizeStreaming',
      ]);

      // Error simulation for both invocation and streaming
      summarizerMock.setError(new Error('Summarizer failed'));
      await expect(summarizer.summarize('boom')).rejects.toThrow('Summarizer failed');
      await expect(summarizer.summarizeStreaming('boom stream')).rejects.toThrow(
        'Summarizer failed',
      );
      summarizerMock.setError(null);

      // Destroy count tracking
      expect(summarizerMock.destroyCount).toBe(0);
      summarizer.destroy();
      expect(summarizerMock.destroyCount).toBe(1);

      // Dynamic availability update
      summarizerMock.setAvailability('unavailable');
      const second = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();
      expect(second.availability()).toBe('unavailable');
    });

    it('mocks injectTranslator() via createMockTranslatorAdapter() and inline provideAiTasksTesting() options', async () => {
      const translatorMock = createMockTranslatorAdapter({
        response: (input) => `[es] ${input}`,
        streamChunks: ['Ho', 'la'],
      });

      TestBed.configureTestingModule({
        providers: [provideAiTasksTesting({ translator: translatorMock })],
      });

      const translator = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' }),
      );
      await flushMicrotasks();

      expect(translator.availability()).toBe('available');
      expect(await translator.translate('Hello')).toBe('[es] Hello');
      expect(await translator.translateStreaming('Hello')).toBe('Hola');

      expect(translatorMock.availabilityCalls[0]).toMatchObject({
        sourceLanguage: 'en',
        targetLanguage: 'es',
      });
      expect(translatorMock.createSessionCalls[0]).toMatchObject({
        sourceLanguage: 'en',
        targetLanguage: 'es',
      });
      expect(translatorMock.calls.map((c) => c.method)).toEqual([
        'translate',
        'translateStreaming',
      ]);

      translator.destroy();
      expect(translatorMock.destroyCount).toBe(1);
    });

    it('mocks injectLanguageDetector() via createMockLanguageDetectorAdapter()', async () => {
      const detectorMock = createMockLanguageDetectorAdapter({
        results: (input) =>
          input.includes('Bonjour')
            ? [{ detectedLanguage: 'fr', confidence: 0.97 }]
            : [{ detectedLanguage: 'en', confidence: 0.95 }],
      });

      TestBed.configureTestingModule({
        providers: [provideAiTasksTesting({ languageDetector: detectorMock })],
      });

      const detector = TestBed.runInInjectionContext(() =>
        injectLanguageDetector({ expectedInputLanguages: ['en', 'fr'] }),
      );
      await flushMicrotasks();

      expect(detector.availability()).toBe('available');
      const results = await detector.detect('Bonjour le monde');
      expect(results).toEqual([{ detectedLanguage: 'fr', confidence: 0.97 }]);
      expect(detector.topLanguage()).toEqual({ detectedLanguage: 'fr', confidence: 0.97 });
      expect(detectorMock.calls).toHaveLength(1);
      expect(detectorMock.calls[0]).toMatchObject({
        method: 'detect',
        input: 'Bonjour le monde',
      });

      detectorMock.setError('Detector unavailable');
      await expect(detector.detect('fail')).rejects.toThrow('Detector unavailable');

      detector.destroy();
      expect(detectorMock.destroyCount).toBe(1);
    });

    it('mocks injectWriter() and injectRewriter() with session creation errors and inline config', async () => {
      const writerMock = createMockWriterAdapter({
        createSessionError: new Error('Writer init failed'),
      });
      const rewriterMock = createMockRewriterAdapter({
        response: 'Polished text',
        supportsStreaming: false,
      });

      TestBed.configureTestingModule({
        providers: [
          provideAiTasksTesting({
            writer: writerMock,
            rewriter: rewriterMock,
          }),
        ],
      });

      const writer = TestBed.runInInjectionContext(() => injectWriter({ tone: 'formal' }));
      const rewriter = TestBed.runInInjectionContext(() => injectRewriter({ tone: 'more-casual' }));
      await flushMicrotasks();

      // Session creation error simulation
      await expect(writer.write('Draft email')).rejects.toThrow('Writer init failed');
      writerMock.setCreateSessionError(null);
      expect(await writer.write('Draft email')).toBe('Mock draft');
      expect(await writer.writeStreaming('Draft stream')).toBe('Mock draft');
      expect(writerMock.calls.map((c) => c.method)).toEqual(['write', 'writeStreaming']);

      // Rewriter with supportsStreaming: false falls back to non-streaming rewrite()
      expect(await rewriter.rewrite('Rough text')).toBe('Polished text');
      expect(await rewriter.rewriteStreaming('Rough text')).toBe('Polished text');
      expect(rewriterMock.calls.map((c) => c.method)).toEqual(['rewrite', 'rewrite']);

      writer.destroy();
      rewriter.destroy();
      expect(writerMock.destroyCount).toBe(1);
      expect(rewriterMock.destroyCount).toBe(1);
    });

    it('supports inline mock options in provideAiTasksTesting() without manual factory calls', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideAiTasksTesting({
            summarizer: { response: 'Inline summary' },
            translator: { response: 'Inline translation' },
            languageDetector: { results: [{ detectedLanguage: 'es', confidence: 0.92 }] },
            writer: { response: 'Inline draft' },
            rewriter: { response: 'Inline rewrite' },
          }),
        ],
      });

      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      const translator = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' }),
      );
      const detector = TestBed.runInInjectionContext(() => injectLanguageDetector());
      const writer = TestBed.runInInjectionContext(() => injectWriter());
      const rewriter = TestBed.runInInjectionContext(() => injectRewriter());
      await flushMicrotasks();

      expect(await summarizer.summarize('x')).toBe('Inline summary');
      expect(await translator.translate('x')).toBe('Inline translation');
      expect(await detector.detect('x')).toEqual([{ detectedLanguage: 'es', confidence: 0.92 }]);
      expect(await writer.write('x')).toBe('Inline draft');
      expect(await rewriter.rewrite('x')).toBe('Inline rewrite');
    });

    it('integrates AI_TASK_PROMPT_FALLBACK with provideAiTesting() and AiTestingController', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting(), provideAiTasksTesting({ promptFallback: true })],
      });

      const controller = TestBed.inject(AiTestingController);
      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer({ type: 'tldr' }));
      await flushMicrotasks();

      expect(summarizer.availability()).toBe('available');
      expect(summarizer.providerKind()).toBe('fallback');
      expect(summarizer.activeProviderId?.()).toBe('fallback');

      const pending = summarizer.summarize('Angular signals simplify reactivity.');
      await flushMicrotasks(8);

      const req = controller.expectOne({
        method: 'prompt',
        providerId: 'fallback',
        input: 'Angular signals simplify reactivity.',
      });
      req.flush('Signals simplify Angular reactivity.');

      expect(await pending).toBe('Signals simplify Angular reactivity.');
      expect(summarizer.text()).toBe('Signals simplify Angular reactivity.');
      controller.verify();
    });
  });

  describe('usage, finishReason, provider metadata, and options forwarding', () => {
    it('preserves all usage and finishReason fields in createMockAiSession() and id/model in createMockAiProvider()', () => {
      const lastTurnUsage = {
        inputTokens: 120,
        outputTokens: 45,
        totalTokens: 165,
        durationMs: 310,
        timeToFirstTokenMs: 42,
      };
      const cumulativeUsage = {
        inputTokens: 240,
        outputTokens: 90,
        totalTokens: 330,
        turnCount: 2,
      };

      const session = createMockAiSession({
        contextUsage: 330,
        contextWindow: 4096,
        lastTurnUsage,
        cumulativeUsage,
        inputTokens: 120,
        outputTokens: 45,
        totalTokens: 165,
        finishReason: 'stop',
      });

      expect(session.contextUsage).toBe(330);
      expect(session.contextWindow).toBe(4096);
      expect(session.lastTurnUsage).toEqual(lastTurnUsage);
      expect(session.cumulativeUsage).toEqual(cumulativeUsage);
      expect(session.inputTokens).toBe(120);
      expect(session.outputTokens).toBe(45);
      expect(session.totalTokens).toBe(165);
      expect(session.finishReason).toBe('stop');

      // Ensure zero values are also preserved rather than dropped as falsy
      const zeroSession = createMockAiSession({
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        finishReason: 'length',
      });
      expect(zeroSession.inputTokens).toBe(0);
      expect(zeroSession.outputTokens).toBe(0);
      expect(zeroSession.totalTokens).toBe(0);
      expect(zeroSession.finishReason).toBe('length');

      const provider = createMockAiProvider({
        id: 'openai',
        model: 'gpt-4o-mini',
        kind: 'fallback',
        session,
      });
      expect(provider.id).toBe('openai');
      expect(provider.model).toBe('gpt-4o-mini');
    });

    it('exposes provider id and model on testing providers in single- and multi-provider modes', () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting({ model: 'gemini-2.5-flash' })],
      });

      const singleProvider = TestBed.inject(AI_FALLBACK_PROVIDER);
      expect(singleProvider.id).toBe('fallback');
      expect(singleProvider.model).toBe('gemini-2.5-flash');

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideAiTesting({
            model: 'default-model',
            providers: [{ id: 'primary', model: 'gpt-4o' }, { id: 'secondary' }],
          }),
        ],
      });

      const registered = TestBed.inject(AI_PROVIDERS);
      expect(registered[0]?.provider.id).toBe('primary');
      expect(registered[0]?.provider.model).toBe('gpt-4o');
      expect(registered[1]?.provider.id).toBe('secondary');
      expect(registered[1]?.provider.model).toBe('default-model');
    });

    it('forwards sessionOptions and full AiPromptOptions onto AiTestRequest including cloned sessions', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting({ model: 'claude-test' })],
      });

      const controller = TestBed.inject(AiTestingController);
      const provider = TestBed.inject(AI_FALLBACK_PROVIDER);

      const session = await provider.createSession({
        systemPrompt: 'You are a terse assistant.',
        temperature: 0.25,
        topK: 16,
      });

      const abortController = new AbortController();
      const promptOptions = { signal: abortController.signal };

      const p1 = session.prompt('First prompt', promptOptions);
      const req1 = controller.expectOne('First prompt');
      expect(req1.sessionOptions).toEqual({
        systemPrompt: 'You are a terse assistant.',
        temperature: 0.25,
        topK: 16,
      });
      expect(req1.options).toBe(promptOptions);
      expect(req1.signal).toBe(abortController.signal);
      req1.flush('ok');
      expect(await p1).toBe('ok');

      const cloned = await session.clone!();
      const p2 = cloned.prompt('Cloned prompt');
      const req2 = controller.expectOne('Cloned prompt');
      expect(req2.sessionOptions).toEqual({
        systemPrompt: 'You are a terse assistant.',
        temperature: 0.25,
        topK: 16,
      });
      req2.flush('cloned-ok');
      expect(await p2).toBe('cloned-ok');

      controller.verify();
    });

    it('updates session usage, cumulativeUsage, and finishReason via flush(), flushStructured(), flushToolTurn(), and complete()', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting({ contextWindow: 8192 })],
      });

      const controller = TestBed.inject(AiTestingController);
      const provider = TestBed.inject(AI_FALLBACK_PROVIDER);
      const session = await provider.createSession({});

      // 1. prompt() with shorthand tokens
      const p1 = session.prompt('Turn 1');
      controller.expectOne('Turn 1').flush('Reply 1', {
        inputTokens: 10,
        outputTokens: 20,
        finishReason: 'stop',
        contextUsage: 30,
      });
      await p1;

      expect(session.inputTokens).toBe(10);
      expect(session.outputTokens).toBe(20);
      expect(session.totalTokens).toBe(30);
      expect(session.finishReason).toBe('stop');
      expect(session.contextUsage).toBe(30);
      expect(session.lastTurnUsage).toEqual({
        inputTokens: 10,
        outputTokens: 20,
        totalTokens: 30,
      });
      expect(session.cumulativeUsage).toEqual({
        inputTokens: 10,
        outputTokens: 20,
        totalTokens: 30,
        turnCount: 1,
      });

      // 2. promptStreaming() with complete(metadata)
      const stream = session.promptStreaming('Turn 2');
      const req2 = controller.expectOne('Turn 2');
      req2.emitChunk('chunk-1');
      req2.complete({
        usage: { inputTokens: 15, outputTokens: 25, totalTokens: 40, durationMs: 120 },
        finishReason: 'length',
        contextUsage: 70,
      });
      const chunks: string[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }
      expect(chunks).toEqual(['chunk-1']);
      expect(session.inputTokens).toBe(15);
      expect(session.outputTokens).toBe(25);
      expect(session.totalTokens).toBe(40);
      expect(session.finishReason).toBe('length');
      expect(session.lastTurnUsage).toEqual({
        inputTokens: 15,
        outputTokens: 25,
        totalTokens: 40,
        durationMs: 120,
      });
      expect(session.cumulativeUsage).toEqual({
        inputTokens: 25,
        outputTokens: 45,
        totalTokens: 70,
        turnCount: 2,
      });

      // 3. promptStructured() with flushStructured(value, metadata)
      const p3 = session.promptStructured<{ title: string }>('Turn 3', RECIPE_SCHEMA);
      controller
        .expectOne('Turn 3')
        .flushStructured(
          { title: 'Pasta' },
          { inputTokens: 5, outputTokens: 10, finishReason: 'stop' },
        );
      expect(await p3).toEqual({ title: 'Pasta' });
      expect(session.cumulativeUsage).toEqual({
        inputTokens: 30,
        outputTokens: 55,
        totalTokens: 85,
        turnCount: 3,
      });

      // 4. promptToolTurn() with flushToolTurn(result, metadata)
      const p4 = session.promptToolTurn!({
        messages: [{ role: 'user', content: 'Turn 4' }],
        tools: [],
      });
      controller
        .expectOne('Turn 4')
        .flushToolTurn(
          { text: 'Tool done' },
          { inputTokens: 8, outputTokens: 12, finishReason: 'tool-calls' },
        );
      expect(await p4).toEqual({ text: 'Tool done' });
      expect(session.finishReason).toBe('tool-calls');
      expect(session.cumulativeUsage).toEqual({
        inputTokens: 38,
        outputTokens: 67,
        totalTokens: 105,
        turnCount: 4,
      });

      controller.verify();
    });

    it('surfaces provider model, token usage, and finishReason to createAiTelemetryMiddleware() and injectChat()', async () => {
      const startEvents: AiTelemetryStartEvent[] = [];
      const finishEvents: AiTelemetryFinishEvent[] = [];

      TestBed.configureTestingModule({
        providers: [
          provideAiTesting({ model: 'gemini-2.5-flash', contextWindow: 8192 }),
          provideAi(
            withMiddleware(
              createAiTelemetryMiddleware({
                onStart: (event) => startEvents.push(event),
                onFinish: (event) => finishEvents.push(event),
              }),
            ),
          ),
        ],
      });

      const controller = TestBed.inject(AiTestingController);
      const chat = TestBed.runInInjectionContext(() =>
        injectChat({
          systemPrompt: 'Answer in one sentence.',
          samplingMode: { temperature: 0.4, topK: 16 },
        }),
      );
      await flushMicrotasks();

      const pending = chat.sendMessage('Explain signals');
      await flushMicrotasks(12);

      const req = controller.expectOne({ method: 'promptStreaming', input: 'Explain signals' });
      expect(req.sessionOptions?.systemPrompt).toBe('Answer in one sentence.');
      expect(req.sessionOptions?.samplingMode).toEqual({ temperature: 0.4, topK: 16 });

      req.emitChunk('Signals are reactive primitives.');
      req.complete({
        inputTokens: 42,
        outputTokens: 18,
        finishReason: 'stop',
        contextUsage: 60,
      });

      const reply = await pending;
      expect(reply?.content).toBe('Signals are reactive primitives.');

      expect(startEvents).toHaveLength(1);
      expect(startEvents[0]?.model).toBe('gemini-2.5-flash');
      expect(startEvents[0]?.attributes['gen_ai.request.model']).toBe('gemini-2.5-flash');

      expect(finishEvents).toHaveLength(1);
      expect(finishEvents[0]?.model).toBe('gemini-2.5-flash');
      expect(finishEvents[0]?.inputTokens).toBe(42);
      expect(finishEvents[0]?.outputTokens).toBe(18);
      expect(finishEvents[0]?.totalTokens).toBe(60);
      expect(finishEvents[0]?.finishReason).toBe('stop');
      expect(finishEvents[0]?.attributes['gen_ai.usage.input_tokens']).toBe(42);
      expect(finishEvents[0]?.attributes['gen_ai.usage.output_tokens']).toBe(18);
      expect(finishEvents[0]?.attributes['gen_ai.response.finish_reasons']).toEqual(['stop']);

      expect(chat.lastTurnUsage?.()).toEqual({
        inputTokens: 42,
        outputTokens: 18,
        totalTokens: 60,
      });
      expect(chat.cumulativeUsage?.()).toEqual({
        inputTokens: 42,
        outputTokens: 18,
        totalTokens: 60,
        turnCount: 1,
      });

      controller.verify();
    });
  });

  describe('createMockChatPersistenceAdapter() & provideAiChatPersistenceTesting()', () => {
    it('supports load, save, delete, listThreads, snapshots, call inspection, and error injection', async () => {
      const initialMessage: AiChatMessage = {
        id: 'm-1',
        role: 'user',
        content: 'Saved earlier',
        timestamp: 1000,
      };
      const adapter = createMockChatPersistenceAdapter({
        initialThreads: { 'thread-1': [initialMessage] },
      });

      expect(await adapter.listThreads()).toEqual(['thread-1']);
      const loaded = await adapter.load('thread-1');
      expect(loaded).toEqual([initialMessage]);
      expect(adapter.loadCalls).toEqual(['thread-1']);

      const updated: AiChatMessage[] = [
        initialMessage,
        { id: 'm-2', role: 'assistant', content: 'Welcome back', timestamp: 2000 },
      ];
      await adapter.save('thread-1', updated);
      expect(adapter.saveCalls).toHaveLength(1);
      expect(adapter.saveCalls[0]?.threadId).toBe('thread-1');
      expect(adapter.getThread('thread-1')).toEqual(updated);
      expect(adapter.snapshot()).toEqual({ 'thread-1': updated });

      await adapter.delete('thread-1');
      expect(adapter.deleteCalls).toEqual(['thread-1']);
      expect(await adapter.load('thread-1')).toBeNull();
      expect(adapter.calls.map((c) => c.method)).toEqual([
        'listThreads',
        'load',
        'save',
        'delete',
        'load',
      ]);

      adapter.setLoadError('Load failed');
      await expect(adapter.load('thread-1')).rejects.toThrow('Load failed');
      adapter.setLoadError(null);

      adapter.setSaveError(new Error('Quota exceeded'));
      await expect(adapter.save('thread-2', updated)).rejects.toThrow('Quota exceeded');
      adapter.setSaveError(null);

      adapter.setDeleteError('Delete denied');
      await expect(adapter.delete('thread-2')).rejects.toThrow('Delete denied');
      adapter.setDeleteError(null);

      adapter.setThread('thread-3', [initialMessage]);
      expect(adapter.getThread('thread-3')).toEqual([initialMessage]);
      adapter.clear(true);
      expect(adapter.getThread('thread-3')).toBeNull();
      expect(adapter.calls).toEqual([]);
    });

    it('hydrates and saves injectChat() threads in TestBed via provideAiChatPersistenceTesting()', async () => {
      const seededHistory: AiChatMessage[] = [
        { id: 'seed-1', role: 'user', content: 'Hi before reload', timestamp: 100 },
        { id: 'seed-2', role: 'assistant', content: 'Hello before reload', timestamp: 200 },
      ];

      TestBed.configureTestingModule({
        providers: [
          provideAiTesting(),
          provideAiChatPersistenceTesting({
            initialThreads: { 'thread-a': seededHistory },
          }),
        ],
      });

      const controller = TestBed.inject(AiTestingController);
      const persistence = TestBed.inject(AI_CHAT_PERSISTENCE) as MockChatPersistenceAdapter;
      const threadId = signal('thread-a');

      const chat = TestBed.runInInjectionContext(() =>
        injectChat({
          threadId,
          persistence: {},
        }),
      );
      TestBed.tick();
      await flushMicrotasks(8);

      expect(persistence.loadCalls).toEqual(['thread-a']);
      expect(chat.messages().map((m) => m.content)).toEqual([
        'Hi before reload',
        'Hello before reload',
      ]);

      const pending = chat.sendMessage('Follow-up question');
      await flushMicrotasks();

      controller.expectOne('Follow-up question').flush('Follow-up answer');
      await pending;
      await flushMicrotasks();

      expect(persistence.saveCalls.length).toBeGreaterThanOrEqual(1);
      const latestSaved = persistence.getThread('thread-a');
      expect(latestSaved?.map((m) => m.content)).toEqual([
        'Hi before reload',
        'Hello before reload',
        'Follow-up question',
        'Follow-up answer',
      ]);

      controller.verify();
    });
  });

  describe('reasoning traces and citations', () => {
    const citationA: AiCitation = {
      id: 'cite-1',
      title: 'Angular Signals Guide',
      url: 'https://angular.dev/guide/signals',
      snippet: 'Signals track state reactively.',
    };
    const citationB: AiCitation = {
      id: 'cite-2',
      title: 'Testing Overview',
      url: 'https://angular.dev/guide/testing',
    };

    it('forwards emitReasoningDelta() and emitCitation() to callbacks and updates lastTurnReasoning/lastTurnCitations on flush()', async () => {
      TestBed.configureTestingModule({
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const provider = TestBed.inject(AI_FALLBACK_PROVIDER);
      const session = await provider.createSession({});

      const deltas: string[] = [];
      const citations: AiCitation[] = [];

      const pending = session.prompt('Explain signals', {
        onReasoningDelta: (delta) => deltas.push(delta),
        onCitation: (citation) => citations.push(citation),
      });

      const req = controller.expectOne('Explain signals');
      req.emitReasoningDelta('Checking docs... ');
      req.emitReasoningDelta('Done.');
      req.emitCitation(citationA);

      expect(deltas).toEqual(['Checking docs... ', 'Done.']);
      expect(citations).toEqual([citationA]);

      req.flush('Signals are reactive primitives.');
      expect(await pending).toBe('Signals are reactive primitives.');
      expect(session.lastTurnReasoning).toBe('Checking docs... Done.');
      expect(session.lastTurnCitations).toEqual([citationA]);

      expect(() => req.emitReasoningDelta('late')).toThrow(/already settled/i);
      expect(() => req.emitCitation(citationB)).toThrow(/already settled/i);

      // Explicit flush metadata overrides emitted reasoning/citations and works without streaming callbacks
      const pending2 = session.prompt('Second turn');
      controller.expectOne('Second turn').flush('Second reply', {
        reasoning: 'Explicit turn reasoning',
        citations: [citationB],
      });
      expect(await pending2).toBe('Second reply');
      expect(session.lastTurnReasoning).toBe('Explicit turn reasoning');
      expect(session.lastTurnCitations).toEqual([citationB]);

      controller.verify();
    });

    it('streams reasoning deltas and citations into injectChat() and supports accessible component disclosures', async () => {
      @Component({
        selector: 'test-reasoning-chat',
        changeDetection: ChangeDetectionStrategy.OnPush,
        template: `
          <div role="status" aria-live="polite">
            @if (chat.streamingReasoning()) {
              <p class="live-reasoning">{{ chat.streamingReasoning() }}</p>
            }
          </div>
          @for (msg of chat.messages(); track msg.id) {
            @if (msg.role === 'assistant') {
              <article class="assistant-msg">
                <p class="content">{{ msg.content }}</p>
                @if (msg.reasoning) {
                  <details class="reasoning-disclosure">
                    <summary>Reasoning</summary>
                    <p>{{ msg.reasoning }}</p>
                  </details>
                }
                @if (msg.citations?.length) {
                  <ul class="citations" aria-label="Sources">
                    @for (cite of msg.citations; track cite.id ?? cite.title) {
                      <li>{{ cite.title }}</li>
                    }
                  </ul>
                }
              </article>
            }
          }
        `,
      })
      class ReasoningChatComponent {
        readonly chat = injectChat();
      }

      TestBed.configureTestingModule({
        imports: [ReasoningChatComponent],
        providers: [provideAiTesting()],
      });

      const controller = TestBed.inject(AiTestingController);
      const fixture = TestBed.createComponent(ReasoningChatComponent);
      fixture.detectChanges();
      await flushMicrotasks();

      const pending = fixture.componentInstance.chat.sendMessage('What are signals?');
      await flushMicrotasks(8);

      const req = controller.expectOne({ method: 'promptStreaming', input: 'What are signals?' });
      req.emitReasoningDelta('Step 1: recall docs. ');
      req.emitCitation(citationA);
      req.emitChunk('Signals are ');
      fixture.detectChanges();

      expect(fixture.componentInstance.chat.streamingCitations()).toEqual([citationA]);

      req.emitReasoningDelta('Step 2: summarize.');
      req.emitChunk('reactive primitives.');
      req.complete({
        citations: [citationA, citationB],
      });

      const reply = await pending;
      fixture.detectChanges();

      expect(reply?.content).toBe('Signals are reactive primitives.');
      expect(reply?.reasoning).toBe('Step 1: recall docs. Step 2: summarize.');
      expect(reply?.citations).toEqual([citationA, citationB]);

      const host = fixture.nativeElement as HTMLElement;
      expect(host.querySelector('.reasoning-disclosure')?.textContent).toContain(
        'Step 1: recall docs. Step 2: summarize.',
      );
      expect(host.querySelectorAll('.citations li')).toHaveLength(2);

      controller.verify();
    });

    it('forwards reasoningDeltas, citations, lastTurnReasoning, and lastTurnCitations in createMockAiSession()', async () => {
      const session = createMockAiSession({
        promptResponse: 'Mock answer',
        streamChunks: ['Chunk A', 'Chunk B'],
        structuredResponse: { ok: true },
        structuredStreamPartials: [{ ok: false }, { ok: true }],
        reasoningDeltas: ['Plan. ', 'Execute.'],
        citations: [citationA],
      });

      expect(session.lastTurnReasoning).toBe('Plan. Execute.');
      expect(session.lastTurnCitations).toEqual([citationA]);

      const promptDeltas: string[] = [];
      const promptCitations: AiCitation[] = [];
      const answer = await session.prompt('hello', {
        onReasoningDelta: (d) => promptDeltas.push(d),
        onCitation: (c) => promptCitations.push(c),
      });
      expect(answer).toBe('Mock answer');
      expect(promptDeltas).toEqual(['Plan. ', 'Execute.']);
      expect(promptCitations).toEqual([citationA]);

      const streamDeltas: string[] = [];
      const streamCitations: AiCitation[] = [];
      const receivedChunks: string[] = [];
      for await (const chunk of session.promptStreaming('stream me', {
        onReasoningDelta: (d) => streamDeltas.push(d),
        onCitation: (c) => streamCitations.push(c),
      })) {
        receivedChunks.push(chunk);
      }
      expect(receivedChunks).toEqual(['Chunk A', 'Chunk B']);
      expect(streamDeltas).toEqual(['Plan. ', 'Execute.']);
      expect(streamCitations).toEqual([citationA]);

      const explicitSession = createMockAiSession({
        lastTurnReasoning: 'Explicit summary',
        lastTurnCitations: [citationB],
        reasoningDeltas: ['Ignored for getter'],
        citations: [citationA],
      });
      expect(explicitSession.lastTurnReasoning).toBe('Explicit summary');
      expect(explicitSession.lastTurnCitations).toEqual([citationB]);
    });
  });
});
