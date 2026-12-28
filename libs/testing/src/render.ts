import {
  Component,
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
import { waitFor, type WaitForOptions } from './wait-for';

export interface ByRoleOptions {
  name?: string | RegExp;
}

const IMPLICIT_ROLE_SELECTORS: Record<string, string> = {
  button:
    'button, input[type="button"], input[type="submit"], input[type="reset"], [role="button"]',
  link: 'a[href], [role="link"]',
  textbox:
    'input:not([type]), input[type="text"], input[type="email"], input[type="search"], input[type="tel"], input[type="url"], textarea, [role="textbox"]',
  checkbox: 'input[type="checkbox"], [role="checkbox"]',
  heading: 'h1, h2, h3, h4, h5, h6, [role="heading"]',
  listitem: 'li, [role="listitem"]',
  list: 'ul, ol, [role="list"]',
  option: 'option, [role="option"]',
  radio: 'input[type="radio"], [role="radio"]',
  combobox: 'select:not([multiple]), [role="combobox"]',
  dialog: 'dialog, [role="dialog"]',
  alert: '[role="alert"]',
  img: 'img, [role="img"]',
};

function escapeCssIdentifier(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(value)
    : value.replace(/([^\w-])/g, '\\$1');
}

function getAccessibleNameCandidate(el: HTMLElement): string | null {
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel !== null) {
    return ariaLabel;
  }
  if (el.tagName === 'IMG') {
    return el.getAttribute('alt');
  }
  if (
    el.tagName === 'INPUT' &&
    ['button', 'submit', 'reset'].includes((el as HTMLInputElement).type)
  ) {
    return (el as HTMLInputElement).value;
  }
  return el.textContent;
}

function matchesExactOrRegExp(
  content: string | null | undefined,
  matcher: string | RegExp,
): boolean {
  const normalized = (content ?? '').trim();
  return typeof matcher === 'string' ? normalized === matcher : matcher.test(normalized);
}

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

function matchesText(content: string | null | undefined, matcher: string | RegExp): boolean {
  const normalized = (content ?? '').trim();
  return typeof matcher === 'string' ? normalized.includes(matcher) : matcher.test(normalized);
}

const HOST_INPUTS_SIGNAL = '__ahRenderInputs__';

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
  if (inputBindings.length === 0) {
    return template;
  }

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
        for (const { propName, templateName } of inputBindings) {
          if (!existingBindings.has(templateName)) {
            const escapedKey = escapeSingleQuotedLiteral(propName);
            missingBindings.push(`[${templateName}]="${HOST_INPUTS_SIGNAL}()['${escapedKey}']"`);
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

export class RenderResult<T> {
  constructor(
    public fixture: ComponentFixture<unknown>,
    public component: T,
    private readonly updateInputs?: (inputs: ComponentInputs<T>) => void,
  ) {
    this.query = this.query.bind(this);
    this.queryAll = this.queryAll.bind(this);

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

  // --- Text queries ---

  queryAllByText(text: string | RegExp): HTMLElement[] {
    const root = this.fixture.nativeElement as HTMLElement;
    const all = Array.from(root.querySelectorAll<HTMLElement>('*'));
    return all.filter((el) => {
      if (el.children.length > 0) {
        const directText = Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent ?? '')
          .join(' ');
        return matchesText(directText, text);
      }
      return matchesText(el.textContent, text);
    });
  }

  queryByText(text: string | RegExp): HTMLElement | null {
    return this.queryAllByText(text)[0] ?? null;
  }

  getByText(text: string | RegExp): HTMLElement {
    const match = this.queryByText(text);
    if (!match) {
      throw new Error(`Unable to find element with text: ${String(text)}`);
    }
    return match;
  }

  getAllByText(text: string | RegExp): HTMLElement[] {
    const matches = this.queryAllByText(text);
    if (matches.length === 0) {
      throw new Error(`Unable to find any elements with text: ${String(text)}`);
    }
    return matches;
  }

  findByText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return waitFor(() => {
      this.fixture.detectChanges();
      return this.getByText(text);
    }, options);
  }

  findAllByText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return waitFor(() => {
      this.fixture.detectChanges();
      return this.getAllByText(text);
    }, options);
  }

  // --- Role queries ---

  queryAllByRole(role: string, options?: ByRoleOptions): HTMLElement[] {
    const root = this.fixture.nativeElement as HTMLElement;
    const selector = IMPLICIT_ROLE_SELECTORS[role] ?? `[role="${escapeCssIdentifier(role)}"]`;
    const candidates = Array.from(root.querySelectorAll<HTMLElement>(selector));
    if (options?.name !== undefined) {
      const targetName = options.name;
      return candidates.filter((el) => matchesText(getAccessibleNameCandidate(el), targetName));
    }
    return candidates;
  }

  queryByRole(role: string, options?: ByRoleOptions): HTMLElement | null {
    return this.queryAllByRole(role, options)[0] ?? null;
  }

  getByRole(role: string, options?: ByRoleOptions): HTMLElement {
    const match = this.queryByRole(role, options);
    if (!match) {
      throw new Error(
        `Unable to find element with role "${role}"${options?.name ? ` and name "${String(options.name)}"` : ''}`,
      );
    }
    return match;
  }

  getAllByRole(role: string, options?: ByRoleOptions): HTMLElement[] {
    const matches = this.queryAllByRole(role, options);
    if (matches.length === 0) {
      throw new Error(
        `Unable to find any elements with role "${role}"${options?.name ? ` and name "${String(options.name)}"` : ''}`,
      );
    }
    return matches;
  }

  findByRole(
    role: string,
    options?: ByRoleOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return waitFor(() => {
      this.fixture.detectChanges();
      return this.getByRole(role, options);
    }, waitForOptions);
  }

  findAllByRole(
    role: string,
    options?: ByRoleOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return waitFor(() => {
      this.fixture.detectChanges();
      return this.getAllByRole(role, options);
    }, waitForOptions);
  }

  // --- LabelText queries ---

  queryAllByLabelText(text: string | RegExp): HTMLElement[] {
    const root = this.fixture.nativeElement as HTMLElement;
    const matches = new Set<HTMLElement>();

    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[aria-label]'))) {
      if (matchesText(el.getAttribute('aria-label'), text)) {
        matches.add(el);
      }
    }

    const labels = Array.from(root.querySelectorAll<HTMLLabelElement>('label'));
    for (const label of labels) {
      if (!matchesText(label.textContent, text)) continue;
      if (label.htmlFor) {
        const escapedId = escapeCssIdentifier(label.htmlFor);
        const target = root.querySelector<HTMLElement>(`#${escapedId}`);
        if (target) {
          matches.add(target);
          continue;
        }
      }
      const nested = label.querySelector<HTMLElement>('input, textarea, select');
      if (nested) {
        matches.add(nested);
      }
    }

    return Array.from(matches);
  }

  queryByLabelText(text: string | RegExp): HTMLElement | null {
    return this.queryAllByLabelText(text)[0] ?? null;
  }

  getByLabelText(text: string | RegExp): HTMLElement {
    const match = this.queryByLabelText(text);
    if (!match) {
      throw new Error(`Unable to find form control with label: ${String(text)}`);
    }
    return match;
  }

  getAllByLabelText(text: string | RegExp): HTMLElement[] {
    const matches = this.queryAllByLabelText(text);
    if (matches.length === 0) {
      throw new Error(`Unable to find any form controls with label: ${String(text)}`);
    }
    return matches;
  }

  findByLabelText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return waitFor(() => {
      this.fixture.detectChanges();
      return this.getByLabelText(text);
    }, options);
  }

  findAllByLabelText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return waitFor(() => {
      this.fixture.detectChanges();
      return this.getAllByLabelText(text);
    }, options);
  }

  // --- TestId queries ---

  queryAllByTestId(testId: string | RegExp): HTMLElement[] {
    const root = this.fixture.nativeElement as HTMLElement;
    return Array.from(root.querySelectorAll<HTMLElement>('[data-testid]')).filter((el) =>
      matchesExactOrRegExp(el.getAttribute('data-testid'), testId),
    );
  }

  queryByTestId(testId: string | RegExp): HTMLElement | null {
    return this.queryAllByTestId(testId)[0] ?? null;
  }

  getByTestId(testId: string | RegExp): HTMLElement {
    const match = this.queryByTestId(testId);
    if (!match) {
      throw new Error(`Unable to find element with data-testid: ${String(testId)}`);
    }
    return match;
  }

  getAllByTestId(testId: string | RegExp): HTMLElement[] {
    const matches = this.queryAllByTestId(testId);
    if (matches.length === 0) {
      throw new Error(`Unable to find any elements with data-testid: ${String(testId)}`);
    }
    return matches;
  }

  findByTestId(testId: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return waitFor(() => {
      this.fixture.detectChanges();
      return this.getByTestId(testId);
    }, options);
  }

  findAllByTestId(testId: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return waitFor(() => {
      this.fixture.detectChanges();
      return this.getAllByTestId(testId);
    }, options);
  }

  // --- PlaceholderText queries ---

  queryAllByPlaceholderText(text: string | RegExp): HTMLElement[] {
    const root = this.fixture.nativeElement as HTMLElement;
    return Array.from(root.querySelectorAll<HTMLElement>('[placeholder]')).filter((el) =>
      matchesText(el.getAttribute('placeholder'), text),
    );
  }

  queryByPlaceholderText(text: string | RegExp): HTMLElement | null {
    return this.queryAllByPlaceholderText(text)[0] ?? null;
  }

  getByPlaceholderText(text: string | RegExp): HTMLElement {
    const match = this.queryByPlaceholderText(text);
    if (!match) {
      throw new Error(`Unable to find element with placeholder text: ${String(text)}`);
    }
    return match;
  }

  getAllByPlaceholderText(text: string | RegExp): HTMLElement[] {
    const matches = this.queryAllByPlaceholderText(text);
    if (matches.length === 0) {
      throw new Error(`Unable to find any elements with placeholder text: ${String(text)}`);
    }
    return matches;
  }

  findByPlaceholderText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return waitFor(() => {
      this.fixture.detectChanges();
      return this.getByPlaceholderText(text);
    }, options);
  }

  findAllByPlaceholderText(
    text: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return waitFor(() => {
      this.fixture.detectChanges();
      return this.getAllByPlaceholderText(text);
    }, options);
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

  if (options.template) {
    const metadata = reflectComponentType(componentType);
    const inputKeyToPropName = new Map<string, string>();
    const initialBridgedInputs: Record<string, unknown> = {};
    const templateInputBindings: Array<{ propName: string; templateName: string }> = [];

    if (metadata) {
      for (const inputMeta of metadata.inputs) {
        inputKeyToPropName.set(inputMeta.propName, inputMeta.propName);
        inputKeyToPropName.set(inputMeta.templateName, inputMeta.propName);
      }

      if (options.inputs) {
        const addedProps = new Set<string>();
        for (const [key, val] of Object.entries(options.inputs)) {
          const matchedInput = metadata.inputs.find(
            (inputMeta) => inputMeta.propName === key || inputMeta.templateName === key,
          );
          if (matchedInput) {
            initialBridgedInputs[matchedInput.propName] = val;
            if (!addedProps.has(matchedInput.propName)) {
              addedProps.add(matchedInput.propName);
              templateInputBindings.push({
                propName: matchedInput.propName,
                templateName: matchedInput.templateName,
              });
            }
          }
        }
      }
    }

    const hostInputsSignal: WritableSignal<Record<string, unknown>> =
      signal<Record<string, unknown>>(initialBridgedInputs);

    const resolvedTemplate = metadata
      ? bindUnboundTemplateInputs(options.template, metadata.selector, templateInputBindings)
      : options.template;

    // Generate a dynamic HostComponent to allow testing <ng-content> projections natively
    class DynamicHostComponent {
      readonly [HOST_INPUTS_SIGNAL] = hostInputsSignal;
    }
    const decorator = Component({
      template: resolvedTemplate,
      imports: [componentType, ...(options.imports || [])],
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

  if (!options.template && options.detectInitialChanges !== false) {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  return new RenderResult(fixture, componentInstance, updateTemplateInputs);
}
