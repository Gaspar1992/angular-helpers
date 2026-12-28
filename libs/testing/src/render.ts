import {
  Component,
  type EnvironmentProviders,
  type InputSignal,
  type InputSignalWithTransform,
  type ModelSignal,
  type OutputEmitterRef,
  type OutputRef,
  type OutputRefSubscription,
  type Provider,
  type Type,
} from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { prettyDOM } from './pretty-dom';
import { createQueries, type BoundQueries, type ByRoleOptions } from './queries';
import { createUserEvent, type UserEvent } from './user-event';
import { type WaitForOptions } from './wait-for';

export type UnwrapSignalInput<V> =
  V extends InputSignalWithTransform<infer _T, infer TTransform>
    ? TTransform
    : V extends InputSignal<infer T>
      ? T
      : V extends ModelSignal<infer T>
        ? T
        : V;

export type UnwrapOutput<V> =
  V extends OutputEmitterRef<infer E>
    ? E
    : V extends OutputRef<infer E>
      ? E
      : V extends { subscribe(next: (value: infer E) => void): unknown }
        ? E
        : unknown;

export type ComponentInputs<T> = {
  [K in keyof T]?: UnwrapSignalInput<T[K]>;
};

export type ComponentOutputs<T> = {
  [K in keyof T]?: (event: UnwrapOutput<T[K]>) => void;
};

export interface RenderOptions<T> {
  imports?: (Type<unknown> | readonly unknown[])[];
  providers?: (Provider | EnvironmentProviders)[];
  inputs?: ComponentInputs<T>;
  outputs?: ComponentOutputs<T>;
  hostProperties?: Record<string, unknown>;
  detectInitialChanges?: boolean;
  template?: string;
}

export class RenderResult<T> implements BoundQueries {
  readonly user: UserEvent;
  private readonly queries: BoundQueries;

  constructor(
    public fixture: ComponentFixture<unknown>,
    public component: T,
  ) {
    this.queries = createQueries(this.fixture.nativeElement as Element, () => {
      this.fixture.detectChanges();
    });
    this.user = createUserEvent(this.fixture);

    this.query = this.query.bind(this);
    this.queryAll = this.queryAll.bind(this);
    this.debug = this.debug.bind(this);

    this.getByText = this.getByText.bind(this);
    this.queryByText = this.queryByText.bind(this);
    this.getAllByText = this.getAllByText.bind(this);
    this.queryAllByText = this.queryAllByText.bind(this);
    this.findByText = this.findByText.bind(this);
    this.findAllByText = this.findAllByText.bind(this);

    this.getByRole = this.getByRole.bind(this);
    this.queryByRole = this.queryByRole.bind(this);
    this.getAllByRole = this.getAllByRole.bind(this);
    this.queryAllByRole = this.queryAllByRole.bind(this);
    this.findByRole = this.findByRole.bind(this);
    this.findAllByRole = this.findAllByRole.bind(this);

    this.getByLabelText = this.getByLabelText.bind(this);
    this.queryByLabelText = this.queryByLabelText.bind(this);
    this.getAllByLabelText = this.getAllByLabelText.bind(this);
    this.queryAllByLabelText = this.queryAllByLabelText.bind(this);
    this.findByLabelText = this.findByLabelText.bind(this);
    this.findAllByLabelText = this.findAllByLabelText.bind(this);

    this.getByTestId = this.getByTestId.bind(this);
    this.queryByTestId = this.queryByTestId.bind(this);
    this.getAllByTestId = this.getAllByTestId.bind(this);
    this.queryAllByTestId = this.queryAllByTestId.bind(this);
    this.findByTestId = this.findByTestId.bind(this);
    this.findAllByTestId = this.findAllByTestId.bind(this);

    this.getByPlaceholderText = this.getByPlaceholderText.bind(this);
    this.queryByPlaceholderText = this.queryByPlaceholderText.bind(this);
    this.getAllByPlaceholderText = this.getAllByPlaceholderText.bind(this);
    this.queryAllByPlaceholderText = this.queryAllByPlaceholderText.bind(this);
    this.findByPlaceholderText = this.findByPlaceholderText.bind(this);
    this.findAllByPlaceholderText = this.findAllByPlaceholderText.bind(this);

    this.rerender = this.rerender.bind(this);
    this.click = this.click.bind(this);
    this.type = this.type.bind(this);
    this.fillForm = this.fillForm.bind(this);
  }

  query(selector: string): Element | null {
    return this.fixture.nativeElement.querySelector(selector);
  }

  queryAll(selector: string): NodeListOf<Element> {
    return this.fixture.nativeElement.querySelectorAll(selector);
  }

  debug(element?: Element | Document | Array<Element | Document> | null, maxLength?: number): void {
    const output = Array.isArray(element)
      ? element.map((el) => prettyDOM(el, maxLength)).join('\n\n')
      : prettyDOM(element ?? (this.fixture.nativeElement as Element), maxLength);
    // oxlint-disable-next-line no-console
    console.log(output);
  }

  // --- Text queries ---

  queryAllByText(text: string | RegExp): HTMLElement[] {
    return this.queries.queryAllByText(text);
  }

  queryByText(text: string | RegExp): HTMLElement | null {
    return this.queries.queryByText(text);
  }

  getByText(text: string | RegExp): HTMLElement {
    return this.queries.getByText(text);
  }

  getAllByText(text: string | RegExp): HTMLElement[] {
    return this.queries.getAllByText(text);
  }

  findByText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return this.queries.findByText(text, options);
  }

  findAllByText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return this.queries.findAllByText(text, options);
  }

  // --- Role queries ---

  queryAllByRole(role: string, options?: ByRoleOptions): HTMLElement[] {
    return this.queries.queryAllByRole(role, options);
  }

  queryByRole(role: string, options?: ByRoleOptions): HTMLElement | null {
    return this.queries.queryByRole(role, options);
  }

  getByRole(role: string, options?: ByRoleOptions): HTMLElement {
    return this.queries.getByRole(role, options);
  }

  getAllByRole(role: string, options?: ByRoleOptions): HTMLElement[] {
    return this.queries.getAllByRole(role, options);
  }

  findByRole(
    role: string,
    options?: ByRoleOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return this.queries.findByRole(role, options, waitForOptions);
  }

  findAllByRole(
    role: string,
    options?: ByRoleOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return this.queries.findAllByRole(role, options, waitForOptions);
  }

  // --- LabelText queries ---

  queryAllByLabelText(text: string | RegExp): HTMLElement[] {
    return this.queries.queryAllByLabelText(text);
  }

  queryByLabelText(text: string | RegExp): HTMLElement | null {
    return this.queries.queryByLabelText(text);
  }

  getByLabelText(text: string | RegExp): HTMLElement {
    return this.queries.getByLabelText(text);
  }

  getAllByLabelText(text: string | RegExp): HTMLElement[] {
    return this.queries.getAllByLabelText(text);
  }

  findByLabelText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return this.queries.findByLabelText(text, options);
  }

  findAllByLabelText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return this.queries.findAllByLabelText(text, options);
  }

  // --- TestId queries ---

  queryAllByTestId(testId: string | RegExp): HTMLElement[] {
    return this.queries.queryAllByTestId(testId);
  }

  queryByTestId(testId: string | RegExp): HTMLElement | null {
    return this.queries.queryByTestId(testId);
  }

  getByTestId(testId: string | RegExp): HTMLElement {
    return this.queries.getByTestId(testId);
  }

  getAllByTestId(testId: string | RegExp): HTMLElement[] {
    return this.queries.getAllByTestId(testId);
  }

  findByTestId(testId: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return this.queries.findByTestId(testId, options);
  }

  findAllByTestId(testId: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return this.queries.findAllByTestId(testId, options);
  }

  // --- PlaceholderText queries ---

  queryAllByPlaceholderText(text: string | RegExp): HTMLElement[] {
    return this.queries.queryAllByPlaceholderText(text);
  }

  queryByPlaceholderText(text: string | RegExp): HTMLElement | null {
    return this.queries.queryByPlaceholderText(text);
  }

  getByPlaceholderText(text: string | RegExp): HTMLElement {
    return this.queries.getByPlaceholderText(text);
  }

  getAllByPlaceholderText(text: string | RegExp): HTMLElement[] {
    return this.queries.getAllByPlaceholderText(text);
  }

  findByPlaceholderText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return this.queries.findByPlaceholderText(text, options);
  }

  findAllByPlaceholderText(
    text: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return this.queries.findAllByPlaceholderText(text, options);
  }

  async rerender(inputs: ComponentInputs<T>): Promise<void> {
    for (const [key, val] of Object.entries(inputs)) {
      this.fixture.componentRef.setInput(key, val);
    }
    this.fixture.detectChanges();
    await this.fixture.whenStable();
  }

  click(target: string | HTMLElement): void {
    const el = typeof target === 'string' ? (this.query(target) as HTMLElement | null) : target;
    if (!el) {
      throw new Error(
        typeof target === 'string'
          ? `Element not found for selector: ${target}`
          : 'Element not found for click()',
      );
    }
    el.click();
    this.fixture.detectChanges();
  }

  type(target: string | HTMLElement, value: string): void {
    const el = (typeof target === 'string' ? this.query(target) : target) as
      | HTMLInputElement
      | HTMLTextAreaElement
      | null;
    if (!el) {
      throw new Error(
        typeof target === 'string'
          ? `Element not found for selector: ${target}`
          : 'Element not found for type()',
      );
    }

    // Assign value simulating user behavior
    el.value = value;

    // Dispatch native events so Angular reactive systems catch the change
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));

    this.fixture.detectChanges();
  }

  fillForm(selector: string, data: Record<string, string>): void {
    const form = this.query(selector);
    if (!form) {
      throw new Error(`Form not found for selector: ${selector}`);
    }

    Object.entries(data).forEach(([name, value]) => {
      const inputSelector = `${selector} [name="${name}"], ${selector} #${name}`;
      this.type(inputSelector, value);
    });
  }
}

/**
 * A lightweight wrapper over TestBed to render Standalone Components with less boilerplate.
 * Supports setting initial signal inputs and wrapping in dynamic hosts for <ng-content>.
 *
 * @param componentType The standalone component to render.
 * @param options Providers, inputs, and optional template string for Host wrapping.
 * @returns A RenderResult containing the fixture, instance, and DOM helpers.
 */
export async function render<T>(
  componentType: Type<T>,
  options: RenderOptions<T> = {},
): Promise<RenderResult<T>> {
  let fixture: ComponentFixture<unknown>;
  let componentInstance: T;

  if (options.template) {
    // Generate a dynamic HostComponent to allow testing <ng-content> projections natively
    class DynamicHostComponent {}
    const decorator = Component({
      template: options.template,
      imports: [componentType, ...(options.imports || [])],
    });
    const HostType = decorator(DynamicHostComponent) as Type<unknown>;

    await TestBed.configureTestingModule({
      imports: [HostType, ...(options.imports || [])],
      providers: options.providers || [],
    }).compileComponents();

    fixture = TestBed.createComponent(HostType);

    const debugEl = fixture.debugElement.query(By.directive(componentType));
    if (!debugEl) {
      throw new Error(`Could not find directive or component in the provided template.`);
    }
    componentInstance = debugEl.injector.get(componentType);
  } else {
    await TestBed.configureTestingModule({
      imports: [componentType, ...(options.imports || [])],
      providers: options.providers || [],
    }).compileComponents();

    fixture = TestBed.createComponent(componentType);
    componentInstance = fixture.componentInstance as T;
  }

  if (options.inputs && !options.template) {
    for (const [key, val] of Object.entries(options.inputs)) {
      fixture.componentRef.setInput(key, val);
    }
  }

  if (options.hostProperties && options.template) {
    Object.assign(fixture.componentInstance as object, options.hostProperties);
  }

  // Support for output binding (compatible with EventEmitter and Signal output())
  const outputSubs: OutputRefSubscription[] = [];
  if (options.outputs) {
    for (const key of Object.keys(options.outputs) as Array<keyof T>) {
      const outputProp = componentInstance[key] as
        | { subscribe?: (cb: (event: unknown) => void) => OutputRefSubscription | void }
        | undefined;
      const callback = options.outputs[key] as ((event: unknown) => void) | undefined;
      if (outputProp && typeof outputProp.subscribe === 'function' && callback) {
        const sub = outputProp.subscribe(callback);
        if (sub && typeof sub.unsubscribe === 'function') {
          outputSubs.push(sub);
        }
      }
    }
  }

  if (outputSubs.length > 0) {
    fixture.componentRef.onDestroy(() => {
      for (const sub of outputSubs) {
        sub.unsubscribe();
      }
    });
  }

  if (options.detectInitialChanges !== false) {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  return new RenderResult(fixture, componentInstance);
}
