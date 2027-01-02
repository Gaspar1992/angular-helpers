const SECTIONING_LANDMARK_ANCESTORS = 'article, aside, main, nav, section';

export interface RoleDefinition {
  implicitSelector?: string;
  implicitPredicate?: (el: HTMLElement, container: Element, context: RoleQueryContext) => boolean;
}

export const VALID_ARIA_ROLES: ReadonlySet<string> = new Set([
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

export const ARIA_CURRENT_VALUES: ReadonlySet<string> = new Set([
  'page',
  'step',
  'location',
  'date',
  'time',
]);

export const ROLE_DEFINITIONS: Record<string, RoleDefinition> = {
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

export function escapeCssIdentifier(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(value)
    : value.replace(/([^\w-])/g, '\\$1');
}

export function getLabelTextExcludingControls(label: Element): string {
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

export interface VisibilityEntry {
  hardHidden: boolean;
  effectiveVisibility: 'visible' | 'hidden';
}

export interface RoleQueryContext {
  docLabelsByFor: Map<string, HTMLLabelElement[]> | null;
  containerLabelsByFor: Map<string, HTMLLabelElement[]> | null;
  labelTextCache: Map<HTMLLabelElement, string>;
  visibilityCache: Map<HTMLElement, VisibilityEntry>;
  accessibleNameCache: Map<HTMLElement, string | null>;
  descriptionCache: Map<HTMLElement, string | null>;
  elementByIdCache: Map<string, Element | null>;
}

export function createRoleQueryContext(): RoleQueryContext {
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

export function computeAccessibleNameCandidate(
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

export function getAccessibleNameCandidate(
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

export function hasNonEmptyAccessibleName(
  el: HTMLElement,
  container: Element,
  context: RoleQueryContext,
): boolean {
  const name = getAccessibleNameCandidate(el, container, context);
  return name !== null && name.trim().length > 0;
}

export function getAccessibleDescription(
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

export function getVisibilityEntry(el: HTMLElement, context: RoleQueryContext): VisibilityEntry {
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

export function isHiddenElement(el: HTMLElement, context: RoleQueryContext): boolean {
  const entry = getVisibilityEntry(el, context);
  return entry.hardHidden || entry.effectiveVisibility === 'hidden';
}

export function parseAriaBoolean(value: string | null): boolean | null {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  return null;
}

export function getCheckedState(el: HTMLElement): boolean | null {
  if (
    el.tagName === 'INPUT' &&
    ((el as HTMLInputElement).type === 'checkbox' || (el as HTMLInputElement).type === 'radio')
  ) {
    return (el as HTMLInputElement).checked;
  }
  return parseAriaBoolean(el.getAttribute('aria-checked'));
}

export function getSelectedState(el: HTMLElement): boolean | null {
  const ariaSelected = parseAriaBoolean(el.getAttribute('aria-selected'));
  if (ariaSelected !== null) {
    return ariaSelected;
  }
  if (el.tagName === 'OPTION') {
    return (el as HTMLOptionElement).selected;
  }
  return null;
}

export function getHeadingLevel(el: HTMLElement): number | null {
  const ariaLevel = el.getAttribute('aria-level');
  if (ariaLevel !== null) {
    const parsed = Number.parseInt(ariaLevel, 10);
    return Number.isNaN(parsed) ? null : parsed;
  }
  const match = /^H([1-6])$/.exec(el.tagName);
  return match ? Number.parseInt(match[1], 10) : null;
}

export function getCurrentState(el: HTMLElement): boolean | string {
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

export function normalizeCurrentOption(expected: boolean | string): boolean | string {
  if (expected === 'false') {
    return false;
  }
  if (expected === 'true') {
    return true;
  }
  return expected;
}

export function getBusyState(el: HTMLElement): boolean {
  return el.getAttribute('aria-busy') === 'true';
}

export function parseNumericAttr(value: string | null): number | undefined {
  if (value === null || value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export function getValueNow(el: HTMLElement): number | undefined {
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

export function getValueMin(el: HTMLElement): number | undefined {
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

export function getValueMax(el: HTMLElement): number | undefined {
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

export function matchesExplicitRoleTokens(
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

export function isDisabledControl(el: Element): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
    return true;
  }
  if ('disabled' in el && Boolean((el as HTMLButtonElement).disabled)) {
    return true;
  }
  const disabledFieldset = el.closest('fieldset[disabled]');
  if (disabledFieldset) {
    const firstLegend = disabledFieldset.querySelector(':scope > legend');
    if (!firstLegend || !firstLegend.contains(el)) {
      return true;
    }
  }
  return false;
}

function getRootContainer(el: Element): Element {
  const root = el.getRootNode();
  if (root instanceof Document && root.body) {
    return root.body;
  }
  if (root instanceof Element) {
    return root;
  }
  return el.ownerDocument?.body ?? el;
}

/** @internal Shared with `@angular-helpers/testing/matchers`. */
export function ɵisDisabledControl(el: Element): boolean {
  return isDisabledControl(el);
}

/** @internal Shared with `@angular-helpers/testing/matchers`. */
export function ɵisHiddenElement(el: HTMLElement): boolean {
  return isHiddenElement(el, createRoleQueryContext());
}

/** @internal Shared with `@angular-helpers/testing/matchers`. */
export function ɵgetAccessibleName(el: HTMLElement): string | null {
  return getAccessibleNameCandidate(el, getRootContainer(el), createRoleQueryContext());
}

/** @internal Shared with `@angular-helpers/testing/matchers`. */
export function ɵgetAccessibleDescription(el: HTMLElement): string | null {
  return getAccessibleDescription(el, getRootContainer(el), createRoleQueryContext());
}

/** @internal Shared with `@angular-helpers/testing/matchers`. */
export function ɵgetCheckedState(el: HTMLElement): boolean | null {
  return getCheckedState(el);
}

/** @internal Shared with `@angular-helpers/testing/matchers`. */
export function ɵgetSelectedState(el: HTMLElement): boolean | null {
  return getSelectedState(el);
}

/** @internal Shared with `@angular-helpers/testing/matchers`. */
export function ɵgetCurrentState(el: HTMLElement): boolean | string {
  return getCurrentState(el);
}

/** @internal Shared with `@angular-helpers/testing/matchers`. */
export function ɵnormalizeCurrentOption(expected: boolean | string): boolean | string {
  return normalizeCurrentOption(expected);
}

/** @internal Shared with `@angular-helpers/testing/matchers`. */
export function ɵgetElementRoles(el: HTMLElement): string[] {
  const explicitRole = el.getAttribute('role')?.trim() ?? '';
  if (explicitRole.length > 0) {
    const tokens = explicitRole.split(/\s+/).filter(Boolean);
    const validTokens = tokens.filter((token) => VALID_ARIA_ROLES.has(token));
    const candidateTokens = validTokens.length > 0 ? validTokens : tokens;
    return candidateTokens.length > 0 ? [candidateTokens[0]] : [];
  }

  const container = getRootContainer(el);
  const context = createRoleQueryContext();
  const roles: string[] = [];

  for (const [roleName, def] of Object.entries(ROLE_DEFINITIONS)) {
    if (!def.implicitSelector) {
      continue;
    }
    if (el.matches(def.implicitSelector)) {
      if (!def.implicitPredicate || def.implicitPredicate(el, container, context)) {
        roles.push(roleName);
      }
    }
  }

  return roles;
}

/** @internal Shared with `@angular-helpers/testing/matchers`. */
export function ɵhasElementRole(el: HTMLElement, expectedRole: string): boolean {
  const explicitRole = el.getAttribute('role')?.trim() ?? '';
  if (explicitRole.length > 0) {
    return matchesExplicitRoleTokens(explicitRole, expectedRole, false);
  }
  const def = ROLE_DEFINITIONS[expectedRole];
  if (!def?.implicitSelector || !el.matches(def.implicitSelector)) {
    return false;
  }
  if (!def.implicitPredicate) {
    return true;
  }
  return def.implicitPredicate(el, getRootContainer(el), createRoleQueryContext());
}
