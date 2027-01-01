import type {} from 'vitest';

/**
 * Result returned by a Vitest/Jest custom matcher implementation.
 */
export interface MatcherResult {
  pass: boolean;
  message: () => string;
  actual?: unknown;
  expected?: unknown;
}

/**
 * Subset of Vitest/Jest `MatcherContext` (`this`) used by `domMatchers`.
 */
export interface MatcherContext {
  isNot?: boolean;
  promise?: string;
}

/**
 * Minimal `expect` contract accepted by `extendExpect()`.
 * Compatible with Vitest's `expect` and Jest's `expect` without importing either runner.
 */
export interface ExpectWithExtend {
  extend(matchers: Record<string, (this: MatcherContext, ...args: never[]) => MatcherResult>): void;
}

/**
 * Options for `toHaveTextContent()`.
 */
export interface TextContentOptions {
  /** Whether to collapse whitespace and trim before matching. Defaults to `true`. */
  normalizeWhitespace?: boolean;
}

/**
 * Options for `toHaveClass()`.
 */
export interface ClassMatcherOptions {
  /** When `true`, the element's class list must match the expected classes exactly (no extra classes). */
  exact?: boolean;
}

/**
 * TypeScript interface describing all DOM and WCAG 2.2 accessibility matchers
 * exported by `@angular-helpers/testing/matchers`.
 */
export interface DomMatchers<R = void> {
  /** Asserts that a DOM node is attached to the active document. */
  toBeInTheDocument(): R;

  /**
   * Asserts that an element is connected to the document and not hidden via `hidden`,
   * `aria-hidden="true"`, closed `<dialog>`, `display: none`, or `visibility: hidden`/`collapse`.
   */
  toBeVisible(): R;

  /**
   * Asserts that an element's `textContent` matches the expected string (substring match, or
   * exact empty check when `''`) or `RegExp`.
   */
  toHaveTextContent(expected: string | RegExp, options?: TextContentOptions): R;

  /**
   * Asserts that an element has the given HTML/ARIA attribute, optionally matching an expected
   * value or `RegExp`.
   */
  toHaveAttribute(attr: string, expectedValue?: string | RegExp): R;

  /**
   * Asserts that an element has the given CSS class name(s). Accepts space-separated strings,
   * multiple arguments, and an optional trailing `{ exact: true }` option.
   */
  toHaveClass(...expected: Array<string | ClassMatcherOptions>): R;

  /**
   * Asserts that an element has the specified CSS styles (inline or computed), passed either as
   * a CSS declaration string or a style property record.
   */
  toHaveStyle(css: string | Record<string, string | number>): R;

  /** Asserts that an element currently has DOM focus (`document.activeElement`). */
  toHaveFocus(): R;

  /**
   * Asserts that a form control (`<input>`, `<textarea>`, `<select>`, `<option>`, `<meter>`,
   * `<progress>`) has the expected value (or any non-empty value when omitted).
   */
  toHaveValue(expected?: string | readonly string[] | number | null): R;

  /** Asserts that an element has no element children and no non-whitespace text content. */
  toBeEmptyDOMElement(): R;

  /**
   * Asserts that an element is disabled via native `disabled`, `aria-disabled="true"`, or an
   * ancestor `<fieldset disabled>` (respecting the first `<legend>` exemption).
   */
  toBeDisabled(): R;

  /** Asserts that an element is enabled (the inverse of `toBeDisabled()`). */
  toBeEnabled(): R;

  /** Asserts that a checkbox, radio button, or ARIA checkable widget is checked. */
  toBeChecked(): R;

  /**
   * Asserts that a checkbox is indeterminate (and unchecked) or an ARIA widget has
   * `aria-checked="mixed"`.
   */
  toBePartiallyChecked(): R;

  /** Asserts that an `<option>` or ARIA selectable widget (`aria-selected="true"`) is selected. */
  toBeSelected(): R;

  /** Asserts that a form control is required via native `required` or `aria-required="true"`. */
  toBeRequired(): R;

  /**
   * Asserts that an element is invalid via `aria-invalid` (`"true"`, `"grammar"`, `"spelling"`)
   * or native HTML constraint validation (`checkValidity() === false`).
   */
  toBeInvalid(): R;

  /** Asserts that an element is valid (the inverse of `toBeInvalid()`). */
  toBeValid(): R;

  /**
   * Asserts that an element has the expected explicit or implicit WAI-ARIA role
   * (matching `@angular-helpers/testing`'s `getByRole()` semantics).
   */
  toHaveRole(expectedRole: string): R;

  /**
   * Asserts that an element's computed WAI-ARIA accessible name matches the expected string
   * (exact match after whitespace normalization) or `RegExp`, or is non-empty when omitted.
   */
  toHaveAccessibleName(expectedName?: string | RegExp): R;

  /**
   * Asserts that an element's computed WAI-ARIA accessible description (`aria-describedby` or
   * `aria-description`) matches the expected string or `RegExp`, or is non-empty when omitted.
   */
  toHaveAccessibleDescription(expectedDescription?: string | RegExp): R;

  /**
   * Asserts that an element's `aria-current` state matches the expected value (`'page'`,
   * `'step'`, `'location'`, `'date'`, `'time'`, `true`, `false`), or is active when omitted.
   */
  toHaveAriaCurrent(expected?: boolean | string): R;
}

/**
 * Map of pure matcher implementations compatible with `expect.extend()`.
 */
export type DomMatcherMap = {
  [K in keyof DomMatchers]: (
    this: MatcherContext,
    received: unknown,
    ...args: Parameters<DomMatchers[K]>
  ) => MatcherResult;
};

declare module 'vitest' {
  interface Assertion<T> extends DomMatchers<void> {
    /** @internal Preserves Vitest's generic type parameter for interface merging. */
    readonly __angularHelpersMatchersBrand?: T;
  }
  interface AsymmetricMatchersContaining extends DomMatchers<void> {}
}

declare global {
  namespace jest {
    interface Matchers<R, T> extends DomMatchers<R> {
      /** @internal Preserves Jest's generic type parameter for interface merging. */
      readonly __angularHelpersMatchersBrand?: T;
    }
    interface InverseAsymmetricMatchers extends DomMatchers<void> {}
  }
}
