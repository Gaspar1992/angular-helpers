import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormArray, FormControl, FormGroup, Validators } from '@angular/forms';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  AiSchemaValidationError,
  type DeepPartial,
  provideAi,
  withFallbackProvider,
} from '@angular-helpers/ai';
import { createMockAiProvider, createMockAiSession } from '@angular-helpers/ai/testing';
import type { AiSignalFormField } from '../forms.types';
import { applyAiSchemaErrorsToForm } from '../utils/form-target.utils';
import { injectAiFormAutofill } from './inject-ai-form-autofill';

const PROFILE_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    email: { type: 'string' },
    address: {
      type: 'object',
      properties: {
        city: { type: 'string' },
        zip: { type: 'string' },
      },
      required: ['city', 'zip'],
    },
    tags: { type: 'array', items: { type: 'string' } },
  },
  required: ['name', 'email'],
} as const;

function createSignalFormStub<T extends Record<string, unknown>>(
  initial: T,
  dirtyMap: Partial<Record<keyof T, boolean>> = {},
) {
  const rootValue = signal<T>({ ...initial });
  const rootDirty = signal(false);

  const fieldSignals: Record<
    string,
    { value: ReturnType<typeof signal<unknown>>; dirty: ReturnType<typeof signal<boolean>> }
  > = {};

  const tree = (() => ({
    value: rootValue,
    dirty: rootDirty,
  })) as unknown as AiSignalFormField<T> & Record<string, unknown>;

  for (const key of Object.keys(initial)) {
    const valSig = signal<unknown>(initial[key]);
    const dirtySig = signal<boolean>(Boolean(dirtyMap[key as keyof T]));
    fieldSignals[key] = { value: valSig, dirty: dirtySig };

    const wrappedValSig = Object.assign(() => valSig(), {
      set: (next: unknown) => {
        valSig.set(next);
        rootValue.update((prev) => ({ ...prev, [key]: next }));
      },
      update: (updater: (prev: unknown) => unknown) => {
        const next = updater(valSig());
        valSig.set(next);
        rootValue.update((prev) => ({ ...prev, [key]: next }));
      },
    });

    const childField = (() => ({
      value: wrappedValSig,
      dirty: dirtySig,
    })) as unknown as AiSignalFormField<unknown>;

    Object.defineProperty(tree, key, {
      value: childField,
      configurable: true,
      enumerable: true,
    });
  }

  return { tree, rootValue, rootDirty, fieldSignals };
}

describe('injectAiFormAutofill', () => {
  it('streams DeepPartial previews without mutating the form until apply(), and preserves dirty controls by default', async () => {
    let releaseSecond!: () => void;
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });

    const session = createMockAiSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* () {
        yield { name: 'Ada' };
        await secondGate;
        yield {
          name: 'Ada Lovelace',
          email: 'ada@example.com',
          address: { city: 'London', zip: 'SW1A' },
          tags: ['math', 'computing'],
        };
      }),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const form = new FormGroup({
      name: new FormControl('User Edited Name'),
      email: new FormControl(''),
      address: new FormGroup({
        city: new FormControl(''),
        zip: new FormControl('10001'),
      }),
      tags: new FormArray([new FormControl(''), new FormControl('existing')]),
    });

    // Simulate user edits on `name`, `address.zip`, and `tags.1`
    form.controls.name.markAsDirty();
    form.controls.address.controls.zip.markAsDirty();
    form.controls.tags.at(1).markAsDirty();

    const autofill = TestBed.runInInjectionContext(() =>
      injectAiFormAutofill({
        form,
        schema: PROFILE_SCHEMA,
      }),
    );

    type ExpectedProfile = { name: string; email: string } & {
      address?: { city: string; zip: string };
      tags?: string[];
    };
    expectTypeOf(autofill.preview()).toEqualTypeOf<DeepPartial<ExpectedProfile> | undefined>();
    expect(autofill.hasPreview()).toBe(false);
    expect(autofill.canRevert()).toBe(false);

    const pending = autofill.autofill('Notes about Ada Lovelace in London');
    await new Promise((r) => setTimeout(r, 0));

    // Partial preview streamed, form still untouched in preview mode
    expect(autofill.preview()).toEqual({ name: 'Ada' });
    expect(autofill.hasPreview()).toBe(true);
    expect(autofill.skippedFields()).toEqual(['name']);
    expect(form.controls.email.value).toBe('');

    releaseSecond();
    const finalResult = await pending;
    expect(finalResult?.name).toBe('Ada Lovelace');
    expect(autofill.skippedFields()).toEqual(['name', 'address.zip', 'tags.1']);

    // Apply all non-dirty fields
    const applyRes = autofill.apply();
    expect(applyRes.appliedFields).toEqual(['email', 'address.city', 'tags.0']);
    expect(applyRes.skippedFields).toEqual(['name', 'address.zip', 'tags.1']);

    // Dirty fields preserved, pristine fields updated
    expect(form.controls.name.value).toBe('User Edited Name');
    expect(form.controls.email.value).toBe('ada@example.com');
    expect(form.controls.address.controls.city.value).toBe('London');
    expect(form.controls.address.controls.zip.value).toBe('10001');
    expect(form.controls.tags.at(0).value).toBe('math');
    expect(form.controls.tags.at(1).value).toBe('existing');
    expect(autofill.canRevert()).toBe(true);

    // One-step revert restores prior snapshot
    expect(autofill.revert()).toBe(true);
    expect(autofill.canRevert()).toBe(false);
    expect(autofill.revert()).toBe(false);
    expect(form.controls.email.value).toBe('');
    expect(form.controls.address.controls.city.value).toBe('');
    expect(form.controls.tags.at(0).value).toBe('');
    expect(form.controls.name.value).toBe('User Edited Name');
  });

  it('supports selective apply by field paths and explicit preserveDirty override', async () => {
    const session = createMockAiSession({
      structuredResponse: {
        name: 'Grace Hopper',
        email: 'grace@navy.mil',
        address: { city: 'Arlington', zip: '22201' },
      },
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const form = new FormGroup({
      name: new FormControl('Manual'),
      email: new FormControl(''),
      address: new FormGroup({
        city: new FormControl(''),
        zip: new FormControl(''),
      }),
    });
    form.controls.name.markAsDirty();

    const autofill = TestBed.runInInjectionContext(() =>
      injectAiFormAutofill({ form, schema: PROFILE_SCHEMA }),
    );

    // Applying before preview exists is a safe no-op
    expect(autofill.apply()).toEqual({ appliedFields: [], skippedFields: [] });
    expect(autofill.canRevert()).toBe(false);

    await autofill.autofill('Grace Hopper info');

    // Selectively apply only address.city
    const selective = autofill.apply(['address.city']);
    expect(selective.appliedFields).toEqual(['address.city']);
    expect(form.controls.address.controls.city.value).toBe('Arlington');
    expect(form.controls.address.controls.zip.value).toBe('');
    expect(form.controls.email.value).toBe('');

    // Override preserveDirty for an explicit apply call
    const forced = autofill.apply({ fields: ['name', 'address'], preserveDirty: false });
    expect(forced.appliedFields).toEqual(['name', 'address.city', 'address.zip']);
    expect(form.controls.name.value).toBe('Grace Hopper');
    expect(form.controls.address.controls.zip.value).toBe('22201');
  });

  it('patches non-dirty controls progressively in live mode and supports revert', async () => {
    let releaseSecond!: () => void;
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });

    const session = createMockAiSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* () {
        yield { name: 'Linus' };
        await secondGate;
        yield { name: 'Linus Torvalds', email: 'linus@kernel.org' };
      }),
    });
    const fallback = createMockAiProvider({ session });

    @Component({
      selector: 'test-live-autofill',
      template: '',
    })
    class LiveAutofillHost {
      readonly form = new FormGroup({
        name: new FormControl('Initial'),
        email: new FormControl('keep@me.com'),
      });
      readonly autofill = injectAiFormAutofill({
        form: this.form,
        schema: PROFILE_SCHEMA,
        mode: 'live',
      });

      constructor() {
        this.form.controls.email.markAsDirty();
      }
    }

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const fixture = TestBed.createComponent(LiveAutofillHost);
    const host = fixture.componentInstance;

    const pending = host.autofill.autofill('Linus details');
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(host.form.controls.name.value).toBe('Linus');
    expect(host.form.controls.email.value).toBe('keep@me.com');

    releaseSecond();
    await pending;
    fixture.detectChanges();

    expect(host.form.controls.name.value).toBe('Linus Torvalds');
    expect(host.form.controls.email.value).toBe('keep@me.com');
    expect(host.autofill.canRevert()).toBe(true);

    expect(host.autofill.revert()).toBe(true);
    expect(host.form.controls.name.value).toBe('Initial');
    expect(host.form.controls.email.value).toBe('keep@me.com');
  });

  it('supports Signal Form targets with dirty protection, apply, and revert', async () => {
    const session = createMockAiSession({
      structuredResponse: {
        name: 'Margaret Hamilton',
        email: 'margaret@nasa.gov',
      },
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const signalForm = createSignalFormStub({ name: 'Custom Name', email: '' }, { name: true });

    const autofill = TestBed.runInInjectionContext(() =>
      injectAiFormAutofill({
        form: signalForm.tree,
        schema: PROFILE_SCHEMA,
      }),
    );

    await autofill.autofill('Margaret Hamilton');
    expect(autofill.skippedFields()).toEqual(['name']);

    const applied = autofill.apply();
    expect(applied.appliedFields).toEqual(['email']);
    expect(applied.skippedFields).toEqual(['name']);
    expect(signalForm.rootValue()).toEqual({
      name: 'Custom Name',
      email: 'margaret@nasa.gov',
    });

    expect(autofill.revert()).toBe(true);
    expect(signalForm.rootValue()).toEqual({
      name: 'Custom Name',
      email: '',
    });
  });

  it('maps AiSchemaValidationError issues to matching control paths without clobbering existing errors', async () => {
    const session = createMockAiSession({
      // Missing required `email` and wrong type for `address.zip`
      structuredResponse: {
        name: 'Ada',
        address: { city: 'London', zip: 12345 },
      },
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const form = new FormGroup({
      name: new FormControl('', Validators.required),
      email: new FormControl('', Validators.required),
      address: new FormGroup({
        city: new FormControl(''),
        zip: new FormControl(''),
      }),
    });

    // Pre-existing validator error on email
    expect(form.controls.email.errors).toEqual({ required: true });

    const autofill = TestBed.runInInjectionContext(() =>
      injectAiFormAutofill({ form, schema: PROFILE_SCHEMA }),
    );

    await expect(autofill.autofill('Broken payload')).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );

    const errorsByPath = autofill.fieldErrors();
    expect(Object.keys(errorsByPath).sort()).toEqual(['address.zip', 'email']);

    // Existing `required` error is preserved alongside `aiSchema`
    expect(form.controls.email.errors?.['required']).toBe(true);
    expect(form.controls.email.errors?.['aiSchema']).toMatchObject({
      issues: expect.arrayContaining([expect.objectContaining({ path: ['email'] })]),
    });
    expect(form.controls.address.controls.zip.errors?.['aiSchema']).toMatchObject({
      issues: expect.arrayContaining([expect.objectContaining({ path: ['address', 'zip'] })]),
    });

    // Clearing AI validation errors preserves unrelated errors
    autofill.clearValidationErrors();
    expect(autofill.fieldErrors()).toEqual({});
    expect(form.controls.email.errors).toEqual({ required: true });
    expect(form.controls.address.controls.zip.errors).toBeNull();
  });

  it('handles discard(), clear(), stop(), prepare(), and destroy() without auto-downloading models', async () => {
    const createSessionSpy = vi.fn().mockResolvedValue(
      createMockAiSession({
        structuredResponse: { name: 'Alan', email: 'alan@bletchley.uk' },
      }),
    );
    const fallback = createMockAiProvider({
      availability: 'downloadable',
      createSession: createSessionSpy,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const form = new FormGroup({
      name: new FormControl(''),
      email: new FormControl(''),
    });

    const autofill = TestBed.runInInjectionContext(() =>
      injectAiFormAutofill({ form, schema: PROFILE_SCHEMA }),
    );

    await new Promise((r) => setTimeout(r, 0));
    expect(autofill.availability()).toBe('downloadable');
    // Chrome user-gesture rule: never auto-creates session on initialization
    expect(createSessionSpy).not.toHaveBeenCalled();

    await autofill.prepare();
    expect(createSessionSpy).toHaveBeenCalledTimes(1);

    await autofill.autofill('Alan Turing');
    expect(autofill.hasPreview()).toBe(true);

    autofill.discard();
    expect(autofill.hasPreview()).toBe(false);
    expect(autofill.preview()).toBeUndefined();

    autofill.clear();
    expect(autofill.canRevert()).toBe(false);

    autofill.stop();
    autofill.destroy();
  });

  it('groups multiple issues on the same path and falls back to root form when path is empty', () => {
    const form = new FormGroup({
      email: new FormControl(''),
    });

    const error = new AiSchemaValidationError({}, [
      { path: ['email'], message: 'Invalid format' },
      { path: ['email'], message: 'Domain blocked' },
      { message: 'Root mismatch' },
    ]);

    const mapped = applyAiSchemaErrorsToForm(form, error, 'customAi');
    expect(mapped.fieldErrors['email']).toHaveLength(2);
    expect(mapped.fieldErrors['']).toHaveLength(1);
    expect(form.controls.email.errors?.['customAi']).toMatchObject({
      message: 'Invalid format; Domain blocked',
    });
    expect(form.errors?.['customAi']).toMatchObject({
      message: 'Root mismatch',
    });

    mapped.clear();
    expect(form.controls.email.errors).toBeNull();
    expect(form.errors).toBeNull();
  });
});
