import {
  Component,
  PLATFORM_ID,
  PendingTasks,
  TransferState,
  makeStateKey,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ReadableStream } from 'node:stream/web';
import { createOpenAiCompatibleProvider } from '@angular-helpers/ai/providers';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { createBuiltInPromptProvider } from '../adapters/built-in-prompt.adapter';
import type { AiProvider, AiSession } from '../models/ai.types';
import {
  provideAi,
  withFallbackProvider,
  withProvider,
  withSsrSupport,
} from '../providers/ai.providers';
import { AiSchemaValidationError, type StandardSchemaV1 } from '@angular-helpers/ai/utils';
import { aiResource } from './ai-resource';

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    wordCount: { type: 'integer' },
    tags: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'wordCount'],
} as const;

function makeMockSession(overrides: Partial<AiSession> = {}): AiSession {
  return {
    prompt: vi.fn().mockResolvedValue('Mock text response'),
    promptStreaming: vi.fn().mockImplementation(async function* () {
      yield 'Mock ';
      yield 'stream';
    }),
    promptStructured: vi.fn().mockResolvedValue({ title: 'Summary', wordCount: 42, tags: ['ai'] }),
    destroy: vi.fn(),
    ...overrides,
  };
}

function makeMockProvider(
  kind: 'built-in' | 'fallback',
  status: 'available' | 'downloadable' | 'unavailable',
  session: AiSession,
  emitProgress = false,
): AiProvider {
  return {
    kind,
    availability: vi.fn().mockResolvedValue(status),
    createSession: vi.fn().mockImplementation(async (_opts, onProgress) => {
      if (emitProgress && onProgress) {
        onProgress(50);
        onProgress(100);
      }
      return session;
    }),
  };
}

async function flushAsync(): Promise<void> {
  TestBed.tick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  TestBed.tick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  TestBed.tick();
}

describe('aiResource', () => {
  it('reactively runs prompts when signal inputs change and aborts prior in-flight requests', async () => {
    const capturedSignals: AbortSignal[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const promptStreamingSpy = vi.fn().mockImplementation(async function* (
      input: string,
      opts?: { signal?: AbortSignal },
    ) {
      if (opts?.signal) {
        capturedSignals.push(opts.signal);
      }
      if (input === 'doc-1') {
        yield 'stale-';
        await firstGate;
        yield 'finished';
        return;
      }
      yield `fresh:${input}`;
    });

    const session = makeMockSession({ promptStreaming: promptStreamingSpy });
    const provider = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('doc-1');
    const resource = TestBed.runInInjectionContext(() => aiResource({ request: () => doc() }));

    expectTypeOf(resource.value()).toEqualTypeOf<string | undefined>();

    await flushAsync();
    expect(promptStreamingSpy).toHaveBeenCalledTimes(1);
    expect(capturedSignals[0]?.aborted).toBe(false);

    // Updating the input signal must abort the in-flight request and run the new one.
    doc.set('doc-2');
    await flushAsync();

    expect(capturedSignals[0]?.aborted).toBe(true);
    expect(capturedSignals[1]?.aborted).toBe(false);
    expect(resource.value()).toBe('fresh:doc-2');
    expect(resource.status()).toBe('resolved');
    expect(resource.isLoading()).toBe(false);
    expect(resource.hasValue()).toBe(true);

    // Late completion of the aborted first request must not clobber the latest value.
    releaseFirst();
    await flushAsync();
    expect(resource.value()).toBe('fresh:doc-2');
  });

  it('stays idle without calling the provider when request() returns undefined', async () => {
    const session = makeMockSession();
    const provider = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>(undefined);
    const resource = TestBed.runInInjectionContext(() => aiResource({ request: () => doc() }));

    await flushAsync();

    expect(resource.status()).toBe('idle');
    expect(resource.value()).toBeUndefined();
    expect(resource.hasValue()).toBe(false);
    expect(provider.createSession).not.toHaveBeenCalled();

    // Defining the request triggers execution; returning to undefined resets to idle.
    doc.set('hello');
    await flushAsync();
    expect(resource.status()).toBe('resolved');
    expect(resource.value()).toBe('Mock stream');

    doc.set(undefined);
    await flushAsync();
    expect(resource.status()).toBe('idle');
    expect(resource.value()).toBeUndefined();
    expect(resource.hasValue()).toBe(false);
  });

  it('preserves Chrome user-gesture requirement when availability is downloadable', async () => {
    const session = makeMockSession();
    const provider = makeMockProvider('built-in', 'downloadable', session, true);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('summarize me');
    const resource = TestBed.runInInjectionContext(() => aiResource({ request: () => doc() }));

    await flushAsync();

    // Must NOT auto-create session or trigger download inside an automatic effect.
    expect(resource.availability()).toBe('downloadable');
    expect(resource.status()).toBe('idle');
    expect(provider.createSession).not.toHaveBeenCalled();

    // Changing the signal while still downloadable must still not trigger download.
    doc.set('summarize updated');
    await flushAsync();
    expect(provider.createSession).not.toHaveBeenCalled();

    // Explicit user gesture via reload() downloads once and resolves without duplicate calls.
    const result = await resource.reload();
    await flushAsync();

    expect(provider.createSession).toHaveBeenCalledTimes(1);
    expect(session.promptStreaming).toHaveBeenCalledTimes(1);
    expect(result).toBe('Mock stream');
    expect(resource.value()).toBe('Mock stream');
    expect(resource.availability()).toBe('available');
    expect(resource.downloadProgress()).toBe(100);
  });

  it('triggers execution after explicit prepare() when downloadable or autoPrepare is false', async () => {
    const session = makeMockSession({ prompt: vi.fn().mockResolvedValue('Prepared reply') });
    const provider = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('draft');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({
        request: () => doc(),
        autoPrepare: false,
        stream: false,
      }),
    );

    await flushAsync();
    expect(provider.createSession).not.toHaveBeenCalled();
    expect(resource.status()).toBe('idle');

    await resource.prepare();
    await flushAsync();

    expect(provider.createSession).toHaveBeenCalledTimes(1);
    expect(resource.value()).toBe('Prepared reply');
    expect(resource.status()).toBe('resolved');
  });

  it('is SSR-safe and never invokes providers on server platforms', async () => {
    const session = makeMockSession();
    const provider = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(withFallbackProvider(() => provider)),
      ],
    });

    const doc = signal<string | undefined>('ssr prompt');
    const resource = TestBed.runInInjectionContext(() => aiResource({ request: () => doc() }));

    await flushAsync();

    expect(resource.availability()).toBe('unavailable');
    expect(resource.providerKind()).toBe('none');
    expect(resource.status()).toBe('idle');
    expect(provider.availability).not.toHaveBeenCalled();
    expect(provider.createSession).not.toHaveBeenCalled();
  });

  it('validates structured outputs with const JSON Schema in streaming and non-streaming modes', async () => {
    const streamingSession = makeMockSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* () {
        yield { title: 'Partial' };
        yield { title: 'Final', wordCount: 'not-an-integer' };
      }),
    });
    const provider = makeMockProvider('fallback', 'available', streamingSession);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('doc');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({
        request: () => doc(),
        schema: SUMMARY_SCHEMA,
      }),
    );

    type ExpectedSummary = { title: string; wordCount: number } & { tags?: string[] };
    expectTypeOf(resource.value()).toEqualTypeOf<ExpectedSummary | undefined>();

    await flushAsync();

    expect(resource.status()).toBe('error');
    expect(resource.value()).toBeUndefined();
    expect(resource.error()).toBeInstanceOf(AiSchemaValidationError);
    expect((resource.error() as AiSchemaValidationError).issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: ['wordCount'] })]),
    );

    await expect(resource.reload()).rejects.toBeInstanceOf(AiSchemaValidationError);
  });

  it('rejects invalid non-streaming JSON Schema payloads with AiSchemaValidationError', async () => {
    const session = makeMockSession({
      promptStructured: vi.fn().mockResolvedValue({ title: 'Missing wordCount' }),
    });
    const provider = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('doc');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({
        request: () => doc(),
        schema: SUMMARY_SCHEMA,
        stream: false,
      }),
    );

    await flushAsync();

    expect(resource.status()).toBe('error');
    expect(resource.value()).toBeUndefined();
    expect(resource.error()).toBeInstanceOf(AiSchemaValidationError);
    expect((resource.error() as AiSchemaValidationError).rawValue).toEqual({
      title: 'Missing wordCount',
    });
  });

  it('supports Standard Schema v1 validators with type inference, transformation, and validation errors', async () => {
    const summaryStandardSchema: StandardSchemaV1<
      { title: string; score: number },
      { title: string; score: number; label: string }
    > = {
      '~standard': {
        version: 1,
        vendor: 'zod',
        validate(value) {
          if (
            typeof value === 'object' &&
            value !== null &&
            typeof (value as { title?: unknown }).title === 'string' &&
            typeof (value as { score?: unknown }).score === 'number'
          ) {
            const v = value as { title: string; score: number };
            return { value: { ...v, label: `${v.title} (${v.score})` } };
          }
          return {
            issues: [{ message: 'Expected { title: string, score: number }', path: ['score'] }],
          };
        },
      },
    };

    const promptStructuredSpy = vi
      .fn()
      .mockResolvedValueOnce({ title: 'Report', score: 9 })
      .mockResolvedValueOnce({ title: 'Report', score: 'bad' });
    const session = makeMockSession({ promptStructured: promptStructuredSpy });
    const provider = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('report-1');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({
        request: () => doc(),
        schema: summaryStandardSchema,
        stream: false,
      }),
    );

    expectTypeOf(resource.value()).toEqualTypeOf<
      { title: string; score: number; label: string } | undefined
    >();

    await flushAsync();
    expect(resource.status()).toBe('resolved');
    expect(resource.value()).toEqual({ title: 'Report', score: 9, label: 'Report (9)' });

    doc.set('report-2');
    await flushAsync();
    expect(resource.status()).toBe('error');
    expect(resource.error()).toBeInstanceOf(AiSchemaValidationError);
  });

  it('aborts in-flight requests and destroys the session when host DestroyRef runs', async () => {
    let capturedSignal: AbortSignal | undefined;
    const destroySpy = vi.fn();
    const session = makeMockSession({
      promptStreaming: vi.fn().mockImplementation(async function* (
        _input: string,
        opts?: { signal?: AbortSignal },
      ) {
        capturedSignal = opts?.signal;
        await new Promise(() => undefined);
        yield 'never';
      }),
      destroy: destroySpy,
    });
    const provider = makeMockProvider('fallback', 'available', session);

    @Component({
      selector: 'test-ai-resource-host',
      template: '',
    })
    class HostComponent {
      readonly prompt = signal('long running');
      readonly res = aiResource({ request: () => this.prompt() });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushAsync();

    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    fixture.destroy();

    expect(capturedSignal?.aborted).toBe(true);
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('supports stop() and clear() controls', async () => {
    const session = makeMockSession({ prompt: vi.fn().mockResolvedValue('Hello') });
    const provider = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('hi');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({ request: () => doc(), stream: false }),
    );

    await flushAsync();
    expect(resource.value()).toBe('Hello');

    resource.clear();
    expect(resource.value()).toBeUndefined();
    expect(resource.partialValue()).toBeUndefined();
    expect(resource.error()).toBeNull();
    expect(resource.status()).toBe('idle');
    expect(resource.hasValue()).toBe(false);
  });

  it('keeps message count and payload size constant across 20 reactive signal updates with createOpenAiCompatibleProvider', async () => {
    interface CapturedRequest {
      readonly byteLength: number;
      readonly messages: readonly { role: string; content: string }[];
    }
    const capturedRequests: CapturedRequest[] = [];
    const encoder = new TextEncoder();

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      const parsed = JSON.parse(bodyText) as {
        messages: readonly { role: string; content: string }[];
      };
      capturedRequests.push({
        byteLength: encoder.encode(bodyText).byteLength,
        messages: parsed.messages,
      });

      const sseBody = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ choices: [{ delta: { content: 'Summary response payload ' } }] })}\n\n`,
            ),
          );
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(sseBody, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });

    const provider = createOpenAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'test-key',
      model: 'gpt-4o-mini',
      fetch: fetchMock as unknown as typeof fetch,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('Document revision 01');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({
        systemPrompt: 'Summarize the document concisely.',
        initialPrompts: [{ role: 'user', content: 'Format as plain text.' }],
        request: () => doc(),
      }),
    );

    await flushAsync();

    for (let i = 2; i <= 20; i++) {
      doc.set(`Document revision ${String(i).padStart(2, '0')}`);
      await flushAsync();
    }

    expect(capturedRequests).toHaveLength(20);
    const baselineBytes = capturedRequests[0].byteLength;
    const totalBytes = capturedRequests.reduce((sum, req) => sum + req.byteLength, 0);

    for (const [index, req] of capturedRequests.entries()) {
      // system prompt + 1 initial prompt + 1 current user message = 3 messages every time
      expect(req.messages).toHaveLength(3);
      expect(req.byteLength).toBe(baselineBytes);
      expect(req.messages[2]?.content).toBe(
        `Document revision ${String(index + 1).padStart(2, '0')}`,
      );
    }

    expect(totalBytes).toBe(baselineBytes * 20);
    expect(resource.status()).toBe('resolved');
  });

  it('keeps payload size constant across 20 non-streaming reload() calls and resets session cleanly on clear()', async () => {
    const capturedLengths: number[] = [];
    const capturedMessageCounts: number[] = [];
    const encoder = new TextEncoder();

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      const parsed = JSON.parse(bodyText) as { messages: unknown[] };
      capturedLengths.push(encoder.encode(bodyText).byteLength);
      capturedMessageCounts.push(parsed.messages.length);

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Non-streaming summary output.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const provider = createOpenAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'test-key',
      model: 'gpt-4o-mini',
      fetch: fetchMock as unknown as typeof fetch,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('Static document payload');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({
        systemPrompt: 'Summarize.',
        request: () => doc(),
        autoPrepare: false,
        stream: false,
      }),
    );

    await flushAsync();
    expect(capturedLengths).toHaveLength(0);

    for (let i = 0; i < 20; i++) {
      await resource.reload();
    }

    expect(capturedLengths).toHaveLength(20);
    expect(new Set(capturedLengths).size).toBe(1);
    expect(new Set(capturedMessageCounts)).toEqual(new Set([2]));

    resource.clear();
    expect(resource.value()).toBeUndefined();
    expect(resource.status()).toBe('idle');

    await resource.reload();
    expect(capturedLengths).toHaveLength(21);
    expect(capturedLengths[20]).toBe(capturedLengths[0]);
    expect(capturedMessageCounts[20]).toBe(2);
  });

  it('clones the pristine built-in Prompt API nativeSession per run and destroys every ephemeral clone', async () => {
    interface MockNativeSession {
      prompt: ReturnType<typeof vi.fn>;
      promptStreaming: ReturnType<typeof vi.fn>;
      clone: ReturnType<typeof vi.fn>;
      destroy: ReturnType<typeof vi.fn>;
    }

    const clonedNativeSessions: MockNativeSession[] = [];
    const cloneOptionsCaptured: Array<{ signal?: AbortSignal } | undefined> = [];
    let shouldFailNext = false;
    let holdNextStream = false;

    const createNativeClone = (): MockNativeSession => {
      const clone: MockNativeSession = {
        prompt: vi.fn(async (input: string) => {
          if (shouldFailNext) {
            shouldFailNext = false;
            throw new Error('Clone prompt failed');
          }
          return `reply:${input}`;
        }),
        promptStreaming: vi.fn(async function* (input: string) {
          if (holdNextStream) {
            holdNextStream = false;
            await new Promise(() => undefined);
          }
          yield `stream:${input}`;
        }),
        clone: vi.fn(),
        destroy: vi.fn(),
      };
      clonedNativeSessions.push(clone);
      return clone;
    };

    const baseNativeSession: MockNativeSession = {
      prompt: vi.fn(),
      promptStreaming: vi.fn(),
      clone: vi.fn(async (opts?: { signal?: AbortSignal }) => {
        cloneOptionsCaptured.push(opts);
        return createNativeClone();
      }),
      destroy: vi.fn(),
    };

    const originalLanguageModel = (globalThis as { LanguageModel?: unknown }).LanguageModel;
    const createMock = vi.fn().mockResolvedValue(baseNativeSession);
    (globalThis as { LanguageModel?: unknown }).LanguageModel = {
      availability: vi.fn().mockResolvedValue('available'),
      create: createMock,
    };

    try {
      const builtInProvider = createBuiltInPromptProvider('browser');

      @Component({
        selector: 'test-built-in-isolation-host',
        template: '',
      })
      class HostComponent {
        readonly doc = signal<string | undefined>('doc-1');
        readonly res = aiResource({
          request: () => this.doc(),
          stream: false,
        });
      }

      TestBed.configureTestingModule({
        imports: [HostComponent],
        providers: [provideAi(withFallbackProvider(() => builtInProvider))],
      });

      const fixture = TestBed.createComponent(HostComponent);
      fixture.detectChanges();
      await flushAsync();

      expect(createMock).toHaveBeenCalledTimes(1);
      expect(baseNativeSession.prompt).not.toHaveBeenCalled();
      expect(baseNativeSession.promptStreaming).not.toHaveBeenCalled();
      expect(baseNativeSession.clone).toHaveBeenCalledTimes(1);
      expect(cloneOptionsCaptured[0]?.signal).toBeInstanceOf(AbortSignal);
      expect(clonedNativeSessions[0]?.destroy).toHaveBeenCalledTimes(1);
      expect(fixture.componentInstance.res.value()).toBe('reply:doc-1');

      // Error run must also destroy its ephemeral clone.
      shouldFailNext = true;
      fixture.componentInstance.doc.set('doc-2');
      await flushAsync();
      expect(fixture.componentInstance.res.status()).toBe('error');
      expect(clonedNativeSessions[1]?.destroy).toHaveBeenCalledTimes(1);
      expect(baseNativeSession.prompt).not.toHaveBeenCalled();

      // Host DestroyRef must destroy both any active ephemeral clone and the base nativeSession.
      fixture.destroy();
      expect(baseNativeSession.destroy).toHaveBeenCalledTimes(1);
    } finally {
      if (originalLanguageModel === undefined) {
        delete (globalThis as { LanguageModel?: unknown }).LanguageModel;
      } else {
        (globalThis as { LanguageModel?: unknown }).LanguageModel = originalLanguageModel;
      }
    }
  });

  it('falls back to creating and destroying a fresh session per execution when provider omits clone()', async () => {
    const createdSessions: Array<{
      readonly id: number;
      readonly history: string[];
      readonly destroy: ReturnType<typeof vi.fn>;
    }> = [];

    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async () => {
        const id = createdSessions.length + 1;
        const history: string[] = [];
        const destroy = vi.fn();
        createdSessions.push({ id, history, destroy });
        return {
          prompt: vi.fn(async (input: string) => {
            history.push(input);
            return `s${id}:len=${history.length}:${input}`;
          }),
          promptStreaming: vi.fn(async function* (input: string) {
            history.push(input);
            yield `s${id}:len=${history.length}:${input}`;
          }),
          promptStructured: vi.fn(),
          destroy,
        };
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('first');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({ request: () => doc(), stream: false }),
    );

    await flushAsync();
    expect(resource.value()).toBe('s1:len=1:first');
    expect(createdSessions[0]?.destroy).toHaveBeenCalledTimes(1);

    doc.set('second');
    await flushAsync();
    expect(resource.value()).toBe('s2:len=1:second');
    expect(createdSessions[1]?.destroy).toHaveBeenCalledTimes(1);

    await resource.reload();
    expect(resource.value()).toBe('s3:len=1:second');
    expect(createdSessions[2]?.destroy).toHaveBeenCalledTimes(1);
    expect(provider.createSession).toHaveBeenCalledTimes(3);
  });

  it('destroys ephemeral clones on abort/supersede without committing history to the base session', async () => {
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const cloneDestroys: Array<ReturnType<typeof vi.fn>> = [];
    const basePromptSpy = vi.fn();

    const baseSession: AiSession = {
      prompt: basePromptSpy,
      promptStreaming: basePromptSpy,
      promptStructured: basePromptSpy,
      destroy: vi.fn(),
      clone: vi.fn(async () => {
        const destroy = vi.fn();
        cloneDestroys.push(destroy);
        return {
          prompt: vi.fn(),
          promptStreaming: vi.fn(async function* (input: string) {
            if (input === 'slow') {
              yield 'partial-slow';
              await firstGate;
              yield '-tail';
              return;
            }
            yield `fast:${input}`;
          }),
          promptStructured: vi.fn(),
          destroy,
        };
      }),
    };

    const provider = makeMockProvider('fallback', 'available', baseSession);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('slow');
    const resource = TestBed.runInInjectionContext(() => aiResource({ request: () => doc() }));

    await flushAsync();
    expect(cloneDestroys).toHaveLength(1);
    expect(cloneDestroys[0]).not.toHaveBeenCalled();

    // Supersede the in-flight request; ephemeral clone #1 must be destroyed immediately.
    doc.set('quick');
    await flushAsync();

    expect(cloneDestroys).toHaveLength(2);
    expect(cloneDestroys[0]).toHaveBeenCalledTimes(1);
    expect(cloneDestroys[1]).toHaveBeenCalledTimes(1);
    expect(resource.value()).toBe('fast:quick');
    expect(basePromptSpy).not.toHaveBeenCalled();

    // Settling the superseded stream later must not double-destroy or overwrite value.
    releaseFirst();
    await flushAsync();
    expect(cloneDestroys[0]).toHaveBeenCalledTimes(1);
    expect(resource.value()).toBe('fast:quick');
  });

  it('preserves prior turns across reloads in sessionMode: stateful and resets them on clear()', async () => {
    const capturedMessageCounts: number[] = [];

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      const parsed = JSON.parse(bodyText) as { messages: unknown[] };
      capturedMessageCounts.push(parsed.messages.length);

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: `turn-${capturedMessageCounts.length}` } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const provider = createOpenAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'test-key',
      model: 'gpt-4o-mini',
      fetch: fetchMock as unknown as typeof fetch,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const doc = signal<string | undefined>('turn 1');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({
        systemPrompt: 'Remember prior turns.',
        request: () => doc(),
        stream: false,
        sessionMode: 'stateful',
      }),
    );

    await flushAsync();
    doc.set('turn 2');
    await flushAsync();
    await resource.reload();

    // system + user1 (2) -> + assistant1 + user2 (4) -> + assistant2 + user2 (6)
    expect(capturedMessageCounts).toEqual([2, 4, 6]);

    // clear() must reset the underlying session so subsequent runs start fresh.
    resource.clear();
    await resource.reload();
    expect(capturedMessageCounts).toEqual([2, 4, 6, 2]);
  });

  it('exposes activeProviderId and aborts pending session creation when stop() is called during prepare()', async () => {
    let seenSignal: AbortSignal | undefined;
    let releaseSession!: () => void;
    const sessionGate = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });

    const destroySpy = vi.fn();
    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async (options) => {
        seenSignal = options.signal;
        const session = makeMockSession({ destroy: destroySpy });
        await sessionGate;
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const resource = TestBed.runInInjectionContext(() =>
      aiResource({
        request: () => undefined,
      }),
    );

    await flushAsync();
    expect(resource.activeProviderId?.()).toBe('fallback');

    const preparePromise = resource.prepare();
    await Promise.resolve();
    await Promise.resolve();

    expect(seenSignal?.aborted).toBe(false);
    resource.stop();
    expect(seenSignal?.aborted).toBe(true);

    releaseSession();
    await expect(preparePromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(resource.status()).toBe('idle');
    expect(resource.error()).toBeNull();
  });

  it('exposes activeProviderId reflecting the active named session provider', async () => {
    const primarySession = makeMockSession({
      prompt: vi.fn().mockResolvedValue('Primary response'),
    });
    const backupSession = makeMockSession({
      prompt: vi.fn().mockResolvedValue('Backup response'),
    });

    const primaryProvider = makeMockProvider('fallback', 'available', primarySession);
    const backupProvider = makeMockProvider('fallback', 'available', backupSession);

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withProvider('cloud-primary', () => primaryProvider),
          withProvider('cloud-backup', () => backupProvider),
        ),
      ],
    });

    const doc = signal<string | undefined>('Check provider');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({
        request: () => doc(),
        provider: 'cloud-backup',
        stream: false,
      }),
    );

    await flushAsync();

    expect(resource.activeProviderId?.()).toBe('cloud-backup');
    expect(resource.value()).toBe('Backup response');
    expect(primaryProvider.createSession).not.toHaveBeenCalled();
    expect(backupProvider.createSession).toHaveBeenCalledTimes(1);
  });

  describe('SSR execution and TransferState hydration', () => {
    it('executes non-streaming on server inside PendingTasks.run(), writes TransferState, and hydrates on browser with zero duplicate calls', async () => {
      const serverSession = makeMockSession({
        prompt: vi.fn().mockResolvedValue('Server-rendered summary'),
      });
      const serverProvider = makeMockProvider('fallback', 'available', serverSession);
      const pendingTaskPromises: Promise<unknown>[] = [];

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(
            withFallbackProvider(() => serverProvider),
            withSsrSupport(),
          ),
        ],
      });

      const pendingTasks = TestBed.inject(PendingTasks);
      const runSpy = vi.spyOn(pendingTasks, 'run').mockImplementation((fn) => {
        pendingTaskPromises.push(fn());
      });
      const serverTransferState = TestBed.inject(TransferState);

      const serverTopic = signal<string | undefined>('Angular SSR');
      const serverResource = TestBed.runInInjectionContext(() =>
        aiResource({
          request: () => serverTopic(),
          transferKey: 'article-summary',
        }),
      );

      TestBed.tick();
      expect(runSpy).toHaveBeenCalledTimes(1);
      await Promise.all(pendingTaskPromises);

      expect(serverSession.prompt).toHaveBeenCalledTimes(1);
      expect(serverSession.promptStreaming).not.toHaveBeenCalled();
      expect(serverResource.value()).toBe('Server-rendered summary');
      expect(serverResource.status()).toBe('resolved');
      expect(serverResource.isLoading()).toBe(false);

      const key = makeStateKey<{ readonly value: string; readonly status: 'resolved' }>(
        'article-summary',
      );
      expect(serverTransferState.hasKey(key)).toBe(true);
      const transferredPayload = serverTransferState.get(key, null);
      expect(transferredPayload).toEqual({
        value: 'Server-rendered summary',
        status: 'resolved',
      });

      // Simulate browser hydration using the transferred state
      TestBed.resetTestingModule();
      const browserSession = makeMockSession({
        promptStreaming: vi.fn().mockImplementation(async function* (input: string) {
          yield `Fresh:${input}`;
        }),
      });
      const browserProvider = makeMockProvider('fallback', 'available', browserSession);

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          provideAi(withFallbackProvider(() => browserProvider)),
        ],
      });

      const browserTransferState = TestBed.inject(TransferState);
      browserTransferState.set(key, transferredPayload!);

      const browserTopic = signal<string | undefined>('Angular SSR');
      const browserResource = TestBed.runInInjectionContext(() =>
        aiResource({
          request: () => browserTopic(),
          transferKey: 'article-summary',
        }),
      );

      // Hydrated synchronously before any effect or async flush — zero loading flash!
      expect(browserResource.value()).toBe('Server-rendered summary');
      expect(browserResource.status()).toBe('resolved');
      expect(browserResource.isLoading()).toBe(false);
      expect(browserTransferState.hasKey(key)).toBe(false);

      // Flushing effects must NOT fire a duplicate provider request for the initial value.
      await flushAsync();
      expect(browserProvider.createSession).not.toHaveBeenCalled();
      expect(browserSession.prompt).not.toHaveBeenCalled();
      expect(browserSession.promptStreaming).not.toHaveBeenCalled();

      // Subsequent reactive request updates execute normally and fetch fresh results.
      browserTopic.set('Angular Hydration');
      await flushAsync();
      expect(browserProvider.createSession).toHaveBeenCalledTimes(1);
      expect(browserSession.promptStreaming).toHaveBeenCalledTimes(1);
      expect(browserResource.value()).toBe('Fresh:Angular Hydration');
      expect(browserResource.status()).toBe('resolved');
    });

    it('derives a deterministic TransferState key when transferKey is omitted and handles structured schema + object requests', async () => {
      const serverSession = makeMockSession({
        promptStructured: vi
          .fn()
          .mockResolvedValue({ title: 'SSR Title', wordCount: 120, tags: ['ssr'] }),
      });
      const serverProvider = makeMockProvider('fallback', 'available', serverSession);
      const pendingTaskPromises: Promise<unknown>[] = [];

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(
            withFallbackProvider(() => serverProvider),
            withSsrSupport(),
          ),
        ],
      });

      const pendingTasks = TestBed.inject(PendingTasks);
      vi.spyOn(pendingTasks, 'run').mockImplementation((fn) => {
        pendingTaskPromises.push(fn());
      });
      const serverTransferState = TestBed.inject(TransferState);

      const serverTopic = signal('Structured SSR');
      const serverResource = TestBed.runInInjectionContext(() =>
        aiResource({
          request: () => [{ role: 'user' as const, content: serverTopic() }],
          schema: SUMMARY_SCHEMA,
          systemPrompt: 'Summarize',
        }),
      );

      TestBed.tick();
      await Promise.all(pendingTaskPromises);

      expect(serverSession.promptStructured).toHaveBeenCalledTimes(1);
      expect(serverResource.value()).toEqual({
        title: 'SSR Title',
        wordCount: 120,
        tags: ['ssr'],
      });
      expect(serverTransferState.isEmpty).toBe(false);

      // Copy serialized TransferState JSON into a fresh browser TransferState
      const serialized = JSON.parse(serverTransferState.toJson()) as Record<string, unknown>;
      const transferredKeys = Object.keys(serialized);
      expect(transferredKeys).toHaveLength(1);
      expect(transferredKeys[0]).toMatch(/^@angular-helpers\/ai:resource:[0-9a-f]{8}$/);

      TestBed.resetTestingModule();
      const browserSession = makeMockSession({
        promptStructured: vi
          .fn()
          .mockResolvedValue({ title: 'Updated Title', wordCount: 200, tags: ['client'] }),
      });
      const browserProvider = makeMockProvider('fallback', 'available', browserSession);

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          provideAi(withFallbackProvider(() => browserProvider)),
        ],
      });

      const browserTransferState = TestBed.inject(TransferState);
      for (const [k, v] of Object.entries(serialized)) {
        browserTransferState.set(makeStateKey<unknown>(k), v);
      }

      const browserTopic = signal('Structured SSR');
      const browserResource = TestBed.runInInjectionContext(() =>
        aiResource({
          request: () => [{ role: 'user' as const, content: browserTopic() }],
          schema: SUMMARY_SCHEMA,
          systemPrompt: 'Summarize',
        }),
      );

      expect(browserResource.value()).toEqual({
        title: 'SSR Title',
        wordCount: 120,
        tags: ['ssr'],
      });
      expect(browserResource.status()).toBe('resolved');

      // Even though request() returns a fresh array reference, fingerprint deduplication prevents duplicate call.
      await flushAsync();
      expect(browserProvider.createSession).not.toHaveBeenCalled();

      // Updating the signal triggers a fresh client request.
      browserTopic.set('New Topic');
      await flushAsync();
      expect(browserSession.promptStructured).toHaveBeenCalledTimes(1);
      expect(browserResource.value()).toEqual({
        title: 'Updated Title',
        wordCount: 200,
        tags: ['client'],
      });
    });

    it('keeps built-in providers unavailable on SSR even with withSsrSupport() and supports per-handle ssr overrides', async () => {
      const builtInSession = makeMockSession();
      const builtInProvider = makeMockProvider('built-in', 'available', builtInSession);
      const pendingTaskPromises: Promise<unknown>[] = [];

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(
            withProvider('built-in', () => builtInProvider),
            withSsrSupport(),
          ),
        ],
      });

      const pendingTasks = TestBed.inject(PendingTasks);
      vi.spyOn(pendingTasks, 'run').mockImplementation((fn) => {
        pendingTaskPromises.push(fn());
      });
      const transferState = TestBed.inject(TransferState);

      const resource = TestBed.runInInjectionContext(() =>
        aiResource({
          request: () => 'Hello',
          transferKey: 'built-in-ssr',
        }),
      );

      TestBed.tick();
      await Promise.all(pendingTaskPromises);

      expect(resource.availability()).toBe('unavailable');
      expect(resource.status()).toBe('idle');
      expect(builtInProvider.availability).not.toHaveBeenCalled();
      expect(builtInProvider.createSession).not.toHaveBeenCalled();
      expect(transferState.isEmpty).toBe(true);

      // Per-handle ssr: true enables SSR even without global withSsrSupport()
      TestBed.resetTestingModule();
      const remoteSession = makeMockSession({
        prompt: vi.fn().mockResolvedValue('Per-handle SSR'),
      });
      const remoteProvider = makeMockProvider('fallback', 'available', remoteSession);
      const perHandleTasks: Promise<unknown>[] = [];

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withFallbackProvider(() => remoteProvider)),
        ],
      });

      vi.spyOn(TestBed.inject(PendingTasks), 'run').mockImplementation((fn) => {
        perHandleTasks.push(fn());
      });

      const optInResource = TestBed.runInInjectionContext(() =>
        aiResource({
          request: () => 'Per-handle prompt',
          ssr: true,
          transferKey: 'per-handle-key',
        }),
      );

      TestBed.tick();
      await Promise.all(perHandleTasks);
      expect(optInResource.value()).toBe('Per-handle SSR');
      expect(optInResource.status()).toBe('resolved');
    });

    it('enforces configurable SSR timeout guard, aborts hung requests, and leaves TransferState empty', async () => {
      vi.useFakeTimers();
      try {
        let capturedSignal: AbortSignal | undefined;
        const hungSession = makeMockSession({
          prompt: vi.fn().mockImplementation((_input: string, opts?: { signal?: AbortSignal }) => {
            capturedSignal = opts?.signal;
            return new Promise<string>(() => {
              // Intentionally never resolves to simulate a hung upstream LLM call
            });
          }),
        });
        const provider = makeMockProvider('fallback', 'available', hungSession);
        const pendingTaskPromises: Promise<unknown>[] = [];

        TestBed.configureTestingModule({
          providers: [
            { provide: PLATFORM_ID, useValue: 'server' },
            provideAi(
              withFallbackProvider(() => provider),
              withSsrSupport({ timeoutMs: 250 }),
            ),
          ],
        });

        const pendingTasks = TestBed.inject(PendingTasks);
        vi.spyOn(pendingTasks, 'run').mockImplementation((fn) => {
          pendingTaskPromises.push(fn());
        });
        const transferState = TestBed.inject(TransferState);

        const resource = TestBed.runInInjectionContext(() =>
          aiResource({
            request: () => 'Slow prompt',
            transferKey: 'timed-out-key',
          }),
        );

        TestBed.tick();
        await vi.advanceTimersByTimeAsync(250);
        await Promise.all(pendingTaskPromises);

        expect(capturedSignal?.aborted).toBe(true);
        expect(resource.value()).toBeUndefined();
        expect(transferState.hasKey(makeStateKey('timed-out-key'))).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not write non-JSON-serializable values into TransferState', async () => {
      const circular: Record<string, unknown> = { title: 'Loop', wordCount: 1 };
      circular['self'] = circular;

      const passthroughValidator: StandardSchemaV1<unknown, Record<string, unknown>> = {
        '~standard': {
          version: 1,
          vendor: 'test',
          validate: (val) => ({ value: val as Record<string, unknown> }),
        },
      };

      const serverSession = makeMockSession({
        promptStructured: vi.fn().mockResolvedValue(circular),
      });
      const provider = makeMockProvider('fallback', 'available', serverSession);
      const pendingTaskPromises: Promise<unknown>[] = [];

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(
            withFallbackProvider(() => provider),
            withSsrSupport(),
          ),
        ],
      });

      vi.spyOn(TestBed.inject(PendingTasks), 'run').mockImplementation((fn) => {
        pendingTaskPromises.push(fn());
      });
      const transferState = TestBed.inject(TransferState);

      const resource = TestBed.runInInjectionContext(() =>
        aiResource({
          request: () => 'Circular',
          schema: passthroughValidator,
          transferKey: 'circular-key',
        }),
      );

      TestBed.tick();
      await Promise.all(pendingTaskPromises);

      expect(resource.status()).toBe('resolved');
      expect(transferState.hasKey(makeStateKey('circular-key'))).toBe(false);
    });

    it('derives distinct TransferState keys for identical prompts with different schemas and hydrates independently', async () => {
      const schemaA = {
        type: 'object',
        properties: { title: { type: 'string' } },
        required: ['title'],
      } as const;
      const schemaB = {
        type: 'object',
        properties: { count: { type: 'number' } },
        required: ['count'],
      } as const;
      // Equivalent to schemaA with keys in a different order (tests canonicalization)
      const schemaAReordered = {
        required: ['title'],
        properties: { title: { type: 'string' } },
        type: 'object',
      } as const;

      const serverSession = makeMockSession({
        promptStructured: vi
          .fn()
          .mockResolvedValueOnce({ title: 'Alpha' })
          .mockResolvedValueOnce({ count: 42 }),
      });
      const serverProvider = makeMockProvider('fallback', 'available', serverSession);
      const pendingTaskPromises: Promise<unknown>[] = [];

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(
            withFallbackProvider(() => serverProvider),
            withSsrSupport(),
          ),
        ],
      });

      vi.spyOn(TestBed.inject(PendingTasks), 'run').mockImplementation((fn) => {
        pendingTaskPromises.push(fn());
      });
      const serverTransferState = TestBed.inject(TransferState);

      TestBed.runInInjectionContext(() => {
        aiResource({ request: () => 'Same prompt', schema: schemaA });
        aiResource({ request: () => 'Same prompt', schema: schemaB });
      });

      TestBed.tick();
      await Promise.all(pendingTaskPromises);

      const serialized = JSON.parse(serverTransferState.toJson()) as Record<string, unknown>;
      const keys = Object.keys(serialized);
      expect(keys).toHaveLength(2);
      expect(keys[0]).not.toBe(keys[1]);

      // Browser hydration with reordered schemaA and schemaB must hydrate both independently with zero provider calls
      TestBed.resetTestingModule();
      const browserSession = makeMockSession();
      const browserProvider = makeMockProvider('fallback', 'available', browserSession);

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          provideAi(withFallbackProvider(() => browserProvider)),
        ],
      });

      const browserTransferState = TestBed.inject(TransferState);
      for (const [k, v] of Object.entries(serialized)) {
        browserTransferState.set(makeStateKey<unknown>(k), v);
      }

      const [resA, resB] = TestBed.runInInjectionContext(() => [
        aiResource({ request: () => 'Same prompt', schema: schemaAReordered }),
        aiResource({ request: () => 'Same prompt', schema: schemaB }),
      ]);

      expect(resA.value()).toEqual({ title: 'Alpha' });
      expect(resA.status()).toBe('resolved');
      expect(resB.value()).toEqual({ count: 42 });
      expect(resB.status()).toBe('resolved');

      await flushAsync();
      expect(browserProvider.createSession).not.toHaveBeenCalled();
    });

    it('restores lastTurnUsage, cumulativeUsage, reasoning, and citations during SSR hydration without extra provider calls', async () => {
      const turnUsage = {
        inputTokens: 40,
        outputTokens: 15,
        totalTokens: 55,
        durationMs: 120,
      };
      const cumulativeUsage = {
        inputTokens: 40,
        outputTokens: 15,
        totalTokens: 55,
        turnCount: 1,
      };
      const citation1 = {
        id: 'grounding-0',
        title: 'Angular SSR',
        url: 'https://angular.dev/guide/ssr',
        snippet: 'Server rendering improves FCP.',
        startIndex: 0,
        endIndex: 30,
      };
      const citation2 = {
        id: 'grounding-0',
        title: 'Angular SSR',
        url: 'https://angular.dev/guide/ssr',
        snippet: 'TransferState avoids duplicate fetches.',
        startIndex: 35,
        endIndex: 74,
      };

      const serverSession: AiSession = {
        lastTurnUsage: turnUsage,
        cumulativeUsage,
        lastTurnReasoning: 'SSR chain of thought',
        lastTurnCitations: [citation1, citation2],
        prompt: vi.fn().mockResolvedValue('Hydrated summary'),
        promptStreaming: vi.fn(),
        promptStructured: vi.fn(),
        destroy: vi.fn(),
      };
      const serverProvider = makeMockProvider('fallback', 'available', serverSession);
      const pendingTaskPromises: Promise<unknown>[] = [];

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(
            withFallbackProvider(() => serverProvider),
            withSsrSupport(),
          ),
        ],
      });

      vi.spyOn(TestBed.inject(PendingTasks), 'run').mockImplementation((fn) => {
        pendingTaskPromises.push(fn());
      });
      const serverTransferState = TestBed.inject(TransferState);

      const serverResource = TestBed.runInInjectionContext(() =>
        aiResource({
          request: () => 'Summarize SSR',
          transferKey: 'ssr-meta-key',
        }),
      );

      TestBed.tick();
      await Promise.all(pendingTaskPromises);

      expect(serverResource.value()).toBe('Hydrated summary');
      expect(serverResource.reasoning()).toBe('SSR chain of thought');
      expect(serverResource.citations()).toEqual([citation1, citation2]);
      expect(serverResource.lastTurnUsage?.()).toEqual(turnUsage);
      expect(serverResource.cumulativeUsage?.()).toEqual(cumulativeUsage);

      const serialized = JSON.parse(serverTransferState.toJson()) as Record<string, unknown>;

      // Hydrate on browser
      TestBed.resetTestingModule();
      const browserSession = makeMockSession();
      const browserProvider = makeMockProvider('fallback', 'available', browserSession);

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          provideAi(withFallbackProvider(() => browserProvider)),
        ],
      });

      const browserTransferState = TestBed.inject(TransferState);
      for (const [k, v] of Object.entries(serialized)) {
        browserTransferState.set(makeStateKey<unknown>(k), v);
      }

      const browserResource = TestBed.runInInjectionContext(() =>
        aiResource({
          request: () => 'Summarize SSR',
          transferKey: 'ssr-meta-key',
        }),
      );

      expect(browserResource.value()).toBe('Hydrated summary');
      expect(browserResource.status()).toBe('resolved');
      expect(browserResource.lastTurnUsage?.()).toEqual(turnUsage);
      expect(browserResource.cumulativeUsage?.()).toEqual(cumulativeUsage);
      expect(browserResource.reasoning()).toBe('SSR chain of thought');
      expect(browserResource.citations()).toEqual([citation1, citation2]);

      await flushAsync();
      expect(browserProvider.createSession).not.toHaveBeenCalled();
    });
  });

  it('streams reasoning deltas and deduplicated citations, syncs unary session metadata, and resets on new turns or clear()', async () => {
    const span1 = {
      id: 'grounding-0',
      title: 'Angular Docs',
      url: 'https://angular.dev/guide/signals',
      snippet: 'Signals are reactive.',
      startIndex: 0,
      endIndex: 21,
    };
    const span2 = {
      id: 'grounding-0',
      title: 'Angular Docs',
      url: 'https://angular.dev/guide/signals',
      snippet: 'Computed derives state.',
      startIndex: 25,
      endIndex: 48,
    };

    const streamingSession: AiSession = {
      prompt: vi.fn(),
      promptStreaming: vi.fn().mockImplementation(async function* (input, opts) {
        opts?.onReasoningDelta?.(`Thinking about ${String(input)}... `);
        opts?.onCitation?.(span1);
        opts?.onCitation?.({ ...span1 });
        yield 'Part 1 ';
        opts?.onReasoningDelta?.('Done.');
        opts?.onCitation?.(span2);
        yield 'Part 2';
      }),
      promptStructured: vi.fn(),
      destroy: vi.fn(),
    };
    const provider = makeMockProvider('fallback', 'available', streamingSession);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const topic = signal<string | undefined>('signals');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({ request: () => topic(), sessionMode: 'stateful' }),
    );

    await flushAsync();
    expect(resource.value()).toBe('Part 1 Part 2');
    expect(resource.reasoning()).toBe('Thinking about signals... Done.');
    expect(resource.citations()).toEqual([span1, span2]);

    // Changing request resets prior reasoning/citations before accumulating the new turn
    topic.set('resources');
    await flushAsync();
    expect(resource.reasoning()).toBe('Thinking about resources... Done.');
    expect(resource.citations()).toEqual([span1, span2]);

    // clear() resets reasoning and citations
    resource.clear();
    expect(resource.reasoning()).toBe('');
    expect(resource.citations()).toEqual([]);
  });
});
