import { prettyDOM } from './pretty-dom';
import { waitFor, type WaitForOptions } from './wait-for';

export interface ByRoleOptions {
  name?: string | RegExp;
  hidden?: boolean;
  checked?: boolean;
  selected?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  level?: number;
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
  listbox: 'select[multiple], [role="listbox"]',
  spinbutton: 'input[type="number"], [role="spinbutton"]',
  dialog: 'dialog, [role="dialog"]',
  alert: '[role="alert"]',
  img: 'img, [role="img"]',
  table: 'table, [role="table"]',
  row: 'tr, [role="row"]',
  cell: 'td, [role="cell"]',
  columnheader: 'th, [role="columnheader"]',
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
}

function createRoleQueryContext(): RoleQueryContext {
  return {
    docLabelsByFor: null,
    containerLabelsByFor: null,
    labelTextCache: new Map(),
    visibilityCache: new Map(),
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

function getAccessibleNameCandidate(
  el: HTMLElement,
  container: Element,
  context: RoleQueryContext,
): string | null {
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const ids = labelledBy.trim().split(/\s+/).filter(Boolean);
    const parts: string[] = [];
    for (const id of ids) {
      const escapedId = escapeCssIdentifier(id);
      const refEl =
        container.querySelector(`#${escapedId}`) ?? el.ownerDocument?.getElementById(id) ?? null;
      const text = refEl?.textContent?.trim();
      if (text) {
        parts.push(text);
      }
    }
    if (parts.length > 0) {
      return parts.join(' ');
    }
  }

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel !== null) {
    return ariaLabel;
  }

  const associatedLabel = getAssociatedLabelText(el, container, context);
  if (associatedLabel !== null) {
    return associatedLabel;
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

function isStatefulRegExp(matcher: string | RegExp): boolean {
  return matcher instanceof RegExp && (matcher.global || matcher.sticky);
}

function matchesRoleOptions(
  el: HTMLElement,
  role: string,
  container: Element,
  context: RoleQueryContext,
  options?: ByRoleOptions,
): boolean {
  const explicitRole = el.getAttribute('role');
  if (explicitRole && explicitRole !== role) {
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

  if (options?.level !== undefined && getHeadingLevel(el) !== options.level) {
    return false;
  }

  const checkHidden = options?.hidden !== true;
  const nameMatcher = options?.name;

  if (nameMatcher !== undefined && !isStatefulRegExp(nameMatcher)) {
    if (!matchesText(getAccessibleNameCandidate(el, container, context), nameMatcher)) {
      return false;
    }
    if (checkHidden && isHiddenElement(el, context)) {
      return false;
    }
    return true;
  }

  if (checkHidden && isHiddenElement(el, context)) {
    return false;
  }

  if (
    nameMatcher !== undefined &&
    !matchesText(getAccessibleNameCandidate(el, container, context), nameMatcher)
  ) {
    return false;
  }

  return true;
}

const QUERY_NOT_FOUND = new Error('Query did not match');

function createQueryError(message: string, container: Element): Error {
  const snapshot = prettyDOM(container);
  return new Error(snapshot ? `${message}\n\n${snapshot}` : message);
}

/**
 * Internal query engine factory shared by `RenderResult` and `within()`.
 */
export function createQueries(container: Element, onPoll?: () => void): BoundQueries {
  const findSingle = async (
    query: () => HTMLElement | null,
    getErrorMessage: () => string,
    options?: WaitForOptions,
  ): Promise<HTMLElement> => {
    try {
      return await waitFor(() => {
        onPoll?.();
        const match = query();
        if (!match) {
          throw QUERY_NOT_FOUND;
        }
        return match;
      }, options);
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
      return await waitFor(() => {
        onPoll?.();
        const matches = query();
        if (matches.length === 0) {
          throw QUERY_NOT_FOUND;
        }
        return matches;
      }, options);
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
    const selector = IMPLICIT_ROLE_SELECTORS[role] ?? `[role="${escapeCssIdentifier(role)}"]`;
    const candidates = container.querySelectorAll<HTMLElement>(selector);
    const context = createRoleQueryContext();
    const matches: HTMLElement[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (matchesRoleOptions(el, role, container, context, options)) {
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
      () => `Unable to find form control with label: ${String(text)}`,
      options,
    );

  const findAllByLabelText = (
    text: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> =>
    findMultiple(
      () => queryAllByLabelText(text),
      () => `Unable to find any form controls with label: ${String(text)}`,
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
