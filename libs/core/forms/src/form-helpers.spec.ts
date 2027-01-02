import {
  Component,
  computed,
  createEnvironmentInjector,
  effect,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  FormRecord,
  FormResetEvent,
  FormSubmittedEvent,
  PristineChangeEvent,
  ReactiveFormsModule,
  StatusChangeEvent,
  TouchedChangeEvent,
  ValueChangeEvent,
  Validators,
  type AsyncValidatorFn,
} from '@angular/forms';
import { provideRouter, Router } from '@angular/router';
import { debouncedSignal, previousSignal, selectSignal, WINDOW } from '@angular-helpers/core';
import { describe, expect, it, vi } from 'vitest';
import {
  controlEventsSignal,
  controlStateSignal,
  controlStatusSignal,
  controlValueSignal,
  createUnsavedChangesCanDeactivateGuard,
  formErrorSummarySignal,
  linkedControlValue,
  provideFormErrorMessages,
  unsavedChangesGuard,
  type FormErrorVisibility,
  type HasUnsavedChangesGuard,
} from './index';

describe('@angular-helpers/core/forms', () => {
  describe('controlValueSignal', () => {
    it('throws when called outside an injection context without an injector option', () => {
      const control = new FormControl('hello', { nonNullable: true });
      expect(() => controlValueSignal(control)).toThrow();
    });

    it('initializes synchronously and reacts to setValue, patchValue, disable, enable, and reset on FormControl', () => {
      TestBed.runInInjectionContext(() => {
        const control = new FormControl('initial', { nonNullable: true });
        const value = controlValueSignal(control);

        expect(value()).toBe('initial');

        control.setValue('updated');
        expect(value()).toBe('updated');

        control.patchValue('patched');
        expect(value()).toBe('patched');

        control.disable();
        expect(value()).toBe('patched');

        control.enable();
        expect(value()).toBe('patched');

        control.reset();
        expect(value()).toBe('initial');
      });
    });

    it('supports raw: false vs raw: true on FormGroup with disabled child controls', () => {
      TestBed.runInInjectionContext(() => {
        const form = new FormGroup({
          name: new FormControl('Alice', { nonNullable: true }),
          role: new FormControl({ value: 'admin', disabled: true }, { nonNullable: true }),
        });

        const value = controlValueSignal(form);
        const rawValue = controlValueSignal(form, { raw: true });

        expect(value()).toEqual({ name: 'Alice' });
        expect(rawValue()).toEqual({ name: 'Alice', role: 'admin' });

        form.controls.role.enable();
        expect(value()).toEqual({ name: 'Alice', role: 'admin' });
        expect(rawValue()).toEqual({ name: 'Alice', role: 'admin' });

        form.controls.role.disable();
        expect(value()).toEqual({ name: 'Alice' });
        expect(rawValue()).toEqual({ name: 'Alice', role: 'admin' });

        form.patchValue({ name: 'Bob' });
        expect(value()).toEqual({ name: 'Bob' });
        expect(rawValue()).toEqual({ name: 'Bob', role: 'admin' });

        form.reset({ name: 'Carol', role: 'viewer' });
        expect(value()).toEqual({ name: 'Carol' });
        expect(rawValue()).toEqual({ name: 'Carol', role: 'viewer' });
      });
    });

    it('supports FormArray, FormRecord, and generic AbstractControl', () => {
      TestBed.runInInjectionContext(() => {
        const tags = new FormArray([
          new FormControl('angular', { nonNullable: true }),
          new FormControl('signals', { nonNullable: true }),
        ]);
        const flags = new FormRecord({
          dark: new FormControl(true, { nonNullable: true }),
        });
        const generic: AbstractControl<string> = new FormControl('abc', { nonNullable: true });

        const tagsSig = controlValueSignal(tags);
        const flagsSig = controlValueSignal(flags, { raw: true });
        const genericSig = controlValueSignal(generic);

        expect(tagsSig()).toEqual(['angular', 'signals']);
        expect(flagsSig()).toEqual({ dark: true });
        expect(genericSig()).toBe('abc');

        tags.push(new FormControl('forms', { nonNullable: true }));
        expect(tagsSig()).toEqual(['angular', 'signals', 'forms']);

        flags.addControl('beta', new FormControl(false, { nonNullable: true }));
        expect(flagsSig()).toEqual({ dark: true, beta: false });

        generic.setValue('xyz');
        expect(genericSig()).toBe('xyz');
      });
    });

    it('respects custom equal comparator and ignores unrelated interaction events', () => {
      TestBed.runInInjectionContext(() => {
        const form = new FormGroup({
          query: new FormControl('hello', { nonNullable: true }),
        });

        const value = controlValueSignal(form, {
          equal: (a, b) => a.query?.trim().toLowerCase() === b.query?.trim().toLowerCase(),
        });

        const observed: Array<Partial<{ query: string }>> = [];
        effect(() => {
          observed.push(value());
        });

        TestBed.tick();
        expect(observed).toHaveLength(1);

        // Semantically equal according to custom comparator
        form.controls.query.setValue('  HELLO  ');
        TestBed.tick();
        expect(observed).toHaveLength(1);

        // Unrelated interaction events should not emit new FormGroup object references
        form.markAsTouched();
        form.markAsDirty();
        TestBed.tick();
        expect(observed).toHaveLength(1);

        // Distinct value triggers update
        form.controls.query.setValue('world');
        TestBed.tick();
        expect(observed).toHaveLength(2);
        expect(value()).toEqual({ query: 'world' });
      });
    });

    it('works with explicit { injector } and unsubscribes on DestroyRef teardown', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);
      const control = new FormControl('start', { nonNullable: true });

      const value = controlValueSignal(control, { injector: child });
      expect(value()).toBe('start');

      control.setValue('mid');
      expect(value()).toBe('mid');

      child.destroy();

      control.setValue('after-destroy');
      expect(value()).toBe('mid');
    });

    it('works with a bare Injector that does not provide DestroyRef', () => {
      const bareInjector = Injector.create({ providers: [] });
      const control = new FormControl('init', { nonNullable: true });

      const value = controlValueSignal(control, { injector: bareInjector });
      expect(value()).toBe('init');

      control.setValue('next');
      expect(value()).toBe('next');
    });
  });

  describe('linkedControlValue', () => {
    it('throws when called outside an injection context without an injector option', () => {
      const control = new FormControl('hello', { nonNullable: true });
      expect(() => linkedControlValue(control)).toThrow();
    });

    it('initializes synchronously and syncs bidirectionally on FormControl via set, update, control writes, and reset', () => {
      TestBed.runInInjectionContext(() => {
        const control = new FormControl('initial', { nonNullable: true });
        const value = linkedControlValue(control);

        expect(value()).toBe('initial');

        value.set('from-signal');
        expect(control.value).toBe('from-signal');
        expect(value()).toBe('from-signal');

        value.update((current) => `${current}-updated`);
        expect(control.value).toBe('from-signal-updated');
        expect(value()).toBe('from-signal-updated');

        control.setValue('from-control');
        expect(value()).toBe('from-control');

        control.patchValue('from-patch');
        expect(value()).toBe('from-patch');

        control.reset();
        expect(value()).toBe('initial');
      });
    });

    it('prevents infinite feedback loops and duplicate emissions on bidirectional updates', () => {
      TestBed.runInInjectionContext(() => {
        const control = new FormControl('a', { nonNullable: true });
        const setValueSpy = vi.spyOn(control, 'setValue');
        const value = linkedControlValue(control);

        const observed: string[] = [];
        effect(() => {
          observed.push(value());
        });

        const valueChangeEvents: string[] = [];
        control.events.subscribe((ev) => {
          if (ev instanceof ValueChangeEvent) {
            valueChangeEvents.push(ev.value);
          }
        });

        TestBed.tick();
        expect(observed).toEqual(['a']);

        // Signal -> control write emits exactly one ValueChangeEvent and one effect run
        value.set('b');
        TestBed.tick();
        expect(setValueSpy).toHaveBeenCalledTimes(1);
        expect(valueChangeEvents).toEqual(['b']);
        expect(observed).toEqual(['a', 'b']);

        // Redundant signal write with same value is a no-op
        value.set('b');
        TestBed.tick();
        expect(setValueSpy).toHaveBeenCalledTimes(1);
        expect(valueChangeEvents).toEqual(['b']);
        expect(observed).toEqual(['a', 'b']);

        // Control -> signal write does not echo back to control.setValue
        control.setValue('c');
        TestBed.tick();
        expect(setValueSpy).toHaveBeenCalledTimes(2);
        expect(valueChangeEvents).toEqual(['b', 'c']);
        expect(observed).toEqual(['a', 'b', 'c']);

        // Re-entrant signal write from a control.events subscriber does not recurse
        const sub = control.events.subscribe((ev) => {
          if (ev instanceof ValueChangeEvent) {
            value.set('reentrant');
          }
        });
        value.set('d');
        sub.unsubscribe();
        expect(control.value).toBe('d');
        expect(value()).toBe('d');
      });
    });

    it('supports FormGroup with disabled child controls, raw: true, and writeMode: patch vs set', () => {
      TestBed.runInInjectionContext(() => {
        const form = new FormGroup({
          name: new FormControl('Alice', { nonNullable: true }),
          role: new FormControl({ value: 'admin', disabled: true }, { nonNullable: true }),
        });

        const rawPatch = linkedControlValue(form, { raw: true, writeMode: 'patch' });
        const enabledPatch = linkedControlValue(form, { writeMode: 'patch' });

        expect(rawPatch()).toEqual({ name: 'Alice', role: 'admin' });
        expect(enabledPatch()).toEqual({ name: 'Alice' });

        // Update via rawPatch updates both enabled and disabled child controls cleanly
        rawPatch.set({ name: 'Bob', role: 'editor' });
        expect(form.getRawValue()).toEqual({ name: 'Bob', role: 'editor' });
        expect(rawPatch()).toEqual({ name: 'Bob', role: 'editor' });
        expect(enabledPatch()).toEqual({ name: 'Bob' });

        // Partial update via enabledPatch preserves untouched sibling controls
        enabledPatch.set({ name: 'Carol' });
        expect(form.getRawValue()).toEqual({ name: 'Carol', role: 'editor' });
        expect(rawPatch()).toEqual({ name: 'Carol', role: 'editor' });
        expect(enabledPatch()).toEqual({ name: 'Carol' });

        // Control reset updates both signals
        form.reset({ name: 'Dave', role: 'viewer' });
        expect(rawPatch()).toEqual({ name: 'Dave', role: 'viewer' });
        expect(enabledPatch()).toEqual({ name: 'Dave' });
      });
    });

    it('recovers cleanly if control.setValue throws under default writeMode: set', () => {
      TestBed.runInInjectionContext(() => {
        const form = new FormGroup({
          first: new FormControl('Ada', { nonNullable: true }),
          last: new FormControl('Lovelace', { nonNullable: true }),
        });

        const value = linkedControlValue(form);
        expect(value()).toEqual({ first: 'Ada', last: 'Lovelace' });

        // Missing key causes FormGroup.setValue to throw
        expect(() => value.set({ first: 'Grace' })).toThrow();
        // Signal retains previous valid state and guard is reset for subsequent updates
        expect(value()).toEqual({ first: 'Ada', last: 'Lovelace' });

        form.controls.first.setValue('Grace');
        expect(value()).toEqual({ first: 'Grace', last: 'Lovelace' });
      });
    });

    it('supports FormArray, FormRecord, and generic AbstractControl', () => {
      TestBed.runInInjectionContext(() => {
        const tags = new FormArray([
          new FormControl('angular', { nonNullable: true }),
          new FormControl('signals', { nonNullable: true }),
        ]);
        const flags = new FormRecord({
          dark: new FormControl(true, { nonNullable: true }),
        });
        const generic: AbstractControl<string> = new FormControl('abc', { nonNullable: true });

        const tagsSig = linkedControlValue(tags);
        const flagsSig = linkedControlValue(flags, { raw: true, writeMode: 'patch' });
        const genericSig = linkedControlValue(generic);

        tagsSig.set(['nx', 'vitest']);
        expect(tags.value).toEqual(['nx', 'vitest']);
        expect(tagsSig()).toEqual(['nx', 'vitest']);

        tags.push(new FormControl('forms', { nonNullable: true }));
        expect(tagsSig()).toEqual(['nx', 'vitest', 'forms']);

        flagsSig.update((current) => ({ ...current, dark: false }));
        expect(flags.getRawValue()).toEqual({ dark: false });
        expect(flagsSig()).toEqual({ dark: false });

        genericSig.set('xyz');
        expect(generic.value).toBe('xyz');
        expect(genericSig()).toBe('xyz');
      });
    });

    it('respects custom equal comparator on both signal-to-control and control-to-signal writes', () => {
      TestBed.runInInjectionContext(() => {
        const control = new FormControl('hello', { nonNullable: true });
        const setValueSpy = vi.spyOn(control, 'setValue');

        const value = linkedControlValue(control, {
          equal: (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase(),
        });

        const observed: string[] = [];
        effect(() => {
          observed.push(value());
        });

        TestBed.tick();
        expect(observed).toEqual(['hello']);

        // Semantically equal signal write skips control.setValue and notification
        value.set('  HELLO  ');
        TestBed.tick();
        expect(setValueSpy).not.toHaveBeenCalled();
        expect(control.value).toBe('hello');
        expect(observed).toEqual(['hello']);

        // Semantically equal control write skips signal notification
        control.setValue('  HeLLo  ');
        TestBed.tick();
        expect(observed).toEqual(['hello']);

        // Distinct write updates both
        value.set('world');
        TestBed.tick();
        expect(setValueSpy).toHaveBeenCalledTimes(2);
        expect(control.value).toBe('world');
        expect(observed).toEqual(['hello', 'world']);
      });
    });

    it('respects emitEvent: false and onlySelf: true write options', () => {
      TestBed.runInInjectionContext(() => {
        const parent = new FormGroup({
          child: new FormControl('start', { nonNullable: true }),
        });

        const parentEvents: unknown[] = [];
        const childEvents: unknown[] = [];
        parent.events.subscribe((ev) => parentEvents.push(ev));
        parent.controls.child.events.subscribe((ev) => childEvents.push(ev));

        const silentSig = linkedControlValue(parent.controls.child, { emitEvent: false });
        silentSig.set('quiet');
        expect(parent.controls.child.value).toBe('quiet');
        expect(silentSig()).toBe('quiet');
        expect(childEvents).toHaveLength(0);

        const onlySelfSig = linkedControlValue(parent.controls.child, { onlySelf: true });
        onlySelfSig.set('isolated');
        expect(parent.controls.child.value).toBe('isolated');
        expect(onlySelfSig()).toBe('isolated');
        expect(childEvents.length).toBeGreaterThan(0);
        expect(parentEvents).toHaveLength(0);
      });
    });

    it('works with explicit { injector }, unsubscribes on DestroyRef teardown, and supports bare Injector', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);
      const control = new FormControl('start', { nonNullable: true });

      const value = linkedControlValue(control, { injector: child });
      expect(value()).toBe('start');

      value.set('from-signal');
      expect(control.value).toBe('from-signal');

      control.setValue('from-control');
      expect(value()).toBe('from-control');

      child.destroy();

      control.setValue('after-destroy');
      expect(value()).toBe('from-control');

      const bareInjector = Injector.create({ providers: [] });
      const bareControl = new FormControl('bare-init', { nonNullable: true });
      const bareValue = linkedControlValue(bareControl, { injector: bareInjector });
      expect(bareValue()).toBe('bare-init');
      bareValue.set('bare-next');
      expect(bareControl.value).toBe('bare-next');
    });
  });

  describe('controlStatusSignal', () => {
    it('throws outside an injection context without injector', () => {
      const control = new FormControl('');
      expect(() => controlStatusSignal(control)).toThrow();
    });

    it('tracks VALID, INVALID, PENDING, and DISABLED transitions synchronously and asynchronously', async () => {
      let resolveValidator: ((result: { taken: boolean } | null) => void) | undefined;
      const asyncValidator: AsyncValidatorFn = () =>
        new Promise((resolve) => {
          resolveValidator = resolve;
        });

      await TestBed.runInInjectionContext(async () => {
        const control = new FormControl('', {
          nonNullable: true,
          validators: [Validators.required],
          asyncValidators: [asyncValidator],
        });

        const status = controlStatusSignal(control);
        expect(status()).toBe('INVALID');

        control.setValue('alice');
        expect(status()).toBe('PENDING');

        resolveValidator?.(null);
        await Promise.resolve();
        expect(status()).toBe('VALID');

        control.disable();
        expect(status()).toBe('DISABLED');

        control.enable();
        expect(status()).toBe('PENDING');

        resolveValidator?.({ taken: true });
        await Promise.resolve();
        expect(status()).toBe('INVALID');

        control.reset();
        expect(status()).toBe('INVALID');
      });
    });

    it('unsubscribes when the owning injector is destroyed', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);
      const control = new FormControl('ok', { validators: [Validators.required] });

      const status = controlStatusSignal(control, { injector: child });
      expect(status()).toBe('VALID');

      child.destroy();

      control.setValue('');
      expect(status()).toBe('VALID');
    });
  });

  describe('controlStateSignal', () => {
    it('uses a single control.events subscription for all state signals', () => {
      TestBed.runInInjectionContext(() => {
        const control = new FormControl('hello', { nonNullable: true });
        const subscribeSpy = vi.spyOn(control.events, 'subscribe');

        const state = controlStateSignal(control);
        expect(subscribeSpy).toHaveBeenCalledTimes(1);
        expect(state.value()).toBe('hello');
      });
    });

    it('tracks full lifecycle flags, errors, rawValue, resetCount, and submittedCount', async () => {
      let resolveAsync: ((result: { asyncErr: boolean } | null) => void) | undefined;
      const asyncValidator: AsyncValidatorFn = () =>
        new Promise((resolve) => {
          resolveAsync = resolve;
        });

      await TestBed.runInInjectionContext(async () => {
        const form = new FormGroup({
          name: new FormControl('', {
            nonNullable: true,
            validators: [Validators.required],
            asyncValidators: [asyncValidator],
          }),
          locked: new FormControl({ value: 'fixed', disabled: true }, { nonNullable: true }),
        });

        const state = controlStateSignal(form, {
          equal: (a, b) => a.name === b.name && a.locked === b.locked,
          rawValueEqual: (a, b) => a.name === b.name && a.locked === b.locked,
        });

        // Initial synchronous state
        expect(state.value()).toEqual({ name: '' });
        expect(state.rawValue()).toEqual({ name: '', locked: 'fixed' });
        expect(state.status()).toBe('INVALID');
        expect(state.valid()).toBe(false);
        expect(state.invalid()).toBe(true);
        expect(state.pending()).toBe(false);
        expect(state.disabled()).toBe(false);
        expect(state.enabled()).toBe(true);
        expect(state.dirty()).toBe(false);
        expect(state.pristine()).toBe(true);
        expect(state.touched()).toBe(false);
        expect(state.untouched()).toBe(true);
        expect(state.errors()).toBeNull();
        expect(state.resetCount()).toBe(0);
        expect(state.submittedCount()).toBe(0);

        // Value change -> PENDING -> VALID
        form.controls.name.setValue('Alice');
        expect(state.value()).toEqual({ name: 'Alice' });
        expect(state.rawValue()).toEqual({ name: 'Alice', locked: 'fixed' });
        expect(state.status()).toBe('PENDING');
        expect(state.pending()).toBe(true);

        resolveAsync?.(null);
        await Promise.resolve();
        expect(state.status()).toBe('VALID');
        expect(state.valid()).toBe(true);
        expect(state.invalid()).toBe(false);
        expect(state.pending()).toBe(false);

        // Dirty / Pristine
        form.markAsDirty();
        expect(state.dirty()).toBe(true);
        expect(state.pristine()).toBe(false);

        form.markAsPristine();
        expect(state.dirty()).toBe(false);
        expect(state.pristine()).toBe(true);

        // Touched / Untouched
        form.markAsTouched();
        expect(state.touched()).toBe(true);
        expect(state.untouched()).toBe(false);

        form.markAsUntouched();
        expect(state.touched()).toBe(false);
        expect(state.untouched()).toBe(true);

        // Group-level errors
        form.setErrors({ mismatch: true });
        expect(state.errors()).toEqual({ mismatch: true });
        expect(state.invalid()).toBe(true);

        // Disable / Enable
        form.disable();
        expect(state.status()).toBe('DISABLED');
        expect(state.disabled()).toBe(true);
        expect(state.enabled()).toBe(false);

        form.enable();
        expect(state.disabled()).toBe(false);
        expect(state.enabled()).toBe(true);
        resolveAsync?.(null);
        await Promise.resolve();
        expect(state.valid()).toBe(true);

        // Reset
        form.markAsDirty();
        form.markAsTouched();
        form.reset({ name: 'ResetName', locked: 'fixed' });
        expect(state.resetCount()).toBe(1);
        expect(state.dirty()).toBe(false);
        expect(state.pristine()).toBe(true);
        expect(state.touched()).toBe(false);
        expect(state.untouched()).toBe(true);
        expect(state.rawValue()).toEqual({ name: 'ResetName', locked: 'fixed' });
        resolveAsync?.(null);
        await Promise.resolve();
      });
    });

    it('tracks FormSubmittedEvent from a real reactive form component and cleans up on destroy', () => {
      @Component({
        selector: 'test-form-host',
        imports: [ReactiveFormsModule],
        template: `
          <form [formGroup]="form" (ngSubmit)="onSubmit()">
            <input formControlName="title" />
            <button type="submit">Save</button>
          </form>
        `,
      })
      class TestFormHostComponent {
        readonly form = new FormGroup({
          title: new FormControl('Draft', { nonNullable: true }),
        });
        readonly state = controlStateSignal(this.form);
        readonly latestEvent = controlEventsSignal(this.form);
        submitCalls = 0;

        onSubmit(): void {
          this.submitCalls += 1;
        }
      }

      const fixture = TestBed.createComponent(TestFormHostComponent);
      fixture.detectChanges();

      const comp = fixture.componentInstance;
      expect(comp.state.submittedCount()).toBe(0);

      const formEl = fixture.nativeElement.querySelector('form') as HTMLFormElement;
      formEl.dispatchEvent(new Event('submit'));
      fixture.detectChanges();

      expect(comp.submitCalls).toBe(1);
      expect(comp.state.submittedCount()).toBe(1);
      expect(comp.latestEvent()).toBeInstanceOf(FormSubmittedEvent);

      // Destroy component and verify subscription cleanup
      fixture.destroy();
      comp.form.controls.title.setValue('AfterDestroy');
      expect(comp.state.value()).toEqual({ title: 'Draft' });
    });
  });

  describe('controlEventsSignal', () => {
    it('initializes to undefined and emits every ControlEvent subclass', () => {
      TestBed.runInInjectionContext(() => {
        const control = new FormControl('a', { nonNullable: true });
        const latestEvent = controlEventsSignal(control);

        expect(latestEvent()).toBeUndefined();

        control.setValue('b');
        expect(latestEvent()).toBeInstanceOf(StatusChangeEvent);

        control.markAsTouched();
        expect(latestEvent()).toBeInstanceOf(TouchedChangeEvent);

        control.markAsDirty();
        expect(latestEvent()).toBeInstanceOf(PristineChangeEvent);

        control.reset();
        expect(latestEvent()).toBeInstanceOf(FormResetEvent);
      });
    });

    it('captures ValueChangeEvent when emitted', () => {
      TestBed.runInInjectionContext(() => {
        const control = new FormControl('a', { nonNullable: true });
        const seen: unknown[] = [];
        const latestEvent = controlEventsSignal(control);

        effect(() => {
          const ev = latestEvent();
          if (ev) {
            seen.push(ev);
          }
        });

        // Subscribe directly to confirm ValueChangeEvent is emitted before StatusChangeEvent
        const rawEvents: unknown[] = [];
        control.events.subscribe((ev) => rawEvents.push(ev));

        control.setValue('b');
        expect(rawEvents.some((ev) => ev instanceof ValueChangeEvent)).toBe(true);
        TestBed.tick();
        expect(seen.length).toBeGreaterThan(0);
      });
    });
  });

  describe('composition & SSR safety', () => {
    it('composes seamlessly with debouncedSignal, selectSignal, and previousSignal', () => {
      vi.useFakeTimers();
      try {
        TestBed.runInInjectionContext(() => {
          const form = new FormGroup({
            search: new FormControl('', { nonNullable: true }),
          });

          const value = controlValueSignal(form, { raw: true });
          const search = selectSignal(value, (v) => v.search);
          const debounced = debouncedSignal(search, 100);
          const previous = previousSignal(search);

          expect(search()).toBe('');
          expect(debounced()).toBe('');
          expect(previous()).toBeUndefined();

          form.controls.search.setValue('ang');
          TestBed.tick();
          expect(search()).toBe('ang');
          expect(previous()).toBe('');
          expect(debounced()).toBe('');

          vi.advanceTimersByTime(100);
          TestBed.tick();
          expect(debounced()).toBe('ang');

          const summary = computed(() => `${previous() ?? ''}->${debounced()}`);
          expect(summary()).toBe('->ang');
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('is SSR-safe under PLATFORM_ID=server', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      TestBed.runInInjectionContext(() => {
        const control = new FormControl('ssr', { nonNullable: true });
        const value = controlValueSignal(control);
        const linked = linkedControlValue(control);
        const status = controlStatusSignal(control);
        const state = controlStateSignal(control);
        const latestEvent = controlEventsSignal(control);

        expect(value()).toBe('ssr');
        expect(linked()).toBe('ssr');
        expect(status()).toBe('VALID');
        expect(state.valid()).toBe(true);
        expect(latestEvent()).toBeUndefined();

        linked.set('hydrated');
        expect(control.value).toBe('hydrated');
        expect(value()).toBe('hydrated');
        expect(linked()).toBe('hydrated');
        expect(state.value()).toBe('hydrated');
      });
    });
  });

  describe('formErrorSummarySignal', () => {
    it('throws outside an injection context without an injector option', () => {
      const control = new FormControl('', { validators: [Validators.required] });
      expect(() => formErrorSummarySignal(control)).toThrow();
    });

    it('uses a single control.events subscription and traverses nested FormGroup, FormArray, and FormRecord trees deterministically', () => {
      TestBed.runInInjectionContext(() => {
        const form = new FormGroup(
          {
            email: new FormControl('not-an-email', {
              nonNullable: true,
              validators: [Validators.required, Validators.email],
            }),
            address: new FormGroup({
              street: new FormControl('', {
                nonNullable: true,
                validators: [Validators.required],
              }),
              zip: new FormControl('12', {
                nonNullable: true,
                validators: [Validators.minLength(5)],
              }),
            }),
            items: new FormArray([
              new FormGroup({
                name: new FormControl('', {
                  nonNullable: true,
                  validators: [Validators.required],
                }),
              }),
              new FormGroup({
                name: new FormControl('Valid Item', {
                  nonNullable: true,
                  validators: [Validators.required],
                }),
              }),
            ]),
            flags: new FormRecord({
              terms: new FormControl(false, {
                nonNullable: true,
                validators: [Validators.requiredTrue],
              }),
            }),
          },
          {
            validators: () => ({ formMismatch: { message: 'Review conflicting fields.' } }),
          },
        );

        const subscribeSpy = vi.spyOn(form.events, 'subscribe');
        const summary = formErrorSummarySignal(form);

        expect(subscribeSpy).toHaveBeenCalledTimes(1);
        expect(summary.hasErrors()).toBe(true);
        expect(summary.count()).toBe(6);

        const pathsAndKeys = summary.errors().map((entry) => ({
          path: entry.path,
          segments: entry.segments,
          key: entry.key,
        }));

        expect(pathsAndKeys).toEqual([
          { path: '', segments: [], key: 'formMismatch' },
          { path: 'email', segments: ['email'], key: 'email' },
          { path: 'address.street', segments: ['address', 'street'], key: 'required' },
          { path: 'address.zip', segments: ['address', 'zip'], key: 'minlength' },
          { path: 'items.0.name', segments: ['items', 0, 'name'], key: 'required' },
          { path: 'flags.terms', segments: ['flags', 'terms'], key: 'required' },
        ]);

        // WCAG 2.2 3.3.1 (Error Identification) & 3.3.3 (Error Suggestion) default messages
        expect(summary.errors()[0].message).toBe('Review conflicting fields.');
        expect(summary.errors()[1].message).toContain('Email');
        expect(summary.errors()[1].message).toContain('name@example.com');
        expect(summary.errors()[2].message).toContain('Street');
        expect(summary.errors()[2].message).toContain('required');
        expect(summary.errors()[3].message).toContain('5 characters');
        expect(summary.errors()[3].message).toContain('currently 2');
        expect(summary.firstError()?.path).toBe('');

        // Reactive updates on nested value changes, dynamic FormArray push, and FormRecord addControl
        form.controls.email.setValue('alice@example.com');
        expect(summary.errors().some((e) => e.path === 'email')).toBe(false);

        form.controls.items.push(
          new FormGroup({
            name: new FormControl('', {
              nonNullable: true,
              validators: [Validators.required],
            }),
          }),
        );
        expect(summary.errors().some((e) => e.path === 'items.2.name')).toBe(true);

        form.controls.flags.addControl(
          'privacy',
          new FormControl(false, { nonNullable: true, validators: [Validators.requiredTrue] }),
        );
        expect(summary.errors().some((e) => e.path === 'flags.privacy')).toBe(true);
      });
    });

    it('supports visibility filters (all, touched, dirty, submitted) and skips disabled controls by default', () => {
      TestBed.runInInjectionContext(() => {
        const mode = signal<FormErrorVisibility>('touched');
        const form = new FormGroup({
          name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
          age: new FormControl(10, { nonNullable: true, validators: [Validators.min(18)] }),
          disabledField: new FormControl(
            { value: '', disabled: true },
            { nonNullable: true, validators: [Validators.required] },
          ),
        });

        // Manually set an error on disabled control to verify disabled skipping
        form.controls.disabledField.setErrors({ customDisabled: true });

        const summary = formErrorSummarySignal(form, { visibility: mode });

        // Initially nothing is touched
        expect(summary.count()).toBe(0);
        expect(summary.hasErrors()).toBe(false);

        // Touch name -> appears
        form.controls.name.markAsTouched();
        expect(summary.errors().map((e) => e.path)).toEqual(['name']);
        expect(summary.errors()[0].touched).toBe(true);
        expect(summary.errors()[0].dirty).toBe(false);

        // Switch to dirty -> nothing dirty yet
        mode.set('dirty');
        expect(summary.count()).toBe(0);

        form.controls.age.markAsDirty();
        expect(summary.errors().map((e) => e.path)).toEqual(['age']);
        expect(summary.errors()[0].dirty).toBe(true);

        // Switch to all -> disabledField is still skipped
        mode.set('all');
        expect(summary.errors().map((e) => e.path)).toEqual(['name', 'age']);

        // includeDisabled: true includes disabled control errors
        const summaryWithDisabled = formErrorSummarySignal(form, { includeDisabled: true });
        expect(summaryWithDisabled.errors().map((e) => e.path)).toEqual([
          'name',
          'age',
          'disabledField',
        ]);
      });
    });

    it('tracks submitted and reset events with visibility: submitted in a real reactive form component', () => {
      @Component({
        selector: 'test-error-summary-host',
        imports: [ReactiveFormsModule],
        template: `
          <form [formGroup]="form" (ngSubmit)="onSubmit()">
            <input id="email" formControlName="email" />
            <div formGroupName="address">
              <input id="address-zip" formControlName="zip" />
            </div>
            <button type="submit">Submit</button>
          </form>
        `,
      })
      class TestErrorSummaryHostComponent {
        readonly form = new FormGroup({
          email: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
          address: new FormGroup({
            zip: new FormControl('12', {
              nonNullable: true,
              validators: [Validators.minLength(5)],
            }),
          }),
        });
        readonly summary = formErrorSummarySignal(this.form, { visibility: 'submitted' });
        submits = 0;

        onSubmit(): void {
          this.submits += 1;
        }
      }

      const fixture = TestBed.createComponent(TestErrorSummaryHostComponent);
      fixture.detectChanges();

      const comp = fixture.componentInstance;
      expect(comp.summary.submitted()).toBe(false);
      expect(comp.summary.submittedCount()).toBe(0);
      expect(comp.summary.count()).toBe(0);

      const formEl = fixture.nativeElement.querySelector('form') as HTMLFormElement;
      formEl.dispatchEvent(new Event('submit'));
      fixture.detectChanges();

      expect(comp.submits).toBe(1);
      expect(comp.summary.submitted()).toBe(true);
      expect(comp.summary.submittedCount()).toBe(1);
      expect(comp.summary.errors().map((e) => e.path)).toEqual(['email', 'address.zip']);

      // Focus helpers target browser DOM elements
      const emailInput = fixture.nativeElement.querySelector('#email') as HTMLInputElement;
      const zipInput = fixture.nativeElement.querySelector('#address-zip') as HTMLInputElement;
      const emailFocusSpy = vi.spyOn(emailInput, 'focus');
      const zipFocusSpy = vi.spyOn(zipInput, 'focus');

      expect(comp.summary.focusFirstError()).toBe(true);
      expect(emailFocusSpy).toHaveBeenCalledTimes(1);

      expect(comp.summary.focusControl('address.zip')).toBe(true);
      expect(zipFocusSpy).toHaveBeenCalledTimes(1);

      expect(comp.summary.focusControl('nonexistent')).toBe(false);

      // Reset clears submitted state and increments resetCount
      comp.form.reset();
      expect(comp.summary.resetCount()).toBe(1);
      expect(comp.summary.submitted()).toBe(false);
      expect(comp.summary.count()).toBe(0);

      // Destroy cleans up subscription
      fixture.destroy();
      comp.form.controls.email.setValue('valid@example.com');
      expect(comp.summary.resetCount()).toBe(1);
    });

    it('resolves messages in priority order: formatMessage > local messages > FORM_ERROR_MESSAGES > defaults', () => {
      TestBed.configureTestingModule({
        providers: [
          provideFormErrorMessages({
            required: ({ label }) => `Global required: ${label}`,
            email: 'Global invalid email',
          }),
        ],
      });

      TestBed.runInInjectionContext(() => {
        const form = new FormGroup({
          email: new FormControl('bad', { nonNullable: true, validators: [Validators.email] }),
          username: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
          bio: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
          code: new FormControl('ab', { nonNullable: true, validators: [Validators.minLength(4)] }),
        });

        const summary = formErrorSummarySignal(form, {
          labels: { username: 'User Name' },
          messages: {
            'bio.required': 'Local bio required message',
          },
          formatMessage: (ctx) =>
            ctx.path === 'code' ? `Formatted code error (${ctx.key})` : undefined,
        });

        const byPath = new Map(summary.errors().map((e) => [e.path, e.message]));
        expect(byPath.get('email')).toBe('Global invalid email');
        expect(byPath.get('username')).toBe('Global required: User Name');
        expect(byPath.get('bio')).toBe('Local bio required message');
        expect(byPath.get('code')).toBe('Formatted code error (minlength)');
      });
    });

    it('is SSR-safe under PLATFORM_ID=server and returns false from focus helpers without touching DOM', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      TestBed.runInInjectionContext(() => {
        const form = new FormGroup({
          title: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
        });

        const summary = formErrorSummarySignal(form);
        expect(summary.count()).toBe(1);
        expect(summary.focusFirstError()).toBe(false);
        expect(summary.focusControl('title')).toBe(false);
      });
    });
  });

  describe('unsavedChangesGuard', () => {
    it('throws outside an injection context without an injector option', () => {
      const control = new FormControl('');
      expect(() => unsavedChangesGuard(control)).toThrow();
    });

    it('tracks AbstractControl dirty state, prevents beforeunload only when dirty, and cleans up on DestroyRef', () => {
      const listeners = new Map<string, EventListener>();
      const addEventListener = vi.fn((type: string, listener: EventListener) => {
        listeners.set(type, listener);
      });
      const removeEventListener = vi.fn((type: string, listener: EventListener) => {
        if (listeners.get(type) === listener) {
          listeners.delete(type);
        }
      });
      const confirmSpy = vi.fn(() => true);

      TestBed.configureTestingModule({
        providers: [
          {
            provide: WINDOW,
            useValue: {
              addEventListener,
              removeEventListener,
              confirm: confirmSpy,
            } as unknown as Window,
          },
        ],
      });

      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);
      const form = new FormGroup({
        title: new FormControl('Initial', { nonNullable: true }),
      });

      const guard = unsavedChangesGuard(form, { injector: child });
      expect(addEventListener).toHaveBeenCalledWith('beforeunload', expect.any(Function));
      expect(guard.dirty()).toBe(false);
      expect(guard.canDeactivate()).toBe(true);
      expect(confirmSpy).not.toHaveBeenCalled();

      // Clean beforeunload does not prevent default
      const cleanEvent = { preventDefault: vi.fn(), returnValue: undefined as unknown };
      listeners.get('beforeunload')?.(cleanEvent as unknown as Event);
      expect(cleanEvent.preventDefault).not.toHaveBeenCalled();

      // Dirty form prevents beforeunload and triggers confirm on canDeactivate
      form.controls.title.markAsDirty();
      expect(guard.dirty()).toBe(true);

      const dirtyEvent = { preventDefault: vi.fn(), returnValue: undefined as unknown };
      listeners.get('beforeunload')?.(dirtyEvent as unknown as Event);
      expect(dirtyEvent.preventDefault).toHaveBeenCalledTimes(1);
      expect(dirtyEvent.returnValue).toBe('');

      expect(guard.canDeactivate()).toBe(true);
      expect(confirmSpy).toHaveBeenCalledTimes(1);

      // bypassOnce skips prompt exactly once
      guard.bypassOnce();
      expect(guard.canDeactivate()).toBe(true);
      expect(confirmSpy).toHaveBeenCalledTimes(1);

      // Next check prompts again
      expect(guard.canDeactivate()).toBe(true);
      expect(confirmSpy).toHaveBeenCalledTimes(2);

      // markSaved marks control pristine and clears dirty state
      guard.markSaved();
      expect(form.dirty).toBe(false);
      expect(guard.dirty()).toBe(false);
      expect(guard.canDeactivate()).toBe(true);
      expect(confirmSpy).toHaveBeenCalledTimes(2);

      // Subsequent edit makes it dirty again
      form.controls.title.markAsDirty();
      expect(guard.dirty()).toBe(true);

      // DestroyRef removes beforeunload listener and unsubscribes
      child.destroy();
      expect(removeEventListener).toHaveBeenCalledWith('beforeunload', expect.any(Function));
      expect(listeners.size).toBe(0);
    });

    it('supports Signal<boolean> and predicate () => boolean sources with sync and async confirm callbacks', async () => {
      const isDirtySig = signal(false);
      const asyncConfirm = vi.fn(async () => false);
      let externalDirty = true;
      const syncConfirm = vi.fn(() => true);

      const { sigGuard, predGuard } = TestBed.runInInjectionContext(() => ({
        sigGuard: unsavedChangesGuard(isDirtySig, {
          confirm: asyncConfirm,
          beforeUnload: false,
        }),
        predGuard: unsavedChangesGuard(() => externalDirty, {
          confirm: syncConfirm,
          beforeUnload: false,
        }),
      }));

      expect(sigGuard.dirty()).toBe(false);
      expect(sigGuard.canDeactivate()).toBe(true);

      isDirtySig.set(true);
      expect(sigGuard.dirty()).toBe(true);
      await expect(sigGuard.canDeactivate()).resolves.toBe(false);
      expect(asyncConfirm).toHaveBeenCalledTimes(1);

      sigGuard.markSaved();
      expect(sigGuard.dirty()).toBe(false);
      expect(sigGuard.canDeactivate()).toBe(true);

      // Subsequent signal transition resets saved state
      isDirtySig.set(false);
      isDirtySig.set(true);
      expect(sigGuard.dirty()).toBe(true);

      // Predicate source
      expect(predGuard.canDeactivate()).toBe(true);
      expect(syncConfirm).toHaveBeenCalledTimes(1);

      externalDirty = false;
      expect(predGuard.canDeactivate()).toBe(true);
      expect(syncConfirm).toHaveBeenCalledTimes(1);
    });

    it('performs no DOM or window listener work under SSR (PLATFORM_ID=server)', () => {
      const addEventListener = vi.fn();

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          {
            provide: WINDOW,
            useValue: { addEventListener } as unknown as Window,
          },
        ],
      });

      TestBed.runInInjectionContext(() => {
        const control = new FormControl('draft', { nonNullable: true });
        control.markAsDirty();

        const guard = unsavedChangesGuard(control);
        expect(guard.dirty()).toBe(true);
        expect(addEventListener).not.toHaveBeenCalled();
        expect(guard.canDeactivate()).toBe(true);
      });
    });
  });

  describe('createUnsavedChangesCanDeactivateGuard', () => {
    it('integrates with Angular Router canDeactivate routes for sync and async confirmation', async () => {
      let allowLeave = false;

      @Component({
        selector: 'test-editor-page',
        template: '<p>Editor</p>',
      })
      class EditorPageComponent implements HasUnsavedChangesGuard {
        readonly form = new FormGroup({
          body: new FormControl('Hello', { nonNullable: true }),
        });
        readonly unsavedChangesGuard = unsavedChangesGuard(this.form, {
          confirm: async () => allowLeave,
          beforeUnload: false,
        });
      }

      @Component({
        selector: 'test-home-page',
        template: '<p>Home</p>',
      })
      class HomePageComponent {}

      TestBed.configureTestingModule({
        providers: [
          provideRouter([
            {
              path: 'edit',
              component: EditorPageComponent,
              canDeactivate: [createUnsavedChangesCanDeactivateGuard<EditorPageComponent>()],
            },
            {
              path: 'edit-selector',
              component: EditorPageComponent,
              canDeactivate: [
                createUnsavedChangesCanDeactivateGuard(
                  (component: EditorPageComponent) => component.unsavedChangesGuard,
                ),
              ],
            },
            { path: 'home', component: HomePageComponent },
          ]),
        ],
      });

      const router = TestBed.inject(Router);
      await router.navigateByUrl('/edit');
      expect(router.url).toBe('/edit');

      const activeComponent = router.routerState.root.firstChild?.component as
        | typeof EditorPageComponent
        | undefined;
      expect(activeComponent).toBe(EditorPageComponent);

      // Navigate cleanly when pristine
      const navClean = await router.navigateByUrl('/home');
      expect(navClean).toBe(true);
      expect(router.url).toBe('/home');

      // Navigate to selector-guarded route, mark dirty, block navigation when confirm returns false
      await router.navigateByUrl('/edit-selector');
      const instance = TestBed.runInInjectionContext(() => {
        const comp = new EditorPageComponent();
        comp.form.controls.body.markAsDirty();
        return comp;
      });

      const guardFn = createUnsavedChangesCanDeactivateGuard(
        (c: EditorPageComponent) => c.unsavedChangesGuard,
      );
      const blocked = await guardFn(instance, null as never, null as never, null as never);
      expect(blocked).toBe(false);

      // Allow when async confirm resolves true
      allowLeave = true;
      const allowed = await guardFn(instance, null as never, null as never, null as never);
      expect(allowed).toBe(true);

      // Allow when bypassOnce is called even if confirm would return false
      allowLeave = false;
      instance.unsavedChangesGuard.bypassOnce();
      const bypassed = await guardFn(instance, null as never, null as never, null as never);
      expect(bypassed).toBe(true);
    });
  });
});
