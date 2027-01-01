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

const SECTIONING_LANDMARK_ANCESTORS = 'article, aside, main, nav, section';

interface RoleDefinition {
  implicitSelector?: string;
  implicitPredicate?: (el: HTMLElement, container: Element, context: RoleQueryContext) => boolean;
}

const VALID_ARIA_ROLES: ReadonlySet<string> = new Set([
  'alert',
  'alertdialog',
  'application',
  'article',
  'banner',
  'blockquote',
  'button',
  'caption',
  'cell',
  'checkbox',
  'code',
  'columnheader',
  'combobox',
  'complementary',
  'contentinfo',
  'definition',
  'deletion',
  'dialog',
  'directory',
  'document',
  'emphasis',
  'feed',
  'figure',
  'form',
  'generic',
  'grid',
  'gridcell',
  'group',
  'heading',
  'img',
  'insertion',
  'link',
  'list',
  'listbox',
  'listitem',
  'log',
  'main',
  'mark',
  'marquee',
  'math',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'meter',
  'navigation',
  'none',
  'note',
  'option',
  'paragraph',
  'presentation',
  'progressbar',
  'radio',
  'radiogroup',
  'region',
  'row',
  'rowgroup',
  'rowheader',
  'scrollbar',
  'search',
  'searchbox',
  'separator',
  'slider',
  'spinbutton',
  'status',
  'strong',
  'subscript',
  'superscript',
  'switch',
  'tab',
  'table',
  'tablist',
  'tabpanel',
  'term',
  'textbox',
  'time',
  'timer',
  'toolbar',
  'tooltip',
  'tree',
  'treegrid',
  'treeitem',
]);

const ARIA_CURRENT_VALUES: ReadonlySet<string> = new Set([
  'page',
  'step',
  'location',
  'date',
  'time',
]);

const ROLE_DEFINITIONS: Record<string, RoleDefinition> = {
  // Core interactive & structural roles
  button: {
    implicitSelector:
      'button, input[type="button"], input[type="submit"], input[type="reset"], input[type="image"]',
  },
  link: { implicitSelector: 'a[href], area[href]' },
  textbox: {
    implicitSelector:
      'input:not([type]), input[type="text"], input[type="email"], input[type="search"], input[type="tel"], input[type="url"], textarea',
  },
  checkbox: { implicitSelector: 'input[type="checkbox"]' },
  heading: { implicitSelector: 'h1, h2, h3, h4, h5, h6' },
  listitem: { implicitSelector: 'li' },
  list: { implicitSelector: 'ul, ol' },
  option: { implicitSelector: 'option' },
  radio: { implicitSelector: 'input[type="radio"]' },
  combobox: { implicitSelector: 'select:not([multiple])' },
  listbox: { implicitSelector: 'select[multiple]' },
  spinbutton: { implicitSelector: 'input[type="number"]' },
  dialog: { implicitSelector: 'dialog' },
  alert: {},
  img: { implicitSelector: 'img' },
  table: { implicitSelector: 'table' },
  row: { implicitSelector: 'tr' },
  cell: { implicitSelector: 'td' },
  columnheader: { implicitSelector: 'th:not([scope="row"]):not([scope="rowgroup"])' },
  rowheader: { implicitSelector: 'th[scope="row"], th[scope="rowgroup"]' },
  rowgroup: { implicitSelector: 'thead, tbody, tfoot' },

  // HTML-AAM landmark roles
  navigation: { implicitSelector: 'nav' },
  main: { implicitSelector: 'main' },
  banner: {
    implicitSelector: 'header',
    implicitPredicate: (el) => !el.parentElement?.closest(SECTIONING_LANDMARK_ANCESTORS),
  },
  contentinfo: {
    implicitSelector: 'footer',
    implicitPredicate: (el) => !el.parentElement?.closest(SECTIONING_LANDMARK_ANCESTORS),
  },
  region: {
    implicitSelector: 'section',
    implicitPredicate: (el, container, context) =>
      hasNonEmptyAccessibleName(el, container, context),
  },
  form: {
    implicitSelector: 'form',
    implicitPredicate: (el, container, context) =>
      hasNonEmptyAccessibleName(el, container, context),
  },
  complementary: { implicitSelector: 'aside' },
  article: { implicitSelector: 'article' },
  search: { implicitSelector: 'search' },

  // Widget & status roles
  progressbar: { implicitSelector: 'progress' },
  slider: { implicitSelector: 'input[type="range"]' },
  status: { implicitSelector: 'output' },
  separator: { implicitSelector: 'hr' },
  meter: { implicitSelector: 'meter' },
  tab: {},
  tablist: {},
  tabpanel: {},
  switch: {},
  alertdialog: {},
  tooltip: {},
  toolbar: {},
  menu: {},
  menuitem: {},
  menubar: {},
  tree: {},
  treeitem: {},
  grid: {},
  gridcell: {},
};

const FORM_CONTROL_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function escapeCssIdentifier(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(value)
    : value.replace(/([^\w-])/g, '\\$1');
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

function getLabelTextExcludingControls(label: Element): string {
  const parts: string[] = [];
  const childNodes = label.childNodes;
  for (let i = 0; i < childNodes.length; i++) {
    const child = childNodes[i];
    if (child.nodeType === Node.TEXT_NODE) {
      const text = (child.textContent ?? '').trim();
      if (text) {
        parts.push(text);
      }
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const childEl = child as Element;
      if (!FORM_CONTROL_TAGS.has(childEl.tagName)) {
        const nested = getLabelTextExcludingControls(childEl);
        if (nested) {
          parts.push(nested);
        }
      }
    }
  }
  return parts.join(' ').trim();
}

interface VisibilityEntry {
  hardHidden: boolean;
  effectiveVisibility: 'visible' | 'hidden';
}

interface RoleQueryContext {
  docLabelsByFor: Map<string, HTMLLabelElement[]> | null;
  containerLabelsByFor: Map<string, HTMLLabelElement[]> | null;
  labelTextCache: Map<HTMLLabelElement, string>;
  visibilityCache: Map<HTMLElement, VisibilityEntry>;
  accessibleNameCache: Map<HTMLElement, string | null>;
  descriptionCache: Map<HTMLElement, string | null>;
  elementByIdCache: Map<string, Element | null>;
}

function createRoleQueryContext(): RoleQueryContext {
  return {
    docLabelsByFor: null,
    containerLabelsByFor: null,
    labelTextCache: new Map(),
    visibilityCache: new Map(),
    accessibleNameCache: new Map(),
    descriptionCache: new Map(),
    elementByIdCache: new Map(),
  };
}

function buildLabelForIndex(root: Document | Element): Map<string, HTMLLabelElement[]> {
  const index = new Map<string, HTMLLabelElement[]>();
  const labels = root.querySelectorAll<HTMLLabelElement>('label[for]');
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    const forAttr = label.getAttribute('for');
    if (!forAttr) continue;
    const existing = index.get(forAttr);
    if (existing) {
      existing.push(label);
    } else {
      index.set(forAttr, [label]);
    }
  }
  return index;
}

function getCachedLabelText(label: HTMLLabelElement, context: RoleQueryContext): string {
  const cached = context.labelTextCache.get(label);
  if (cached !== undefined) {
    return cached;
  }
  const text = getLabelTextExcludingControls(label);
  context.labelTextCache.set(label, text);
  return text;
}

function getAssociatedLabelText(
  el: HTMLElement,
  container: Element,
  context: RoleQueryContext,
): string | null {
  const texts: string[] = [];

  if (el.id) {
    let labels: HTMLLabelElement[] | undefined;
    if (el.ownerDocument) {
      if (context.docLabelsByFor === null) {
        context.docLabelsByFor = buildLabelForIndex(el.ownerDocument);
      }
      labels = context.docLabelsByFor.get(el.id);
    }
    if ((!labels || labels.length === 0) && !container.isConnected) {
      if (context.containerLabelsByFor === null) {
        context.containerLabelsByFor = buildLabelForIndex(container);
      }
      labels = context.containerLabelsByFor.get(el.id);
    }
    if (labels) {
      for (const label of labels) {
        const text = getCachedLabelText(label, context);
        if (text) {
          texts.push(text);
        }
      }
    }
  }

  const wrappingLabel = el.closest('label');
  if (wrappingLabel) {
    const text = getCachedLabelText(wrappingLabel, context);
    if (text && !texts.includes(text)) {
      texts.push(text);
    }
  }

  return texts.length > 0 ? texts.join(' ') : null;
}

function resolveElementById(
  id: string,
  el: HTMLElement,
  container: Element,
  context: RoleQueryContext,
): Element | null {
  if (context.elementByIdCache.has(id)) {
    return context.elementByIdCache.get(id) ?? null;
  }
  const escapedId = escapeCssIdentifier(id);
  const refEl =
    container.querySelector(`#${escapedId}`) ?? el.ownerDocument?.getElementById(id) ?? null;
  context.elementByIdCache.set(id, refEl);
  return refEl;
}

function resolveIdRefListText(
  attrValue: string | null,
  el: HTMLElement,
  container: Element,
  context: RoleQueryContext,
): string | null {
  if (!attrValue) {
    return null;
  }
  const ids = attrValue.trim().split(/\s+/).filter(Boolean);
  const parts: string[] = [];
  for (const id of ids) {
    const refEl = resolveElementById(id, el, container, context);
    const text = refEl?.textContent?.trim();
    if (text) {
      parts.push(text);
    }
  }
  return parts.length > 0 ? parts.join(' ') : null;
}

function computeAccessibleNameCandidate(
  el: HTMLElement,
  container: Element,
  context: RoleQueryContext,
): string | null {
  const labelledByText = resolveIdRefListText(
    el.getAttribute('aria-labelledby'),
    el,
    container,
    context,
  );
  if (labelledByText !== null) {
    return labelledByText;
  }

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel !== null) {
    return ariaLabel;
  }

  if (el.tagName === 'SECTION' || el.tagName === 'FORM') {
    const title = el.getAttribute('title');
    return title !== null ? title : null;
  }

  const associatedLabel = getAssociatedLabelText(el, container, context);
  if (associatedLabel !== null) {
    return associatedLabel;
  }

  if (el.tagName === 'IMG' || el.tagName === 'AREA') {
    return el.getAttribute('alt');
  }
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.type === 'image') {
      return input.getAttribute('alt');
    }
    if (['button', 'submit', 'reset'].includes(input.type)) {
      return input.value;
    }
  }
  return el.textContent;
}

function getAccessibleNameCandidate(
  el: HTMLElement,
  container: Element,
  context: RoleQueryContext,
): string | null {
  if (context.accessibleNameCache.has(el)) {
    return context.accessibleNameCache.get(el) ?? null;
  }
  const name = computeAccessibleNameCandidate(el, container, context);
  context.accessibleNameCache.set(el, name);
  return name;
}

function hasNonEmptyAccessibleName(
  el: HTMLElement,
  container: Element,
  context: RoleQueryContext,
): boolean {
  const name = getAccessibleNameCandidate(el, container, context);
  return name !== null && name.trim().length > 0;
}

function getAccessibleDescription(
  el: HTMLElement,
  container: Element,
  context: RoleQueryContext,
): string | null {
  if (context.descriptionCache.has(el)) {
    return context.descriptionCache.get(el) ?? null;
  }
  let description = resolveIdRefListText(
    el.getAttribute('aria-describedby'),
    el,
    container,
    context,
  );
  if (description === null) {
    const ariaDescription = el.getAttribute('aria-description');
    description = ariaDescription !== null ? ariaDescription : null;
  }
  context.descriptionCache.set(el, description);
  return description;
}

function isDirectlyHardHidden(el: HTMLElement): boolean {
  return (
    el.hasAttribute('hidden') ||
    el.getAttribute('aria-hidden') === 'true' ||
    (el.tagName === 'DIALOG' && !el.hasAttribute('open')) ||
    el.style.display === 'none'
  );
}

function getVisibilityEntry(el: HTMLElement, context: RoleQueryContext): VisibilityEntry {
  const cached = context.visibilityCache.get(el);
  if (cached) {
    return cached;
  }

  const chain: HTMLElement[] = [];
  let current: HTMLElement | null = el;
  let parentEntry: VisibilityEntry | undefined;

  while (current) {
    const existing = context.visibilityCache.get(current);
    if (existing) {
      parentEntry = existing;
      break;
    }
    if (isDirectlyHardHidden(current)) {
      parentEntry = { hardHidden: true, effectiveVisibility: 'hidden' };
      context.visibilityCache.set(current, parentEntry);
      break;
    }
    chain.push(current);
    current = current.parentElement;
  }

  let hardHidden = parentEntry?.hardHidden ?? false;
  let effectiveVisibility: 'visible' | 'hidden' = parentEntry?.effectiveVisibility ?? 'visible';

  for (let i = chain.length - 1; i >= 0; i--) {
    const node = chain[i];
    if (hardHidden) {
      const entry: VisibilityEntry = { hardHidden: true, effectiveVisibility: 'hidden' };
      context.visibilityCache.set(node, entry);
      continue;
    }

    const computed = node.ownerDocument?.defaultView?.getComputedStyle?.(node);
    const display = node.style.display || computed?.display;
    if (display === 'none') {
      hardHidden = true;
      effectiveVisibility = 'hidden';
      const entry: VisibilityEntry = { hardHidden: true, effectiveVisibility: 'hidden' };
      context.visibilityCache.set(node, entry);
      continue;
    }

    const visibility = node.style.visibility || computed?.visibility;
    if (visibility === 'hidden' || visibility === 'collapse') {
      effectiveVisibility = 'hidden';
    } else if (visibility === 'visible') {
      effectiveVisibility = 'visible';
    }

    const entry: VisibilityEntry = { hardHidden: false, effectiveVisibility };
    context.visibilityCache.set(node, entry);
  }

  return context.visibilityCache.get(el) ?? { hardHidden, effectiveVisibility };
}

function isHiddenElement(el: HTMLElement, context: RoleQueryContext): boolean {
  const entry = getVisibilityEntry(el, context);
  return entry.hardHidden || entry.effectiveVisibility === 'hidden';
}

function parseAriaBoolean(value: string | null): boolean | null {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  return null;
}

function getCheckedState(el: HTMLElement): boolean | null {
  if (
    el.tagName === 'INPUT' &&
    ((el as HTMLInputElement).type === 'checkbox' || (el as HTMLInputElement).type === 'radio')
  ) {
    return (el as HTMLInputElement).checked;
  }
  return parseAriaBoolean(el.getAttribute('aria-checked'));
}

function getSelectedState(el: HTMLElement): boolean | null {
  const ariaSelected = parseAriaBoolean(el.getAttribute('aria-selected'));
  if (ariaSelected !== null) {
    return ariaSelected;
  }
  if (el.tagName === 'OPTION') {
    return (el as HTMLOptionElement).selected;
  }
  return null;
}

function getHeadingLevel(el: HTMLElement): number | null {
  const ariaLevel = el.getAttribute('aria-level');
  if (ariaLevel !== null) {
    const parsed = Number.parseInt(ariaLevel, 10);
    return Number.isNaN(parsed) ? null : parsed;
  }
  const match = /^H([1-6])$/.exec(el.tagName);
  return match ? Number.parseInt(match[1], 10) : null;
}

function getCurrentState(el: HTMLElement): boolean | string {
  const attr = el.getAttribute('aria-current');
  if (attr === null || attr === '' || attr === 'false') {
    return false;
  }
  if (attr === 'true') {
    return true;
  }
  if (ARIA_CURRENT_VALUES.has(attr)) {
    return attr;
  }
  return true;
}

function normalizeCurrentOption(expected: boolean | string): boolean | string {
  if (expected === 'false') {
    return false;
  }
  if (expected === 'true') {
    return true;
  }
  return expected;
}

function getBusyState(el: HTMLElement): boolean {
  return el.getAttribute('aria-busy') === 'true';
}

function parseNumericAttr(value: string | null): number | undefined {
  if (value === null || value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function getValueNow(el: HTMLElement): number | undefined {
  const ariaValueNow = parseNumericAttr(el.getAttribute('aria-valuenow'));
  if (ariaValueNow !== undefined) {
    return ariaValueNow;
  }
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.type === 'range' || input.type === 'number') {
      return parseNumericAttr(input.value);
    }
  }
  if (el.tagName === 'PROGRESS') {
    return el.hasAttribute('value') ? (el as HTMLProgressElement).value : undefined;
  }
  if (el.tagName === 'METER') {
    return (el as HTMLMeterElement).value;
  }
  return undefined;
}

function getValueMin(el: HTMLElement): number | undefined {
  const ariaValueMin = parseNumericAttr(el.getAttribute('aria-valuemin'));
  if (ariaValueMin !== undefined) {
    return ariaValueMin;
  }
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.type === 'range') {
      return parseNumericAttr(el.getAttribute('min')) ?? 0;
    }
    if (input.type === 'number') {
      return parseNumericAttr(el.getAttribute('min'));
    }
  }
  if (el.tagName === 'PROGRESS') {
    return 0;
  }
  if (el.tagName === 'METER') {
    return parseNumericAttr(el.getAttribute('min')) ?? 0;
  }
  return undefined;
}

function getValueMax(el: HTMLElement): number | undefined {
  const ariaValueMax = parseNumericAttr(el.getAttribute('aria-valuemax'));
  if (ariaValueMax !== undefined) {
    return ariaValueMax;
  }
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.type === 'range') {
      return parseNumericAttr(el.getAttribute('max')) ?? 100;
    }
    if (input.type === 'number') {
      return parseNumericAttr(el.getAttribute('max'));
    }
  }
  if (el.tagName === 'PROGRESS') {
    return parseNumericAttr(el.getAttribute('max')) ?? 1;
  }
  if (el.tagName === 'METER') {
    return parseNumericAttr(el.getAttribute('max')) ?? 1;
  }
  return undefined;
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

function matchesExplicitRoleTokens(
  explicitRole: string,
  role: string,
  queryFallbacks: boolean,
): boolean {
  const tokens = explicitRole.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return false;
  }
  const validTokens = tokens.filter((token) => VALID_ARIA_ROLES.has(token));
  const candidateTokens = validTokens.length > 0 ? validTokens : tokens;
  return queryFallbacks ? candidateTokens.includes(role) : candidateTokens[0] === role;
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
  const findSingle = async (
    query: () => HTMLElement | null,
    getErrorMessage: () => string,
    options?: WaitForOptions,
  ): Promise<HTMLElement> => {
    try {
      return await waitFor(
        () => {
          onPoll?.();
          const match = query();
          if (!match) {
            throw QUERY_NOT_FOUND;
          }
          return match;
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

  const findMultiple = async (
    query: () => HTMLElement[],
    getErrorMessage: () => string,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> => {
    try {
      return await waitFor(
        () => {
          onPoll?.();
          const matches = query();
          if (matches.length === 0) {
            throw QUERY_NOT_FOUND;
          }
          return matches;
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

  const queryAllByText = (text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] =>
    findTextMatches(text, options);

  const queryByText = (text: Matcher, options?: SelectorMatcherOptions): HTMLElement | null =>
    selectSingle(
      findTextMatches(text, options, 2),
      () => `Found multiple elements with text: ${String(text)}`,
    );

  const getByText = (text: Matcher, options?: SelectorMatcherOptions): HTMLElement => {
    const match = queryByText(text, options);
    if (!match) {
      throw createQueryError(`Unable to find element with text: ${String(text)}`, container);
    }
    return match;
  };

  const getAllByText = (text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] => {
    const matchedElements = queryAllByText(text, options);
    if (matchedElements.length === 0) {
      throw createQueryError(`Unable to find any elements with text: ${String(text)}`, container);
    }
    return matchedElements;
  };

  const findByText = (
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findSingle(
      () => queryByText(text, resolved.matcherOptions),
      () => `Unable to find element with text: ${String(text)}`,
      resolved.waitForOptions,
    );
  };

  const findAllByText = (
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findMultiple(
      () => queryAllByText(text, resolved.matcherOptions),
      () => `Unable to find any elements with text: ${String(text)}`,
      resolved.waitForOptions,
    );
  };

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

  const queryAllByRole = (role: string, options?: ByRoleOptions): HTMLElement[] =>
    findRoleMatches(role, options);

  const queryByRole = (role: string, options?: ByRoleOptions): HTMLElement | null =>
    selectSingle(
      findRoleMatches(role, options, 2),
      () =>
        `Found multiple elements with role "${role}"${options?.name ? ` and name "${String(options.name)}"` : ''}`,
    );

  const getByRole = (role: string, options?: ByRoleOptions): HTMLElement => {
    const match = queryByRole(role, options);
    if (!match) {
      throw createQueryError(
        `Unable to find element with role "${role}"${options?.name ? ` and name "${String(options.name)}"` : ''}`,
        container,
      );
    }
    return match;
  };

  const getAllByRole = (role: string, options?: ByRoleOptions): HTMLElement[] => {
    const matchedElements = queryAllByRole(role, options);
    if (matchedElements.length === 0) {
      throw createQueryError(
        `Unable to find any elements with role "${role}"${options?.name ? ` and name "${String(options.name)}"` : ''}`,
        container,
      );
    }
    return matchedElements;
  };

  const findByRole = (
    role: string,
    options?: ByRoleOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> =>
    findSingle(
      () => queryByRole(role, options),
      () =>
        `Unable to find element with role "${role}"${options?.name ? ` and name "${String(options.name)}"` : ''}`,
      waitForOptions,
    );

  const findAllByRole = (
    role: string,
    options?: ByRoleOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> =>
    findMultiple(
      () => queryAllByRole(role, options),
      () =>
        `Unable to find any elements with role "${role}"${options?.name ? ` and name "${String(options.name)}"` : ''}`,
      waitForOptions,
    );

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

  const queryAllByLabelText = (text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] =>
    findLabelTextMatches(text, options);

  const queryByLabelText = (text: Matcher, options?: SelectorMatcherOptions): HTMLElement | null =>
    selectSingle(
      findLabelTextMatches(text, options, 2),
      () => `Found multiple form controls with label: ${String(text)}`,
    );

  const getByLabelText = (text: Matcher, options?: SelectorMatcherOptions): HTMLElement => {
    const match = queryByLabelText(text, options);
    if (!match) {
      throw createQueryError(`Unable to find form control with label: ${String(text)}`, container);
    }
    return match;
  };

  const getAllByLabelText = (text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] => {
    const matchedElements = queryAllByLabelText(text, options);
    if (matchedElements.length === 0) {
      throw createQueryError(
        `Unable to find any form controls with label: ${String(text)}`,
        container,
      );
    }
    return matchedElements;
  };

  const findByLabelText = (
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findSingle(
      () => queryByLabelText(text, resolved.matcherOptions),
      () => `Unable to find form control with label: ${String(text)}`,
      resolved.waitForOptions,
    );
  };

  const findAllByLabelText = (
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findMultiple(
      () => queryAllByLabelText(text, resolved.matcherOptions),
      () => `Unable to find any form controls with label: ${String(text)}`,
      resolved.waitForOptions,
    );
  };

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

  const queryAllByTestId = (testId: Matcher, options?: MatcherOptions): HTMLElement[] =>
    findTestIdMatches(testId, options);

  const queryByTestId = (testId: Matcher, options?: MatcherOptions): HTMLElement | null =>
    selectSingle(
      findTestIdMatches(testId, options, 2),
      () => `Found multiple elements with ${config.testIdAttribute}: ${String(testId)}`,
    );

  const getByTestId = (testId: Matcher, options?: MatcherOptions): HTMLElement => {
    const match = queryByTestId(testId, options);
    if (!match) {
      throw createQueryError(
        `Unable to find element with ${config.testIdAttribute}: ${String(testId)}`,
        container,
      );
    }
    return match;
  };

  const getAllByTestId = (testId: Matcher, options?: MatcherOptions): HTMLElement[] => {
    const matchedElements = queryAllByTestId(testId, options);
    if (matchedElements.length === 0) {
      throw createQueryError(
        `Unable to find any elements with ${config.testIdAttribute}: ${String(testId)}`,
        container,
      );
    }
    return matchedElements;
  };

  const findByTestId = (
    testId: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findSingle(
      () => queryByTestId(testId, resolved.matcherOptions),
      () => `Unable to find element with ${config.testIdAttribute}: ${String(testId)}`,
      resolved.waitForOptions,
    );
  };

  const findAllByTestId = (
    testId: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findMultiple(
      () => queryAllByTestId(testId, resolved.matcherOptions),
      () => `Unable to find any elements with ${config.testIdAttribute}: ${String(testId)}`,
      resolved.waitForOptions,
    );
  };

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

  const queryAllByPlaceholderText = (text: Matcher, options?: MatcherOptions): HTMLElement[] =>
    findPlaceholderTextMatches(text, options);

  const queryByPlaceholderText = (text: Matcher, options?: MatcherOptions): HTMLElement | null =>
    selectSingle(
      findPlaceholderTextMatches(text, options, 2),
      () => `Found multiple elements with placeholder text: ${String(text)}`,
    );

  const getByPlaceholderText = (text: Matcher, options?: MatcherOptions): HTMLElement => {
    const match = queryByPlaceholderText(text, options);
    if (!match) {
      throw createQueryError(
        `Unable to find element with placeholder text: ${String(text)}`,
        container,
      );
    }
    return match;
  };

  const getAllByPlaceholderText = (text: Matcher, options?: MatcherOptions): HTMLElement[] => {
    const matchedElements = queryAllByPlaceholderText(text, options);
    if (matchedElements.length === 0) {
      throw createQueryError(
        `Unable to find any elements with placeholder text: ${String(text)}`,
        container,
      );
    }
    return matchedElements;
  };

  const findByPlaceholderText = (
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findSingle(
      () => queryByPlaceholderText(text, resolved.matcherOptions),
      () => `Unable to find element with placeholder text: ${String(text)}`,
      resolved.waitForOptions,
    );
  };

  const findAllByPlaceholderText = (
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findMultiple(
      () => queryAllByPlaceholderText(text, resolved.matcherOptions),
      () => `Unable to find any elements with placeholder text: ${String(text)}`,
      resolved.waitForOptions,
    );
  };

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

  const queryAllByDisplayValue = (value: Matcher, options?: MatcherOptions): HTMLElement[] =>
    findDisplayValueMatches(value, options);

  const queryByDisplayValue = (value: Matcher, options?: MatcherOptions): HTMLElement | null =>
    selectSingle(
      findDisplayValueMatches(value, options, 2),
      () => `Found multiple elements with display value: ${String(value)}`,
    );

  const getByDisplayValue = (value: Matcher, options?: MatcherOptions): HTMLElement => {
    const match = queryByDisplayValue(value, options);
    if (!match) {
      throw createQueryError(
        `Unable to find element with display value: ${String(value)}`,
        container,
      );
    }
    return match;
  };

  const getAllByDisplayValue = (value: Matcher, options?: MatcherOptions): HTMLElement[] => {
    const matchedElements = queryAllByDisplayValue(value, options);
    if (matchedElements.length === 0) {
      throw createQueryError(
        `Unable to find any elements with display value: ${String(value)}`,
        container,
      );
    }
    return matchedElements;
  };

  const findByDisplayValue = (
    value: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findSingle(
      () => queryByDisplayValue(value, resolved.matcherOptions),
      () => `Unable to find element with display value: ${String(value)}`,
      resolved.waitForOptions,
    );
  };

  const findAllByDisplayValue = (
    value: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findMultiple(
      () => queryAllByDisplayValue(value, resolved.matcherOptions),
      () => `Unable to find any elements with display value: ${String(value)}`,
      resolved.waitForOptions,
    );
  };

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

  const queryAllByAltText = (text: Matcher, options?: MatcherOptions): HTMLElement[] =>
    findAltTextMatches(text, options);

  const queryByAltText = (text: Matcher, options?: MatcherOptions): HTMLElement | null =>
    selectSingle(
      findAltTextMatches(text, options, 2),
      () => `Found multiple elements with alt text: ${String(text)}`,
    );

  const getByAltText = (text: Matcher, options?: MatcherOptions): HTMLElement => {
    const match = queryByAltText(text, options);
    if (!match) {
      throw createQueryError(`Unable to find element with alt text: ${String(text)}`, container);
    }
    return match;
  };

  const getAllByAltText = (text: Matcher, options?: MatcherOptions): HTMLElement[] => {
    const matchedElements = queryAllByAltText(text, options);
    if (matchedElements.length === 0) {
      throw createQueryError(
        `Unable to find any elements with alt text: ${String(text)}`,
        container,
      );
    }
    return matchedElements;
  };

  const findByAltText = (
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findSingle(
      () => queryByAltText(text, resolved.matcherOptions),
      () => `Unable to find element with alt text: ${String(text)}`,
      resolved.waitForOptions,
    );
  };

  const findAllByAltText = (
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findMultiple(
      () => queryAllByAltText(text, resolved.matcherOptions),
      () => `Unable to find any elements with alt text: ${String(text)}`,
      resolved.waitForOptions,
    );
  };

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

  const queryAllByTitle = (text: Matcher, options?: MatcherOptions): HTMLElement[] =>
    findTitleMatches(text, options);

  const queryByTitle = (text: Matcher, options?: MatcherOptions): HTMLElement | null =>
    selectSingle(
      findTitleMatches(text, options, 2),
      () => `Found multiple elements with title: ${String(text)}`,
    );

  const getByTitle = (text: Matcher, options?: MatcherOptions): HTMLElement => {
    const match = queryByTitle(text, options);
    if (!match) {
      throw createQueryError(`Unable to find element with title: ${String(text)}`, container);
    }
    return match;
  };

  const getAllByTitle = (text: Matcher, options?: MatcherOptions): HTMLElement[] => {
    const matchedElements = queryAllByTitle(text, options);
    if (matchedElements.length === 0) {
      throw createQueryError(`Unable to find any elements with title: ${String(text)}`, container);
    }
    return matchedElements;
  };

  const findByTitle = (
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findSingle(
      () => queryByTitle(text, resolved.matcherOptions),
      () => `Unable to find element with title: ${String(text)}`,
      resolved.waitForOptions,
    );
  };

  const findAllByTitle = (
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> => {
    const resolved = resolveFindOptions(options, waitForOptions);
    return findMultiple(
      () => queryAllByTitle(text, resolved.matcherOptions),
      () => `Unable to find any elements with title: ${String(text)}`,
      resolved.waitForOptions,
    );
  };

  return {
    queryAllByText,
    queryByText,
    getByText,
    getAllByText,
    findByText,
    findAllByText,
    queryAllByRole,
    queryByRole,
    getByRole,
    getAllByRole,
    findByRole,
    findAllByRole,
    queryAllByLabelText,
    queryByLabelText,
    getByLabelText,
    getAllByLabelText,
    findByLabelText,
    findAllByLabelText,
    queryAllByTestId,
    queryByTestId,
    getByTestId,
    getAllByTestId,
    findByTestId,
    findAllByTestId,
    queryAllByPlaceholderText,
    queryByPlaceholderText,
    getByPlaceholderText,
    getAllByPlaceholderText,
    findByPlaceholderText,
    findAllByPlaceholderText,
    queryAllByDisplayValue,
    queryByDisplayValue,
    getByDisplayValue,
    getAllByDisplayValue,
    findByDisplayValue,
    findAllByDisplayValue,
    queryAllByAltText,
    queryByAltText,
    getByAltText,
    getAllByAltText,
    findByAltText,
    findAllByAltText,
    queryAllByTitle,
    queryByTitle,
    getByTitle,
    getAllByTitle,
    findByTitle,
    findAllByTitle,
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
