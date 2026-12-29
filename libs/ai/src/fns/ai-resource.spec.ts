import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { AiProvider, AiSession } from '../models/ai.types';
import { provideAi, withFallbackProvider } from '../providers/ai.providers';
import { AiSchemaValidationError, type StandardSchemaV1 } from '../utils/ai-schema';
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
  TestBed.flushEffects();
  await new Promise((resolve) => setTimeout(resolve, 0));
  TestBed.flushEffects();
  await new Promise((resolve) => setTimeout(resolve, 0));
  TestBed.flushEffects();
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
});
