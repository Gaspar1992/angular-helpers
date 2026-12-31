import { Component, Injector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { describe, expect, it, vi } from 'vitest';
import { provideAi, withFallbackProvider } from '@angular-helpers/ai';
import { createMockAiProvider, createMockAiSession } from '@angular-helpers/ai/testing';
import { createAiAsyncValidator } from './create-ai-async-validator';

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
});
