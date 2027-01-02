import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { disabled, form as signalForm } from '@angular/forms/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideAi, withFallbackProvider } from '@angular-helpers/ai';
import { createMockAiProvider, createMockAiSession } from '@angular-helpers/ai/testing';
import type { AiSignalFormField } from '../forms.types';
import { injectAiFieldCompletion } from './inject-ai-field-completion';

describe('injectAiFieldCompletion', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('streams debounced suggestions for a Reactive FormControl and supports accept() and dismiss()', async () => {
    let releaseChunk!: () => void;
    const chunkGate = new Promise<void>((resolve) => {
      releaseChunk = resolve;
    });

    const session = createMockAiSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        yield 'Angular ';
        await chunkGate;
        yield 'Signals';
      }),
    });
    const fallback = createMockAiProvider({ session });

    @Component({
      selector: 'test-field-completion',
      template: '',
    })
    class CompletionHost {
      readonly control = new FormControl('', { nonNullable: true });
      readonly completion = injectAiFieldCompletion({
        control: this.control,
        debounceMs: 20,
        minLength: 3,
        buildPrompt: (val) => `Complete: ${val}`,
      });
    }

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const fixture = TestBed.createComponent(CompletionHost);
    const host = fixture.componentInstance;

    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    // Below minLength -> stays idle
    host.control.setValue('An');
    await new Promise((r) => setTimeout(r, 40));
    fixture.detectChanges();
    expect(host.completion.suggestion()).toBeUndefined();
    expect(host.completion.hasSuggestion()).toBe(false);

    // Above minLength -> streams suggestion
    host.control.setValue('Ang');
    await new Promise((r) => setTimeout(r, 40));
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    expect(host.completion.suggestion()).toBe('Angular ');
    expect(host.completion.hasSuggestion()).toBe(true);

    releaseChunk();
    await new Promise((r) => setTimeout(r, 10));
    fixture.detectChanges();

    expect(host.completion.suggestion()).toBe('Angular Signals');

    // Accept replaces control value and clears suggestion without re-triggering
    expect(host.completion.accept()).toBe(true);
    expect(host.control.value).toBe('Angular Signals');
    expect(host.completion.suggestion()).toBeUndefined();
    expect(host.completion.accept()).toBe(false);

    // Subsequent edit triggers new suggestion, which can be dismissed
    host.control.setValue('Type');
    await new Promise((r) => setTimeout(r, 40));
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    host.completion.dismiss();
    expect(host.completion.suggestion()).toBeUndefined();
    expect(host.completion.hasSuggestion()).toBe(false);
  });

  it('cancels superseded in-flight requests on rapid edits and disposes session on destroy', async () => {
    const abortedSignals: AbortSignal[] = [];
    const sessionDestroySpy = vi.fn();

    const session = createMockAiSession({
      destroy: sessionDestroySpy,
      promptStreaming: vi.fn().mockImplementation(async function* (
        input: unknown,
        opts?: { signal?: AbortSignal },
      ) {
        if (opts?.signal) {
          abortedSignals.push(opts.signal);
        }
        if (String(input).includes('first')) {
          yield 'stale-';
          await new Promise((r) => setTimeout(r, 100));
          yield 'result';
          return;
        }
        yield 'fresh-result';
      }),
    });
    const fallback = createMockAiProvider({ session });

    @Component({
      selector: 'test-rapid-completion',
      template: '',
    })
    class RapidCompletionHost {
      readonly control = new FormControl('', { nonNullable: true });
      readonly completion = injectAiFieldCompletion({
        control: this.control,
        debounceMs: 0,
        buildPrompt: (val) => `Complete ${val}`,
      });
    }

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const fixture = TestBed.createComponent(RapidCompletionHost);
    const host = fixture.componentInstance;

    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    host.control.setValue('first input');
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 10));

    // Rapid second edit aborts first in-flight request
    host.control.setValue('second input');
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 20));
    fixture.detectChanges();

    expect(abortedSignals[0]?.aborted).toBe(true);
    expect(host.completion.suggestion()).toBe('fresh-result');

    fixture.destroy();
    expect(sessionDestroySpy).toHaveBeenCalled();
  });

  it('supports append and custom applyMode, WritableSignal, and Signal Form fields', async () => {
    const session = createMockAiSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        yield ' world';
      }),
    });
    const fallback = createMockAiProvider({ session });

    @Component({
      selector: 'test-signal-completion',
      template: '',
    })
    class SignalCompletionHost {
      readonly textSignal = signal('Hello');
      readonly appendCompletion = injectAiFieldCompletion({
        control: this.textSignal,
        debounceMs: 0,
        applyMode: 'append',
        buildPrompt: (val) => `Continue: ${val}`,
      });

      readonly fieldVal = signal('Draft');
      readonly fieldDirty = signal(false);
      readonly signalField: AiSignalFormField<string> = (() => ({
        value: this.fieldVal,
        dirty: this.fieldDirty,
      })) as AiSignalFormField<string>;

      readonly customCompletion = injectAiFieldCompletion({
        control: this.signalField,
        debounceMs: 0,
        applyMode: (cur, sug) => `${cur.toUpperCase()}${sug.toUpperCase()}`,
        buildPrompt: (val) => `Finish: ${val}`,
      });
    }

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const fixture = TestBed.createComponent(SignalCompletionHost);
    const host = fixture.componentInstance;

    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    await host.appendCompletion.trigger();
    expect(host.appendCompletion.suggestion()).toBe(' world');
    expect(host.appendCompletion.accept()).toBe(true);
    expect(host.textSignal()).toBe('Hello world');

    await host.customCompletion.trigger();
    expect(host.customCompletion.accept()).toBe(true);
    expect(host.fieldVal()).toBe('DRAFT WORLD');
  });

  it('preserves Chrome user-gesture rules when availability is downloadable', async () => {
    const createSessionSpy = vi.fn().mockResolvedValue(
      createMockAiSession({
        promptStreaming: vi.fn().mockImplementation(async function* () {
          yield 'Downloaded completion';
        }),
      }),
    );
    const fallback = createMockAiProvider({
      availability: 'downloadable',
      createSession: createSessionSpy,
    });

    @Component({
      selector: 'test-downloadable-completion',
      template: '',
    })
    class DownloadableHost {
      readonly control = new FormControl('', { nonNullable: true });
      readonly completion = injectAiFieldCompletion({
        control: this.control,
        debounceMs: 0,
        buildPrompt: (val) => `Complete: ${val}`,
      });
    }

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const fixture = TestBed.createComponent(DownloadableHost);
    const host = fixture.componentInstance;

    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    host.control.setValue('Hello');
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 10));

    // Must never auto-download on typing
    expect(createSessionSpy).not.toHaveBeenCalled();
    expect(host.completion.availability()).toBe('downloadable');

    // Explicit user gesture via prepare() / trigger() succeeds
    await host.completion.prepare();
    expect(createSessionSpy).toHaveBeenCalledTimes(1);

    await host.completion.trigger();
    expect(host.completion.suggestion()).toBe('Downloaded completion');

    host.completion.clear();
    expect(host.completion.suggestion()).toBeUndefined();
    host.completion.stop();
    host.completion.destroy();
  });

  it('suppresses value-change scheduling and trigger() execution when a Reactive control or Signal Form field is disabled', async () => {
    const promptStreamingSpy = vi.fn().mockImplementation(async function* () {
      yield 'Suggested text';
    });
    const session = createMockAiSession({
      promptStreaming: promptStreamingSpy,
    });
    const fallback = createMockAiProvider({ session });

    @Component({
      selector: 'test-disabled-completion',
      template: '',
    })
    class DisabledCompletionHost {
      readonly reactiveControl = new FormControl(
        { value: 'Initial text', disabled: true },
        { nonNullable: true },
      );
      readonly reactiveCompletion = injectAiFieldCompletion({
        control: this.reactiveControl,
        debounceMs: 10,
        buildPrompt: (val) => `Complete: ${val}`,
      });

      readonly isFieldDisabled = signal(true);
      readonly model = signal({ summary: 'Initial summary' });
      readonly profileForm = signalForm(this.model, (path) => {
        disabled(path.summary, () => this.isFieldDisabled());
      });
      readonly signalCompletion = injectAiFieldCompletion({
        control: this.profileForm.summary,
        debounceMs: 10,
        buildPrompt: (val) => `Complete: ${val}`,
      });
    }

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const fixture = TestBed.createComponent(DisabledCompletionHost);
    const host = fixture.componentInstance;

    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    // 1. Disabled Reactive FormControl ignores value changes and trigger()
    host.reactiveControl.setValue('Updated while disabled');
    await new Promise((r) => setTimeout(r, 25));
    fixture.detectChanges();
    expect(await host.reactiveCompletion.trigger()).toBeUndefined();
    expect(promptStreamingSpy).not.toHaveBeenCalled();

    // 2. Disabled Signal Form field ignores value changes and trigger()
    host.model.set({ summary: 'Updated signal while disabled' });
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 25));
    fixture.detectChanges();
    expect(await host.signalCompletion.trigger()).toBeUndefined();
    expect(promptStreamingSpy).not.toHaveBeenCalled();

    // 3. Disabling mid-debounce cancels the scheduled completion
    host.reactiveControl.enable({ emitEvent: false });
    host.reactiveControl.setValue('Typed before disable');
    host.reactiveControl.disable({ emitEvent: false });
    await new Promise((r) => setTimeout(r, 25));
    fixture.detectChanges();
    expect(promptStreamingSpy).not.toHaveBeenCalled();

    // 4. Re-enabling without changing value does not spuriously fire; explicit trigger() works when enabled
    host.isFieldDisabled.set(false);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 25));
    fixture.detectChanges();
    expect(promptStreamingSpy).not.toHaveBeenCalled();

    await host.signalCompletion.trigger();
    expect(promptStreamingSpy).toHaveBeenCalledTimes(1);
    expect(host.signalCompletion.suggestion()).toBe('Suggested text');
  });
});
