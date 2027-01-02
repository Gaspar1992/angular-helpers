import {
  createRoleQueryContext,
  escapeCssIdentifier,
  getAccessibleDescription,
  getAccessibleNameCandidate,
  getBusyState,
  getCheckedState,
  getCurrentState,
  getHeadingLevel,
  getLabelTextExcludingControls,
  getSelectedState,
  getValueMax,
  getValueMin,
  getValueNow,
  isHiddenElement,
  matchesExplicitRoleTokens,
  normalizeCurrentOption,
  parseAriaBoolean,
  ROLE_DEFINITIONS,
  type RoleDefinition,
  type RoleQueryContext,
} from './dom-a11y.internal';
import { defaultEventWrapper } from './mounted-fixtures.internal';
import { prettyDOM } from './pretty-dom';
import { waitFor, type WaitForOptions } from './wait-for';

export type MatcherFunction = (content: string, element: Element | null) => boolean;

export type Matcher = MatcherFunction | RegExp | number | string;

export type NormalizerFn = (text: string) => string;

export interface NormalizerOptions {
  /** Whether to trim leading and trailing whitespace. Defaults to `true`. */
  trim?: boolean;
  /** Whether to collapse consecutive whitespace characters into a single space. Defaults to `true`. */
  collapseWhitespace?: boolean;
}

export interface MatcherOptions {
  /** Whether string matchers require an exact match (`true`) or case-insensitive substring match (`false`). Defaults to `true`. */
  exact?: boolean;
  /** Custom text normalizer applied before matching. Overrides `trim` and `collapseWhitespace`. */
  normalizer?: NormalizerFn;
  /** Passed to `getDefaultNormalizer()` when `normalizer` is not provided. Defaults to `true`. */
  trim?: boolean;
  /** Passed to `getDefaultNormalizer()` when `normalizer` is not provided. Defaults to `true`. */
  collapseWhitespace?: boolean;
  /** Suppress query suggestions for a specific query (kept for `@testing-library/dom` parity). */
  suggest?: boolean;
}

export interface SelectorMatcherOptions extends MatcherOptions {
  /** CSS selector used to filter candidate elements. Defaults to `'*'`. */
  selector?: string;
  /** CSS selector for elements to ignore, or `false` to disable ignoring. Defaults to `getConfig().defaultIgnore`. */
  ignore?: string | boolean;
}

export interface TestingConfig {
  /** HTML attribute used by `*ByTestId` queries. Defaults to `'data-testid'`. */
  testIdAttribute: string;
  /** Default CSS selector ignored by text queries. Defaults to `'script, style'`. */
  defaultIgnore: string;
  /** Factory that builds the `Error` thrown when a query fails. */
  getElementError: (message: string | null, container: Element) => Error;
  /** Wraps DOM event dispatch in `fireEvent()`. Defaults to running the callback and syncing change detection across mounted fixtures. */
  eventWrapper: <T>(callback: () => T) => T;
}

export type TestingConfigUpdate =
  | Partial<TestingConfig>
  | ((existingConfig: TestingConfig) => Partial<TestingConfig>);

const DEFAULT_CONFIG: TestingConfig = {
  testIdAttribute: 'data-testid',
  defaultIgnore: 'script, style',
  getElementError: (message: string | null, container: Element): Error => {
    const snapshot = prettyDOM(container);
    const baseMessage = message ?? 'Unable to find element';
    return new Error(snapshot ? `${baseMessage}\n\n${snapshot}` : baseMessage);
  },
  eventWrapper: defaultEventWrapper,
};

let config: TestingConfig = { ...DEFAULT_CONFIG };

/**
 * Returns a copy of the active global testing configuration.
 */
export function getConfig(): TestingConfig {
  return { ...config };
}

/**
 * Updates global testing configuration (such as `testIdAttribute`, `defaultIgnore`, or `getElementError`).
 * Accepts either a partial config object or an updater function receiving the current config.
 */
export function configure(newConfig: TestingConfigUpdate): void {
  const patch = typeof newConfig === 'function' ? newConfig(getConfig()) : newConfig;
  config = {
    ...config,
    ...patch,
  };
}

/**
 * Returns the default text normalizer function used by query matchers.
 *
 * @param options Controls whitespace trimming and collapsing (both default to `true`).
 */
export function getDefaultNormalizer({
  trim = true,
  collapseWhitespace = true,
}: NormalizerOptions = {}): NormalizerFn {
  return (text: string): string => {
    let normalizedText = text;
    normalizedText = trim ? normalizedText.trim() : normalizedText;
    normalizedText = collapseWhitespace ? normalizedText.replace(/\s+/g, ' ') : normalizedText;
    return normalizedText;
  };
}

export interface ByRoleValueOptions {
  min?: number;
  max?: number;
  now?: number;
  text?: Matcher;
}

export interface ByRoleOptions {
  name?: Matcher;
  description?: Matcher;
  hidden?: boolean;
  checked?: boolean;
  selected?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  current?: boolean | string;
  busy?: boolean;
  level?: number;
  value?: ByRoleValueOptions;
  queryFallbacks?: boolean;
}

export interface BoundQueries {
  queryAllByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[];
  queryByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement | null;
  getByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement;
  getAllByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[];
  findByText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement>;
  findAllByText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]>;

  queryAllByRole(role: string, options?: ByRoleOptions): HTMLElement[];
  queryByRole(role: string, options?: ByRoleOptions): HTMLElement | null;
  getByRole(role: string, options?: ByRoleOptions): HTMLElement;
  getAllByRole(role: string, options?: ByRoleOptions): HTMLElement[];
  findByRole(
    role: string,
    options?: ByRoleOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement>;
  findAllByRole(
    role: string,
    options?: ByRoleOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]>;

  queryAllByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[];
  queryByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement | null;
  getByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement;
  getAllByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[];
  findByLabelText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement>;
  findAllByLabelText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]>;

  queryAllByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement[];
  queryByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement | null;
  getByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement;
  getAllByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement[];
  findByTestId(
    testId: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement>;
  findAllByTestId(
    testId: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]>;

  queryAllByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement[];
  queryByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement | null;
  getByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement;
  getAllByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement[];
  findByPlaceholderText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement>;
  findAllByPlaceholderText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]>;

  queryAllByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement[];
  queryByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement | null;
  getByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement;
  getAllByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement[];
  findByDisplayValue(
    value: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement>;
  findAllByDisplayValue(
    value: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]>;

  queryAllByAltText(text: Matcher, options?: MatcherOptions): HTMLElement[];
  queryByAltText(text: Matcher, options?: MatcherOptions): HTMLElement | null;
  getByAltText(text: Matcher, options?: MatcherOptions): HTMLElement;
  getAllByAltText(text: Matcher, options?: MatcherOptions): HTMLElement[];
  findByAltText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement>;
  findAllByAltText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]>;

  queryAllByTitle(text: Matcher, options?: MatcherOptions): HTMLElement[];
  queryByTitle(text: Matcher, options?: MatcherOptions): HTMLElement | null;
  getByTitle(text: Matcher, options?: MatcherOptions): HTMLElement;
  getAllByTitle(text: Matcher, options?: MatcherOptions): HTMLElement[];
  findByTitle(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement>;
  findAllByTitle(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]>;
}

const WAIT_FOR_OPTION_KEYS: ReadonlySet<string> = new Set([
  'container',
  'timeout',
  'interval',
  'onTimeout',
  'mutationObserverOptions',
]);

function isWaitForOptions(value: unknown): value is WaitForOptions {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((key) => WAIT_FOR_OPTION_KEYS.has(key));
}

function resolveFindOptions<TOptions extends MatcherOptions>(
  optionsOrWaitFor?: TOptions | WaitForOptions,
  waitForOptions?: WaitForOptions,
): { matcherOptions: TOptions | undefined; waitForOptions: WaitForOptions | undefined } {
  if (waitForOptions !== undefined) {
    return {
      matcherOptions: optionsOrWaitFor as TOptions | undefined,
      waitForOptions,
    };
  }
  if (isWaitForOptions(optionsOrWaitFor)) {
    return {
      matcherOptions: undefined,
      waitForOptions: optionsOrWaitFor,
    };
  }
  return {
    matcherOptions: optionsOrWaitFor as TOptions | undefined,
    waitForOptions: undefined,
  };
}

const DEFAULT_NORMALIZER = getDefaultNormalizer();

function makeNormalizer(options?: MatcherOptions): NormalizerFn {
  if (options?.normalizer) {
    return options.normalizer;
  }
  if (options?.trim === undefined && options?.collapseWhitespace === undefined) {
    return DEFAULT_NORMALIZER;
  }
  return getDefaultNormalizer({
    trim: options.trim,
    collapseWhitespace: options.collapseWhitespace,
  });
}

function matches(
  textToMatch: string | null | undefined,
  node: Element | null,
  matcher: Matcher,
  options?: MatcherOptions,
): boolean {
  if (typeof textToMatch !== 'string') {
    return false;
  }
  const normalizer = makeNormalizer(options);
  const normalizedText = normalizer(textToMatch);

  if (typeof matcher === 'function') {
    return matcher(normalizedText, node);
  }
  if (matcher instanceof RegExp) {
    return matcher.test(normalizedText);
  }
  const matcherText = String(matcher);
  const exact = options?.exact ?? true;
  if (exact) {
    return normalizedText === matcherText;
  }
  return normalizedText.toLowerCase().includes(matcherText.toLowerCase());
}

function resolveIgnoreSelector(ignore?: string | boolean): string | null {
  if (ignore === false) {
    return null;
  }
  if (typeof ignore === 'string') {
    return ignore.trim() ? ignore : null;
  }
  const defaultIgnore = config.defaultIgnore.trim();
  return defaultIgnore ? defaultIgnore : null;
}

function matchesIgnoreSelector(el: Element, ignoreSelector: string | null): boolean {
  if (!ignoreSelector) {
    return false;
  }
  if (ignoreSelector === DEFAULT_CONFIG.defaultIgnore) {
    return el.localName === 'script' || el.localName === 'style';
  }
  return el.matches(ignoreSelector);
}

function getDirectTextContent(el: Element): string {
  let directText = '';
  let hasTextNode = false;
  const childNodes = el.childNodes;
  for (let i = 0; i < childNodes.length; i++) {
    const node = childNodes[i];
    if (node.nodeType === Node.TEXT_NODE) {
      if (hasTextNode) {
        directText += ' ';
      }
      directText += node.textContent ?? '';
      hasTextNode = true;
    }
  }
  return directText;
}

function buildContainerIdIndex(container: Element): Map<string, HTMLElement> {
  const index = new Map<string, HTMLElement>();
  const elementsWithId = container.querySelectorAll<HTMLElement>('[id]');
  for (let i = 0; i < elementsWithId.length; i++) {
    const el = elementsWithId[i];
    const id = el.id;
    if (id && !index.has(id)) {
      index.set(id, el);
    }
  }
  return index;
}

function matchesValueOptions(el: HTMLElement, valueOptions: ByRoleValueOptions): boolean {
  if (valueOptions.now !== undefined && getValueNow(el) !== valueOptions.now) {
    return false;
  }
  if (valueOptions.min !== undefined && getValueMin(el) !== valueOptions.min) {
    return false;
  }
  if (valueOptions.max !== undefined && getValueMax(el) !== valueOptions.max) {
    return false;
  }
  if (valueOptions.text !== undefined) {
    const ariaValueText = el.getAttribute('aria-valuetext');
    if (ariaValueText === null || !matches(ariaValueText, el, valueOptions.text)) {
      return false;
    }
  }
  return true;
}

function isStatefulRegExp(matcher: Matcher): boolean {
  return matcher instanceof RegExp && (matcher.global || matcher.sticky);
}

function matchesRoleOptions(
  el: HTMLElement,
  role: string,
  roleDefinition: RoleDefinition | undefined,
  container: Element,
  context: RoleQueryContext,
  options?: ByRoleOptions,
): boolean {
  const explicitRole = el.getAttribute('role');
  const trimmedExplicitRole = explicitRole?.trim() ?? '';

  if (trimmedExplicitRole.length > 0) {
    if (!matchesExplicitRoleTokens(trimmedExplicitRole, role, options?.queryFallbacks === true)) {
      return false;
    }
  } else if (
    roleDefinition?.implicitPredicate &&
    !roleDefinition.implicitPredicate(el, container, context)
  ) {
    return false;
  }

  if (options?.checked !== undefined && getCheckedState(el) !== options.checked) {
    return false;
  }

  if (options?.selected !== undefined && getSelectedState(el) !== options.selected) {
    return false;
  }

  if (
    options?.pressed !== undefined &&
    parseAriaBoolean(el.getAttribute('aria-pressed')) !== options.pressed
  ) {
    return false;
  }

  if (
    options?.expanded !== undefined &&
    parseAriaBoolean(el.getAttribute('aria-expanded')) !== options.expanded
  ) {
    return false;
  }

  if (
    options?.current !== undefined &&
    getCurrentState(el) !== normalizeCurrentOption(options.current)
  ) {
    return false;
  }

  if (options?.busy !== undefined && getBusyState(el) !== options.busy) {
    return false;
  }

  if (options?.level !== undefined && getHeadingLevel(el) !== options.level) {
    return false;
  }

  if (options?.value !== undefined && !matchesValueOptions(el, options.value)) {
    return false;
  }

  const checkHidden = options?.hidden !== true;
  const nameMatcher = options?.name;
  const descriptionMatcher = options?.description;

  const hasStatefulName = nameMatcher !== undefined && isStatefulRegExp(nameMatcher);
  const hasStatefulDescription =
    descriptionMatcher !== undefined && isStatefulRegExp(descriptionMatcher);

  if (nameMatcher !== undefined && !hasStatefulName) {
    if (!matches(getAccessibleNameCandidate(el, container, context), el, nameMatcher)) {
      return false;
    }
  }

  if (descriptionMatcher !== undefined && !hasStatefulDescription) {
    if (!matches(getAccessibleDescription(el, container, context), el, descriptionMatcher)) {
      return false;
    }
  }

  if (checkHidden && isHiddenElement(el, context)) {
    return false;
  }

  if (
    hasStatefulName &&
    !matches(getAccessibleNameCandidate(el, container, context), el, nameMatcher)
  ) {
    return false;
  }

  if (
    hasStatefulDescription &&
    !matches(getAccessibleDescription(el, container, context), el, descriptionMatcher)
  ) {
    return false;
  }

  return true;
}

function createQueryError(message: string, container: Element): Error {
  return config.getElementError(message, container);
}

/**
 * Internal query engine factory shared by `RenderResult` and `within()`.
 */
const QUERY_NOT_FOUND = new Error('Query match not found');

export function createQueries(container: Element, onPoll?: () => void): BoundQueries {
  const pollQuery = async <TResult, TFound extends TResult = NonNullable<TResult>>(
    query: () => TResult,
    isEmpty: (result: TResult) => boolean,
    getErrorMessage: () => string,
    options?: WaitForOptions,
  ): Promise<TFound> => {
    try {
      return await waitFor(
        () => {
          onPoll?.();
          const result = query();
          if (isEmpty(result)) {
            throw QUERY_NOT_FOUND;
          }
          return result as TFound;
        },
        { container, ...options },
      );
    } catch (error) {
      if (error === QUERY_NOT_FOUND) {
        throw createQueryError(getErrorMessage(), container);
      }
      throw error;
    }
  };

  const selectSingle = (
    matchedElements: HTMLElement[],
    getMultipleErrorMessage: () => string,
  ): HTMLElement | null => {
    if (matchedElements.length > 1) {
      throw createQueryError(getMultipleErrorMessage(), container);
    }
    return matchedElements[0] ?? null;
  };

  const resolveDirectFindOptions = <TOptions>(
    options?: TOptions,
    waitForOptions?: WaitForOptions,
  ): { matcherOptions: TOptions | undefined; waitForOptions: WaitForOptions | undefined } => ({
    matcherOptions: options,
    waitForOptions,
  });

  const buildQueryFamily = <TQuery, TOptions, TFindOptions = TOptions>(familyConfig: {
    findMatches: (
      query: TQuery,
      options: TOptions | undefined,
      maxMatches?: number,
    ) => HTMLElement[];
    getMultipleError: (query: TQuery, options?: TOptions) => string;
    getMissingError: (query: TQuery, options?: TOptions) => string;
    getMissingAllError: (query: TQuery, options?: TOptions) => string;
    resolveOptions: (
      options?: TFindOptions,
      waitForOptions?: WaitForOptions,
    ) => { matcherOptions: TOptions | undefined; waitForOptions: WaitForOptions | undefined };
  }) => {
    const queryAllBy = (query: TQuery, options?: TOptions): HTMLElement[] =>
      familyConfig.findMatches(query, options);

    const queryBy = (query: TQuery, options?: TOptions): HTMLElement | null =>
      selectSingle(familyConfig.findMatches(query, options, 2), () =>
        familyConfig.getMultipleError(query, options),
      );

    const getBy = (query: TQuery, options?: TOptions): HTMLElement => {
      const match = queryBy(query, options);
      if (!match) {
        throw createQueryError(familyConfig.getMissingError(query, options), container);
      }
      return match;
    };

    const getAllBy = (query: TQuery, options?: TOptions): HTMLElement[] => {
      const matchedElements = queryAllBy(query, options);
      if (matchedElements.length === 0) {
        throw createQueryError(familyConfig.getMissingAllError(query, options), container);
      }
      return matchedElements;
    };

    const findBy = (
      query: TQuery,
      options?: TFindOptions,
      waitForOptions?: WaitForOptions,
    ): Promise<HTMLElement> => {
      const resolved = familyConfig.resolveOptions(options, waitForOptions);
      return pollQuery(
        () => queryBy(query, resolved.matcherOptions),
        (match) => match === null,
        () => familyConfig.getMissingError(query, resolved.matcherOptions),
        resolved.waitForOptions,
      );
    };

    const findAllBy = (
      query: TQuery,
      options?: TFindOptions,
      waitForOptions?: WaitForOptions,
    ): Promise<HTMLElement[]> => {
      const resolved = familyConfig.resolveOptions(options, waitForOptions);
      return pollQuery(
        () => queryAllBy(query, resolved.matcherOptions),
        (matchedElements) => matchedElements.length === 0,
        () => familyConfig.getMissingAllError(query, resolved.matcherOptions),
        resolved.waitForOptions,
      );
    };

    return { queryAllBy, queryBy, getBy, getAllBy, findBy, findAllBy };
  };

  // --- Text queries ---

  const findTextMatches = (
    text: Matcher,
    options: SelectorMatcherOptions | undefined,
    maxMatches?: number,
  ): HTMLElement[] => {
    const selector = options?.selector ?? '*';
    const ignoreSelector = resolveIgnoreSelector(options?.ignore);
    const matchedElements: HTMLElement[] = [];

    if (selector === '*' && container.ownerDocument) {
      const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_ELEMENT);
      let current = walker.nextNode() as HTMLElement | null;
      while (current !== null) {
        if (!matchesIgnoreSelector(current, ignoreSelector)) {
          const content =
            current.children.length > 0 ? getDirectTextContent(current) : current.textContent;
          if (matches(content, current, text, options)) {
            matchedElements.push(current);
            if (maxMatches !== undefined && matchedElements.length >= maxMatches) {
              break;
            }
          }
        }
        current = walker.nextNode() as HTMLElement | null;
      }
      return matchedElements;
    }

    const candidates = container.querySelectorAll<HTMLElement>(selector);
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (matchesIgnoreSelector(el, ignoreSelector)) {
        continue;
      }
      const content = el.children.length > 0 ? getDirectTextContent(el) : el.textContent;
      if (matches(content, el, text, options)) {
        matchedElements.push(el);
        if (maxMatches !== undefined && matchedElements.length >= maxMatches) {
          break;
        }
      }
    }
    return matchedElements;
  };

  const textQueries = buildQueryFamily<
    Matcher,
    SelectorMatcherOptions,
    SelectorMatcherOptions | WaitForOptions
  >({
    findMatches: findTextMatches,
    getMultipleError: (text) => `Found multiple elements with text: ${String(text)}`,
    getMissingError: (text) => `Unable to find element with text: ${String(text)}`,
    getMissingAllError: (text) => `Unable to find any elements with text: ${String(text)}`,
    resolveOptions: resolveFindOptions,
  });

  // --- Role queries ---

  const findRoleMatches = (
    role: string,
    options: ByRoleOptions | undefined,
    maxMatches?: number,
  ): HTMLElement[] => {
    const trimmedRole = role.trim();
    if (!trimmedRole) {
      return [];
    }
    const roleDefinition = ROLE_DEFINITIONS[trimmedRole];
    const explicitRoleSelector = `[role~="${escapeCssIdentifier(trimmedRole)}"]`;
    const selector = roleDefinition?.implicitSelector
      ? `${roleDefinition.implicitSelector}, ${explicitRoleSelector}`
      : explicitRoleSelector;
    const candidates = container.querySelectorAll<HTMLElement>(selector);
    const context = createRoleQueryContext();
    const matchedElements: HTMLElement[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (matchesRoleOptions(el, trimmedRole, roleDefinition, container, context, options)) {
        matchedElements.push(el);
        if (maxMatches !== undefined && matchedElements.length >= maxMatches) {
          break;
        }
      }
    }

    return matchedElements;
  };

  const formatRoleDescription = (role: string, options?: ByRoleOptions): string =>
    `role "${role}"${options?.name ? ` and name "${String(options.name)}"` : ''}`;

  const roleQueries = buildQueryFamily<string, ByRoleOptions>({
    findMatches: findRoleMatches,
    getMultipleError: (role, options) =>
      `Found multiple elements with ${formatRoleDescription(role, options)}`,
    getMissingError: (role, options) =>
      `Unable to find element with ${formatRoleDescription(role, options)}`,
    getMissingAllError: (role, options) =>
      `Unable to find any elements with ${formatRoleDescription(role, options)}`,
    resolveOptions: resolveDirectFindOptions,
  });

  // --- LabelText queries ---

  const findLabelTextMatches = (
    text: Matcher,
    options: SelectorMatcherOptions | undefined,
    maxMatches?: number,
  ): HTMLElement[] => {
    const selector = options?.selector ?? '*';
    const ignoreSelector = resolveIgnoreSelector(options?.ignore);
    const matchedSet = new Set<HTMLElement>();
    const matchedElements: HTMLElement[] = [];

    const addMatch = (el: HTMLElement): boolean => {
      if (matchedSet.has(el)) {
        return false;
      }
      if (matchesIgnoreSelector(el, ignoreSelector)) {
        return false;
      }
      if (selector !== '*' && !el.matches(selector)) {
        return false;
      }
      matchedSet.add(el);
      matchedElements.push(el);
      return maxMatches !== undefined && matchedElements.length >= maxMatches;
    };

    const ariaLabeled = container.querySelectorAll<HTMLElement>('[aria-label]');
    for (let i = 0; i < ariaLabeled.length; i++) {
      const el = ariaLabeled[i];
      if (matchesIgnoreSelector(el, ignoreSelector)) {
        continue;
      }
      if (matches(el.getAttribute('aria-label'), el, text, options)) {
        if (addMatch(el)) {
          return matchedElements;
        }
      }
    }

    const labels = container.querySelectorAll<HTMLLabelElement>('label');
    let idIndex: Map<string, HTMLElement> | null = null;

    for (let i = 0; i < labels.length; i++) {
      const label = labels[i];
      if (matchesIgnoreSelector(label, ignoreSelector)) {
        continue;
      }
      const nestedControl =
        label.children.length > 0
          ? label.querySelector<HTMLElement>('input, textarea, select')
          : null;
      const labelText = nestedControl ? getLabelTextExcludingControls(label) : label.textContent;
      if (!matches(labelText, label, text, options)) {
        continue;
      }
      if (label.htmlFor) {
        if (idIndex === null) {
          idIndex = buildContainerIdIndex(container);
        }
        const target = idIndex.get(label.htmlFor);
        if (target) {
          if (addMatch(target)) {
            return matchedElements;
          }
          continue;
        }
      }
      if (nestedControl) {
        if (addMatch(nestedControl)) {
          return matchedElements;
        }
      }
    }

    return matchedElements;
  };

  const labelTextQueries = buildQueryFamily<
    Matcher,
    SelectorMatcherOptions,
    SelectorMatcherOptions | WaitForOptions
  >({
    findMatches: findLabelTextMatches,
    getMultipleError: (text) => `Found multiple form controls with label: ${String(text)}`,
    getMissingError: (text) => `Unable to find form control with label: ${String(text)}`,
    getMissingAllError: (text) => `Unable to find any form controls with label: ${String(text)}`,
    resolveOptions: resolveFindOptions,
  });

  // --- TestId queries ---

  const findTestIdMatches = (
    testId: Matcher,
    options: MatcherOptions | undefined,
    maxMatches?: number,
  ): HTMLElement[] => {
    const attr = config.testIdAttribute;
    const escapedAttr = escapeCssIdentifier(attr);
    const candidates = container.querySelectorAll<HTMLElement>(`[${escapedAttr}]`);
    const matchedElements: HTMLElement[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (matches(el.getAttribute(attr), el, testId, options)) {
        matchedElements.push(el);
        if (maxMatches !== undefined && matchedElements.length >= maxMatches) {
          break;
        }
      }
    }
    return matchedElements;
  };

  const testIdQueries = buildQueryFamily<Matcher, MatcherOptions, MatcherOptions | WaitForOptions>({
    findMatches: findTestIdMatches,
    getMultipleError: (testId) =>
      `Found multiple elements with ${config.testIdAttribute}: ${String(testId)}`,
    getMissingError: (testId) =>
      `Unable to find element with ${config.testIdAttribute}: ${String(testId)}`,
    getMissingAllError: (testId) =>
      `Unable to find any elements with ${config.testIdAttribute}: ${String(testId)}`,
    resolveOptions: resolveFindOptions,
  });

  // --- PlaceholderText queries ---

  const findPlaceholderTextMatches = (
    text: Matcher,
    options: MatcherOptions | undefined,
    maxMatches?: number,
  ): HTMLElement[] => {
    const candidates = container.querySelectorAll<HTMLElement>('[placeholder]');
    const matchedElements: HTMLElement[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (matches(el.getAttribute('placeholder'), el, text, options)) {
        matchedElements.push(el);
        if (maxMatches !== undefined && matchedElements.length >= maxMatches) {
          break;
        }
      }
    }
    return matchedElements;
  };

  const placeholderTextQueries = buildQueryFamily<
    Matcher,
    MatcherOptions,
    MatcherOptions | WaitForOptions
  >({
    findMatches: findPlaceholderTextMatches,
    getMultipleError: (text) => `Found multiple elements with placeholder text: ${String(text)}`,
    getMissingError: (text) => `Unable to find element with placeholder text: ${String(text)}`,
    getMissingAllError: (text) =>
      `Unable to find any elements with placeholder text: ${String(text)}`,
    resolveOptions: resolveFindOptions,
  });

  // --- DisplayValue queries ---

  const findDisplayValueMatches = (
    value: Matcher,
    options: MatcherOptions | undefined,
    maxMatches?: number,
  ): HTMLElement[] => {
    const candidates = container.querySelectorAll<HTMLElement>('input, textarea, select');
    const matchedElements: HTMLElement[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      let isMatch = false;
      if (el.tagName === 'INPUT') {
        const input = el as HTMLInputElement;
        if (input.type !== 'checkbox' && input.type !== 'radio') {
          isMatch = matches(input.value, el, value, options);
        }
      } else if (el.tagName === 'TEXTAREA') {
        isMatch = matches((el as HTMLTextAreaElement).value, el, value, options);
      } else if (el.tagName === 'SELECT') {
        const selectOptions = (el as HTMLSelectElement).options;
        for (let j = 0; j < selectOptions.length; j++) {
          const option = selectOptions[j];
          if (option.selected && matches(option.textContent, el, value, options)) {
            isMatch = true;
            break;
          }
        }
      }
      if (isMatch) {
        matchedElements.push(el);
        if (maxMatches !== undefined && matchedElements.length >= maxMatches) {
          break;
        }
      }
    }
    return matchedElements;
  };

  const displayValueQueries = buildQueryFamily<
    Matcher,
    MatcherOptions,
    MatcherOptions | WaitForOptions
  >({
    findMatches: findDisplayValueMatches,
    getMultipleError: (value) => `Found multiple elements with display value: ${String(value)}`,
    getMissingError: (value) => `Unable to find element with display value: ${String(value)}`,
    getMissingAllError: (value) =>
      `Unable to find any elements with display value: ${String(value)}`,
    resolveOptions: resolveFindOptions,
  });

  // --- AltText queries ---

  const findAltTextMatches = (
    text: Matcher,
    options: MatcherOptions | undefined,
    maxMatches?: number,
  ): HTMLElement[] => {
    const candidates = container.querySelectorAll<HTMLElement>('[alt]');
    const matchedElements: HTMLElement[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      const tag = el.tagName;
      const isAltEligible =
        tag === 'IMG' ||
        tag === 'AREA' ||
        (tag === 'INPUT' && (el as HTMLInputElement).type === 'image') ||
        tag.includes('-');
      if (isAltEligible && matches(el.getAttribute('alt'), el, text, options)) {
        matchedElements.push(el);
        if (maxMatches !== undefined && matchedElements.length >= maxMatches) {
          break;
        }
      }
    }
    return matchedElements;
  };

  const altTextQueries = buildQueryFamily<Matcher, MatcherOptions, MatcherOptions | WaitForOptions>(
    {
      findMatches: findAltTextMatches,
      getMultipleError: (text) => `Found multiple elements with alt text: ${String(text)}`,
      getMissingError: (text) => `Unable to find element with alt text: ${String(text)}`,
      getMissingAllError: (text) => `Unable to find any elements with alt text: ${String(text)}`,
      resolveOptions: resolveFindOptions,
    },
  );

  // --- Title queries ---

  const findTitleMatches = (
    text: Matcher,
    options: MatcherOptions | undefined,
    maxMatches?: number,
  ): HTMLElement[] => {
    const candidates = container.querySelectorAll<HTMLElement>('[title], svg title');
    const matchedElements: HTMLElement[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      let isMatch = false;
      if (el.hasAttribute('title') && matches(el.getAttribute('title'), el, text, options)) {
        isMatch = true;
      } else if (el.tagName.toLowerCase() === 'title' && el.closest('svg') !== null) {
        isMatch = matches(el.textContent, el, text, options);
      }
      if (isMatch) {
        matchedElements.push(el);
        if (maxMatches !== undefined && matchedElements.length >= maxMatches) {
          break;
        }
      }
    }
    return matchedElements;
  };

  const titleQueries = buildQueryFamily<Matcher, MatcherOptions, MatcherOptions | WaitForOptions>({
    findMatches: findTitleMatches,
    getMultipleError: (text) => `Found multiple elements with title: ${String(text)}`,
    getMissingError: (text) => `Unable to find element with title: ${String(text)}`,
    getMissingAllError: (text) => `Unable to find any elements with title: ${String(text)}`,
    resolveOptions: resolveFindOptions,
  });

  return {
    queryAllByText: textQueries.queryAllBy,
    queryByText: textQueries.queryBy,
    getByText: textQueries.getBy,
    getAllByText: textQueries.getAllBy,
    findByText: textQueries.findBy,
    findAllByText: textQueries.findAllBy,
    queryAllByRole: roleQueries.queryAllBy,
    queryByRole: roleQueries.queryBy,
    getByRole: roleQueries.getBy,
    getAllByRole: roleQueries.getAllBy,
    findByRole: roleQueries.findBy,
    findAllByRole: roleQueries.findAllBy,
    queryAllByLabelText: labelTextQueries.queryAllBy,
    queryByLabelText: labelTextQueries.queryBy,
    getByLabelText: labelTextQueries.getBy,
    getAllByLabelText: labelTextQueries.getAllBy,
    findByLabelText: labelTextQueries.findBy,
    findAllByLabelText: labelTextQueries.findAllBy,
    queryAllByTestId: testIdQueries.queryAllBy,
    queryByTestId: testIdQueries.queryBy,
    getByTestId: testIdQueries.getBy,
    getAllByTestId: testIdQueries.getAllBy,
    findByTestId: testIdQueries.findBy,
    findAllByTestId: testIdQueries.findAllBy,
    queryAllByPlaceholderText: placeholderTextQueries.queryAllBy,
    queryByPlaceholderText: placeholderTextQueries.queryBy,
    getByPlaceholderText: placeholderTextQueries.getBy,
    getAllByPlaceholderText: placeholderTextQueries.getAllBy,
    findByPlaceholderText: placeholderTextQueries.findBy,
    findAllByPlaceholderText: placeholderTextQueries.findAllBy,
    queryAllByDisplayValue: displayValueQueries.queryAllBy,
    queryByDisplayValue: displayValueQueries.queryBy,
    getByDisplayValue: displayValueQueries.getBy,
    getAllByDisplayValue: displayValueQueries.getAllBy,
    findByDisplayValue: displayValueQueries.findBy,
    findAllByDisplayValue: displayValueQueries.findAllBy,
    queryAllByAltText: altTextQueries.queryAllBy,
    queryByAltText: altTextQueries.queryBy,
    getByAltText: altTextQueries.getBy,
    getAllByAltText: altTextQueries.getAllBy,
    findByAltText: altTextQueries.findBy,
    findAllByAltText: altTextQueries.findAllBy,
    queryAllByTitle: titleQueries.queryAllBy,
    queryByTitle: titleQueries.queryBy,
    getByTitle: titleQueries.getBy,
    getAllByTitle: titleQueries.getAllBy,
    findByTitle: titleQueries.findBy,
    findAllByTitle: titleQueries.findAllBy,
  };
}

/**
 * Returns all semantic queries (`getBy*`, `queryBy*`, `getAllBy*`, `queryAllBy*`, `findBy*`,
 * `findAllBy*`) scoped strictly to the provided `container` element.
 *
 * @param container The DOM element to scope queries within (e.g. a table row or dialog).
 * @returns Container-scoped query functions.
 */
export function within(container: Element): BoundQueries {
  return createQueries(container);
}
