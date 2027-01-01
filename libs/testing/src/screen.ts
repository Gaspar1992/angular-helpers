import { TestBed } from '@angular/core/testing';
import { prettyDOM } from './pretty-dom';
import {
  createQueries,
  type BoundQueries,
  type ByRoleOptions,
  type Matcher,
  type MatcherOptions,
  type SelectorMatcherOptions,
} from './queries';
import { type WaitForOptions } from './wait-for';

export interface Screen extends BoundQueries {
  /**
   * Logs a formatted DOM snapshot to the console via `prettyDOM()`.
   * Defaults to `document.body` when `element` is omitted.
   */
  debug(element?: Element | Document | Array<Element | Document> | null, maxLength?: number): void;
}

function resolveDocumentBody(): HTMLElement {
  if (typeof document === 'undefined' || !document.body) {
    throw new Error('screen queries require a DOM environment with a document.body.');
  }
  return document.body;
}

function safeTestBedTick(): void {
  try {
    TestBed.tick();
  } catch {
    // Allow standalone DOM usage outside an active TestBed.
  }
}

const documentQueriesCache = new WeakMap<HTMLElement, BoundQueries>();

function getDocumentQueries(): BoundQueries {
  const body = resolveDocumentBody();
  let queries = documentQueriesCache.get(body);
  if (!queries) {
    queries = createQueries(body, safeTestBedTick);
    documentQueriesCache.set(body, queries);
  }
  return queries;
}

/**
 * Global Testing Library-style query object bound lazily to `document.body`.
 *
 * Ideal for querying portaled overlays, dialogs, menus, and tooltips rendered outside
 * `fixture.nativeElement`. Resolves `document.body` on every call so module import is
 * safe in non-DOM environments and no DOM references leak across tests.
 */
export const screen: Screen = {
  debug(element?: Element | Document | Array<Element | Document> | null, maxLength?: number): void {
    const output = Array.isArray(element)
      ? element.map((el) => prettyDOM(el, maxLength)).join('\n\n')
      : prettyDOM(element ?? resolveDocumentBody(), maxLength);
    // oxlint-disable-next-line no-console
    console.log(output);
  },

  // --- Text queries ---

  queryAllByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] {
    return getDocumentQueries().queryAllByText(text, options);
  },

  queryByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement | null {
    return getDocumentQueries().queryByText(text, options);
  },

  getByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement {
    return getDocumentQueries().getByText(text, options);
  },

  getAllByText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] {
    return getDocumentQueries().getAllByText(text, options);
  },

  findByText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return getDocumentQueries().findByText(text, options, waitForOptions);
  },

  findAllByText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByText(text, options, waitForOptions);
  },

  // --- Role queries ---

  queryAllByRole(role: string, options?: ByRoleOptions): HTMLElement[] {
    return getDocumentQueries().queryAllByRole(role, options);
  },

  queryByRole(role: string, options?: ByRoleOptions): HTMLElement | null {
    return getDocumentQueries().queryByRole(role, options);
  },

  getByRole(role: string, options?: ByRoleOptions): HTMLElement {
    return getDocumentQueries().getByRole(role, options);
  },

  getAllByRole(role: string, options?: ByRoleOptions): HTMLElement[] {
    return getDocumentQueries().getAllByRole(role, options);
  },

  findByRole(
    role: string,
    options?: ByRoleOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return getDocumentQueries().findByRole(role, options, waitForOptions);
  },

  findAllByRole(
    role: string,
    options?: ByRoleOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByRole(role, options, waitForOptions);
  },

  // --- LabelText queries ---

  queryAllByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] {
    return getDocumentQueries().queryAllByLabelText(text, options);
  },

  queryByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement | null {
    return getDocumentQueries().queryByLabelText(text, options);
  },

  getByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement {
    return getDocumentQueries().getByLabelText(text, options);
  },

  getAllByLabelText(text: Matcher, options?: SelectorMatcherOptions): HTMLElement[] {
    return getDocumentQueries().getAllByLabelText(text, options);
  },

  findByLabelText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return getDocumentQueries().findByLabelText(text, options, waitForOptions);
  },

  findAllByLabelText(
    text: Matcher,
    options?: SelectorMatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByLabelText(text, options, waitForOptions);
  },

  // --- TestId queries ---

  queryAllByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement[] {
    return getDocumentQueries().queryAllByTestId(testId, options);
  },

  queryByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement | null {
    return getDocumentQueries().queryByTestId(testId, options);
  },

  getByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement {
    return getDocumentQueries().getByTestId(testId, options);
  },

  getAllByTestId(testId: Matcher, options?: MatcherOptions): HTMLElement[] {
    return getDocumentQueries().getAllByTestId(testId, options);
  },

  findByTestId(
    testId: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return getDocumentQueries().findByTestId(testId, options, waitForOptions);
  },

  findAllByTestId(
    testId: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByTestId(testId, options, waitForOptions);
  },

  // --- PlaceholderText queries ---

  queryAllByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return getDocumentQueries().queryAllByPlaceholderText(text, options);
  },

  queryByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement | null {
    return getDocumentQueries().queryByPlaceholderText(text, options);
  },

  getByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement {
    return getDocumentQueries().getByPlaceholderText(text, options);
  },

  getAllByPlaceholderText(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return getDocumentQueries().getAllByPlaceholderText(text, options);
  },

  findByPlaceholderText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return getDocumentQueries().findByPlaceholderText(text, options, waitForOptions);
  },

  findAllByPlaceholderText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByPlaceholderText(text, options, waitForOptions);
  },

  // --- DisplayValue queries ---

  queryAllByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement[] {
    return getDocumentQueries().queryAllByDisplayValue(value, options);
  },

  queryByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement | null {
    return getDocumentQueries().queryByDisplayValue(value, options);
  },

  getByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement {
    return getDocumentQueries().getByDisplayValue(value, options);
  },

  getAllByDisplayValue(value: Matcher, options?: MatcherOptions): HTMLElement[] {
    return getDocumentQueries().getAllByDisplayValue(value, options);
  },

  findByDisplayValue(
    value: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return getDocumentQueries().findByDisplayValue(value, options, waitForOptions);
  },

  findAllByDisplayValue(
    value: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByDisplayValue(value, options, waitForOptions);
  },

  // --- AltText queries ---

  queryAllByAltText(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return getDocumentQueries().queryAllByAltText(text, options);
  },

  queryByAltText(text: Matcher, options?: MatcherOptions): HTMLElement | null {
    return getDocumentQueries().queryByAltText(text, options);
  },

  getByAltText(text: Matcher, options?: MatcherOptions): HTMLElement {
    return getDocumentQueries().getByAltText(text, options);
  },

  getAllByAltText(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return getDocumentQueries().getAllByAltText(text, options);
  },

  findByAltText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return getDocumentQueries().findByAltText(text, options, waitForOptions);
  },

  findAllByAltText(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByAltText(text, options, waitForOptions);
  },

  // --- Title queries ---

  queryAllByTitle(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return getDocumentQueries().queryAllByTitle(text, options);
  },

  queryByTitle(text: Matcher, options?: MatcherOptions): HTMLElement | null {
    return getDocumentQueries().queryByTitle(text, options);
  },

  getByTitle(text: Matcher, options?: MatcherOptions): HTMLElement {
    return getDocumentQueries().getByTitle(text, options);
  },

  getAllByTitle(text: Matcher, options?: MatcherOptions): HTMLElement[] {
    return getDocumentQueries().getAllByTitle(text, options);
  },

  findByTitle(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement> {
    return getDocumentQueries().findByTitle(text, options, waitForOptions);
  },

  findAllByTitle(
    text: Matcher,
    options?: MatcherOptions | WaitForOptions,
    waitForOptions?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByTitle(text, options, waitForOptions);
  },
};
