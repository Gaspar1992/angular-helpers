import { Component, Injector, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { describe, expect, it, vi } from 'vitest';
import { provideAi, withFallbackProvider } from '@angular-helpers/ai';
import { createOpenAiCompatibleProvider } from '@angular-helpers/ai/providers';
import { createMockAiProvider, createMockAiSession } from '@angular-helpers/ai/testing';
import type { AiSignalFormField } from '../forms.types';
import { createAiAsyncValidator, createAiSignalFormValidator } from './create-ai-async-validator';

describe('createAiAsyncValidator', () => {
  it('returns standard Angular ValidationErrors when value violates semantic criteria and null when valid', async () => {
    const session = createMockAiSession({
      promptStructured: vi.fn().mockImplementation(async (input: unknown) => {
        if (String(input).includes('555-1234')) {
          return { valid: false, reason: 'Contains a phone number.' };
        }
        return { valid: true };
      }),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const validator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator({
        criteria: 'Bio must not contain personal phone numbers.',
        debounceMs: 0,
      }),
    );

    // Empty value skips AI validation
    const emptyControl = new FormControl('   ');
    expect(await validator(emptyControl)).toBeNull();
    expect(session.calls).toHaveLength(0);

    // Invalid value returns standard Angular ValidationErrors
    const invalidControl = new FormControl('Call me at 555-1234');
    const errors = await validator(invalidControl);
    expect(errors).toEqual({
      aiSemantic: {
        reason: 'Contains a phone number.',
        message: 'Contains a phone number.',
        value: 'Call me at 555-1234',
      },
    });

    // Valid value returns null
    const validControl = new FormControl('Angular engineer focused on web performance.');
    expect(await validator(validControl)).toBeNull();
  });

  it('supports custom errorKey, buildPrompt, defaultMessage, and injector option', async () => {
    const session = createMockAiSession({
      promptStructured: vi.fn().mockResolvedValue({ valid: false }),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const injector = TestBed.inject(Injector);
    const validator = createAiAsyncValidator<string>({
      injector,
      debounceMs: 0,
      errorKey: 'compliance',
      defaultMessage: 'Non-compliant wording.',
      buildPrompt: (val) => (val === 'skip' ? undefined : `Check compliance: ${val}`),
    });

    expect(await validator(new FormControl('skip'))).toBeNull();

    const result = await validator(new FormControl('guaranteed returns'));
    expect(result).toEqual({
      compliance: {
        reason: 'Non-compliant wording.',
        message: 'Non-compliant wording.',
        value: 'guaranteed returns',
      },
    });
  });

  it('cancels superseded requests on rapid edits and disposes active sessions on destroy', async () => {
    const abortedSignals: AbortSignal[] = [];
    const sessionDestroySpy = vi.fn();

    const session = createMockAiSession({
      destroy: sessionDestroySpy,
      promptStructured: vi
        .fn()
        .mockImplementation(
          async (input: unknown, _schema: object, opts?: { signal?: AbortSignal }) => {
            if (opts?.signal) {
              abortedSignals.push(opts.signal);
            }
            if (String(input).includes('first')) {
              await new Promise((r) => setTimeout(r, 80));
              return { valid: false, reason: 'Stale error' };
            }
            return { valid: false, reason: 'Latest error' };
          },
        ),
    });
    const fallback = createMockAiProvider({ session });

    @Component({
      selector: 'test-validator-host',
      template: '',
    })
    class ValidatorHost {
      readonly validator = createAiAsyncValidator({
        criteria: 'Check value',
        debounceMs: 10,
      });
    }

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const fixture = TestBed.createComponent(ValidatorHost);
    const { validator } = fixture.componentInstance;

    // Trigger first validation and let debounce fire so request is in-flight
    const firstPromise = validator(new FormControl('first edit'));
    await new Promise((r) => setTimeout(r, 25));

    // Rapid second edit supersedes first in-flight request
    const secondPromise = validator(new FormControl('second edit'));

    const [firstResult, secondResult] = await Promise.all([firstPromise, secondPromise]);
    expect(firstResult).toBeNull();
    expect(abortedSignals[0]?.aborted).toBe(true);
    expect(secondResult).toEqual({
      aiSemantic: {
        reason: 'Latest error',
        message: 'Latest error',
        value: 'second edit',
      },
    });

    fixture.destroy();
    expect(sessionDestroySpy).toHaveBeenCalled();
  });

  it('preserves Chrome user-gesture rules when provider is downloadable and fails open on SSR or errors', async () => {
    const createSessionSpy = vi.fn();
    const downloadableProvider = createMockAiProvider({
      availability: 'downloadable',
      createSession: createSessionSpy,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => downloadableProvider))],
    });

    const validator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator({
        criteria: 'Must be polite',
        debounceMs: 0,
      }),
    );

    expect(await validator(new FormControl('hello'))).toBeNull();
    expect(createSessionSpy).not.toHaveBeenCalled();

    // Test SSR safety
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(withFallbackProvider(() => createMockAiProvider())),
      ],
    });

    const ssrValidator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator({ criteria: 'Must be polite', debounceMs: 0 }),
    );
    expect(await ssrValidator(new FormControl('hello'))).toBeNull();

    // Test onError custom error handling
    TestBed.resetTestingModule();
    const failingSession = createMockAiSession({
      promptStructured: vi.fn().mockRejectedValue(new Error('Provider offline')),
    });
    TestBed.configureTestingModule({
      providers: [
        provideAi(withFallbackProvider(() => createMockAiProvider({ session: failingSession }))),
      ],
    });

    const errorValidator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator({
        criteria: 'Check',
        debounceMs: 0,
        onError: () => ({ aiUnavailable: true }),
      }),
    );
    expect(await errorValidator(new FormControl('test'))).toEqual({ aiUnavailable: true });
  });

  it('waits for an async remote provider availability probe to resolve and rejects invalid values when debounceMs is 0', async () => {
    const session = createMockAiSession({
      promptStructured: vi.fn().mockResolvedValue({
        valid: false,
        reason: 'Contains prohibited competitor mention.',
      }),
    });
    const slowRemoteProvider = createMockAiProvider({
      session,
      availability: async () => {
        await new Promise((r) => setTimeout(r, 45));
        return 'available';
      },
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => slowRemoteProvider))],
    });

    const validator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator({
        criteria: 'Do not mention competitors.',
        debounceMs: 0,
        availabilityTimeoutMs: 500,
      }),
    );

    const errors = await validator(new FormControl('Switch to CompetitorX'));
    expect(errors).toEqual({
      aiSemantic: {
        reason: 'Contains prohibited competitor mention.',
        message: 'Contains prohibited competitor mention.',
        value: 'Switch to CompetitorX',
      },
    });
  });

  it('respects bounded availabilityTimeoutMs, epoch cancellation during probe wait, and downloadable user-gesture rules', async () => {
    const createSessionSpy = vi.fn();
    const slowDownloadableProvider = createMockAiProvider({
      availability: async () => {
        await new Promise((r) => setTimeout(r, 30));
        return 'downloadable';
      },
      createSession: createSessionSpy,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => slowDownloadableProvider))],
    });

    const downloadableValidator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator({
        criteria: 'Be concise',
        debounceMs: 0,
        availabilityTimeoutMs: 500,
      }),
    );

    expect(await downloadableValidator(new FormControl('hello world'))).toBeNull();
    expect(createSessionSpy).not.toHaveBeenCalled();

    // Provider that remains unavailable times out cleanly within availabilityTimeoutMs
    TestBed.resetTestingModule();
    const stuckProvider = createMockAiProvider({
      availability: async () => {
        await new Promise((r) => setTimeout(r, 500));
        return 'available';
      },
    });
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => stuckProvider))],
    });

    const boundedValidator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator({
        criteria: 'Be concise',
        debounceMs: 0,
        availabilityTimeoutMs: 35,
      }),
    );

    const start = Date.now();
    expect(await boundedValidator(new FormControl('hello world'))).toBeNull();
    expect(Date.now() - start).toBeLessThan(300);
  });
});

describe('createAiSignalFormValidator', () => {
  it('evaluates Signal Form fields, contexts, and signals, debounces edits, and aborts superseded requests', async () => {
    const abortedSignals: AbortSignal[] = [];
    const sessionDestroySpy = vi.fn();

    const session = createMockAiSession({
      destroy: sessionDestroySpy,
      promptStructured: vi
        .fn()
        .mockImplementation(
          async (input: unknown, _schema: object, opts?: { signal?: AbortSignal }) => {
            if (opts?.signal) {
              abortedSignals.push(opts.signal);
            }
            const text = String(input);
            if (text.includes('first-slow')) {
              await new Promise((r) => setTimeout(r, 80));
              return { valid: false, reason: 'Stale error' };
            }
            if (text.includes('bad-bio')) {
              return { valid: false, reason: 'Contains disallowed content.' };
            }
            return { valid: true };
          },
        ),
    });
    const fallback = createMockAiProvider({ session });

    @Component({
      selector: 'test-signal-validator-host',
      template: '',
    })
    class SignalValidatorHost {
      readonly validator = createAiSignalFormValidator<string>({
        criteria: 'Bio must follow community guidelines.',
        debounceMs: 10,
      });
    }

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const fixture = TestBed.createComponent(SignalValidatorHost);
    const { validator } = fixture.componentInstance;

    // 1. Signal Form field target
    const bioValue = signal('first-slow');
    const bioField = (() => ({
      value: bioValue,
      dirty: signal(true),
    })) as unknown as AiSignalFormField<string>;

    const firstPromise = validator(bioField);
    await new Promise((r) => setTimeout(r, 25));

    // Superseding edit aborts the in-flight request
    bioValue.set('bad-bio');
    const secondPromise = validator(bioField);

    const [firstResult, secondResult] = await Promise.all([firstPromise, secondPromise]);
    expect(firstResult).toBeNull();
    expect(abortedSignals[0]?.aborted).toBe(true);
    expect(secondResult).toEqual({
      kind: 'aiSemantic',
      message: 'Contains disallowed content.',
      reason: 'Contains disallowed content.',
      value: 'bad-bio',
    });

    // 2. FieldContext-compatible target ({ value: Signal<T> })
    const validCtx = { value: signal('Clean engineering bio.') };
    expect(await validator(validCtx)).toBeNull();

    // 3. Plain Signal<T> target
    const plainSig = signal('bad-bio');
    expect(await validator(plainSig)).toEqual({
      kind: 'aiSemantic',
      message: 'Contains disallowed content.',
      reason: 'Contains disallowed content.',
      value: 'bad-bio',
    });

    fixture.destroy();
    expect(sessionDestroySpy).toHaveBeenCalled();
  });

  it('supports injector option, non-string values, null skip, debounce/probe cancellation, and availabilityTimeoutMs: 0', async () => {
    const session = createMockAiSession({
      promptStructured: vi.fn().mockResolvedValue({
        valid: false,
        reason: 'Number out of range.',
      }),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const injector = TestBed.inject(Injector);
    const signalValidator = createAiSignalFormValidator<number | null>({
      injector,
      criteria: 'Must be between 1 and 10.',
      debounceMs: 40,
    });

    // Null value is skipped when skipEmpty defaults to true
    expect(await signalValidator(signal(null))).toBeNull();

    // Rapid call cancels pending debounce timer cleanly
    const canceledDebounce = signalValidator(signal(99));
    const finalValidation = signalValidator(signal(42));
    const [firstRes, secondRes] = await Promise.all([canceledDebounce, finalValidation]);
    expect(firstRes).toBeNull();
    expect(secondRes).toEqual({
      kind: 'aiSemantic',
      message: 'Number out of range.',
      reason: 'Number out of range.',
      value: 42,
    });

    // availabilityTimeoutMs: 0 returns immediately when async probe is still pending
    TestBed.resetTestingModule();
    const slowProvider = createMockAiProvider({
      availability: async () => {
        await new Promise((r) => setTimeout(r, 200));
        return 'available';
      },
    });
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => slowProvider))],
    });

    const zeroTimeoutValidator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator({
        criteria: 'Check',
        debounceMs: 0,
        availabilityTimeoutMs: 0,
      }),
    );
    expect(await zeroTimeoutValidator(new FormControl('hello'))).toBeNull();

    // Cancelling during an active probe wait clears probeTimer and resolves stale promise to null
    const cancelDuringProbeValidator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator({
        criteria: 'Check',
        debounceMs: 0,
        availabilityTimeoutMs: 400,
      }),
    );
    const waitingPromise = cancelDuringProbeValidator(new FormControl('first'));
    await new Promise((r) => setTimeout(r, 15));
    const supersedingPromise = cancelDuringProbeValidator(new FormControl(''));
    expect(await waitingPromise).toBeNull();
    expect(await supersedingPromise).toBeNull();

    // onError returning undefined fails open to null
    TestBed.resetTestingModule();
    const failingSession = createMockAiSession({
      promptStructured: vi.fn().mockRejectedValue(new Error('Network error')),
    });
    TestBed.configureTestingModule({
      providers: [
        provideAi(withFallbackProvider(() => createMockAiProvider({ session: failingSession }))),
      ],
    });
    const failOpenValidator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator({
        criteria: 'Check',
        debounceMs: 0,
        onError: () => undefined,
      }),
    );
    expect(await failOpenValidator(new FormControl('hello'))).toBeNull();
  });

  it('keeps single-request message count and payload size constant across 50 repeated validations', async () => {
    const capturedMessageCounts: number[] = [];
    const capturedByteLengths: number[] = [];

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      const parsed = JSON.parse(bodyText) as { messages: unknown[]; stream?: boolean };
      capturedMessageCounts.push(parsed.messages.length);
      capturedByteLengths.push(new TextEncoder().encode(bodyText).byteLength);

      const content = JSON.stringify({ valid: true, reason: 'Looks good.' });
      if (parsed.stream) {
        const sse =
          `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n` + `data: [DONE]\n\n`;
        return new Response(sse, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }

      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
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

    const validator = TestBed.runInInjectionContext(() =>
      createAiAsyncValidator<string>({
        criteria: 'Must be a concise, professional product summary.',
        systemPrompt: 'You are a strict semantic form validator.',
        debounceMs: 0,
      }),
    );

    for (let i = 1; i <= 50; i += 1) {
      expect(await validator(new FormControl(`Product summary edit #${i}`))).toBeNull();
    }

    expect(capturedMessageCounts).toHaveLength(50);
    expect(capturedMessageCounts.every((count) => count === 2)).toBe(true);
    expect(Math.max(...capturedByteLengths)).toBeLessThan(1000);
  });
});
