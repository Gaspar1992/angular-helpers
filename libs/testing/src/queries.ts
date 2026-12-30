import { prettyDOM } from './pretty-dom';
import { waitFor, type WaitForOptions } from './wait-for';

export interface ByRoleValueOptions {
  min?: number;
  max?: number;
  now?: number;
  text?: string | RegExp;
}

export interface ByRoleOptions {
  name?: string | RegExp;
  description?: string | RegExp;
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
  queryAllByText(text: string | RegExp): HTMLElement[];
  queryByText(text: string | RegExp): HTMLElement | null;
  getByText(text: string | RegExp): HTMLElement;
  getAllByText(text: string | RegExp): HTMLElement[];
  findByText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement>;
  findAllByText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]>;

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

  queryAllByLabelText(text: string | RegExp): HTMLElement[];
  queryByLabelText(text: string | RegExp): HTMLElement | null;
  getByLabelText(text: string | RegExp): HTMLElement;
  getAllByLabelText(text: string | RegExp): HTMLElement[];
  findByLabelText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement>;
  findAllByLabelText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]>;

  queryAllByTestId(testId: string | RegExp): HTMLElement[];
  queryByTestId(testId: string | RegExp): HTMLElement | null;
  getByTestId(testId: string | RegExp): HTMLElement;
  getAllByTestId(testId: string | RegExp): HTMLElement[];
  findByTestId(testId: string | RegExp, options?: WaitForOptions): Promise<HTMLElement>;
  findAllByTestId(testId: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]>;

  queryAllByPlaceholderText(text: string | RegExp): HTMLElement[];
  queryByPlaceholderText(text: string | RegExp): HTMLElement | null;
  getByPlaceholderText(text: string | RegExp): HTMLElement;
  getAllByPlaceholderText(text: string | RegExp): HTMLElement[];
  findByPlaceholderText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement>;
  findAllByPlaceholderText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]>;

  queryAllByDisplayValue(value: string | RegExp): HTMLElement[];
  queryByDisplayValue(value: string | RegExp): HTMLElement | null;
  getByDisplayValue(value: string | RegExp): HTMLElement;
  getAllByDisplayValue(value: string | RegExp): HTMLElement[];
  findByDisplayValue(value: string | RegExp, options?: WaitForOptions): Promise<HTMLElement>;
  findAllByDisplayValue(value: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]>;

  queryAllByAltText(text: string | RegExp): HTMLElement[];
  queryByAltText(text: string | RegExp): HTMLElement | null;
  getByAltText(text: string | RegExp): HTMLElement;
  getAllByAltText(text: string | RegExp): HTMLElement[];
  findByAltText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement>;
  findAllByAltText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]>;

  queryAllByTitle(text: string | RegExp): HTMLElement[];
  queryByTitle(text: string | RegExp): HTMLElement | null;
  getByTitle(text: string | RegExp): HTMLElement;
  getAllByTitle(text: string | RegExp): HTMLElement[];
  findByTitle(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement>;
  findAllByTitle(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]>;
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

function matchesText(content: string | null | undefined, matcher: string | RegExp): boolean {
  const normalized = (content ?? '').trim();
  return typeof matcher === 'string' ? normalized.includes(matcher) : matcher.test(normalized);
}

function matchesExactOrRegExp(
  content: string | null | undefined,
  matcher: string | RegExp,
): boolean {
  const normalized = (content ?? '').trim();
  return typeof matcher === 'string' ? normalized === matcher : matcher.test(normalized);
}

function getLabelTextExcludingControls(label: Element): string {
  const parts: string[] = [];
  for (const child of Array.from(label.childNodes)) {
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
    if (ariaValueText === null || !matchesText(ariaValueText, valueOptions.text)) {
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

function isStatefulRegExp(matcher: string | RegExp): boolean {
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
    if (!matchesText(getAccessibleNameCandidate(el, container, context), nameMatcher)) {
      return false;
    }
  }

  if (descriptionMatcher !== undefined && !hasStatefulDescription) {
    if (!matchesText(getAccessibleDescription(el, container, context), descriptionMatcher)) {
      return false;
    }
  }

  if (checkHidden && isHiddenElement(el, context)) {
    return false;
  }

  if (
    hasStatefulName &&
    !matchesText(getAccessibleNameCandidate(el, container, context), nameMatcher)
  ) {
    return false;
  }

  if (
    hasStatefulDescription &&
    !matchesText(getAccessibleDescription(el, container, context), descriptionMatcher)
  ) {
    return false;
  }

  return true;
}

function createQueryError(message: string, container: Element): Error {
  const snapshot = prettyDOM(container);
  return new Error(snapshot ? `${message}\n\n${snapshot}` : message);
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

  // --- Text queries ---

  const queryAllByText = (text: string | RegExp): HTMLElement[] => {
    const all = Array.from(container.querySelectorAll<HTMLElement>('*'));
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
  };

  const queryByText = (text: string | RegExp): HTMLElement | null =>
    queryAllByText(text)[0] ?? null;

  const getByText = (text: string | RegExp): HTMLElement => {
    const match = queryByText(text);
    if (!match) {
      throw createQueryError(`Unable to find element with text: ${String(text)}`, container);
    }
    return match;
  };

  const getAllByText = (text: string | RegExp): HTMLElement[] => {
    const matches = queryAllByText(text);
    if (matches.length === 0) {
      throw createQueryError(`Unable to find any elements with text: ${String(text)}`, container);
    }
    return matches;
  };

  const findByText = (text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> =>
    findSingle(
      () => queryByText(text),
      () => `Unable to find element with text: ${String(text)}`,
      options,
    );

  const findAllByText = (text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> =>
    findMultiple(
      () => queryAllByText(text),
      () => `Unable to find any elements with text: ${String(text)}`,
      options,
    );

  // --- Role queries ---

  const findRoleMatches = (
    role: string,
    options: ByRoleOptions | undefined,
    firstOnly: boolean,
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
    const matches: HTMLElement[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (matchesRoleOptions(el, trimmedRole, roleDefinition, container, context, options)) {
        matches.push(el);
        if (firstOnly) {
          break;
        }
      }
    }

    return matches;
  };

  const queryAllByRole = (role: string, options?: ByRoleOptions): HTMLElement[] =>
    findRoleMatches(role, options, false);

  const queryByRole = (role: string, options?: ByRoleOptions): HTMLElement | null =>
    findRoleMatches(role, options, true)[0] ?? null;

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
    const matches = queryAllByRole(role, options);
    if (matches.length === 0) {
      throw createQueryError(
        `Unable to find any elements with role "${role}"${options?.name ? ` and name "${String(options.name)}"` : ''}`,
        container,
      );
    }
    return matches;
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

  const queryAllByLabelText = (text: string | RegExp): HTMLElement[] => {
    const matches = new Set<HTMLElement>();

    for (const el of Array.from(container.querySelectorAll<HTMLElement>('[aria-label]'))) {
      if (matchesText(el.getAttribute('aria-label'), text)) {
        matches.add(el);
      }
    }

    const labels = Array.from(container.querySelectorAll<HTMLLabelElement>('label'));
    for (const label of labels) {
      if (!matchesText(label.textContent, text)) continue;
      if (label.htmlFor) {
        const escapedId = escapeCssIdentifier(label.htmlFor);
        const target = container.querySelector<HTMLElement>(`#${escapedId}`);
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
  };

  const queryByLabelText = (text: string | RegExp): HTMLElement | null =>
    queryAllByLabelText(text)[0] ?? null;

  const getByLabelText = (text: string | RegExp): HTMLElement => {
    const match = queryByLabelText(text);
    if (!match) {
      throw createQueryError(`Unable to find form control with label: ${String(text)}`, container);
    }
    return match;
  };

  const getAllByLabelText = (text: string | RegExp): HTMLElement[] => {
    const matches = queryAllByLabelText(text);
    if (matches.length === 0) {
      throw createQueryError(
        `Unable to find any form controls with label: ${String(text)}`,
        container,
      );
    }
    return matches;
  };

  const findByLabelText = (text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> =>
    findSingle(
      () => queryByLabelText(text),
      () => `Unable to find element with label text: ${String(text)}`,
      options,
    );

  const findAllByLabelText = (
    text: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> =>
    findMultiple(
      () => queryAllByLabelText(text),
      () => `Unable to find any elements with label text: ${String(text)}`,
      options,
    );

  // --- TestId queries ---

  const queryAllByTestId = (testId: string | RegExp): HTMLElement[] =>
    Array.from(container.querySelectorAll<HTMLElement>('[data-testid]')).filter((el) =>
      matchesExactOrRegExp(el.getAttribute('data-testid'), testId),
    );

  const queryByTestId = (testId: string | RegExp): HTMLElement | null =>
    queryAllByTestId(testId)[0] ?? null;

  const getByTestId = (testId: string | RegExp): HTMLElement => {
    const match = queryByTestId(testId);
    if (!match) {
      throw createQueryError(
        `Unable to find element with data-testid: ${String(testId)}`,
        container,
      );
    }
    return match;
  };

  const getAllByTestId = (testId: string | RegExp): HTMLElement[] => {
    const matches = queryAllByTestId(testId);
    if (matches.length === 0) {
      throw createQueryError(
        `Unable to find any elements with data-testid: ${String(testId)}`,
        container,
      );
    }
    return matches;
  };

  const findByTestId = (testId: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> =>
    findSingle(
      () => queryByTestId(testId),
      () => `Unable to find element with data-testid: ${String(testId)}`,
      options,
    );

  const findAllByTestId = (
    testId: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> =>
    findMultiple(
      () => queryAllByTestId(testId),
      () => `Unable to find any elements with data-testid: ${String(testId)}`,
      options,
    );

  // --- PlaceholderText queries ---

  const queryAllByPlaceholderText = (text: string | RegExp): HTMLElement[] =>
    Array.from(container.querySelectorAll<HTMLElement>('[placeholder]')).filter((el) =>
      matchesText(el.getAttribute('placeholder'), text),
    );

  const queryByPlaceholderText = (text: string | RegExp): HTMLElement | null =>
    queryAllByPlaceholderText(text)[0] ?? null;

  const getByPlaceholderText = (text: string | RegExp): HTMLElement => {
    const match = queryByPlaceholderText(text);
    if (!match) {
      throw createQueryError(
        `Unable to find element with placeholder text: ${String(text)}`,
        container,
      );
    }
    return match;
  };

  const getAllByPlaceholderText = (text: string | RegExp): HTMLElement[] => {
    const matches = queryAllByPlaceholderText(text);
    if (matches.length === 0) {
      throw createQueryError(
        `Unable to find any elements with placeholder text: ${String(text)}`,
        container,
      );
    }
    return matches;
  };

  const findByPlaceholderText = (
    text: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement> =>
    findSingle(
      () => queryByPlaceholderText(text),
      () => `Unable to find element with placeholder text: ${String(text)}`,
      options,
    );

  const findAllByPlaceholderText = (
    text: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> =>
    findMultiple(
      () => queryAllByPlaceholderText(text),
      () => `Unable to find any elements with placeholder text: ${String(text)}`,
      options,
    );

  // --- DisplayValue queries ---

  const queryAllByDisplayValue = (value: string | RegExp): HTMLElement[] =>
    Array.from(container.querySelectorAll<HTMLElement>('input, textarea, select')).filter((el) => {
      if (el.tagName === 'INPUT') {
        const input = el as HTMLInputElement;
        if (input.type === 'checkbox' || input.type === 'radio') {
          return false;
        }
        return matchesText(input.value, value);
      }
      if (el.tagName === 'TEXTAREA') {
        return matchesText((el as HTMLTextAreaElement).value, value);
      }
      if (el.tagName === 'SELECT') {
        const select = el as HTMLSelectElement;
        return Array.from(select.options).some(
          (option) => option.selected && matchesText(option.textContent, value),
        );
      }
      return false;
    });

  const queryByDisplayValue = (value: string | RegExp): HTMLElement | null =>
    queryAllByDisplayValue(value)[0] ?? null;

  const getByDisplayValue = (value: string | RegExp): HTMLElement => {
    const match = queryByDisplayValue(value);
    if (!match) {
      throw createQueryError(
        `Unable to find element with display value: ${String(value)}`,
        container,
      );
    }
    return match;
  };

  const getAllByDisplayValue = (value: string | RegExp): HTMLElement[] => {
    const matches = queryAllByDisplayValue(value);
    if (matches.length === 0) {
      throw createQueryError(
        `Unable to find any elements with display value: ${String(value)}`,
        container,
      );
    }
    return matches;
  };

  const findByDisplayValue = (
    value: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement> =>
    findSingle(
      () => queryByDisplayValue(value),
      () => `Unable to find element with display value: ${String(value)}`,
      options,
    );

  const findAllByDisplayValue = (
    value: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> =>
    findMultiple(
      () => queryAllByDisplayValue(value),
      () => `Unable to find any elements with display value: ${String(value)}`,
      options,
    );

  // --- AltText queries ---

  const queryAllByAltText = (text: string | RegExp): HTMLElement[] =>
    Array.from(container.querySelectorAll<HTMLElement>('[alt]')).filter((el) => {
      const tag = el.tagName;
      const isAltEligible =
        tag === 'IMG' ||
        tag === 'AREA' ||
        (tag === 'INPUT' && (el as HTMLInputElement).type === 'image') ||
        tag.includes('-');
      return isAltEligible && matchesText(el.getAttribute('alt'), text);
    });

  const queryByAltText = (text: string | RegExp): HTMLElement | null =>
    queryAllByAltText(text)[0] ?? null;

  const getByAltText = (text: string | RegExp): HTMLElement => {
    const match = queryByAltText(text);
    if (!match) {
      throw createQueryError(`Unable to find element with alt text: ${String(text)}`, container);
    }
    return match;
  };

  const getAllByAltText = (text: string | RegExp): HTMLElement[] => {
    const matches = queryAllByAltText(text);
    if (matches.length === 0) {
      throw createQueryError(
        `Unable to find any elements with alt text: ${String(text)}`,
        container,
      );
    }
    return matches;
  };

  const findByAltText = (text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> =>
    findSingle(
      () => queryByAltText(text),
      () => `Unable to find element with alt text: ${String(text)}`,
      options,
    );

  const findAllByAltText = (
    text: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> =>
    findMultiple(
      () => queryAllByAltText(text),
      () => `Unable to find any elements with alt text: ${String(text)}`,
      options,
    );

  // --- Title queries ---

  const queryAllByTitle = (text: string | RegExp): HTMLElement[] =>
    Array.from(container.querySelectorAll<HTMLElement>('[title], svg title')).filter((el) => {
      if (el.hasAttribute('title') && matchesText(el.getAttribute('title'), text)) {
        return true;
      }
      if (el.tagName.toLowerCase() === 'title' && el.closest('svg') !== null) {
        return matchesText(el.textContent, text);
      }
      return false;
    });

  const queryByTitle = (text: string | RegExp): HTMLElement | null =>
    queryAllByTitle(text)[0] ?? null;

  const getByTitle = (text: string | RegExp): HTMLElement => {
    const match = queryByTitle(text);
    if (!match) {
      throw createQueryError(`Unable to find element with title: ${String(text)}`, container);
    }
    return match;
  };

  const getAllByTitle = (text: string | RegExp): HTMLElement[] => {
    const matches = queryAllByTitle(text);
    if (matches.length === 0) {
      throw createQueryError(`Unable to find any elements with title: ${String(text)}`, container);
    }
    return matches;
  };

  const findByTitle = (text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> =>
    findSingle(
      () => queryByTitle(text),
      () => `Unable to find element with title: ${String(text)}`,
      options,
    );

  const findAllByTitle = (
    text: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> =>
    findMultiple(
      () => queryAllByTitle(text),
      () => `Unable to find any elements with title: ${String(text)}`,
      options,
    );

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
