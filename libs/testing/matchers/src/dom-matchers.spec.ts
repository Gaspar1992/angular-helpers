import { Component, input, output, provideZonelessChangeDetection, signal } from '@angular/core';
import { render, waitFor } from '@angular-helpers/testing';
import { domMatchers, extendExpect, type DomMatchers, type ExpectWithExtend } from './index';
import { afterEach, beforeAll, describe, expect, expectTypeOf, it, vi } from 'vitest';

function expectFailureMessage(assertion: () => void): string {
  try {
    assertion();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('Expected assertion to fail, but it passed.');
}

describe('@angular-helpers/testing/matchers', () => {
  beforeAll(() => {
    extendExpect(expect);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('registration (extendExpect & domMatchers)', () => {
    it('registers domMatchers via expect.extend() and extendExpect()', () => {
      const mockExtend = vi.fn();
      const fakeExpect: ExpectWithExtend = { extend: mockExtend };

      extendExpect(fakeExpect);
      expect(mockExtend).toHaveBeenCalledTimes(1);
      expect(mockExtend).toHaveBeenCalledWith(domMatchers);
    });

    it('registers domMatchers on globalThis.expect when called without arguments', () => {
      const originalGlobalExpect = (globalThis as { expect?: unknown }).expect;
      const mockExtend = vi.fn();
      (globalThis as { expect?: ExpectWithExtend }).expect = { extend: mockExtend };

      try {
        extendExpect();
        expect(mockExtend).toHaveBeenCalledTimes(1);
        expect(mockExtend).toHaveBeenCalledWith(domMatchers);
      } finally {
        (globalThis as { expect?: unknown }).expect = originalGlobalExpect;
      }
    });

    it('throws a clear error when no expect.extend function is available', () => {
      const originalGlobalExpect = (globalThis as { expect?: unknown }).expect;
      (globalThis as { expect?: unknown }).expect = undefined;

      try {
        expect(() => extendExpect()).toThrow(
          /requires an expect function with an extend\(\) method/,
        );
      } finally {
        (globalThis as { expect?: unknown }).expect = originalGlobalExpect;
      }
    });

    it('provides strict TypeScript inference on expect(el) for Vitest Assertion', () => {
      const button = document.createElement('button');
      const assertion = expect(button);
      expectTypeOf(assertion.toBeInTheDocument).toEqualTypeOf<DomMatchers['toBeInTheDocument']>();
      expectTypeOf(assertion.toBeVisible).toEqualTypeOf<DomMatchers['toBeVisible']>();
      expectTypeOf(assertion.toBeDisabled).toEqualTypeOf<DomMatchers['toBeDisabled']>();
      expectTypeOf(assertion.toHaveAccessibleName).toEqualTypeOf<
        DomMatchers['toHaveAccessibleName']
      >();
      expectTypeOf(assertion.toHaveAriaCurrent).toEqualTypeOf<DomMatchers['toHaveAriaCurrent']>();
    });
  });

  describe('toBeInTheDocument', () => {
    it('passes for connected elements and fails for detached or null values', () => {
      const connected = document.createElement('div');
      connected.textContent = 'Mounted';
      document.body.appendChild(connected);

      const detached = document.createElement('span');
      detached.textContent = 'Detached';

      expect(connected).toBeInTheDocument();
      expect(detached).not.toBeInTheDocument();
      expect(null).not.toBeInTheDocument();
      expect(undefined).not.toBeInTheDocument();

      const detachedMsg = expectFailureMessage(() => expect(detached).toBeInTheDocument());
      expect(detachedMsg).toContain('not connected to the document');
      expect(detachedMsg).toContain('<span>Detached</span>');

      const negatedMsg = expectFailureMessage(() => expect(connected).not.toBeInTheDocument());
      expect(negatedMsg).toContain('Expected element not to be in the document');
      expect(negatedMsg).toContain('<div>Mounted</div>');

      const nullMsg = expectFailureMessage(() => expect(null).toBeInTheDocument());
      expect(nullMsg).toContain('received null');
    });

    it('fails safely for non-Node values in both positive and negated assertions', () => {
      expect(expectFailureMessage(() => expect('hello').toBeInTheDocument())).toContain(
        'string ("hello")',
      );
      expect(expectFailureMessage(() => expect(42).not.toBeInTheDocument())).toContain(
        'number (42)',
      );
    });
  });

  describe('toBeVisible', () => {
    it('evaluates visibility identically to queries.ts (hidden, aria-hidden, dialog, display, visibility)', () => {
      document.body.innerHTML = `
        <div id="visible">Visible</div>
        <div id="hidden-attr" hidden>Hidden attr</div>
        <div id="aria-hidden" aria-hidden="true">Aria hidden</div>
        <dialog id="closed-dialog">Closed</dialog>
        <dialog id="open-dialog" open>Open</dialog>
        <div style="display: none"><span id="ancestor-display-none">Child</span></div>
        <div style="visibility: hidden">
          <span id="inherited-hidden">Hidden</span>
          <span id="child-visible" style="visibility: visible">Visible child</span>
        </div>
        <div id="collapsed" style="visibility: collapse">Collapsed</div>
      `;

      expect(document.getElementById('visible')).toBeVisible();
      expect(document.getElementById('open-dialog')).toBeVisible();
      expect(document.getElementById('child-visible')).toBeVisible();

      expect(document.getElementById('hidden-attr')).not.toBeVisible();
      expect(document.getElementById('aria-hidden')).not.toBeVisible();
      expect(document.getElementById('closed-dialog')).not.toBeVisible();
      expect(document.getElementById('ancestor-display-none')).not.toBeVisible();
      expect(document.getElementById('inherited-hidden')).not.toBeVisible();
      expect(document.getElementById('collapsed')).not.toBeVisible();

      const detached = document.createElement('div');
      expect(detached).not.toBeVisible();
      expect(expectFailureMessage(() => expect(detached).toBeVisible())).toContain(
        'not connected to the document',
      );

      const hiddenMsg = expectFailureMessage(() =>
        expect(document.getElementById('hidden-attr')).toBeVisible(),
      );
      expect(hiddenMsg).toContain('Expected element to be visible, but it is hidden');
      expect(hiddenMsg).toContain('hidden');

      const negatedMsg = expectFailureMessage(() =>
        expect(document.getElementById('visible')).not.toBeVisible(),
      );
      expect(negatedMsg).toContain('Expected element not to be visible');
    });
  });

  describe('toHaveTextContent', () => {
    it('matches normalized substrings, exact empty string, raw whitespace, and RegExp', () => {
      const div = document.createElement('div');
      div.innerHTML = '  Hello   <span>World</span>  ';
      document.body.appendChild(div);

      expect(div).toHaveTextContent('Hello World');
      expect(div).toHaveTextContent('World');
      expect(div).toHaveTextContent(/hello\s+world/gi);
      expect(div).not.toHaveTextContent('Goodbye');
      expect(div).toHaveTextContent('  Hello   World  ', { normalizeWhitespace: false });

      const empty = document.createElement('div');
      expect(empty).toHaveTextContent('');
      expect(div).not.toHaveTextContent('');

      const msg = expectFailureMessage(() => expect(div).toHaveTextContent('Missing'));
      expect(msg).toContain('"Missing"');
      expect(msg).toContain('"Hello World"');
      expect(msg).toContain('<span>World</span>');
    });
  });

  describe('toHaveAttribute', () => {
    it('checks attribute existence, exact value, and RegExp value', () => {
      const link = document.createElement('a');
      link.setAttribute('href', 'https://example.com/docs');
      link.setAttribute('data-active', '');
      document.body.appendChild(link);

      expect(link).toHaveAttribute('href');
      expect(link).toHaveAttribute('href', 'https://example.com/docs');
      expect(link).toHaveAttribute('href', /\/docs$/g);
      expect(link).toHaveAttribute('data-active', '');
      expect(link).not.toHaveAttribute('target');
      expect(link).not.toHaveAttribute('href', '/other');

      const missingMsg = expectFailureMessage(() => expect(link).toHaveAttribute('target'));
      expect(missingMsg).toContain('attribute "target"');
      expect(missingMsg).toContain('not present');

      const mismatchMsg = expectFailureMessage(() => expect(link).toHaveAttribute('href', '/bad'));
      expect(mismatchMsg).toContain('"/bad"');
      expect(mismatchMsg).toContain('"https://example.com/docs"');

      const negatedMsg = expectFailureMessage(() => expect(link).not.toHaveAttribute('href'));
      expect(negatedMsg).toContain('not to have attribute "href"');
    });
  });

  describe('toHaveClass', () => {
    it('supports single classes, space-separated classes, multiple args, exact mode, and no-arg check', () => {
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary active';
      document.body.appendChild(btn);

      expect(btn).toHaveClass();
      expect(btn).toHaveClass('btn');
      expect(btn).toHaveClass('btn', 'active');
      expect(btn).toHaveClass('btn btn-primary');
      expect(btn).toHaveClass('active btn btn-primary', { exact: true });
      expect(btn).not.toHaveClass('btn-secondary');
      expect(btn).not.toHaveClass('btn btn-primary', { exact: true });

      const plain = document.createElement('div');
      expect(plain).not.toHaveClass();

      const msg = expectFailureMessage(() => expect(btn).toHaveClass('missing'));
      expect(msg).toContain('"missing"');
      expect(msg).toContain('"btn btn-primary active"');
    });
  });

  describe('toHaveStyle', () => {
    it('matches inline and computed styles via CSS string or property object', () => {
      const box = document.createElement('div');
      box.style.color = 'red';
      box.style.backgroundColor = 'blue';
      box.style.setProperty('--accent', '#00ff00');
      document.body.appendChild(box);

      expect(box).toHaveStyle('color: red; background-color: blue');
      expect(box).toHaveStyle({ color: 'rgb(255, 0, 0)', backgroundColor: 'blue' });
      expect(box).toHaveStyle({ '--accent': '#00ff00' });
      expect(box).not.toHaveStyle('color: green');
      expect(box).not.toHaveStyle({ display: 'none' });

      const msg = expectFailureMessage(() => expect(box).toHaveStyle({ color: 'green' }));
      expect(msg).toContain('color');
      expect(msg).toContain('"green"');
      expect(msg).toContain('rgb(255, 0, 0)');
    });
  });

  describe('toHaveFocus', () => {
    it('checks activeElement focus state and reports currently focused element on failure', () => {
      const first = document.createElement('button');
      first.textContent = 'First';
      const second = document.createElement('button');
      second.textContent = 'Second';
      document.body.append(first, second);

      expect(first).not.toHaveFocus();

      first.focus();
      expect(first).toHaveFocus();
      expect(second).not.toHaveFocus();

      const msg = expectFailureMessage(() => expect(second).toHaveFocus());
      expect(msg).toContain('Expected element to have focus');
      expect(msg).toContain('Currently focused element');
      expect(msg).toContain('<button>First</button>');

      const negatedMsg = expectFailureMessage(() => expect(first).not.toHaveFocus());
      expect(negatedMsg).toContain('Expected element not to have focus');
    });
  });

  describe('toHaveValue', () => {
    it('supports text/number inputs, textarea, single/multiple select, option, progress, and meter', () => {
      document.body.innerHTML = `
        <input id="text" type="text" value="Ada" />
        <input id="num" type="number" value="42" />
        <input id="empty-num" type="number" value="" />
        <textarea id="bio">Engineer</textarea>
        <select id="role">
          <option value="admin">Admin</option>
          <option value="user" selected>User</option>
        </select>
        <select id="tags" multiple>
          <option value="ts" selected>TS</option>
          <option value="ng" selected>NG</option>
          <option value="css">CSS</option>
        </select>
        <progress id="prog" value="60" max="100"></progress>
        <meter id="met" value="0.7"></meter>
      `;

      expect(document.getElementById('text')).toHaveValue('Ada');
      expect(document.getElementById('text')).toHaveValue();
      expect(document.getElementById('num')).toHaveValue(42);
      expect(document.getElementById('empty-num')).toHaveValue(null);
      expect(document.getElementById('empty-num')).not.toHaveValue();
      expect(document.getElementById('bio')).toHaveValue('Engineer');
      expect(document.getElementById('role')).toHaveValue('user');
      expect(document.getElementById('tags')).toHaveValue(['ts', 'ng']);
      expect(document.getElementById('tags')).toHaveValue();
      expect(document.getElementById('tags')).not.toHaveValue(['ts']);
      expect(document.getElementById('prog')).toHaveValue(60);
      expect(document.getElementById('met')).toHaveValue(0.7);

      const option = document.querySelector('#role option[value="admin"]');
      expect(option).toHaveValue('admin');

      const msg = expectFailureMessage(() =>
        expect(document.getElementById('text')).toHaveValue('Grace'),
      );
      expect(msg).toContain('"Grace"');
      expect(msg).toContain('"Ada"');
    });
  });

  describe('toBeEmptyDOMElement', () => {
    it('passes for empty, whitespace-only, and comment-only elements, and fails for content', () => {
      const empty = document.createElement('div');
      const whitespaceAndComment = document.createElement('div');
      whitespaceAndComment.innerHTML = '   <!-- comment -->  ';
      const withText = document.createElement('div');
      withText.textContent = 'Hello';
      const withChild = document.createElement('div');
      withChild.innerHTML = '<span></span>';

      expect(empty).toBeEmptyDOMElement();
      expect(whitespaceAndComment).toBeEmptyDOMElement();
      expect(withText).not.toBeEmptyDOMElement();
      expect(withChild).not.toBeEmptyDOMElement();

      const msg = expectFailureMessage(() => expect(withChild).toBeEmptyDOMElement());
      expect(msg).toContain('Expected element to be empty');
      expect(msg).toContain('<span />');
    });
  });

  describe('toBeDisabled & toBeEnabled', () => {
    it('matches user-event.ts semantics including native disabled, aria-disabled, and fieldset[disabled] first legend', () => {
      document.body.innerHTML = `
        <button id="native-disabled" disabled>Disabled</button>
        <button id="aria-disabled" aria-disabled="true">ARIA Disabled</button>
        <button id="enabled">Enabled</button>
        <fieldset disabled>
          <legend>
            <input id="first-legend-input" type="checkbox" />
          </legend>
          <legend>
            <input id="second-legend-input" type="checkbox" />
          </legend>
          <button id="inside-fieldset">Inside</button>
        </fieldset>
      `;

      expect(document.getElementById('native-disabled')).toBeDisabled();
      expect(document.getElementById('native-disabled')).not.toBeEnabled();

      expect(document.getElementById('aria-disabled')).toBeDisabled();
      expect(document.getElementById('aria-disabled')).not.toBeEnabled();

      expect(document.getElementById('enabled')).toBeEnabled();
      expect(document.getElementById('enabled')).not.toBeDisabled();

      // First <legend> inside <fieldset disabled> remains enabled per HTML spec
      expect(document.getElementById('first-legend-input')).toBeEnabled();
      expect(document.getElementById('first-legend-input')).not.toBeDisabled();

      // Controls in subsequent legends or directly in the disabled fieldset are disabled
      expect(document.getElementById('second-legend-input')).toBeDisabled();
      expect(document.getElementById('inside-fieldset')).toBeDisabled();

      const msg = expectFailureMessage(() =>
        expect(document.getElementById('enabled')).toBeDisabled(),
      );
      expect(msg).toContain('Expected element to be disabled, but it is enabled');
      expect(msg).toContain('Enabled');
    });
  });

  describe('toBeChecked, toBePartiallyChecked & toBeSelected', () => {
    it('evaluates native checkbox/radio/option and ARIA checked/mixed/selected states', () => {
      document.body.innerHTML = `
        <input id="cb-checked" type="checkbox" checked />
        <input id="cb-unchecked" type="checkbox" />
        <input id="cb-indeterminate" type="checkbox" />
        <div id="aria-checked" role="checkbox" aria-checked="true"></div>
        <div id="aria-mixed" role="checkbox" aria-checked="mixed"></div>
        <select>
          <option id="opt-selected" selected>One</option>
          <option id="opt-unselected">Two</option>
        </select>
        <div id="tab-selected" role="tab" aria-selected="true">Tab 1</div>
        <div id="tab-unselected" role="tab" aria-selected="false">Tab 2</div>
      `;

      const indeterminate = document.getElementById('cb-indeterminate') as HTMLInputElement;
      indeterminate.indeterminate = true;

      expect(document.getElementById('cb-checked')).toBeChecked();
      expect(document.getElementById('cb-unchecked')).not.toBeChecked();
      expect(document.getElementById('aria-checked')).toBeChecked();
      expect(document.getElementById('aria-mixed')).not.toBeChecked();

      expect(indeterminate).toBePartiallyChecked();
      expect(document.getElementById('aria-mixed')).toBePartiallyChecked();
      expect(document.getElementById('cb-checked')).not.toBePartiallyChecked();

      expect(document.getElementById('opt-selected')).toBeSelected();
      expect(document.getElementById('opt-unselected')).not.toBeSelected();
      expect(document.getElementById('tab-selected')).toBeSelected();
      expect(document.getElementById('tab-unselected')).not.toBeSelected();
    });
  });

  describe('toBeRequired, toBeInvalid & toBeValid', () => {
    it('evaluates native required/constraint validation and ARIA required/invalid states', () => {
      document.body.innerHTML = `
        <input id="req-input" required value="" />
        <input id="valid-input" required value="filled" />
        <input id="hidden-req" type="hidden" required />
        <div id="aria-req" role="textbox" aria-required="true"></div>
        <div id="aria-inv" role="textbox" aria-invalid="true"></div>
        <div id="aria-grammar" role="textbox" aria-invalid="grammar"></div>
        <div id="aria-valid" role="textbox" aria-invalid="false"></div>
      `;

      expect(document.getElementById('req-input')).toBeRequired();
      expect(document.getElementById('aria-req')).toBeRequired();
      expect(document.getElementById('hidden-req')).not.toBeRequired();

      expect(document.getElementById('req-input')).toBeInvalid();
      expect(document.getElementById('req-input')).not.toBeValid();

      expect(document.getElementById('valid-input')).toBeValid();
      expect(document.getElementById('valid-input')).not.toBeInvalid();

      expect(document.getElementById('aria-inv')).toBeInvalid();
      expect(document.getElementById('aria-grammar')).toBeInvalid();
      expect(document.getElementById('aria-valid')).toBeValid();
    });
  });

  describe('toHaveRole', () => {
    it('matches explicit and implicit WAI-ARIA roles identically to queries.ts', () => {
      document.body.innerHTML = `
        <button id="btn">Save</button>
        <a id="link" href="/home">Home</a>
        <a id="anchor-no-href">Placeholder</a>
        <section id="named-section" aria-label="Settings"></section>
        <section id="unnamed-section"></section>
        <header id="top-header"></header>
        <article><header id="nested-header"></header></article>
        <div id="explicit" role="switch"></div>
        <div id="fallback-role" role="invalid-role button"></div>
      `;

      expect(document.getElementById('btn')).toHaveRole('button');
      expect(document.getElementById('link')).toHaveRole('link');
      expect(document.getElementById('anchor-no-href')).not.toHaveRole('link');
      expect(document.getElementById('named-section')).toHaveRole('region');
      expect(document.getElementById('unnamed-section')).not.toHaveRole('region');
      expect(document.getElementById('top-header')).toHaveRole('banner');
      expect(document.getElementById('nested-header')).not.toHaveRole('banner');
      expect(document.getElementById('explicit')).toHaveRole('switch');
      expect(document.getElementById('fallback-role')).toHaveRole('button');

      const msg = expectFailureMessage(() =>
        expect(document.getElementById('btn')).toHaveRole('link'),
      );
      expect(msg).toContain('"link"');
      expect(msg).toContain('"button"');
    });
  });

  describe('toHaveAccessibleName & toHaveAccessibleDescription', () => {
    it('computes accessible names and descriptions identically to queries.ts', () => {
      document.body.innerHTML = `
        <span id="lbl-1">Account</span>
        <span id="lbl-2">Settings</span>
        <span id="desc-1">Manage email and password</span>
        <button id="by-labelled" aria-labelledby="lbl-1 lbl-2" aria-describedby="desc-1">X</button>
        <button id="by-aria" aria-label="Close modal" aria-description="Press Escape to close">X</button>
        <label for="email">Email address</label>
        <input id="email" type="email" />
        <img id="avatar" alt="Ada Lovelace" />
        <input id="submit-btn" type="submit" value="Send" />
        <div id="unnamed"></div>
      `;

      const byLabelled = document.getElementById('by-labelled');
      expect(byLabelled).toHaveAccessibleName();
      expect(byLabelled).toHaveAccessibleName('Account Settings');
      expect(byLabelled).toHaveAccessibleName(/account\s+settings/i);
      expect(byLabelled).toHaveAccessibleDescription();
      expect(byLabelled).toHaveAccessibleDescription('Manage email and password');

      const byAria = document.getElementById('by-aria');
      expect(byAria).toHaveAccessibleName('Close modal');
      expect(byAria).toHaveAccessibleDescription('Press Escape to close');
      expect(byAria).toHaveAccessibleDescription(/Escape/i);

      expect(document.getElementById('email')).toHaveAccessibleName('Email address');
      expect(document.getElementById('avatar')).toHaveAccessibleName('Ada Lovelace');
      expect(document.getElementById('submit-btn')).toHaveAccessibleName('Send');

      expect(document.getElementById('unnamed')).not.toHaveAccessibleName();
      expect(document.getElementById('unnamed')).not.toHaveAccessibleDescription();

      const nameMsg = expectFailureMessage(() => expect(byAria).toHaveAccessibleName('Wrong name'));
      expect(nameMsg).toContain('"Wrong name"');
      expect(nameMsg).toContain('"Close modal"');
      expect(nameMsg).toContain('aria-label="Close modal"');

      const descMsg = expectFailureMessage(() =>
        expect(byAria).toHaveAccessibleDescription('Wrong description'),
      );
      expect(descMsg).toContain('"Wrong description"');
      expect(descMsg).toContain('"Press Escape to close"');
    });
  });

  describe('toHaveAriaCurrent', () => {
    it('evaluates aria-current token and boolean states identically to queries.ts', () => {
      document.body.innerHTML = `
        <a id="page-link" href="/home" aria-current="page">Home</a>
        <a id="step-link" href="/step2" aria-current="step">Step 2</a>
        <a id="bool-true" href="/active" aria-current="true">Active</a>
        <a id="bool-false" href="/inactive" aria-current="false">Inactive</a>
        <a id="none" href="/other">Other</a>
      `;

      expect(document.getElementById('page-link')).toHaveAriaCurrent();
      expect(document.getElementById('page-link')).toHaveAriaCurrent('page');
      expect(document.getElementById('page-link')).not.toHaveAriaCurrent('step');

      expect(document.getElementById('step-link')).toHaveAriaCurrent('step');
      expect(document.getElementById('bool-true')).toHaveAriaCurrent(true);
      expect(document.getElementById('bool-true')).toHaveAriaCurrent('true');

      expect(document.getElementById('bool-false')).not.toHaveAriaCurrent();
      expect(document.getElementById('bool-false')).toHaveAriaCurrent(false);
      expect(document.getElementById('bool-false')).toHaveAriaCurrent('false');
      expect(document.getElementById('none')).not.toHaveAriaCurrent();

      const msg = expectFailureMessage(() =>
        expect(document.getElementById('page-link')).toHaveAriaCurrent('location'),
      );
      expect(msg).toContain('"location"');
      expect(msg).toContain('"page"');
    });
  });

  describe('null and non-Element safety across matchers', () => {
    it('handles null, undefined, primitives, symbols, and plain objects safely without throwing TypeErrors', () => {
      const circular: Record<string, unknown> = {};
      circular['self'] = circular;
      const invalidValues: unknown[] = [
        null,
        undefined,
        'text',
        123,
        true,
        Symbol('s'),
        {},
        circular,
        () => undefined,
      ];
      for (const value of invalidValues) {
        expect(expectFailureMessage(() => expect(value).toBeVisible())).toContain(
          'Expected a DOM Element for toBeVisible()',
        );
        expect(expectFailureMessage(() => expect(value).not.toBeVisible())).toContain(
          'Expected a DOM Element for toBeVisible()',
        );
        expect(expectFailureMessage(() => expect(value).toBeDisabled())).toContain(
          'Expected a DOM Element for toBeDisabled()',
        );
        expect(expectFailureMessage(() => expect(value).toBeEnabled())).toContain(
          'Expected a DOM Element for toBeEnabled()',
        );
        expect(expectFailureMessage(() => expect(value).toBeChecked())).toContain(
          'Expected a DOM Element for toBeChecked()',
        );
        expect(expectFailureMessage(() => expect(value).toBePartiallyChecked())).toContain(
          'Expected a DOM Element for toBePartiallyChecked()',
        );
        expect(expectFailureMessage(() => expect(value).toBeSelected())).toContain(
          'Expected a DOM Element for toBeSelected()',
        );
        expect(expectFailureMessage(() => expect(value).toBeRequired())).toContain(
          'Expected a DOM Element for toBeRequired()',
        );
        expect(expectFailureMessage(() => expect(value).toBeInvalid())).toContain(
          'Expected a DOM Element for toBeInvalid()',
        );
        expect(expectFailureMessage(() => expect(value).toBeValid())).toContain(
          'Expected a DOM Element for toBeValid()',
        );
        expect(expectFailureMessage(() => expect(value).toHaveTextContent('x'))).toContain(
          'Expected a DOM Element for toHaveTextContent()',
        );
        expect(expectFailureMessage(() => expect(value).toHaveAttribute('id'))).toContain(
          'Expected a DOM Element for toHaveAttribute()',
        );
        expect(expectFailureMessage(() => expect(value).toHaveClass('a'))).toContain(
          'Expected a DOM Element for toHaveClass()',
        );
        expect(expectFailureMessage(() => expect(value).toHaveStyle('color: red'))).toContain(
          'Expected a DOM Element for toHaveStyle()',
        );
        expect(expectFailureMessage(() => expect(value).toHaveFocus())).toContain(
          'Expected a DOM Element for toHaveFocus()',
        );
        expect(expectFailureMessage(() => expect(value).toHaveValue('x'))).toContain(
          'Expected a DOM Element for toHaveValue()',
        );
        expect(expectFailureMessage(() => expect(value).toBeEmptyDOMElement())).toContain(
          'Expected a DOM Element for toBeEmptyDOMElement()',
        );
        expect(expectFailureMessage(() => expect(value).toHaveRole('button'))).toContain(
          'Expected a DOM Element for toHaveRole()',
        );
        expect(expectFailureMessage(() => expect(value).toHaveAccessibleName('x'))).toContain(
          'Expected a DOM Element for toHaveAccessibleName()',
        );
        expect(
          expectFailureMessage(() => expect(value).toHaveAccessibleDescription('x')),
        ).toContain('Expected a DOM Element for toHaveAccessibleDescription()');
        expect(expectFailureMessage(() => expect(value).toHaveAriaCurrent('page'))).toContain(
          'Expected a DOM Element for toHaveAriaCurrent()',
        );
      }
    });

    it('formats negated and positive failure messages cleanly across form and ARIA matchers', () => {
      document.body.innerHTML = `
        <button id="btn" disabled class="primary" style="color: red" aria-current="page" aria-label="Save" aria-description="Saves form">Save</button>
        <input id="cb" type="checkbox" checked required />
        <input id="ind" type="checkbox" />
        <select id="sel"><option id="opt" selected value="v1">V1</option></select>
        <div id="empty"></div>
      `;
      const btn = document.getElementById('btn')!;
      const cb = document.getElementById('cb') as HTMLInputElement;
      const ind = document.getElementById('ind') as HTMLInputElement;
      ind.indeterminate = true;
      const opt = document.getElementById('opt')!;
      const empty = document.getElementById('empty')!;

      expect(expectFailureMessage(() => expect(btn).not.toBeDisabled())).toContain(
        'not to be disabled',
      );
      expect(expectFailureMessage(() => expect(btn).toBeEnabled())).toContain('to be enabled');
      expect(expectFailureMessage(() => expect(cb).not.toBeEnabled())).toContain(
        'not to be enabled',
      );
      expect(expectFailureMessage(() => expect(cb).not.toBeChecked())).toContain(
        'not to be checked',
      );
      expect(expectFailureMessage(() => expect(ind).toBeChecked())).toContain('to be checked');
      expect(expectFailureMessage(() => expect(ind).not.toBePartiallyChecked())).toContain(
        'not to be partially checked',
      );
      expect(expectFailureMessage(() => expect(cb).toBePartiallyChecked())).toContain(
        'to be partially checked',
      );
      expect(expectFailureMessage(() => expect(opt).not.toBeSelected())).toContain(
        'not to be selected',
      );
      expect(expectFailureMessage(() => expect(btn).toBeSelected())).toContain('to be selected');
      expect(expectFailureMessage(() => expect(cb).not.toBeRequired())).toContain(
        'not to be required',
      );
      expect(expectFailureMessage(() => expect(btn).toBeRequired())).toContain('to be required');
      expect(expectFailureMessage(() => expect(cb).toBeInvalid())).toContain('to be invalid');
      expect(expectFailureMessage(() => expect(cb).not.toBeValid())).toContain('not to be valid');
      expect(expectFailureMessage(() => expect(btn).not.toHaveRole('button'))).toContain(
        'not to have ARIA role',
      );
      expect(expectFailureMessage(() => expect(btn).not.toHaveAccessibleName())).toContain(
        'not to have an accessible name',
      );
      expect(expectFailureMessage(() => expect(btn).not.toHaveAccessibleName('Save'))).toContain(
        'not to have accessible name "Save"',
      );
      expect(expectFailureMessage(() => expect(empty).toHaveAccessibleName())).toContain(
        'non-empty accessible name',
      );
      expect(expectFailureMessage(() => expect(btn).not.toHaveAccessibleDescription())).toContain(
        'not to have an accessible description',
      );
      expect(
        expectFailureMessage(() => expect(btn).not.toHaveAccessibleDescription('Saves form')),
      ).toContain('not to have accessible description "Saves form"');
      expect(expectFailureMessage(() => expect(empty).toHaveAccessibleDescription())).toContain(
        'non-empty accessible description',
      );
      expect(expectFailureMessage(() => expect(btn).not.toHaveAriaCurrent())).toContain(
        'not to have aria-current active',
      );
      expect(expectFailureMessage(() => expect(btn).not.toHaveAriaCurrent('page'))).toContain(
        'not to have aria-current "page"',
      );
      expect(expectFailureMessage(() => expect(empty).toHaveAriaCurrent())).toContain(
        'to have aria-current active',
      );
      expect(expectFailureMessage(() => expect(btn).not.toHaveClass('primary'))).toContain(
        'not to have class "primary"',
      );
      expect(expectFailureMessage(() => expect(btn).not.toHaveStyle('color: red'))).toContain(
        'not to have style',
      );
      expect(expectFailureMessage(() => expect(btn).not.toHaveTextContent('Save'))).toContain(
        'not to have text content',
      );
      expect(expectFailureMessage(() => expect(empty).not.toBeEmptyDOMElement())).toContain(
        'not to be empty',
      );
      expect(expectFailureMessage(() => expect(opt).not.toHaveValue('v1'))).toContain(
        'not to have value "v1"',
      );
      expect(expectFailureMessage(() => expect(opt).not.toHaveValue())).toContain(
        'not to have a value',
      );
      expect(expectFailureMessage(() => expect(empty).toHaveValue())).toContain('non-empty value');
    });
  });

  describe('zoneless Angular component integration', () => {
    @Component({
      selector: 'test-profile-card',
      template: `
        <section aria-label="Profile card">
          <h2>{{ name() }}</h2>
          @if (saving()) {
            <span data-testid="saving-spinner">Saving...</span>
          }
          @if (savedNotice()) {
            <p role="status">Saved</p>
          }
          <button
            type="button"
            [disabled]="saving()"
            aria-describedby="save-hint"
            (click)="handleSave()"
          >
            Save
          </button>
          <span id="save-hint">Persists changes immediately</span>
        </section>
      `,
    })
    class TestProfileCardComponent {
      readonly name = input.required<string>();
      readonly saved = output<string>();
      readonly saving = signal(false);
      readonly savedNotice = signal(false);

      handleSave(): void {
        this.saving.set(true);
        this.saved.emit(`${this.name().toLowerCase()}-1`);
        queueMicrotask(() => {
          this.saving.set(false);
          this.savedNotice.set(true);
        });
      }
    }

    it('supports semantic DOM and WCAG assertions in a zoneless Angular render() test', async () => {
      const onSave = vi.fn<(id: string) => void>();

      const { getByText, getByRole, queryByTestId, findByRole, click, rerender } = await render(
        TestProfileCardComponent,
        {
          providers: [provideZonelessChangeDetection()],
          inputs: { name: 'Ada' },
          outputs: { saved: onSave },
        },
      );

      expect(getByText('Ada')).toBeVisible();
      expect(getByRole('region', { name: 'Profile card' })).toHaveRole('region');
      expect(queryByTestId('saving-spinner')).not.toBeInTheDocument();

      const saveButton = getByRole('button', { name: 'Save' });
      expect(saveButton).toBeEnabled();
      expect(saveButton).toHaveAccessibleName('Save');
      expect(saveButton).toHaveAccessibleDescription('Persists changes immediately');

      click(saveButton);
      expect(onSave).toHaveBeenCalledWith('ada-1');

      await waitFor(() => expect(queryByTestId('saving-spinner')).not.toBeInTheDocument());
      const status = await findByRole('status');
      expect(status).toBeVisible();
      expect(status).toHaveTextContent('Saved');

      await rerender({ name: 'Grace' });
      expect(getByText('Grace')).toBeInTheDocument();
    });
  });
});
