import { TestBed } from '@angular/core/testing';
import { prettyDOM } from './pretty-dom';
import { createQueries, type BoundQueries, type ByRoleOptions } from './queries';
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

function getDocumentQueries(): BoundQueries {
  return createQueries(resolveDocumentBody(), safeTestBedTick);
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

  queryAllByText(text: string | RegExp): HTMLElement[] {
    return getDocumentQueries().queryAllByText(text);
  },

  queryByText(text: string | RegExp): HTMLElement | null {
    return getDocumentQueries().queryByText(text);
  },

  getByText(text: string | RegExp): HTMLElement {
    return getDocumentQueries().getByText(text);
  },

  getAllByText(text: string | RegExp): HTMLElement[] {
    return getDocumentQueries().getAllByText(text);
  },

  findByText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return getDocumentQueries().findByText(text, options);
  },

  findAllByText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByText(text, options);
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

  queryAllByLabelText(text: string | RegExp): HTMLElement[] {
    return getDocumentQueries().queryAllByLabelText(text);
  },

  queryByLabelText(text: string | RegExp): HTMLElement | null {
    return getDocumentQueries().queryByLabelText(text);
  },

  getByLabelText(text: string | RegExp): HTMLElement {
    return getDocumentQueries().getByLabelText(text);
  },

  getAllByLabelText(text: string | RegExp): HTMLElement[] {
    return getDocumentQueries().getAllByLabelText(text);
  },

  findByLabelText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return getDocumentQueries().findByLabelText(text, options);
  },

  findAllByLabelText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByLabelText(text, options);
  },

  // --- TestId queries ---

  queryAllByTestId(testId: string | RegExp): HTMLElement[] {
    return getDocumentQueries().queryAllByTestId(testId);
  },

  queryByTestId(testId: string | RegExp): HTMLElement | null {
    return getDocumentQueries().queryByTestId(testId);
  },

  getByTestId(testId: string | RegExp): HTMLElement {
    return getDocumentQueries().getByTestId(testId);
  },

  getAllByTestId(testId: string | RegExp): HTMLElement[] {
    return getDocumentQueries().getAllByTestId(testId);
  },

  findByTestId(testId: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return getDocumentQueries().findByTestId(testId, options);
  },

  findAllByTestId(testId: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByTestId(testId, options);
  },

  // --- PlaceholderText queries ---

  queryAllByPlaceholderText(text: string | RegExp): HTMLElement[] {
    return getDocumentQueries().queryAllByPlaceholderText(text);
  },

  queryByPlaceholderText(text: string | RegExp): HTMLElement | null {
    return getDocumentQueries().queryByPlaceholderText(text);
  },

  getByPlaceholderText(text: string | RegExp): HTMLElement {
    return getDocumentQueries().getByPlaceholderText(text);
  },

  getAllByPlaceholderText(text: string | RegExp): HTMLElement[] {
    return getDocumentQueries().getAllByPlaceholderText(text);
  },

  findByPlaceholderText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return getDocumentQueries().findByPlaceholderText(text, options);
  },

  findAllByPlaceholderText(
    text: string | RegExp,
    options?: WaitForOptions,
  ): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByPlaceholderText(text, options);
  },

  // --- DisplayValue queries ---

  queryAllByDisplayValue(value: string | RegExp): HTMLElement[] {
    return getDocumentQueries().queryAllByDisplayValue(value);
  },

  queryByDisplayValue(value: string | RegExp): HTMLElement | null {
    return getDocumentQueries().queryByDisplayValue(value);
  },

  getByDisplayValue(value: string | RegExp): HTMLElement {
    return getDocumentQueries().getByDisplayValue(value);
  },

  getAllByDisplayValue(value: string | RegExp): HTMLElement[] {
    return getDocumentQueries().getAllByDisplayValue(value);
  },

  findByDisplayValue(value: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return getDocumentQueries().findByDisplayValue(value, options);
  },

  findAllByDisplayValue(value: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByDisplayValue(value, options);
  },

  // --- AltText queries ---

  queryAllByAltText(text: string | RegExp): HTMLElement[] {
    return getDocumentQueries().queryAllByAltText(text);
  },

  queryByAltText(text: string | RegExp): HTMLElement | null {
    return getDocumentQueries().queryByAltText(text);
  },

  getByAltText(text: string | RegExp): HTMLElement {
    return getDocumentQueries().getByAltText(text);
  },

  getAllByAltText(text: string | RegExp): HTMLElement[] {
    return getDocumentQueries().getAllByAltText(text);
  },

  findByAltText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return getDocumentQueries().findByAltText(text, options);
  },

  findAllByAltText(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByAltText(text, options);
  },

  // --- Title queries ---

  queryAllByTitle(text: string | RegExp): HTMLElement[] {
    return getDocumentQueries().queryAllByTitle(text);
  },

  queryByTitle(text: string | RegExp): HTMLElement | null {
    return getDocumentQueries().queryByTitle(text);
  },

  getByTitle(text: string | RegExp): HTMLElement {
    return getDocumentQueries().getByTitle(text);
  },

  getAllByTitle(text: string | RegExp): HTMLElement[] {
    return getDocumentQueries().getAllByTitle(text);
  },

  findByTitle(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement> {
    return getDocumentQueries().findByTitle(text, options);
  },

  findAllByTitle(text: string | RegExp, options?: WaitForOptions): Promise<HTMLElement[]> {
    return getDocumentQueries().findAllByTitle(text, options);
  },
};
