import {
  Component,
  Directive,
  inject,
  isSignal,
  reflectComponentType,
  signal,
  type EnvironmentProviders,
  type InputSignal,
  type InputSignalWithTransform,
  type ModelSignal,
  type OutputEmitterRef,
  type OutputRef,
  type OutputRefSubscription,
  type Provider,
  type Type,
  type WritableSignal,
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

const HOST_INPUTS_SIGNAL = '__ahRenderInputs__';
const HOST_INPUT_VALUE_FN = '__ahRenderInputValue__';
const BRIDGE_DIRECTIVE_ATTR = 'data-ah-render-bridge';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeSingleQuotedLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function extractBoundInputs(attrs: string): Set<string> {
  const bound = new Set<string>();
  const attrPattern = /(?:^|\s)([^\s=/>]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;
  for (const match of attrs.matchAll(attrPattern)) {
    const rawName = match[1];
    if (!rawName) continue;
    if (rawName.startsWith('(') || rawName.startsWith('on-')) {
      continue;
    }
    if (rawName.startsWith('[(') && rawName.endsWith(')]')) {
      bound.add(rawName.slice(2, -2));
    } else if (rawName.startsWith('[') && rawName.endsWith(']')) {
      bound.add(rawName.slice(1, -1));
    } else if (rawName.startsWith('bindon-')) {
      bound.add(rawName.slice(7));
    } else if (rawName.startsWith('bind-')) {
      bound.add(rawName.slice(5));
    } else {
      bound.add(rawName);
    }
  }
  return bound;
}

function bindUnboundTemplateInputs(
  template: string,
  selector: string,
  inputBindings: ReadonlyArray<{ propName: string; templateName: string }>,
): string {
  let updatedTemplate = template;
  const selectorParts = selector
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  for (const part of selectorParts) {
    const tagOnlyMatch = /^([a-zA-Z][\w-]*)$/.exec(part);
    const attrOnlyMatch = /^\[([a-zA-Z][\w-]*)\]$/.exec(part);
    const tagWithAttrMatch = /^([a-zA-Z][\w-]*)\[([a-zA-Z][\w-]*)\]$/.exec(part);

    const tagPattern = tagOnlyMatch
      ? escapeRegExp(tagOnlyMatch[1])
      : tagWithAttrMatch
        ? escapeRegExp(tagWithAttrMatch[1])
        : attrOnlyMatch
          ? '[a-zA-Z][\\w-]*'
          : null;
    const requiredAttr = tagWithAttrMatch?.[2] ?? attrOnlyMatch?.[1] ?? null;

    if (!tagPattern) {
      continue;
    }

    const openTagRegex = new RegExp(
      `(<${tagPattern})(?=[\\s/>])((?:"[^"]*"|'[^']*'|\\/(?!>)|[^/>"'])*)(\\/?>)`,
      'g',
    );

    updatedTemplate = updatedTemplate.replace(
      openTagRegex,
      (fullMatch, open: string, attrs: string, close: string) => {
        const existingBindings = extractBoundInputs(attrs);
        if (requiredAttr && !existingBindings.has(requiredAttr)) {
          return fullMatch;
        }

        const missingBindings: string[] = [];
        if (!existingBindings.has(BRIDGE_DIRECTIVE_ATTR)) {
          missingBindings.push(BRIDGE_DIRECTIVE_ATTR);
        }
        for (const { propName, templateName } of inputBindings) {
          if (!existingBindings.has(templateName)) {
            const escapedKey = escapeSingleQuotedLiteral(propName);
            missingBindings.push(`[${templateName}]="${HOST_INPUT_VALUE_FN}('${escapedKey}')"`);
          }
        }

        if (missingBindings.length === 0) {
          return fullMatch;
        }

        const trimmedAttrs = attrs.trimEnd();
        const closing = close === '/>' ? ' />' : '>';
        return `${open}${trimmedAttrs} ${missingBindings.join(' ')}${closing}`;
      },
    );
  }

  return updatedTemplate;
}

function subscribeOutputs<T>(
  componentInstance: T,
  outputs: ComponentOutputs<T>,
  outputSubs: OutputRefSubscription[],
): void {
  for (const key of Object.keys(outputs) as Array<keyof T>) {
    const outputProp = componentInstance[key] as
      | { subscribe?: (cb: (event: unknown) => void) => OutputRefSubscription | void }
      | undefined;
    const callback = outputs[key] as ((event: unknown) => void) | undefined;
    if (outputProp && typeof outputProp.subscribe === 'function' && callback) {
      const sub = outputProp.subscribe(callback);
      if (sub && typeof sub.unsubscribe === 'function') {
        outputSubs.push(sub);
      }
    }
  }
}

export class RenderResult<T> implements BoundQueries {
  readonly user: UserEvent;
  private readonly queries: BoundQueries;
  constructor(
    public fixture: ComponentFixture<unknown>,
    public component: T,
    private readonly updateInputs?: (inputs: ComponentInputs<T>) => void,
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
    if (this.updateInputs) {
      this.updateInputs(inputs);
    } else {
      for (const [key, val] of Object.entries(inputs)) {
        this.fixture.componentRef.setInput(key, val);
      }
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
  let updateTemplateInputs: ((inputs: ComponentInputs<T>) => void) | undefined;
  const outputSubs: OutputRefSubscription[] = [];
  let outputsAttached = false;

  if (options.template) {
    const metadata = reflectComponentType(componentType);
    const inputKeyToPropName = new Map<string, string>();
    const initialBridgedInputs: Record<string, unknown> = {};
    const defaultInputValues: Record<string, unknown> = {};
    const templateInputBindings: Array<{ propName: string; templateName: string }> = [];

    if (metadata) {
      const addedProps = new Set<string>();
      for (const inputMeta of metadata.inputs) {
        inputKeyToPropName.set(inputMeta.propName, inputMeta.propName);
        inputKeyToPropName.set(inputMeta.templateName, inputMeta.propName);
        if (!addedProps.has(inputMeta.propName)) {
          addedProps.add(inputMeta.propName);
          templateInputBindings.push({
            propName: inputMeta.propName,
            templateName: inputMeta.templateName,
          });
        }
      }

      if (options.inputs) {
        for (const [key, val] of Object.entries(options.inputs)) {
          const matchedInput = metadata.inputs.find(
            (inputMeta) => inputMeta.propName === key || inputMeta.templateName === key,
          );
          if (matchedInput) {
            initialBridgedInputs[matchedInput.propName] = val;
          }
        }
      }
    }

    const hostInputsSignal: WritableSignal<Record<string, unknown>> =
      signal<Record<string, unknown>>(initialBridgedInputs);

    const resolvedTemplate = metadata
      ? bindUnboundTemplateInputs(options.template, metadata.selector, templateInputBindings)
      : options.template;

    class TemplateBridgeDirective {
      constructor() {
        const instance = inject(componentType, { self: true, optional: true });
        if (!instance) {
          return;
        }

        for (const { propName } of templateInputBindings) {
          if (!Object.prototype.hasOwnProperty.call(defaultInputValues, propName)) {
            try {
              const rawValue = (instance as Record<string, unknown>)[propName];
              defaultInputValues[propName] = isSignal(rawValue) ? rawValue() : rawValue;
            } catch {
              // Guard against unset input.required() signals or throwing getters during seeding
            }
          }
        }

        if (options.outputs && !outputsAttached) {
          outputsAttached = true;
          subscribeOutputs(instance, options.outputs, outputSubs);
        }
      }
    }
    const BridgeDirectiveType = Directive({
      selector: `[${BRIDGE_DIRECTIVE_ATTR}]`,
    })(TemplateBridgeDirective) as Type<unknown>;

    // Generate a dynamic HostComponent to allow testing <ng-content> projections natively
    class DynamicHostComponent {
      readonly [HOST_INPUTS_SIGNAL] = hostInputsSignal;

      [HOST_INPUT_VALUE_FN](propName: string): unknown {
        const inputs = this[HOST_INPUTS_SIGNAL]();
        if (Object.prototype.hasOwnProperty.call(inputs, propName)) {
          return inputs[propName];
        }
        return defaultInputValues[propName];
      }
    }
    const decorator = Component({
      template: resolvedTemplate,
      imports: [componentType, BridgeDirectiveType, ...(options.imports || [])],
    });
    const HostType = decorator(DynamicHostComponent) as Type<unknown>;

    await TestBed.configureTestingModule({
      imports: [HostType, ...(options.imports || [])],
      providers: options.providers || [],
    }).compileComponents();

    fixture = TestBed.createComponent(HostType);

    if (options.hostProperties) {
      Object.assign(fixture.componentInstance as object, options.hostProperties);
    }

    if (options.detectInitialChanges !== false) {
      fixture.detectChanges();
      await fixture.whenStable();
    }

    const debugEl = fixture.debugElement.query(By.directive(componentType));
    if (!debugEl) {
      throw new Error(`Could not find directive or component in the provided template.`);
    }
    componentInstance = debugEl.injector.get(componentType);

    updateTemplateInputs = (inputs: ComponentInputs<T>) => {
      hostInputsSignal.update((current) => {
        const next = { ...current };
        for (const [key, val] of Object.entries(inputs)) {
          const propName = inputKeyToPropName.get(key) ?? key;
          next[propName] = val;
        }
        return next;
      });
    };
  } else {
    await TestBed.configureTestingModule({
      imports: [componentType, ...(options.imports || [])],
      providers: options.providers || [],
    }).compileComponents();

    fixture = TestBed.createComponent(componentType);
    componentInstance = fixture.componentInstance as T;

    if (options.inputs) {
      for (const [key, val] of Object.entries(options.inputs)) {
        fixture.componentRef.setInput(key, val);
      }
    }
  }

  // Support for output binding (compatible with EventEmitter and Signal output())
  if (options.outputs && !outputsAttached) {
    subscribeOutputs(componentInstance, options.outputs, outputSubs);
  }

  if (outputSubs.length > 0) {
    fixture.componentRef.onDestroy(() => {
      for (const sub of outputSubs) {
        sub.unsubscribe();
      }
    });
  }

  if (!options.template && options.detectInitialChanges !== false) {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  return new RenderResult(fixture, componentInstance, updateTemplateInputs);
}
