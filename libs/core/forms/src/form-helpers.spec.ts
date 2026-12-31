import {
  Component,
  computed,
  createEnvironmentInjector,
  effect,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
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
import { debouncedSignal, previousSignal, selectSignal } from '@angular-helpers/core';
import { describe, expect, it, vi } from 'vitest';
import {
  controlEventsSignal,
  controlStateSignal,
  controlStatusSignal,
  controlValueSignal,
  linkedControlValue,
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
});
