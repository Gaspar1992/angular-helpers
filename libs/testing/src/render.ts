import {
  ChangeDetectorRef,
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
import {
  TestBed,
  type ComponentFixture,
  type DeferBlockBehavior,
  type DeferBlockState,
  type MetadataOverride,
} from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { registerMountedFixture } from './mounted-fixtures.internal';
import { prettyDOM } from './pretty-dom';
import {
  createQueries,
  type BoundQueries,
  type ByRoleOptions,
  type Matcher,
  type MatcherOptions,
  type SelectorMatcherOptions,
} from './queries';
import { createUserEvent, type UserEvent, type UserEventOptions } from './user-event';
import type { WaitForOptions } from './wait-for';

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

export interface ComponentOverride<T = unknown> {
  /** The child component class whose metadata should be overridden. */
  component: Type<T>;
  /** Angular TestBed metadata override (`add`, `remove`, or `set`) applied to the component. */
  override: MetadataOverride<Component>;
}

export interface ImportOverride {
  /** Standalone components, directives, pipes, or modules to remove from the component's `imports`. */
  remove?: (Type<unknown> | readonly unknown[])[];
  /** Standalone components, directives, pipes, or modules (including `MockComponent` stubs) to add to the component's `imports`. */
  add?: (Type<unknown> | readonly unknown[])[];
  /** Replaces the component's entire `imports` array. Cannot be combined with `add` or `remove`. */
  set?: (Type<unknown> | readonly unknown[])[];
}

export interface RenderOptions<T> {
  imports?: (Type<unknown> | readonly unknown[])[];
  providers?: (Provider | EnvironmentProviders)[];
  /** Overrides component-level providers before compilation (supports `useValue`, `useFactory`, `useClass`, `useExisting`, and class providers). */
  componentProviders?: Provider[];
  /** Applies `TestBed.overrideComponent()` metadata overrides to nested child components. */
  childComponentOverrides?: ComponentOverride[];
  /** Overrides the standalone `imports` of the rendered component (e.g. swapping heavy children with `MockComponent`). */
  importOverrides?: ImportOverride | ImportOverride[];
  inputs?: ComponentInputs<T>;
  outputs?: ComponentOutputs<T>;
  hostProperties?: Record<string, unknown>;
  detectInitialChanges?: boolean;
  template?: string;
  /** Configures how Angular `@defer` blocks behave during tests (`Manual` or `Playthrough`). */
  deferBlockBehavior?: DeferBlockBehavior;
  /** Initial `@defer` block state (for block 0) or ordered states (for blocks `0..n-1`) rendered after initial change detection. */
  deferBlockStates?: DeferBlockState | DeferBlockState[];
  /** Optional timer configuration (`advanceTimers`, `delay`) forwarded to `createUserEvent()`. */
  userEventOptions?: UserEventOptions;
}

export interface RenderTemplateOptions<T = Record<string, unknown>> {
  imports?: (Type<unknown> | readonly unknown[])[];
  providers?: (Provider | EnvironmentProviders)[];
  /** Applies `TestBed.overrideComponent()` metadata overrides to nested child components. */
  childComponentOverrides?: ComponentOverride[];
  hostProperties?: Partial<T>;
  detectInitialChanges?: boolean;
  /** Configures how Angular `@defer` blocks behave during tests (`Manual` or `Playthrough`). */
  deferBlockBehavior?: DeferBlockBehavior;
  /** Initial `@defer` block state (for block 0) or ordered states (for blocks `0..n-1`) rendered after initial change detection. */
  deferBlockStates?: DeferBlockState | DeferBlockState[];
  /** Optional timer configuration (`advanceTimers`, `delay`) forwarded to `createUserEvent()`. */
  userEventOptions?: UserEventOptions;
}

function flattenProviders(providers: readonly Provider[]): Provider[] {
  const flattened: Provider[] = [];
  for (const provider of providers) {
    if (Array.isArray(provider)) {
      flattened.push(...flattenProviders(provider));
    } else {
      flattened.push(provider);
    }
  }
  return flattened;
}

function applyComponentOverrides<T>(componentType: Type<T>, options: RenderOptions<T>): void {
  if (options.componentProviders && options.componentProviders.length > 0) {
    for (const provider of flattenProviders(options.componentProviders)) {
      if (typeof provider === 'object' && provider !== null && 'provide' in provider) {
        if ('useFactory' in provider) {
          TestBed.overrideProvider(provider.provide, {
            useFactory: provider.useFactory,
            deps: provider.deps ?? [],
            ...(provider.multi !== undefined ? { multi: provider.multi } : {}),
          });
        } else if ('useValue' in provider) {
          TestBed.overrideProvider(provider.provide, {
            useValue: provider.useValue,
            ...(provider.multi !== undefined ? { multi: provider.multi } : {}),
          });
        } else {
          TestBed.overrideComponent(componentType, {
            add: { providers: [provider] },
          });
        }
      } else {
        TestBed.overrideComponent(componentType, {
          add: { providers: [provider] },
        });
      }
    }
  }

  if (options.importOverrides) {
    const importOverrides = Array.isArray(options.importOverrides)
      ? options.importOverrides
      : [options.importOverrides];

    for (const importOverride of importOverrides) {
      const metadataOverride: MetadataOverride<Component> = {};
      if (importOverride.set !== undefined) {
        metadataOverride.set = { imports: importOverride.set };
      }
      if (importOverride.remove !== undefined) {
        metadataOverride.remove = { imports: importOverride.remove };
      }
      if (importOverride.add !== undefined) {
        metadataOverride.add = { imports: importOverride.add };
      }
      if (Object.keys(metadataOverride).length > 0) {
        TestBed.overrideComponent(componentType, metadataOverride);
      }
    }
  }

  if (options.childComponentOverrides && options.childComponentOverrides.length > 0) {
    for (const { component, override } of options.childComponentOverrides) {
      TestBed.overrideComponent(component, override);
    }
  }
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

async function applyInitialDeferBlockStates(
  fixture: ComponentFixture<unknown>,
  deferBlockStates: DeferBlockState | DeferBlockState[],
): Promise<void> {
  const states = Array.isArray(deferBlockStates) ? deferBlockStates : [deferBlockStates];
  if (states.length === 0) {
    return;
  }

  const deferBlocks = await fixture.getDeferBlocks();
  for (let index = 0; index < states.length; index++) {
    const deferBlock = deferBlocks[index];
    if (!deferBlock) {
      throw new Error(
        `No @defer block found at index ${index}. Found ${deferBlocks.length} @defer block(s).`,
      );
    }
    await deferBlock.render(states[index]);
  }
  fixture.detectChanges();
  await fixture.whenStable();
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
    userEventOptions?: UserEventOptions,
  ) {
    this.queries = createQueries(this.fixture.nativeElement as Element, () => {
      this.fixture.detectChanges();
    });
    this.user = createUserEvent(this.fixture, userEventOptions);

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

    this.getByDisplayValue = this.getByDisplayValue.bind(this);
    this.queryByDisplayValue = this.queryByDisplayValue.bind(this);
    this.getAllByDisplayValue = this.getAllByDisplayValue.bind(this);
    this.queryAllByDisplayValue = this.queryAllByDisplayValue.bind(this);
    this.findByDisplayValue = this.findByDisplayValue.bind(this);
    this.findAllByDisplayValue = this.findAllByDisplayValue.bind(this);

    this.getByAltText = this.getByAltText.bind(this);
    this.queryByAltText = this.queryByAltText.bind(this);
    this.getAllByAltText = this.getAllByAltText.bind(this);
    this.queryAllByAltText = this.queryAllByAltText.bind(this);
    this.findByAltText = this.findByAltText.bind(this);
    this.findAllByAltText = this.findAllByAltText.bind(this);

    this.getByTitle = this.getByTitle.bind(this);
    this.queryByTitle = this.queryByTitle.bind(this);
    this.getAllByTitle = this.getAllByTitle.bind(this);
    this.queryAllByTitle = this.queryAllByTitle.bind(this);
    this.findByTitle = this.findByTitle.bind(this);
    this.findAllByTitle = this.findAllByTitle.bind(this);

    this.rerender = this.rerender.bind(this);
    this.renderDeferBlock = this.renderDeferBlock.bind(this);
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

  queryAllByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] {
    return this.queries.queryAllByText(text, options);
  }

  queryByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement | null {
    return this.queries.queryByText(text, options);
  }

  getByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement {
    return this.queries.getByText(text, options);
  }

  getAllByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] {
    return this.queries.getAllByText(text, options);
  }

  findByText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return this.queries.findByText(text, options, waitForOptions);
  }

  findAllByText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return this.queries.findAllByText(text, options, waitForOptions);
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

  queryAllByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] {
    return this.queries.queryAllByLabelText(text, options);
  }

  queryByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement | null {
    return this.queries.queryByLabelText(text, options);
  }

  getByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement {
    return this.queries.getByLabelText(text, options);
  }

  getAllByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] {
    return this.queries.getAllByLabelText(text, options);
  }

  findByLabelText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return this.queries.findByLabelText(text, options, waitForOptions);
  }

  findAllByLabelText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return this.queries.findAllByLabelText(text, options, waitForOptions);
  }

  // --- TestId queries ---

  queryAllByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement[] {
    return this.queries.queryAllByTestId(testId, options);
  }

  queryByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement | null {
    return this.queries.queryByTestId(testId, options);
  }

  getByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement {
    return this.queries.getByTestId(testId, options);
  }

  getAllByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement[] {
    return this.queries.getAllByTestId(testId, options);
  }

  findByTestId(
    testId: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return this.queries.findByTestId(testId, options, waitForOptions);
  }

  findAllByTestId(
    testId: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return this.queries.findAllByTestId(testId, options, waitForOptions);
  }

  // --- PlaceholderText queries ---

  queryAllByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return this.queries.queryAllByPlaceholderText(text, options);
  }

  queryByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement | null {
    return this.queries.queryByPlaceholderText(text, options);
  }

  getByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement {
    return this.queries.getByPlaceholderText(text, options);
  }

  getAllByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return this.queries.getAllByPlaceholderText(text, options);
  }

  findByPlaceholderText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return this.queries.findByPlaceholderText(text, options, waitForOptions);
  }

  findAllByPlaceholderText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return this.queries.findAllByPlaceholderText(text, options, waitForOptions);
  }

  // --- DisplayValue queries ---

  queryAllByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement[] {
    return this.queries.queryAllByDisplayValue(value, options);
  }

  queryByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement | null {
    return this.queries.queryByDisplayValue(value, options);
  }

  getByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement {
    return this.queries.getByDisplayValue(value, options);
  }

  getAllByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement[] {
    return this.queries.getAllByDisplayValue(value, options);
  }

  findByDisplayValue(
    value: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return this.queries.findByDisplayValue(value, options, waitForOptions);
  }

  findAllByDisplayValue(
    value: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return this.queries.findAllByDisplayValue(value, options, waitForOptions);
  }

  // --- AltText queries ---

  queryAllByAltText(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return this.queries.queryAllByAltText(text, options);
  }

  queryByAltText(text: Matcher, options?: MatcherOptions): HTMLElement | null {
    return this.queries.queryByAltText(text, options);
  }

  getByAltText(text: Matcher, options?: MatcherOptions): HTMLElement {
    return this.queries.getByAltText(text, options);
  }

  getAllByAltText(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return this.queries.getAllByAltText(text, options);
  }

  findByAltText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return this.queries.findByAltText(text, options, waitForOptions);
  }

  findAllByAltText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return this.queries.findAllByAltText(text, options, waitForOptions);
  }

  // --- Title queries ---

  queryAllByTitle(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return this.queries.queryAllByTitle(text, options);
  }

  queryByTitle(text: Matcher, options?: MatcherOptions): HTMLElement | null {
    return this.queries.queryByTitle(text, options);
  }

  getByTitle(text: Matcher, options?: MatcherOptions): HTMLElement {
    return this.queries.getByTitle(text, options);
  }

  getAllByTitle(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return this.queries.getAllByTitle(text, options);
  }

  findByTitle(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return this.queries.findByTitle(text, options, waitForOptions);
  }

  findAllByTitle(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return this.queries.findAllByTitle(text, options, waitForOptions);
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

  async renderDeferBlock(state: DeferBlockState, deferBlockIndex = 0): Promise<void> {
    const deferBlocks = await this.fixture.getDeferBlocks();
    const deferBlock = deferBlocks[deferBlockIndex];
    if (!deferBlock) {
      throw new Error(
        `No @defer block found at index ${deferBlockIndex}. Found ${deferBlocks.length} @defer block(s).`,
      );
    }
    await deferBlock.render(state);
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
 * A lightweight wrapper over TestBed to render Standalone Components or standalone template strings
 * (for directives, pipes, and host templates) with less boilerplate.
 * Supports setting initial signal inputs, controlling `@defer` blocks, and wrapping in dynamic hosts for `<ng-content>`.
 *
 * @param componentType The standalone component to render.
 * @param options Providers, inputs, `@defer` controls, and optional template string for Host wrapping.
 * @returns A RenderResult containing the fixture, instance, and DOM helpers.
 */
export function render<T>(
  componentType: Type<T>,
  options?: RenderOptions<T>,
): Promise<RenderResult<T>>;
export function render<T = Record<string, unknown>>(
  template: string,
  options?: RenderTemplateOptions<T>,
): Promise<RenderResult<T>>;
export async function render<T = Record<string, unknown>>(
  componentOrTemplate: Type<T> | string,
  options: RenderOptions<T> | RenderTemplateOptions<T> = {},
): Promise<RenderResult<T>> {
  if (typeof componentOrTemplate === 'string') {
    const templateOptions = options as RenderTemplateOptions<T>;

    class DynamicTemplateHostComponent {}
    const decorator = Component({
      template: componentOrTemplate,
      imports: [...(templateOptions.imports || [])],
    });
    const HostType = decorator(DynamicTemplateHostComponent) as Type<unknown>;

    TestBed.configureTestingModule({
      imports: [HostType, ...(templateOptions.imports || [])],
      providers: templateOptions.providers || [],
      ...(templateOptions.deferBlockBehavior !== undefined
        ? { deferBlockBehavior: templateOptions.deferBlockBehavior }
        : {}),
    });

    if (
      templateOptions.childComponentOverrides &&
      templateOptions.childComponentOverrides.length > 0
    ) {
      for (const { component, override } of templateOptions.childComponentOverrides) {
        TestBed.overrideComponent(component, override);
      }
    }

    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(HostType);
    const componentInstance = fixture.componentInstance as T;

    if (templateOptions.hostProperties) {
      Object.assign(componentInstance as object, templateOptions.hostProperties);
    }

    if (templateOptions.detectInitialChanges !== false) {
      fixture.detectChanges();
      await fixture.whenStable();

      if (templateOptions.deferBlockStates !== undefined) {
        await applyInitialDeferBlockStates(fixture, templateOptions.deferBlockStates);
      }
    }

    const hostChangeDetectorRef = fixture.debugElement.injector.get(ChangeDetectorRef);
    const updateHostProperties = (hostProps: ComponentInputs<T>) => {
      Object.assign(componentInstance as object, hostProps);
      hostChangeDetectorRef.markForCheck();
    };

    registerMountedFixture(fixture, templateOptions.detectInitialChanges !== false);

    return new RenderResult(
      fixture,
      componentInstance,
      updateHostProperties,
      templateOptions.userEventOptions,
    );
  }

  const componentType = componentOrTemplate;
  const componentOptions = options as RenderOptions<T>;
  let fixture: ComponentFixture<unknown>;
  let componentInstance: T;
  let updateTemplateInputs: ((inputs: ComponentInputs<T>) => void) | undefined;
  const outputSubs: OutputRefSubscription[] = [];
  let outputsAttached = false;

  if (componentOptions.template) {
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

      if (componentOptions.inputs) {
        for (const [key, val] of Object.entries(componentOptions.inputs)) {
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
      ? bindUnboundTemplateInputs(
          componentOptions.template,
          metadata.selector,
          templateInputBindings,
        )
      : componentOptions.template;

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

        if (componentOptions.outputs && !outputsAttached) {
          outputsAttached = true;
          subscribeOutputs(instance, componentOptions.outputs, outputSubs);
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
      imports: [componentType, BridgeDirectiveType, ...(componentOptions.imports || [])],
    });
    const HostType = decorator(DynamicHostComponent) as Type<unknown>;

    TestBed.configureTestingModule({
      imports: [HostType, ...(componentOptions.imports || [])],
      providers: componentOptions.providers || [],
      ...(componentOptions.deferBlockBehavior !== undefined
        ? { deferBlockBehavior: componentOptions.deferBlockBehavior }
        : {}),
    });

    applyComponentOverrides(componentType, componentOptions);

    await TestBed.compileComponents();

    fixture = TestBed.createComponent(HostType);

    if (componentOptions.hostProperties) {
      Object.assign(fixture.componentInstance as object, componentOptions.hostProperties);
    }

    if (componentOptions.detectInitialChanges !== false) {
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
    TestBed.configureTestingModule({
      imports: [componentType, ...(componentOptions.imports || [])],
      providers: componentOptions.providers || [],
      ...(componentOptions.deferBlockBehavior !== undefined
        ? { deferBlockBehavior: componentOptions.deferBlockBehavior }
        : {}),
    });

    applyComponentOverrides(componentType, componentOptions);

    await TestBed.compileComponents();

    fixture = TestBed.createComponent(componentType);
    componentInstance = fixture.componentInstance as T;

    if (componentOptions.inputs) {
      for (const [key, val] of Object.entries(componentOptions.inputs)) {
        fixture.componentRef.setInput(key, val);
      }
    }
  }

  // Support for output binding (compatible with EventEmitter and Signal output())
  if (componentOptions.outputs && !outputsAttached) {
    subscribeOutputs(componentInstance, componentOptions.outputs, outputSubs);
  }

  if (outputSubs.length > 0) {
    fixture.componentRef.onDestroy(() => {
      for (const sub of outputSubs) {
        sub.unsubscribe();
      }
    });
  }

  if (!componentOptions.template && componentOptions.detectInitialChanges !== false) {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  if (
    componentOptions.deferBlockStates !== undefined &&
    componentOptions.detectInitialChanges !== false
  ) {
    await applyInitialDeferBlockStates(fixture, componentOptions.deferBlockStates);
  }

  registerMountedFixture(fixture, componentOptions.detectInitialChanges !== false);

  return new RenderResult(
    fixture,
    componentInstance,
    updateTemplateInputs,
    componentOptions.userEventOptions,
  );
}
