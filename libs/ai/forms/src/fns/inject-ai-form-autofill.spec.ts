import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormArray, FormControl, FormGroup, FormRecord, Validators } from '@angular/forms';
import { form as signalForm, required, validate, validateTree } from '@angular/forms/signals';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  AiSchemaValidationError,
  type DeepPartial,
  provideAi,
  withFallbackProvider,
} from '@angular-helpers/ai';
import { createOpenAiCompatibleProvider } from '@angular-helpers/ai/providers';
import { createMockAiProvider, createMockAiSession } from '@angular-helpers/ai/testing';
import type { AiSignalFormField } from '../forms.types';
import {
  applyAiSchemaErrorsToForm,
  cloneFormValue,
  collectSkippedDirtyFields,
  createAiSignalFormErrorBridge,
  isSignalFormField,
  patchFormTarget,
  readFormSnapshot,
  restoreFormSnapshot,
} from '../utils/form-target.utils';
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

  it('populates empty and growing FormArray controls via arrayItemFactories, trims extra non-dirty items, and restores original lengths on revert()', async () => {
    const INVOICE_SCHEMA = {
      type: 'object',
      properties: {
        vendor: { type: 'string' },
        lines: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              description: { type: 'string' },
              amount: { type: 'number' },
            },
            required: ['description', 'amount'],
          },
        },
      },
      required: ['vendor', 'lines'],
    } as const;

    const createLineGroup = () =>
      new FormGroup({
        description: new FormControl(''),
        amount: new FormControl(0),
      });

    // 1. Direct patchFormTarget + snapshot revert on an empty FormArray
    const directForm = new FormGroup({
      vendor: new FormControl(''),
      lines: new FormArray<FormGroup>([]),
    });

    const beforeEmptySnapshot = readFormSnapshot(directForm);
    const directRes = patchFormTarget(
      directForm,
      {
        vendor: 'Acme Corp',
        lines: [
          { description: 'Design', amount: 1200 },
          { description: 'Hosting', amount: 300 },
        ],
      },
      {
        preserveDirty: true,
        arrayItemFactories: {
          lines: createLineGroup,
        },
      },
    );

    expect(directForm.controls.lines.length).toBe(2);
    expect(directForm.getRawValue()).toEqual({
      vendor: 'Acme Corp',
      lines: [
        { description: 'Design', amount: 1200 },
        { description: 'Hosting', amount: 300 },
      ],
    });
    expect(directRes.appliedFields).toContain('lines.0.description');
    expect(directRes.appliedFields).toContain('lines.1.amount');

    restoreFormSnapshot(directForm, beforeEmptySnapshot, { lines: createLineGroup });
    expect(directForm.controls.lines.length).toBe(0);
    expect(directForm.controls.vendor.value).toBe('');

    // 2. Full injectAiFormAutofill flow on an empty FormArray + revert back to empty
    const session = createMockAiSession({
      structuredResponse: {
        vendor: 'Globex',
        lines: [
          { description: 'Audit', amount: 500 },
          { description: 'Setup', amount: 750 },
          { description: 'Training', amount: 250 },
        ],
      },
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const invoiceForm = new FormGroup({
      vendor: new FormControl(''),
      lines: new FormArray<FormGroup>([]),
    });

    const autofill = TestBed.runInInjectionContext(() =>
      injectAiFormAutofill({
        form: invoiceForm,
        schema: INVOICE_SCHEMA,
        arrayItemFactories: {
          lines: createLineGroup,
        },
      }),
    );

    await autofill.autofill('Invoice from Globex with 3 line items');
    const applyRes = autofill.apply();
    expect(invoiceForm.controls.lines.length).toBe(3);
    expect(invoiceForm.getRawValue()).toEqual({
      vendor: 'Globex',
      lines: [
        { description: 'Audit', amount: 500 },
        { description: 'Setup', amount: 750 },
        { description: 'Training', amount: 250 },
      ],
    });
    expect(applyRes.appliedFields).toContain('lines.2.description');
    expect(autofill.canRevert()).toBe(true);

    // Revert restores empty FormArray length
    expect(autofill.revert()).toBe(true);
    expect(invoiceForm.controls.lines.length).toBe(0);
    expect(invoiceForm.controls.vendor.value).toBe('');

    // 3. Trimming extra non-dirty items while preserving dirty extra items, then reverting restores removed items
    const populatedForm = new FormGroup({
      vendor: new FormControl('Existing'),
      lines: new FormArray([
        new FormGroup({ description: new FormControl('Item A'), amount: new FormControl(10) }),
        new FormGroup({ description: new FormControl('Dirty Keep'), amount: new FormControl(20) }),
        new FormGroup({ description: new FormControl('Trim Me'), amount: new FormControl(30) }),
      ]),
    });
    populatedForm.controls.lines.at(1).markAsDirty();

    const preTrimSnapshot = readFormSnapshot(populatedForm);
    const trimRes = patchFormTarget(
      populatedForm,
      {
        vendor: 'Updated',
        lines: [{ description: 'Replaced A', amount: 99 }],
      },
      {
        preserveDirty: true,
        arrayItemFactories: {
          lines: createLineGroup,
        },
      },
    );

    // Index 2 was pristine -> trimmed; Index 1 was dirty -> preserved
    expect(populatedForm.controls.lines.length).toBe(2);
    expect(populatedForm.controls.lines.at(0).getRawValue()).toEqual({
      description: 'Replaced A',
      amount: 99,
    });
    expect(populatedForm.controls.lines.at(1).getRawValue()).toEqual({
      description: 'Dirty Keep',
      amount: 20,
    });
    expect(trimRes.skippedFields).toEqual(['lines.1']);
    expect(trimRes.appliedFields).toContain('lines.2');

    // Restoring snapshot grows FormArray back to 3 items with original values
    restoreFormSnapshot(populatedForm, preTrimSnapshot);
    expect(populatedForm.controls.lines.length).toBe(3);
    expect(populatedForm.getRawValue()).toEqual({
      vendor: 'Existing',
      lines: [
        { description: 'Item A', amount: 10 },
        { description: 'Dirty Keep', amount: 20 },
        { description: 'Trim Me', amount: 30 },
      ],
    });
  });

  it('traverses nested array fields on Signal Form targets while skipping dirty items and respecting field selection', () => {
    interface LineItem {
      title: string;
      qty: number;
    }
    interface OrderModel {
      customer: string;
      items: LineItem[];
    }

    const rootValue = signal<OrderModel>({
      customer: '',
      items: [
        { title: 'Manual Title', qty: 1 },
        { title: 'Old Item', qty: 2 },
      ],
    });
    const rootDirty = signal(false);

    const makeObjectItemField = (
      index: number,
      dirtyFields: Partial<Record<keyof LineItem, boolean>>,
    ) => {
      const itemDirty = signal(Boolean(dirtyFields.title && dirtyFields.qty));
      const itemValSig = Object.assign(() => rootValue().items[index], {
        set: (next: LineItem) => {
          rootValue.update((prev) => {
            const copy = [...prev.items];
            copy[index] = next;
            return { ...prev, items: copy };
          });
        },
        update: (fn: (prev: LineItem) => LineItem) => {
          const next = fn(rootValue().items[index]);
          rootValue.update((prev) => {
            const copy = [...prev.items];
            copy[index] = next;
            return { ...prev, items: copy };
          });
        },
      });

      const titleVal = Object.assign(() => rootValue().items[index].title, {
        set: (next: string) => {
          rootValue.update((prev) => {
            const copy = [...prev.items];
            copy[index] = { ...copy[index], title: next };
            return { ...prev, items: copy };
          });
        },
      });
      const qtyVal = Object.assign(() => rootValue().items[index].qty, {
        set: (next: number) => {
          rootValue.update((prev) => {
            const copy = [...prev.items];
            copy[index] = { ...copy[index], qty: next };
            return { ...prev, items: copy };
          });
        },
      });

      const itemField = (() => ({
        value: itemValSig,
        dirty: itemDirty,
      })) as unknown as AiSignalFormField<LineItem> & Record<string, unknown>;

      Object.defineProperty(itemField, 'title', {
        value: () => ({ value: titleVal, dirty: signal(Boolean(dirtyFields.title)) }),
        enumerable: true,
      });
      Object.defineProperty(itemField, 'qty', {
        value: () => ({ value: qtyVal, dirty: signal(Boolean(dirtyFields.qty)) }),
        enumerable: true,
      });
      return itemField;
    };

    const itemsValSig = Object.assign(() => rootValue().items, {
      set: (next: LineItem[]) => {
        rootValue.update((prev) => ({ ...prev, items: next }));
      },
    });
    const itemsField = (() => ({
      value: itemsValSig,
      dirty: signal(false),
    })) as unknown as AiSignalFormField<LineItem[]> & Record<string, unknown>;

    Object.defineProperty(itemsField, '0', {
      value: makeObjectItemField(0, { title: true }),
      enumerable: true,
    });
    Object.defineProperty(itemsField, '1', {
      value: makeObjectItemField(1, {}),
      enumerable: true,
    });
    Object.defineProperty(itemsField, 'length', { value: 2, enumerable: false });

    const customerValSig = Object.assign(() => rootValue().customer, {
      set: (next: string) => {
        rootValue.update((prev) => ({ ...prev, customer: next }));
      },
    });

    const tree = (() => ({
      value: rootValue,
      dirty: rootDirty,
    })) as unknown as AiSignalFormField<OrderModel> & Record<string, unknown>;

    Object.defineProperty(tree, 'customer', {
      value: () => ({ value: customerValSig, dirty: signal(false) }),
      enumerable: true,
    });
    Object.defineProperty(tree, 'items', {
      value: itemsField,
      enumerable: true,
    });

    // Selective field patch on items.0 only
    const selective = patchFormTarget(
      tree,
      {
        customer: 'Ignored Customer',
        items: [
          { title: 'AI Title', qty: 5 },
          { title: 'AI Second', qty: 10 },
        ],
      },
      { preserveDirty: true, fields: ['items.0'] },
    );

    expect(selective.appliedFields).toEqual(['items.0.qty']);
    expect(selective.skippedFields).toEqual(['items.0.title']);
    expect(rootValue()).toEqual({
      customer: '',
      items: [
        { title: 'Manual Title', qty: 5 },
        { title: 'Old Item', qty: 2 },
      ],
    });

    // Full patch including growing array with a 3rd item
    const full = patchFormTarget(
      tree,
      {
        customer: 'Ada',
        items: [
          { title: 'Still Ignored', qty: 7 },
          { title: 'Updated Second', qty: 9 },
          { title: 'New Third', qty: 3 },
        ],
      },
      { preserveDirty: true },
    );

    expect(full.skippedFields).toEqual(['items.0.title']);
    expect(full.appliedFields).toEqual([
      'customer',
      'items.0.qty',
      'items.1.title',
      'items.1.qty',
      'items.2',
    ]);
    expect(rootValue()).toEqual({
      customer: 'Ada',
      items: [
        { title: 'Manual Title', qty: 7 },
        { title: 'Updated Second', qty: 9 },
        { title: 'New Third', qty: 3 },
      ],
    });
  });

  it('surfaces schema validation errors through Angular Signal Forms readonly FieldState.errors() via createAiSignalFormErrorBridge without setErrors or errors.set', () => {
    interface ContactModel {
      email: string;
      address: {
        zip: string;
      };
    }

    const aiErrorBridge = createAiSignalFormErrorBridge<ContactModel>();
    const model = signal<ContactModel>({ email: '', address: { zip: '' } });

    const contactForm = TestBed.runInInjectionContext(() =>
      signalForm(model, (path) => {
        required(path.email, { message: 'Email is required.' });
        validateTree(path, aiErrorBridge.validateTree);
      }),
    );

    // Pre-existing native required error on readonly FieldState.errors()
    expect(contactForm.email().errors()).toEqual([
      expect.objectContaining({ kind: 'required', message: 'Email is required.' }),
    ]);

    const schemaError = new AiSchemaValidationError({}, [
      { path: ['email'], message: 'Expected valid email string' },
      { path: ['address', 'zip'], message: 'Expected postal code' },
      { message: 'Root payload mismatch' },
    ]);

    const mapped = applyAiSchemaErrorsToForm(contactForm, schemaError);

    expect(contactForm.email().errors()).toEqual([
      expect.objectContaining({ kind: 'required', message: 'Email is required.' }),
      expect.objectContaining({
        kind: 'aiSchema',
        message: 'Expected valid email string',
        issues: [{ path: ['email'], message: 'Expected valid email string' }],
      }),
    ]);
    expect(contactForm.address.zip().errors()).toEqual([
      expect.objectContaining({
        kind: 'aiSchema',
        message: 'Expected postal code',
        issues: [{ path: ['address', 'zip'], message: 'Expected postal code' }],
      }),
    ]);
    expect(contactForm().errors()).toEqual([
      expect.objectContaining({
        kind: 'aiSchema',
        message: 'Root payload mismatch',
        issues: [{ message: 'Root payload mismatch' }],
      }),
    ]);
    expect(contactForm.address.zip().invalid()).toBe(true);

    // Clearing removes only AI schema errors and preserves native required error
    mapped.clear();

    expect(contactForm.email().errors()).toEqual([
      expect.objectContaining({ kind: 'required', message: 'Email is required.' }),
    ]);
    expect(contactForm.address.zip().errors()).toEqual([]);
    expect(contactForm().errors()).toEqual([]);
    expect(contactForm.address.zip().invalid()).toBe(false);

    // Also supports field-level validate(path.field, bridge.validateField()) and bind()
    const fieldBridge = createAiSignalFormErrorBridge<ContactModel>();
    const fieldModel = signal<ContactModel>({ email: '', address: { zip: '' } });
    const fieldLevelForm = TestBed.runInInjectionContext(() =>
      signalForm(fieldModel, (path) => {
        validate(path.email, fieldBridge.validateField('email'));
        validate(path.address.zip, fieldBridge.validateField());
      }),
    );
    fieldBridge.bind(fieldLevelForm);

    const fieldMapped = applyAiSchemaErrorsToForm(fieldLevelForm, schemaError);
    expect(fieldLevelForm.email().errors()).toEqual([
      expect.objectContaining({
        kind: 'aiSchema',
        message: 'Expected valid email string',
      }),
    ]);
    expect(fieldLevelForm.address.zip().errors()).toEqual([
      expect.objectContaining({
        kind: 'aiSchema',
        message: 'Expected postal code',
      }),
    ]);
    fieldMapped.clear();
    expect(fieldLevelForm.email().errors()).toEqual([]);
    expect(fieldLevelForm.address.zip().errors()).toEqual([]);

    // Structural Angular 21 `ctx.field` compatibility when `fieldTree` is absent
    const v21Bridge = createAiSignalFormErrorBridge<{ email: string }>();
    const v21EmailField = (() => ({
      value: signal(''),
      dirty: signal(false),
    })) as unknown as AiSignalFormField<string>;
    const v21RootField = (() => ({
      value: signal({ email: '' }),
      dirty: signal(false),
    })) as unknown as AiSignalFormField<{
      email: string;
    }> &
      Record<string, unknown>;
    Object.defineProperty(v21RootField, 'email', { value: v21EmailField, enumerable: true });

    const v21Mapped = applyAiSchemaErrorsToForm(
      v21RootField,
      new AiSchemaValidationError({}, [{ path: ['email'], message: 'Invalid v21 email' }]),
    );
    const v21Errors = v21Bridge.validateTree({
      value: signal({ email: '' }),
      field: v21RootField,
    });
    expect(v21Errors).toEqual([
      expect.objectContaining({
        kind: 'aiSchema',
        message: 'Invalid v21 email',
        field: v21EmailField,
      }),
    ]);
    v21Mapped.clear();
    expect(v21Bridge.validateTree({ value: signal({ email: '' }), field: v21RootField })).toEqual(
      [],
    );
  });

  it('supports wildcard arrayItemFactories for nested FormArrays, raw snapshot fallbacks, and defensive utilities', () => {
    const createTagControl = (item?: unknown) =>
      new FormControl(typeof item === 'string' ? item : '');
    const createGroup = () =>
      new FormGroup({
        tags: new FormArray<FormControl<string | null>>([]),
      });

    const nestedForm = new FormGroup({
      groups: new FormArray([
        new FormGroup({
          tags: new FormArray([new FormControl('initial')]),
        }),
      ]),
    });

    const snapshot = readFormSnapshot(nestedForm);

    const res = patchFormTarget(
      nestedForm,
      {
        unknownKey: 'ignored',
        groups: [{ tags: ['alpha', undefined, 'beta'] }, { tags: ['gamma', 'delta'] }],
      },
      {
        preserveDirty: true,
        arrayItemFactories: {
          groups: createGroup,
          'groups.*.tags': createTagControl,
        },
      },
    );

    expect(nestedForm.controls.groups.length).toBe(2);
    expect(nestedForm.controls.groups.at(0).controls.tags.getRawValue()).toEqual(['alpha', 'beta']);
    expect(nestedForm.controls.groups.at(1).controls.tags.getRawValue()).toEqual([
      'gamma',
      'delta',
    ]);
    expect(res.appliedFields).toContain('groups.1.tags.1');

    // Revert restores nested FormArray structure using cloned FormArray templates
    restoreFormSnapshot(nestedForm, snapshot);
    expect(nestedForm.controls.groups.length).toBe(1);
    expect(nestedForm.controls.groups.at(0).controls.tags.getRawValue()).toEqual(['initial']);

    // Raw (non-branded) snapshot restore fallbacks: factory, existing control clone, and empty FormControl
    const rawFactoryForm = new FormGroup({
      items: new FormArray<FormGroup>([]),
    });
    restoreFormSnapshot(
      rawFactoryForm,
      { items: [{ label: 'One' }, { label: 'Two' }] },
      { items: () => new FormGroup({ label: new FormControl('') }) },
    );
    expect(rawFactoryForm.controls.items.length).toBe(2);
    expect(rawFactoryForm.getRawValue()).toEqual({ items: [{ label: 'One' }, { label: 'Two' }] });

    const cloneFallbackForm = new FormGroup({
      tags: new FormArray([new FormControl('first')]),
    });
    restoreFormSnapshot(cloneFallbackForm, { tags: ['a', 'b', 'c'] });
    expect(cloneFallbackForm.controls.tags.getRawValue()).toEqual(['a', 'b', 'c']);

    const emptyFallbackForm = new FormGroup({
      tags: new FormArray<FormControl<string | null>>([]),
    });
    restoreFormSnapshot(emptyFallbackForm, { tags: ['x', null] });
    expect(emptyFallbackForm.controls.tags.getRawValue()).toEqual(['x', null]);

    // Defensive guards & partial edge cases
    expect(patchFormTarget(emptyFallbackForm, undefined, { preserveDirty: true })).toEqual({
      appliedFields: [],
      skippedFields: [],
    });
    expect(collectSkippedDirtyFields(emptyFallbackForm, undefined, true)).toEqual([]);
    expect(collectSkippedDirtyFields(emptyFallbackForm, { tags: ['z'] }, false)).toEqual([]);

    const filteredRes = patchFormTarget(
      cloneFallbackForm,
      { tags: ['u', 'v', 'w'] },
      { preserveDirty: true, fields: ['tags.0'] },
    );
    expect(filteredRes.appliedFields).toEqual(['tags.0']);

    // cloneFormValue recursive fallback when structuredClone throws (object containing a function)
    const fn = () => 'ok';
    const nonCloneable = { nested: [1, { keep: fn }], label: 'test' };
    const cloned = cloneFormValue(nonCloneable);
    expect(cloned).toEqual(nonCloneable);
    expect(cloned).not.toBe(nonCloneable);
    expect(cloned.nested).not.toBe(nonCloneable.nested);

    // isSignalFormField catches throwing callables
    const throwingCallable = () => {
      throw new Error('boom');
    };
    expect(isSignalFormField(throwingCallable)).toBe(false);
  });

  it('shrinks Signal Form arrays while preserving dirty extra items, merges plain-object leaf fields, and routes unresolved schema paths to root', () => {
    const rootValue = signal<{
      meta: Record<string, unknown>;
      items: string[];
    }>({
      meta: { existing: true },
      items: ['keep', 'dirty-extra', 'trim-me'],
    });
    const metaValue = Object.assign(() => rootValue().meta, {
      set: (next: Record<string, unknown>) => {
        rootValue.update((prev) => ({ ...prev, meta: next }));
      },
    });
    const itemsValue = Object.assign(() => rootValue().items, {
      set: (next: string[]) => {
        rootValue.update((prev) => ({ ...prev, items: next }));
      },
    });

    const makeItemField = (index: number, isDirty: boolean) =>
      (() => ({
        value: Object.assign(() => rootValue().items[index], {
          set: (next: string) => {
            rootValue.update((prev) => {
              const copy = [...prev.items];
              copy[index] = next;
              return { ...prev, items: copy };
            });
          },
        }),
        dirty: signal(isDirty),
      })) as unknown as AiSignalFormField<string>;

    const itemsField = (() => ({
      value: itemsValue,
      dirty: signal(false),
    })) as unknown as AiSignalFormField<string[]> & Record<string, unknown>;
    Object.defineProperty(itemsField, '0', { value: makeItemField(0, false), enumerable: true });
    Object.defineProperty(itemsField, '1', { value: makeItemField(1, true), enumerable: true });
    Object.defineProperty(itemsField, '2', { value: makeItemField(2, false), enumerable: true });
    Object.defineProperty(itemsField, 'length', { value: 3, enumerable: false });

    const metaField = (() => ({
      value: metaValue,
      dirty: signal(false),
    })) as unknown as AiSignalFormField<Record<string, unknown>>;

    const tree = (() => ({
      value: rootValue,
      dirty: signal(false),
    })) as unknown as AiSignalFormField<{ meta: Record<string, unknown>; items: string[] }> &
      Record<string, unknown>;
    Object.defineProperty(tree, 'meta', { value: metaField, enumerable: true });
    Object.defineProperty(tree, 'items', { value: itemsField, enumerable: true });

    // collectSkippedDirtyFields detects dirty extra Signal Form array item
    expect(collectSkippedDirtyFields(tree, { items: ['updated'] }, true)).toEqual(['items.1']);

    // Patching shrinks pristine extra item 2, keeps dirty extra item 1, and merges plain-object leaf `meta`
    const patchRes = patchFormTarget(
      tree,
      {
        meta: { added: 42 },
        items: ['updated'],
        ignoredUndefined: undefined,
      },
      { preserveDirty: true },
    );

    expect(patchRes.skippedFields).toEqual(['items.1']);
    expect(patchRes.appliedFields).toContain('meta');
    expect(patchRes.appliedFields).toContain('items.0');
    expect(patchRes.appliedFields).toContain('items.2');
    expect(rootValue()).toEqual({
      meta: { existing: true, added: 42 },
      items: ['updated', 'dirty-extra'],
    });

    // applyAiSchemaErrorsToForm + bridge: unresolved path falls back to root, and clearing removes only aiSchema
    const bridge = createAiSignalFormErrorBridge<{
      meta: Record<string, unknown>;
      items: string[];
    }>();
    const schemaError = new AiSchemaValidationError({}, [
      { path: ['meta'], message: 'Meta schema issue' },
      { path: ['missing', 'deep'], message: 'Unresolved path issue' },
    ]);
    const mapped = applyAiSchemaErrorsToForm(tree, schemaError);

    const treeErrors = bridge.validateTree({ value: rootValue, fieldTree: tree });
    expect(treeErrors).toEqual([
      expect.objectContaining({
        kind: 'aiSchema',
        message: 'Meta schema issue',
        fieldTree: metaField,
      }),
      expect.objectContaining({
        kind: 'aiSchema',
        message: 'Unresolved path issue',
        fieldTree: tree,
      }),
    ]);

    mapped.clear();
    expect(bridge.validateTree({ value: rootValue, fieldTree: tree })).toEqual([]);

    // Reactive form external error clearing before mapped.clear()
    const reactiveForm = new FormGroup({ name: new FormControl('') });
    const reactiveMapped = applyAiSchemaErrorsToForm(
      reactiveForm,
      new AiSchemaValidationError({}, [{ path: ['name'], message: 'Invalid name' }]),
    );
    reactiveForm.controls.name.setErrors(null);
    expect(() => reactiveMapped.clear()).not.toThrow();
  });

  it('runs autofill() statelessly by default and forwards sessionMode: stateful when configured', async () => {
    const createCaptureFetch = (counts: number[]) =>
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const bodyText = typeof init?.body === 'string' ? init.body : '';
        const parsed = JSON.parse(bodyText) as { messages: unknown[]; stream?: boolean };
        counts.push(parsed.messages.length);

        const content = JSON.stringify({
          name: `User ${counts.length}`,
          email: `user${counts.length}@example.com`,
        });

        if (parsed.stream) {
          const sse =
            `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n` +
            `data: [DONE]\n\n`;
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

    // Default stateless mode: constant 2 messages per autofill() call
    const statelessCounts: number[] = [];
    const statelessProvider = createOpenAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'test-key',
      model: 'gpt-4o-mini',
      fetch: createCaptureFetch(statelessCounts) as unknown as typeof fetch,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => statelessProvider))],
    });

    const statelessForm = new FormGroup({
      name: new FormControl(''),
      email: new FormControl(''),
    });
    const statelessAutofill = TestBed.runInInjectionContext(() =>
      injectAiFormAutofill({
        form: statelessForm,
        schema: PROFILE_SCHEMA,
        systemPrompt: 'Extract profile fields.',
      }),
    );

    await statelessAutofill.autofill('First profile text');
    await statelessAutofill.autofill('Second profile text');
    await statelessAutofill.autofill('Third profile text');
    expect(statelessCounts).toEqual([2, 2, 2]);

    // Explicit stateful opt-in: retains history across autofill() calls
    TestBed.resetTestingModule();
    const statefulCounts: number[] = [];
    const statefulProvider = createOpenAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'test-key',
      model: 'gpt-4o-mini',
      fetch: createCaptureFetch(statefulCounts) as unknown as typeof fetch,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => statefulProvider))],
    });

    const statefulForm = new FormGroup({
      name: new FormControl(''),
      email: new FormControl(''),
    });
    const statefulAutofill = TestBed.runInInjectionContext(() =>
      injectAiFormAutofill({
        form: statefulForm,
        schema: PROFILE_SCHEMA,
        systemPrompt: 'Refine profile fields.',
        sessionMode: 'stateful',
      }),
    );

    await statefulAutofill.autofill('First profile text');
    await statefulAutofill.autofill('Update email only');
    expect(statefulCounts).toEqual([2, 4]);
  });

  it('batches root validators once per mutating chunk during live streaming instead of once per populated leaf', async () => {
    const gates: Array<() => void> = [];
    const createGate = () =>
      new Promise<void>((resolve) => {
        gates.push(resolve);
      });

    const gate1 = createGate();
    const gate2 = createGate();
    const gate3 = createGate();

    const session = createMockAiSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* () {
        yield { name: 'Ada', email: 'ada@example.com' };
        await gate1;
        // Chunk 2: name and email unchanged, only address.city and address.zip added
        yield {
          name: 'Ada',
          email: 'ada@example.com',
          address: { city: 'London', zip: 'SW1A' },
        };
        await gate2;
        // Chunk 3: identical snapshot (no fields changed)
        yield {
          name: 'Ada',
          email: 'ada@example.com',
          address: { city: 'London', zip: 'SW1A' },
        };
        await gate3;
        // Chunk 4: only tags changed
        yield {
          name: 'Ada',
          email: 'ada@example.com',
          address: { city: 'London', zip: 'SW1A' },
          tags: ['math', 'computing'],
        };
      }),
    });
    const fallback = createMockAiProvider({ session });

    const rootValidatorSpy = vi.fn(() => null);
    const addressValidatorSpy = vi.fn(() => null);
    const nameValidatorSpy = vi.fn(() => null);

    @Component({
      selector: 'test-live-batched-validation',
      template: '',
    })
    class LiveBatchedHost {
      readonly form = new FormGroup(
        {
          name: new FormControl('', nameValidatorSpy),
          email: new FormControl(''),
          address: new FormGroup(
            {
              city: new FormControl(''),
              zip: new FormControl(''),
            },
            addressValidatorSpy,
          ),
          tags: new FormArray([new FormControl(''), new FormControl('')]),
        },
        rootValidatorSpy,
      );
      readonly autofill = injectAiFormAutofill({
        form: this.form,
        schema: PROFILE_SCHEMA,
        mode: 'live',
      });
    }

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const fixture = TestBed.createComponent(LiveBatchedHost);
    const host = fixture.componentInstance;

    // Clear initial FormGroup construction validator invocations
    rootValidatorSpy.mockClear();
    addressValidatorSpy.mockClear();
    nameValidatorSpy.mockClear();

    const pending = host.autofill.autofill('Ada Lovelace profile');

    // Chunk 1: patches 2 leaves (name, email) -> root validator runs once
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(rootValidatorSpy).toHaveBeenCalledTimes(1);
    expect(addressValidatorSpy).toHaveBeenCalledTimes(0);
    expect(nameValidatorSpy).toHaveBeenCalledTimes(1);

    // Chunk 2: name & email unchanged, address.city & address.zip changed -> root + address run once each
    gates[0]();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(rootValidatorSpy).toHaveBeenCalledTimes(2);
    expect(addressValidatorSpy).toHaveBeenCalledTimes(1);
    expect(nameValidatorSpy).toHaveBeenCalledTimes(1);

    // Chunk 3: identical snapshot -> zero additional validator calls
    gates[1]();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(rootValidatorSpy).toHaveBeenCalledTimes(2);
    expect(addressValidatorSpy).toHaveBeenCalledTimes(1);

    // Chunk 4: tags.0 & tags.1 changed -> root validator runs once more; final autofill() patch is a no-op
    gates[2]();
    await pending;
    fixture.detectChanges();
    expect(rootValidatorSpy).toHaveBeenCalledTimes(3);
    expect(addressValidatorSpy).toHaveBeenCalledTimes(1);
    expect(host.form.getRawValue()).toEqual({
      name: 'Ada',
      email: 'ada@example.com',
      address: { city: 'London', zip: 'SW1A' },
      tags: ['math', 'computing'],
    });
  });

  it('skips redundant state.value.set and structuredClone calls for unchanged primitive, object, and array leaves on Signal Form targets', () => {
    interface Model {
      name: string;
      tags: string[];
      meta: Record<string, unknown>;
    }

    const nameSig = signal('Ada');
    const tagsSig = signal(['math', 'computing']);
    const metaSig = signal<Record<string, unknown>>({ role: 'engineer', level: 5 });

    const nameSetSpy = vi.fn((next: string) => nameSig.set(next));
    const tagsSetSpy = vi.fn((next: string[]) => tagsSig.set(next));
    const metaSetSpy = vi.fn((next: Record<string, unknown>) => metaSig.set(next));

    const makeLeaf = <T>(sig: ReturnType<typeof signal<T>>, setSpy: (next: T) => void) => {
      const wrapped = Object.assign(() => sig(), { set: setSpy });
      return (() => ({
        value: wrapped,
        dirty: signal(false),
      })) as unknown as AiSignalFormField<T>;
    };

    const tree = (() => ({
      value: signal<Model>({ name: nameSig(), tags: tagsSig(), meta: metaSig() }),
      dirty: signal(false),
    })) as unknown as AiSignalFormField<Model> & Record<string, unknown>;

    Object.defineProperty(tree, 'name', { value: makeLeaf(nameSig, nameSetSpy), enumerable: true });
    Object.defineProperty(tree, 'tags', { value: makeLeaf(tagsSig, tagsSetSpy), enumerable: true });
    Object.defineProperty(tree, 'meta', { value: makeLeaf(metaSig, metaSetSpy), enumerable: true });

    const structuredCloneSpy = vi.spyOn(globalThis, 'structuredClone');
    try {
      // Patch with structurally identical primitive, array, and partial plain-object values
      const unchangedRes = patchFormTarget(
        tree,
        {
          name: 'Ada',
          tags: ['math', 'computing'],
          meta: { role: 'engineer' },
        },
        { preserveDirty: true },
      );

      expect(unchangedRes.appliedFields).toEqual(['name', 'tags', 'meta']);
      expect(nameSetSpy).not.toHaveBeenCalled();
      expect(tagsSetSpy).not.toHaveBeenCalled();
      expect(metaSetSpy).not.toHaveBeenCalled();
      expect(structuredCloneSpy).not.toHaveBeenCalled();

      // Patch with changed array and new plain-object property -> updates only changed fields
      patchFormTarget(
        tree,
        {
          name: 'Ada',
          tags: ['math', 'computing', 'logic'],
          meta: { role: 'engineer', team: 'analytical' },
        },
        { preserveDirty: true },
      );

      expect(nameSetSpy).not.toHaveBeenCalled();
      expect(tagsSetSpy).toHaveBeenCalledTimes(1);
      expect(metaSetSpy).toHaveBeenCalledTimes(1);
      expect(tagsSig()).toEqual(['math', 'computing', 'logic']);
      expect(metaSig()).toEqual({ role: 'engineer', level: 5, team: 'analytical' });
    } finally {
      structuredCloneSpy.mockRestore();
    }
  });

  it('handles primitive cloneFormValue fast-path and cyclic or non-plain objects safely during equality checks', () => {
    const structuredCloneSpy = vi.spyOn(globalThis, 'structuredClone');
    try {
      expect(cloneFormValue('hello')).toBe('hello');
      expect(cloneFormValue(42)).toBe(42);
      expect(cloneFormValue(true)).toBe(true);
      expect(cloneFormValue(null)).toBeNull();
      expect(cloneFormValue(undefined)).toBeUndefined();
      expect(structuredCloneSpy).not.toHaveBeenCalled();
    } finally {
      structuredCloneSpy.mockRestore();
    }

    // Cyclic objects and non-plain Date objects never cause infinite recursion
    const cyclicA: Record<string, unknown> = { label: 'a' };
    cyclicA['self'] = cyclicA;
    const cyclicB: Record<string, unknown> = { label: 'a' };
    cyclicB['self'] = cyclicB;

    const dateA = new Date('2026-01-01T00:00:00.000Z');
    const dateB = new Date('2026-01-01T00:00:00.000Z');

    const form = new FormGroup({
      cyclic: new FormControl<unknown>(cyclicA),
      when: new FormControl<Date | null>(dateA),
    });

    const whenPatchSpy = vi.spyOn(form.controls.when, 'patchValue');

    // Same Date reference is skipped via Object.is; distinct cyclic object safely falls back to Object.is
    expect(() =>
      patchFormTarget(form, { cyclic: cyclicB, when: dateA }, { preserveDirty: true }),
    ).not.toThrow();
    expect(whenPatchSpy).not.toHaveBeenCalled();

    // Distinct Date instance falls back to Object.is (false) and patches cleanly
    patchFormTarget(form, { when: dateB }, { preserveDirty: true });
    expect(whenPatchSpy).toHaveBeenCalledTimes(1);
  });

  it('preserves existing FormArray and Signal Form array items during mode: live partial chunks and reconciles length only after streaming completes', async () => {
    const LINE_ITEMS_SCHEMA = {
      type: 'object',
      properties: {
        items: { type: 'array', items: { type: 'string' } },
      },
      required: ['items'],
    } as const;

    // 1. Reactive FormArray
    let releaseReactiveChunk2!: () => void;
    let releaseReactiveFinal!: () => void;
    const reactiveGate1 = new Promise<void>((resolve) => {
      releaseReactiveChunk2 = resolve;
    });
    const reactiveGate2 = new Promise<void>((resolve) => {
      releaseReactiveFinal = resolve;
    });

    const reactiveSession = createMockAiSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* () {
        yield { items: ['Updated 1'] };
        await reactiveGate1;
        yield { items: ['Updated 1', 'Updated 2'] };
        await reactiveGate2;
        yield { items: ['Updated 1', 'Updated 2'] };
      }),
    });

    @Component({
      selector: 'test-live-array-reactive',
      template: '',
    })
    class LiveArrayReactiveHost {
      readonly form = new FormGroup({
        items: new FormArray([
          new FormControl('Row 1'),
          new FormControl('Row 2'),
          new FormControl('Row 3'),
        ]),
      });
      readonly autofill = injectAiFormAutofill({
        form: this.form,
        schema: LINE_ITEMS_SCHEMA,
        mode: 'live',
      });
    }

    TestBed.configureTestingModule({
      providers: [
        provideAi(withFallbackProvider(() => createMockAiProvider({ session: reactiveSession }))),
      ],
    });

    const reactiveFixture = TestBed.createComponent(LiveArrayReactiveHost);
    const reactiveHost = reactiveFixture.componentInstance;

    const reactivePending = reactiveHost.autofill.autofill('Update invoice lines');

    // Partial chunk 1 (1 item): Row 1 updated, Rows 2 and 3 preserved mid-stream
    await new Promise((r) => setTimeout(r, 0));
    reactiveFixture.detectChanges();
    expect(reactiveHost.form.controls.items.length).toBe(3);
    expect(reactiveHost.form.controls.items.getRawValue()).toEqual(['Updated 1', 'Row 2', 'Row 3']);

    // Partial chunk 2 (2 items): Row 2 updated, Row 3 still preserved mid-stream
    releaseReactiveChunk2();
    await new Promise((r) => setTimeout(r, 0));
    reactiveFixture.detectChanges();
    expect(reactiveHost.form.controls.items.length).toBe(3);
    expect(reactiveHost.form.controls.items.getRawValue()).toEqual([
      'Updated 1',
      'Updated 2',
      'Row 3',
    ]);

    // Stream settles with 2 items: final reconciliation trims Row 3 cleanly
    releaseReactiveFinal();
    await reactivePending;
    reactiveFixture.detectChanges();
    expect(reactiveHost.form.controls.items.length).toBe(2);
    expect(reactiveHost.form.controls.items.getRawValue()).toEqual(['Updated 1', 'Updated 2']);

    // One-step revert restores all 3 original rows accurately
    expect(reactiveHost.autofill.revert()).toBe(true);
    expect(reactiveHost.form.controls.items.length).toBe(3);
    expect(reactiveHost.form.controls.items.getRawValue()).toEqual(['Row 1', 'Row 2', 'Row 3']);

    // 2. Real Angular 22 Signal Form array
    TestBed.resetTestingModule();

    let releaseSignalChunk2!: () => void;
    let releaseSignalFinal!: () => void;
    const signalGate1 = new Promise<void>((resolve) => {
      releaseSignalChunk2 = resolve;
    });
    const signalGate2 = new Promise<void>((resolve) => {
      releaseSignalFinal = resolve;
    });

    const signalSession = createMockAiSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* () {
        yield { items: ['Alpha'] };
        await signalGate1;
        yield { items: ['Alpha', 'Beta'] };
        await signalGate2;
        yield { items: ['Alpha', 'Beta'] };
      }),
    });

    @Component({
      selector: 'test-live-array-signal',
      template: '',
    })
    class LiveArraySignalHost {
      readonly model = signal<{ items: string[] }>({
        items: ['One', 'Two', 'Three'],
      });
      readonly form = signalForm(this.model);
      readonly autofill = injectAiFormAutofill({
        form: this.form,
        schema: LINE_ITEMS_SCHEMA,
        mode: 'live',
      });
    }

    TestBed.configureTestingModule({
      providers: [
        provideAi(withFallbackProvider(() => createMockAiProvider({ session: signalSession }))),
      ],
    });

    const signalFixture = TestBed.createComponent(LiveArraySignalHost);
    const signalHost = signalFixture.componentInstance;

    const signalPending = signalHost.autofill.autofill('Update signal lines');

    // Partial chunk 1: updates index 0 while retaining indices 1 and 2
    await new Promise((r) => setTimeout(r, 0));
    signalFixture.detectChanges();
    expect(signalHost.model().items).toEqual(['Alpha', 'Two', 'Three']);

    // Partial chunk 2: updates index 1 while retaining index 2
    releaseSignalChunk2();
    await new Promise((r) => setTimeout(r, 0));
    signalFixture.detectChanges();
    expect(signalHost.model().items).toEqual(['Alpha', 'Beta', 'Three']);

    // Stream finishes: final reconciliation trims index 2
    releaseSignalFinal();
    await signalPending;
    signalFixture.detectChanges();
    expect(signalHost.model().items).toEqual(['Alpha', 'Beta']);

    // One-step revert restores all 3 original items
    expect(signalHost.autofill.revert()).toBe(true);
    expect(signalHost.model().items).toEqual(['One', 'Two', 'Three']);
  });

  it('preserves FormRecord identity across snapshot restore and populates dynamic keys via recordEntryFactories or default FormControl', async () => {
    // 1. FormRecord inside FormArray retains instanceof FormRecord and validators when cloned/restored
    const recordValidator = Validators.required;
    const arrayWithRecords = new FormGroup({
      records: new FormArray([
        new FormRecord({ env: new FormControl('prod') }, { validators: recordValidator }),
        new FormRecord({ region: new FormControl('us-east') }),
      ]),
    });

    const arraySnapshot = readFormSnapshot(arrayWithRecords);
    patchFormTarget(arrayWithRecords, { records: [{ env: 'staging' }] }, { preserveDirty: true });
    expect(arrayWithRecords.controls.records.length).toBe(1);

    restoreFormSnapshot(arrayWithRecords, arraySnapshot);
    expect(arrayWithRecords.controls.records.length).toBe(2);
    expect(arrayWithRecords.controls.records.at(0)).toBeInstanceOf(FormRecord);
    expect(arrayWithRecords.controls.records.at(1)).toBeInstanceOf(FormRecord);
    expect(arrayWithRecords.controls.records.at(0).validator).toBe(recordValidator);
    expect(arrayWithRecords.getRawValue()).toEqual({
      records: [{ env: 'prod' }, { region: 'us-east' }],
    });

    // 2. Autofill adds missing dynamic keys to FormRecord (default FormControl + custom recordEntryFactories) and revert() restores exact keys
    const METADATA_SCHEMA = {
      type: 'object',
      properties: {
        metadata: { type: 'object' },
        groups: { type: 'object' },
      },
      required: ['metadata'],
    } as const;

    const session = createMockAiSession({
      structuredResponse: {
        metadata: {
          owner: 'Ada',
          tier: 'gold',
          region: 'eu-west',
        },
        groups: {
          alpha: { label: 'Alpha', weight: 10 },
        },
      },
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const metadataRecord = new FormRecord<FormControl<string | null>>({
      owner: new FormControl('Existing Owner'),
    });
    metadataRecord.controls['owner'].markAsDirty();

    const groupsRecord = new FormRecord<FormGroup>({});
    const form = new FormGroup({
      metadata: metadataRecord,
      groups: groupsRecord,
    });

    const autofill = TestBed.runInInjectionContext(() =>
      injectAiFormAutofill({
        form,
        schema: METADATA_SCHEMA,
        recordEntryFactories: {
          groups: () =>
            new FormGroup({
              label: new FormControl(''),
              weight: new FormControl(0),
            }),
        },
      }),
    );

    await autofill.autofill('Populate dynamic metadata');
    const applyRes = autofill.apply();

    expect(applyRes.skippedFields).toEqual(['metadata.owner']);
    expect(applyRes.appliedFields).toContain('metadata.tier');
    expect(applyRes.appliedFields).toContain('metadata.region');
    expect(applyRes.appliedFields).toContain('groups.alpha.label');
    expect(applyRes.appliedFields).toContain('groups.alpha.weight');

    expect(form.controls.metadata).toBeInstanceOf(FormRecord);
    expect(form.controls.groups).toBeInstanceOf(FormRecord);
    expect(form.controls.metadata.getRawValue()).toEqual({
      owner: 'Existing Owner',
      tier: 'gold',
      region: 'eu-west',
    });
    expect(form.controls.groups.getRawValue()).toEqual({
      alpha: { label: 'Alpha', weight: 10 },
    });

    // Revert removes newly added dynamic keys while keeping FormRecord identity intact
    expect(autofill.revert()).toBe(true);
    expect(form.controls.metadata).toBeInstanceOf(FormRecord);
    expect(form.controls.groups).toBeInstanceOf(FormRecord);
    expect(Object.keys(form.controls.metadata.controls)).toEqual(['owner']);
    expect(Object.keys(form.controls.groups.controls)).toEqual([]);
    expect(form.controls.metadata.controls['owner'].value).toBe('Existing Owner');
  });
});
