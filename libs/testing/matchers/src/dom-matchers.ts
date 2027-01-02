import {
  prettyDOM,
  ɵgetAccessibleDescription,
  ɵgetAccessibleName,
  ɵgetCheckedState,
  ɵgetCurrentState,
  ɵgetElementRoles,
  ɵgetSelectedState,
  ɵhasElementRole,
  ɵisDisabledControl,
  ɵisHiddenElement,
  ɵnormalizeCurrentOption,
} from '@angular-helpers/testing';
import type {
  ClassMatcherOptions,
  DomMatcherMap,
  ExpectWithExtend,
  MatcherContext,
  MatcherResult,
  TextContentOptions,
} from './types';

function isNode(value: unknown): value is Node {
  return (
    typeof value === 'object' &&
    value !== null &&
    'nodeType' in value &&
    typeof (value as Node).nodeType === 'number'
  );
}

function isElement(value: unknown): value is Element {
  return isNode(value) && value.nodeType === 1;
}

function isHtmlElement(value: unknown): value is HTMLElement {
  return isElement(value) && 'style' in value;
}

function describeReceived(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (value === undefined) {
    return 'undefined';
  }
  if (typeof value === 'string') {
    return `string (${JSON.stringify(value)})`;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return `${typeof value} (${String(value)})`;
  }
  if (typeof value === 'symbol') {
    return `symbol (${String(value)})`;
  }
  if (typeof value === 'function') {
    return `function (${value.name || 'anonymous'})`;
  }
  if (isElement(value)) {
    return `<${value.tagName.toLowerCase()}>`;
  }
  try {
    return `object (${JSON.stringify(value)})`;
  } catch {
    return Object.prototype.toString.call(value);
  }
}

function formatWithDom(message: string, element?: Element | null): string {
  if (!element) {
    return message;
  }
  const snapshot = prettyDOM(element);
  return snapshot ? `${message}\n\n${snapshot}` : message;
}

function invalidElementResult(
  context: MatcherContext | undefined,
  matcherName: string,
  received: unknown,
): MatcherResult {
  return {
    pass: Boolean(context?.isNot),
    message: () =>
      `Expected a DOM Element for ${matcherName}(), but received ${describeReceived(received)}.`,
  };
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function testRegExp(regex: RegExp, text: string): boolean {
  if (regex.global || regex.sticky) {
    regex.lastIndex = 0;
  }
  return regex.test(text);
}

function matchesExpectedStringOrRegExp(
  actual: string | null,
  expected: string | RegExp | undefined,
  mode: 'exact' | 'substring',
): boolean {
  if (expected === undefined) {
    return actual !== null && actual.length > 0;
  }
  if (actual === null) {
    return false;
  }
  if (expected instanceof RegExp) {
    return testRegExp(expected, actual);
  }
  if (mode === 'substring') {
    return expected === '' ? actual === '' : actual.includes(expected);
  }
  return actual === expected;
}

function formatExpected(expected: unknown): string {
  if (expected instanceof RegExp) {
    return String(expected);
  }
  return JSON.stringify(expected);
}

function toKebabCase(property: string): string {
  if (property.startsWith('--')) {
    return property;
  }
  return property.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`);
}

function parseStyleDeclarations(
  css: string | Record<string, string | number>,
): Array<[string, string]> {
  if (typeof css === 'string') {
    const entries: Array<[string, string]> = [];
    for (const declaration of css.split(';')) {
      const trimmed = declaration.trim();
      if (!trimmed) {
        continue;
      }
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx === -1) {
        continue;
      }
      const prop = trimmed.slice(0, colonIdx).trim();
      const val = trimmed.slice(colonIdx + 1).trim();
      if (prop) {
        entries.push([toKebabCase(prop), val]);
      }
    }
    return entries;
  }

  const entries: Array<[string, string]> = [];
  for (const [key, rawValue] of Object.entries(css)) {
    entries.push([toKebabCase(key), String(rawValue).trim()]);
  }
  return entries;
}

function normalizeStyleValue(doc: Document | null, property: string, value: string): string {
  const trimmed = value.trim();
  if (!doc || property.startsWith('--')) {
    return trimmed;
  }
  const probe = doc.createElement('span');
  probe.style.setProperty(property, trimmed);
  const normalized = probe.style.getPropertyValue(property).trim();
  return normalized || trimmed;
}

function getActiveElement(doc: Document | null): Element | null {
  let active = doc?.activeElement ?? null;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

function getElementValue(el: Element): string | string[] | number | null {
  const tag = el.tagName;
  if (tag === 'SELECT') {
    const select = el as HTMLSelectElement;
    if (select.multiple) {
      return Array.from(select.selectedOptions, (option) => option.value);
    }
    return select.value;
  }
  if (tag === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.type === 'number') {
      return input.value === '' ? null : Number(input.value);
    }
    return input.value;
  }
  if (tag === 'TEXTAREA') {
    return (el as HTMLTextAreaElement).value;
  }
  if (tag === 'OPTION') {
    return (el as HTMLOptionElement).value;
  }
  if (tag === 'PROGRESS') {
    return el.hasAttribute('value') ? (el as HTMLProgressElement).value : null;
  }
  if (tag === 'METER') {
    return (el as HTMLMeterElement).value;
  }
  return null;
}

function isEmptyElement(el: Element): boolean {
  for (let child = el.firstChild; child !== null; child = child.nextSibling) {
    if (child.nodeType === 1) {
      return false;
    }
    if (child.nodeType === 3 && (child.textContent ?? '').trim().length > 0) {
      return false;
    }
  }
  return true;
}

function isRequiredControl(el: Element): boolean {
  if (el.getAttribute('aria-required') === 'true') {
    return true;
  }
  const tag = el.tagName;
  if (tag === 'SELECT' || tag === 'TEXTAREA') {
    return el.hasAttribute('required');
  }
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    return type !== 'hidden' && el.hasAttribute('required');
  }
  return false;
}

function isInvalidElement(el: Element): boolean {
  const ariaInvalid = el.getAttribute('aria-invalid');
  if (ariaInvalid !== null && ariaInvalid !== '' && ariaInvalid !== 'false') {
    return true;
  }
  if (
    'checkValidity' in el &&
    typeof (el as HTMLInputElement | HTMLFormElement).checkValidity === 'function'
  ) {
    return !(el as HTMLInputElement | HTMLFormElement).checkValidity();
  }
  return false;
}

function isClassMatcherOptions(value: unknown): value is ClassMatcherOptions {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Pure Vitest- and Jest-compatible DOM and WCAG 2.2 accessibility matchers.
 * Register with `expect.extend(domMatchers)` or `extendExpect(expect)`.
 */
export const domMatchers: DomMatcherMap = {
  toBeInTheDocument(received: unknown): MatcherResult {
    if (received === null || received === undefined) {
      return {
        pass: false,
        message: () =>
          `Expected element to be in the document, but received ${describeReceived(received)}.`,
      };
    }

    if (!isNode(received)) {
      return {
        pass: Boolean(this?.isNot),
        message: () =>
          `Expected a DOM Node or null for toBeInTheDocument(), but received ${describeReceived(received)}.`,
      };
    }

    const pass = received.isConnected && Boolean(received.ownerDocument);
    const element = isElement(received) ? received : null;
    return {
      pass,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be in the document, but it is connected to the document.'
            : 'Expected element to be in the document, but it is not connected to the document.',
          element,
        ),
    };
  },

  toBeVisible(received: unknown): MatcherResult {
    if (!isHtmlElement(received)) {
      return invalidElementResult(this, 'toBeVisible', received);
    }

    const connected = received.isConnected && Boolean(received.ownerDocument);
    const hidden = connected ? ɵisHiddenElement(received) : true;
    const pass = connected && !hidden;

    return {
      pass,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be visible, but it is visible.'
            : connected
              ? 'Expected element to be visible, but it is hidden.'
              : 'Expected element to be visible, but it is not connected to the document.',
          received,
        ),
    };
  },

  toHaveTextContent(
    received: unknown,
    expected: string | RegExp,
    options?: TextContentOptions,
  ): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toHaveTextContent', received);
    }

    const rawText = received.textContent ?? '';
    const actualText = options?.normalizeWhitespace === false ? rawText : normalizeText(rawText);
    const pass = matchesExpectedStringOrRegExp(actualText, expected, 'substring');

    return {
      pass,
      actual: actualText,
      expected,
      message: () =>
        formatWithDom(
          pass
            ? `Expected element not to have text content matching ${formatExpected(expected)}, but received ${JSON.stringify(actualText)}.`
            : `Expected element to have text content matching ${formatExpected(expected)}, but received ${JSON.stringify(actualText)}.`,
          received,
        ),
    };
  },

  toHaveAttribute(received: unknown, attr: string, expectedValue?: string | RegExp): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toHaveAttribute', received);
    }

    const hasAttr = received.hasAttribute(attr);
    const actualValue = received.getAttribute(attr);
    const checkValue = expectedValue !== undefined;

    let pass = hasAttr;
    if (hasAttr && checkValue) {
      pass =
        expectedValue instanceof RegExp
          ? testRegExp(expectedValue, actualValue ?? '')
          : actualValue === expectedValue;
    }

    return {
      pass,
      actual: actualValue,
      expected: expectedValue,
      message: () => {
        if (pass) {
          return formatWithDom(
            checkValue
              ? `Expected element not to have attribute "${attr}" with value ${formatExpected(expectedValue)}, but received ${JSON.stringify(actualValue)}.`
              : `Expected element not to have attribute "${attr}", but it was present with value ${JSON.stringify(actualValue)}.`,
            received,
          );
        }
        if (!hasAttr) {
          return formatWithDom(
            checkValue
              ? `Expected element to have attribute "${attr}" with value ${formatExpected(expectedValue)}, but the attribute is not present.`
              : `Expected element to have attribute "${attr}", but it is not present.`,
            received,
          );
        }
        return formatWithDom(
          `Expected element to have attribute "${attr}" with value ${formatExpected(expectedValue)}, but received ${JSON.stringify(actualValue)}.`,
          received,
        );
      },
    };
  },

  toHaveClass(received: unknown, ...expected: Array<string | ClassMatcherOptions>): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toHaveClass', received);
    }

    let exact = false;
    const rawItems = [...expected];
    const last = rawItems[rawItems.length - 1];
    if (isClassMatcherOptions(last)) {
      exact = last.exact === true;
      rawItems.pop();
    }

    const expectedClasses = rawItems
      .flatMap((item) => (typeof item === 'string' ? item.trim().split(/\s+/) : []))
      .filter(Boolean);
    const actualClasses = Array.from(received.classList);

    let pass: boolean;
    if (expectedClasses.length === 0) {
      pass = actualClasses.length > 0;
    } else if (exact) {
      const expectedSet = new Set(expectedClasses);
      pass =
        actualClasses.length === expectedSet.size &&
        actualClasses.every((cls) => expectedSet.has(cls));
    } else {
      pass = expectedClasses.every((cls) => received.classList.contains(cls));
    }

    return {
      pass,
      actual: actualClasses.join(' '),
      expected: expectedClasses.join(' '),
      message: () => {
        const expectedLabel =
          expectedClasses.length > 0
            ? JSON.stringify(expectedClasses.join(' '))
            : 'at least one class';
        const modeLabel = exact ? ' exactly' : '';
        return formatWithDom(
          pass
            ? `Expected element not to have class${modeLabel} ${expectedLabel}, but received ${JSON.stringify(actualClasses.join(' '))}.`
            : `Expected element to have class${modeLabel} ${expectedLabel}, but received ${JSON.stringify(actualClasses.join(' '))}.`,
          received,
        );
      },
    };
  },

  toHaveStyle(received: unknown, css: string | Record<string, string | number>): MatcherResult {
    if (!isHtmlElement(received)) {
      return invalidElementResult(this, 'toHaveStyle', received);
    }

    const expectedEntries = parseStyleDeclarations(css);
    const computed = received.ownerDocument?.defaultView?.getComputedStyle?.(received);
    const mismatches: string[] = [];

    for (const [prop, rawExpected] of expectedEntries) {
      const normalizedExpected = normalizeStyleValue(received.ownerDocument, prop, rawExpected);
      const inlineVal = received.style.getPropertyValue(prop).trim();
      const computedVal = computed?.getPropertyValue(prop).trim() ?? '';
      const actualVal = computedVal || inlineVal;

      const matched =
        actualVal === normalizedExpected ||
        actualVal === rawExpected ||
        (inlineVal !== '' && (inlineVal === normalizedExpected || inlineVal === rawExpected));

      if (!matched) {
        mismatches.push(
          `${prop}: expected ${JSON.stringify(normalizedExpected)}, received ${JSON.stringify(actualVal)}`,
        );
      }
    }

    const pass = mismatches.length === 0;
    return {
      pass,
      message: () =>
        formatWithDom(
          pass
            ? `Expected element not to have style ${formatExpected(css)}, but all expected style rules matched.`
            : `Expected element to have style ${formatExpected(css)}, but found mismatches:\n  - ${mismatches.join('\n  - ')}`,
          received,
        ),
    };
  },

  toHaveFocus(received: unknown): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toHaveFocus', received);
    }

    const activeElement = getActiveElement(received.ownerDocument);
    const pass = activeElement === received;

    return {
      pass,
      actual: activeElement,
      expected: received,
      message: () => {
        if (pass) {
          return formatWithDom(
            'Expected element not to have focus, but it is currently focused.',
            received,
          );
        }
        const activeInfo = activeElement
          ? `Currently focused element:\n${prettyDOM(activeElement)}`
          : 'No element is currently focused.';
        return `${formatWithDom('Expected element to have focus, but it does not.', received)}\n\n${activeInfo}`;
      },
    };
  },

  toHaveValue(
    received: unknown,
    expected?: string | readonly string[] | number | null,
  ): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toHaveValue', received);
    }

    const actual = getElementValue(received);
    let pass: boolean;

    if (expected === undefined) {
      if (Array.isArray(actual)) {
        pass = actual.length > 0;
      } else {
        pass = actual !== null && actual !== '';
      }
    } else if (Array.isArray(expected)) {
      pass =
        Array.isArray(actual) &&
        actual.length === expected.length &&
        expected.every((val, idx) => actual[idx] === val);
    } else if (typeof expected === 'number') {
      pass =
        actual === expected ||
        (typeof actual === 'string' && actual !== '' && Number(actual) === expected);
    } else {
      pass = actual === expected;
    }

    return {
      pass,
      actual,
      expected,
      message: () =>
        formatWithDom(
          pass
            ? expected === undefined
              ? `Expected element not to have a value, but received ${JSON.stringify(actual)}.`
              : `Expected element not to have value ${JSON.stringify(expected)}, but received ${JSON.stringify(actual)}.`
            : expected === undefined
              ? `Expected element to have a non-empty value, but received ${JSON.stringify(actual)}.`
              : `Expected element to have value ${JSON.stringify(expected)}, but received ${JSON.stringify(actual)}.`,
          received,
        ),
    };
  },

  toBeEmptyDOMElement(received: unknown): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toBeEmptyDOMElement', received);
    }

    const pass = isEmptyElement(received);
    return {
      pass,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be empty, but it has no child elements or non-whitespace text.'
            : 'Expected element to be empty, but it contains child elements or text.',
          received,
        ),
    };
  },

  toBeDisabled(received: unknown): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toBeDisabled', received);
    }

    const pass = ɵisDisabledControl(received);
    return {
      pass,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be disabled, but it is disabled.'
            : 'Expected element to be disabled, but it is enabled.',
          received,
        ),
    };
  },

  toBeEnabled(received: unknown): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toBeEnabled', received);
    }

    const pass = !ɵisDisabledControl(received);
    return {
      pass,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be enabled, but it is enabled.'
            : 'Expected element to be enabled, but it is disabled.',
          received,
        ),
    };
  },

  toBeChecked(received: unknown): MatcherResult {
    if (!isHtmlElement(received)) {
      return invalidElementResult(this, 'toBeChecked', received);
    }

    const checkedState = ɵgetCheckedState(received);
    const pass = checkedState === true;
    return {
      pass,
      actual: checkedState,
      expected: true,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be checked, but it is checked.'
            : `Expected element to be checked, but received checked state ${JSON.stringify(checkedState)}.`,
          received,
        ),
    };
  },

  toBePartiallyChecked(received: unknown): MatcherResult {
    if (!isHtmlElement(received)) {
      return invalidElementResult(this, 'toBePartiallyChecked', received);
    }

    const isAriaMixed = received.getAttribute('aria-checked') === 'mixed';
    const isNativeIndeterminate =
      received.tagName === 'INPUT' &&
      (received as HTMLInputElement).type === 'checkbox' &&
      (received as HTMLInputElement).indeterminate &&
      !(received as HTMLInputElement).checked;
    const pass = isAriaMixed || isNativeIndeterminate;

    return {
      pass,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be partially checked, but it is partially checked.'
            : 'Expected element to be partially checked (aria-checked="mixed" or indeterminate checkbox), but it is not.',
          received,
        ),
    };
  },

  toBeSelected(received: unknown): MatcherResult {
    if (!isHtmlElement(received)) {
      return invalidElementResult(this, 'toBeSelected', received);
    }

    const selectedState = ɵgetSelectedState(received);
    const pass = selectedState === true;
    return {
      pass,
      actual: selectedState,
      expected: true,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be selected, but it is selected.'
            : `Expected element to be selected, but received selected state ${JSON.stringify(selectedState)}.`,
          received,
        ),
    };
  },

  toBeRequired(received: unknown): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toBeRequired', received);
    }

    const pass = isRequiredControl(received);
    return {
      pass,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be required, but it is required.'
            : 'Expected element to be required, but it is not required.',
          received,
        ),
    };
  },

  toBeInvalid(received: unknown): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toBeInvalid', received);
    }

    const pass = isInvalidElement(received);
    return {
      pass,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be invalid, but it is invalid.'
            : 'Expected element to be invalid, but it is valid.',
          received,
        ),
    };
  },

  toBeValid(received: unknown): MatcherResult {
    if (!isElement(received)) {
      return invalidElementResult(this, 'toBeValid', received);
    }

    const pass = !isInvalidElement(received);
    return {
      pass,
      message: () =>
        formatWithDom(
          pass
            ? 'Expected element not to be valid, but it is valid.'
            : 'Expected element to be valid, but it is invalid.',
          received,
        ),
    };
  },

  toHaveRole(received: unknown, expectedRole: string): MatcherResult {
    if (!isHtmlElement(received)) {
      return invalidElementResult(this, 'toHaveRole', received);
    }

    const pass = ɵhasElementRole(received, expectedRole);
    const actualRoles = ɵgetElementRoles(received);
    const actualSummary = actualRoles.length > 0 ? actualRoles.join(', ') : '(none)';

    return {
      pass,
      actual: actualRoles,
      expected: expectedRole,
      message: () =>
        formatWithDom(
          pass
            ? `Expected element not to have ARIA role ${JSON.stringify(expectedRole)}, but it matched.`
            : `Expected element to have ARIA role ${JSON.stringify(expectedRole)}, but computed role was ${JSON.stringify(actualSummary)}.`,
          received,
        ),
    };
  },

  toHaveAccessibleName(received: unknown, expectedName?: string | RegExp): MatcherResult {
    if (!isHtmlElement(received)) {
      return invalidElementResult(this, 'toHaveAccessibleName', received);
    }

    const rawName = ɵgetAccessibleName(received);
    const actualName = rawName !== null ? normalizeText(rawName) : null;
    const pass = matchesExpectedStringOrRegExp(actualName, expectedName, 'exact');

    return {
      pass,
      actual: actualName,
      expected: expectedName,
      message: () =>
        formatWithDom(
          pass
            ? expectedName === undefined
              ? `Expected element not to have an accessible name, but received ${JSON.stringify(actualName)}.`
              : `Expected element not to have accessible name ${formatExpected(expectedName)}, but received ${JSON.stringify(actualName)}.`
            : expectedName === undefined
              ? `Expected element to have a non-empty accessible name, but received ${JSON.stringify(actualName)}.`
              : `Expected element to have accessible name ${formatExpected(expectedName)}, but received ${JSON.stringify(actualName)}.`,
          received,
        ),
    };
  },

  toHaveAccessibleDescription(
    received: unknown,
    expectedDescription?: string | RegExp,
  ): MatcherResult {
    if (!isHtmlElement(received)) {
      return invalidElementResult(this, 'toHaveAccessibleDescription', received);
    }

    const rawDescription = ɵgetAccessibleDescription(received);
    const actualDescription = rawDescription !== null ? normalizeText(rawDescription) : null;
    const pass = matchesExpectedStringOrRegExp(actualDescription, expectedDescription, 'exact');

    return {
      pass,
      actual: actualDescription,
      expected: expectedDescription,
      message: () =>
        formatWithDom(
          pass
            ? expectedDescription === undefined
              ? `Expected element not to have an accessible description, but received ${JSON.stringify(actualDescription)}.`
              : `Expected element not to have accessible description ${formatExpected(expectedDescription)}, but received ${JSON.stringify(actualDescription)}.`
            : expectedDescription === undefined
              ? `Expected element to have a non-empty accessible description, but received ${JSON.stringify(actualDescription)}.`
              : `Expected element to have accessible description ${formatExpected(expectedDescription)}, but received ${JSON.stringify(actualDescription)}.`,
          received,
        ),
    };
  },

  toHaveAriaCurrent(received: unknown, expected?: boolean | string): MatcherResult {
    if (!isHtmlElement(received)) {
      return invalidElementResult(this, 'toHaveAriaCurrent', received);
    }

    const actual = ɵgetCurrentState(received);
    const normalizedExpected =
      expected === undefined ? undefined : ɵnormalizeCurrentOption(expected);
    const pass =
      normalizedExpected === undefined ? actual !== false : actual === normalizedExpected;

    return {
      pass,
      actual,
      expected: normalizedExpected,
      message: () =>
        formatWithDom(
          pass
            ? normalizedExpected === undefined
              ? `Expected element not to have aria-current active, but received ${JSON.stringify(actual)}.`
              : `Expected element not to have aria-current ${JSON.stringify(normalizedExpected)}, but received ${JSON.stringify(actual)}.`
            : normalizedExpected === undefined
              ? `Expected element to have aria-current active, but received ${JSON.stringify(actual)}.`
              : `Expected element to have aria-current ${JSON.stringify(normalizedExpected)}, but received ${JSON.stringify(actual)}.`,
          received,
        ),
    };
  },
};

/**
 * Registers `domMatchers` on the provided Vitest/Jest `expect` function (or `globalThis.expect`
 * when omitted). Calling this explicitly keeps `@angular-helpers/testing/matchers` side-effect-free.
 *
 * @param expectFn Optional `expect` function with an `.extend()` method.
 */
export function extendExpect(expectFn?: ExpectWithExtend): void {
  const target = expectFn ?? (globalThis as { expect?: ExpectWithExtend }).expect;
  if (!target || typeof target.extend !== 'function') {
    throw new Error(
      'extendExpect() requires an expect function with an extend() method (pass expect from "vitest" or "@jest/globals", or enable globals).',
    );
  }
  target.extend(domMatchers);
}
