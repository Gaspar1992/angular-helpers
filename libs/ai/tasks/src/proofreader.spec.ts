import { PLATFORM_ID, type EnvironmentProviders, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  type AiProvider,
  type AiSession,
  provideAi,
  withFallbackProvider,
} from '@angular-helpers/ai';
import {
  AI_PROOFREADER_ADAPTER,
  type AiProofreaderAdapter,
  type AiProofreadResult,
  injectProofreader,
  withTaskPromptFallback,
} from './index';

type NativeGlobals = Record<string, unknown> & {
  Proofreader?: unknown;
  ai?: Record<string, unknown>;
};

const g = globalThis as unknown as NativeGlobals;

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function configureTestBed(providers: (Provider | EnvironmentProviders)[] = []): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, ...providers],
  });
}

describe('injectProofreader', () => {
  afterEach(() => {
    delete g.Proofreader;
    delete g.ai;
  });

  it('invokes native window.Proofreader when present and exposes reactive signals', async () => {
    const mockResult: AiProofreadResult = {
      correctedInput: 'This is a corrected sentence.',
      corrections: [
        {
          startIndex: 10,
          endIndex: 19,
          correction: 'corrected',
          type: 'spelling',
          explanation: 'Fixed spelling mistake.',
        },
      ],
    };

    const destroySpy = vi.fn();
    const proofreadSpy = vi.fn().mockResolvedValue(mockResult);
    const createSpy = vi.fn().mockImplementation(async (opts) => {
      opts?.monitor?.({
        addEventListener: (
          _type: string,
          listener: (e: { loaded: number; total: number }) => void,
        ) => {
          listener({ loaded: 50, total: 100 });
          listener({ loaded: 100, total: 100 });
        },
      });
      return {
        proofread: proofreadSpy,
        destroy: destroySpy,
      };
    });

    g.Proofreader = {
      availability: vi.fn().mockResolvedValue('downloadable'),
      create: createSpy,
    };

    configureTestBed();
    const handle = TestBed.runInInjectionContext(() =>
      injectProofreader({
        expectedInputLanguages: ['en'],
        includeCorrectionTypes: true,
        includeCorrectionExplanations: true,
        correctionExplanationLanguage: 'en',
      }),
    );

    await flushMicrotasks();
    expect(handle.availability()).toBe('downloadable');
    expect(handle.providerKind()).toBe('built-in');

    const res = await handle.proofread('This is a corected sentence.');
    expect(res).toEqual(mockResult);
    expect(handle.result()).toEqual(mockResult);
    expect(handle.correctedInput()).toBe('This is a corrected sentence.');
    expect(handle.corrections()).toHaveLength(1);
    expect(handle.downloadProgress()).toBe(100);
    expect(handle.availability()).toBe('available');
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedInputLanguages: ['en'],
        includeCorrectionTypes: true,
        includeCorrectionExplanations: true,
        correctionExplanationLanguage: 'en',
      }),
    );

    handle.reset();
    expect(handle.result()).toBeNull();
    expect(handle.correctedInput()).toBe('');
    expect(handle.corrections()).toEqual([]);

    handle.destroy();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('resolves custom AI_PROOFREADER_ADAPTER when native Proofreader is absent', async () => {
    const adapterResult: AiProofreadResult = {
      correctedInput: 'Hello world.',
      corrections: [{ startIndex: 6, endIndex: 11, correction: 'world', type: 'spelling' }],
    };

    const customAdapter: AiProofreaderAdapter = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue({
        proofread: vi.fn().mockResolvedValue(adapterResult),
        destroy: vi.fn(),
      }),
    };

    configureTestBed([{ provide: AI_PROOFREADER_ADAPTER, useValue: customAdapter }]);
    const handle = TestBed.runInInjectionContext(() => injectProofreader());

    await flushMicrotasks();
    expect(handle.availability()).toBe('available');
    expect(handle.providerKind()).toBe('fallback');

    const res = await handle.proofread('Hello wrld.');
    expect(res).toEqual(adapterResult);
    expect(handle.correctedInput()).toBe('Hello world.');
    expect(handle.corrections()).toEqual(adapterResult.corrections);
  });

  it('honors withTaskPromptFallback() using structured prompt fallback and stays disabled without opt-in', async () => {
    const promptStructuredSpy = vi.fn().mockResolvedValue({
      correctedInput: 'Their car is over there.',
      corrections: [
        {
          startIndex: 0,
          endIndex: 5,
          correction: 'Their',
          type: 'grammar',
          explanation: 'Possessive pronoun required.',
        },
      ],
    });

    const mockProvider: AiProvider = {
      kind: 'fallback',
      id: 'mock-cloud',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue({
        prompt: vi.fn(),
        promptStreaming: vi.fn(),
        promptStructured: promptStructuredSpy,
        destroy: vi.fn(),
      } as unknown as AiSession),
    };

    // 1. Without withTaskPromptFallback(), remains unavailable
    configureTestBed([provideAi(withFallbackProvider(() => mockProvider))]);
    const optOutHandle = TestBed.runInInjectionContext(() => injectProofreader());
    await flushMicrotasks();
    expect(optOutHandle.availability()).toBe('unavailable');
    expect(optOutHandle.providerKind()).toBe('none');

    // 2. With withTaskPromptFallback(), routes through promptStructured()
    configureTestBed([
      provideAi(
        withFallbackProvider(() => mockProvider),
        withTaskPromptFallback(),
      ),
    ]);
    const fallbackHandle = TestBed.runInInjectionContext(() =>
      injectProofreader({ includeCorrectionTypes: true, includeCorrectionExplanations: true }),
    );
    await flushMicrotasks();
    expect(fallbackHandle.availability()).toBe('available');
    expect(fallbackHandle.providerKind()).toBe('fallback');

    const res = await fallbackHandle.proofread('There car is over there.');
    expect(res.correctedInput).toBe('Their car is over there.');
    expect(res.corrections).toEqual([
      {
        startIndex: 0,
        endIndex: 5,
        correction: 'Their',
        type: 'grammar',
        explanation: 'Possessive pronoun required.',
      },
    ]);
    expect(promptStructuredSpy).toHaveBeenCalledTimes(1);
  });

  it('remains SSR-safe and reports unavailable on server platform', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const handle = TestBed.runInInjectionContext(() => injectProofreader());
    await flushMicrotasks();
    expect(handle.availability()).toBe('unavailable');
    expect(handle.providerKind()).toBe('none');
    expect(handle.result()).toBeNull();
    expect(handle.correctedInput()).toBe('');
    expect(handle.corrections()).toEqual([]);
  });
});
