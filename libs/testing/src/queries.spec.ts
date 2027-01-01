import {
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  NO_ERRORS_SCHEMA,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  configure,
  getConfig,
  getDefaultNormalizer,
  render,
  within,
  type ByRoleValueOptions,
  type MatcherFunction,
} from './public-api';

@Component({
  selector: 'ah-scoped-table',
  template: `
    <table>
      <tbody>
        @for (row of rows(); track row.id) {
          <tr [attr.data-testid]="'row-' + row.id">
            <td>{{ row.name }}</td>
            <td>
              <label [attr.for]="'note-' + row.id">Note</label>
              <input [id]="'note-' + row.id" type="text" placeholder="Add note" />
            </td>
            <td>
              <button type="button" (click)="deletedId.set(row.id)">Delete</button>
            </td>
          </tr>
        }
      </tbody>
    </table>

    @if (dialogOpen()) {
      <dialog open aria-labelledby="dialog-title dialog-subtitle" data-testid="confirm-dialog">
        <h2 id="dialog-title">Confirm</h2>
        <span id="dialog-subtitle">Deletion</span>
        <button type="button" (click)="confirmed.set(true)">Delete</button>
        @if (asyncMessage()) {
          <p data-testid="dialog-async">{{ asyncMessage() }}</p>
        }
      </dialog>
    }
  `,
})
class ScopedTableComponent {
  readonly rows = signal([
    { id: '1', name: 'Alpha' },
    { id: '2', name: 'Beta' },
  ]);
  readonly deletedId = signal<string | null>(null);
  readonly dialogOpen = signal(true);
  readonly confirmed = signal(false);
  readonly asyncMessage = signal<string | null>(null);
}

@Component({
  selector: 'ah-role-options-host',
  template: `
    <h1 id="page-heading">Settings</h1>
    <h2>Notifications</h2>
    <div role="heading" aria-level="3">Advanced</div>

    <label for="email-input">Work Email</label>
    <input id="email-input" type="email" />

    <label>
      Preferred Region
      <select>
        <option value="eu" selected>Europe</option>
        <option value="us">United States</option>
      </select>
    </label>

    <span id="bio-label">Biography</span>
    <textarea aria-labelledby="bio-label"></textarea>

    <input type="button" value="Apply Changes" />
    <img src="logo.png" alt="Brand Logo" />

    <input type="checkbox" aria-label="Email Alerts" [checked]="true" />
    <input type="checkbox" aria-label="SMS Alerts" [checked]="false" />
    <div role="checkbox" aria-label="Custom Check" aria-checked="true"></div>
    <div role="checkbox" aria-label="Mixed Check" aria-checked="mixed"></div>

    <button type="button" aria-pressed="true">Bold</button>
    <button type="button" aria-pressed="false">Italic</button>

    <button type="button" aria-expanded="true">Menu Open</button>
    <button type="button" aria-expanded="false">Menu Closed</button>

    <div role="tab" aria-selected="true">General</div>
    <div role="tab" aria-selected="false">Security</div>

    <button type="button" hidden>Hidden Attribute</button>
    <div aria-hidden="true">
      <button type="button">Aria Hidden Child</button>
    </div>
    <button type="button" style="display: none">Display None</button>
    <div style="visibility: hidden">
      <button type="button">Visibility Hidden</button>
      <button type="button" style="visibility: visible">Visibility Override</button>
    </div>
    <dialog aria-label="Closed Modal">Closed</dialog>

    <a href="#top" role="button">Link As Button</a>
  `,
})
class RoleOptionsHostComponent {}

describe('within() and enhanced role/error queries', () => {
  it('scopes all 5 query families strictly to the given container', async () => {
    const { component, getByTestId, click } = await render(ScopedTableComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const row2 = getByTestId('row-2');
    const row2Queries = within(row2);

    // Text
    expect(row2Queries.getByText('Beta').tagName).toBe('TD');
    expect(row2Queries.queryByText('Alpha')).toBeNull();
    expect(row2Queries.getAllByText(/Beta|Delete|Note/)).toHaveLength(3);

    // Role
    const deleteBtn = row2Queries.getByRole('button', { name: 'Delete' });
    click(deleteBtn);
    expect(component.deletedId()).toBe('2');
    expect(row2Queries.getAllByRole('button')).toHaveLength(1);

    // LabelText
    expect(row2Queries.getByLabelText('Note').id).toBe('note-2');
    expect(row2Queries.getAllByLabelText('Note')).toHaveLength(1);

    // PlaceholderText
    expect(row2Queries.getByPlaceholderText('Add note').id).toBe('note-2');
    expect(row2Queries.getAllByPlaceholderText('Add note')).toHaveLength(1);

    // TestId (strictly inside container)
    const dialog = getByTestId('confirm-dialog');
    const dialogQueries = within(dialog);
    expect(dialogQueries.queryByTestId('row-1')).toBeNull();
    expect(dialogQueries.getByRole('button', { name: 'Delete' })).not.toBe(deleteBtn);

    // Async findBy* / findAllBy* inside within()
    setTimeout(() => {
      component.asyncMessage.set('Ready to proceed');
    }, 15);

    const asyncEl = await dialogQueries.findByTestId('dialog-async', {
      timeout: 500,
      interval: 10,
    });
    expect(asyncEl.textContent).toContain('Ready to proceed');
    expect(
      await dialogQueries.findAllByText('Ready to proceed', { timeout: 500, interval: 10 }),
    ).toHaveLength(1);
    expect(await row2Queries.findByRole('button', { name: 'Delete' })).toBe(deleteBtn);
    expect(await row2Queries.findAllByRole('button')).toHaveLength(1);
    expect(await row2Queries.findByLabelText('Note')).toHaveProperty('id', 'note-2');
    expect(await row2Queries.findAllByLabelText('Note')).toHaveLength(1);
    expect(await row2Queries.findByPlaceholderText('Add note')).toHaveProperty('id', 'note-2');
    expect(await row2Queries.findAllByPlaceholderText('Add note')).toHaveLength(1);
    expect(await dialogQueries.findAllByTestId('dialog-async')).toHaveLength(1);
  });

  it('appends prettyDOM container snapshot to failing getBy* and getAllBy* errors', async () => {
    const {
      getByTestId,
      getByText,
      getAllByText,
      getByRole,
      getAllByRole,
      getByLabelText,
      getAllByLabelText,
      getAllByTestId,
      getByPlaceholderText,
      getAllByPlaceholderText,
    } = await render(ScopedTableComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const row1 = getByTestId('row-1');
    const scoped = within(row1);

    expect(() => scoped.getByText('Beta')).toThrow(
      /Unable to find element with text: Beta[\s\S]*<tr data-testid="row-1">/,
    );
    expect(() => scoped.getAllByText('Beta')).toThrow(
      /Unable to find any elements with text: Beta[\s\S]*<td>Alpha<\/td>/,
    );
    expect(() => getByText('Missing')).toThrow(/<table>/);
    expect(() => getAllByText('Missing')).toThrow(/<table>/);
    expect(() => getByRole('alert')).toThrow(
      /Unable to find element with role "alert"[\s\S]*<table>/,
    );
    expect(() => getAllByRole('alert')).toThrow(
      /Unable to find any elements with role "alert"[\s\S]*<table>/,
    );
    expect(() => getByLabelText('Unknown')).toThrow(
      /Unable to find form control with label: Unknown[\s\S]*<table>/,
    );
    expect(() => getAllByLabelText('Unknown')).toThrow(
      /Unable to find any form controls with label: Unknown[\s\S]*<table>/,
    );
    expect(() => getByTestId('missing-id')).toThrow(
      /Unable to find element with data-testid: missing-id[\s\S]*<table>/,
    );
    expect(() => getAllByTestId('missing-id')).toThrow(
      /Unable to find any elements with data-testid: missing-id[\s\S]*<table>/,
    );
    expect(() => getByPlaceholderText('Unknown')).toThrow(
      /Unable to find element with placeholder text: Unknown[\s\S]*<table>/,
    );
    expect(() => getAllByPlaceholderText('Unknown')).toThrow(
      /Unable to find any elements with placeholder text: Unknown[\s\S]*<table>/,
    );
  });

  it('resolves accessible names from aria-labelledby, labels, alt, and button value, and filters by ByRoleOptions', async () => {
    const { getByRole, queryByRole, getAllByRole } = await render(RoleOptionsHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    // Accessible name resolution
    expect(getByRole('textbox', { name: 'Work Email' }).id).toBe('email-input');
    expect(getByRole('combobox', { name: 'Preferred Region' }).tagName).toBe('SELECT');
    expect(getByRole('textbox', { name: 'Biography' }).tagName).toBe('TEXTAREA');
    expect(getByRole('button', { name: 'Apply Changes' }).tagName).toBe('INPUT');
    expect(getByRole('img', { name: 'Brand Logo' }).tagName).toBe('IMG');

    // Explicit role overrides implicit role
    expect(queryByRole('link', { name: 'Link As Button' })).toBeNull();
    expect(getByRole('button', { name: 'Link As Button' }).tagName).toBe('A');

    // level
    expect(getByRole('heading', { level: 1 }).textContent).toBe('Settings');
    expect(getByRole('heading', { level: 2 }).textContent).toBe('Notifications');
    expect(getByRole('heading', { level: 3 }).textContent).toBe('Advanced');
    expect(queryByRole('heading', { level: 4 })).toBeNull();

    // checked
    expect(getAllByRole('checkbox', { checked: true })).toHaveLength(2);
    expect(getAllByRole('checkbox', { checked: false })).toHaveLength(1);

    // selected (both option and aria-selected)
    expect(getByRole('option', { selected: true }).textContent).toBe('Europe');
    expect(getByRole('option', { selected: false }).textContent).toBe('United States');
    expect(getByRole('tab', { selected: true }).textContent).toBe('General');
    expect(getByRole('tab', { selected: false }).textContent).toBe('Security');

    // pressed
    expect(getByRole('button', { pressed: true }).textContent).toBe('Bold');
    expect(getByRole('button', { pressed: false }).textContent).toBe('Italic');

    // expanded
    expect(getByRole('button', { expanded: true }).textContent).toBe('Menu Open');
    expect(getByRole('button', { expanded: false }).textContent).toBe('Menu Closed');

    // hidden (excluded by default, included when hidden: true)
    expect(queryByRole('button', { name: 'Hidden Attribute' })).toBeNull();
    expect(queryByRole('button', { name: 'Aria Hidden Child' })).toBeNull();
    expect(queryByRole('button', { name: 'Display None' })).toBeNull();
    expect(queryByRole('button', { name: 'Visibility Hidden' })).toBeNull();
    expect(queryByRole('dialog', { name: 'Closed Modal' })).toBeNull();

    expect(getByRole('button', { name: 'Visibility Override' }).tagName).toBe('BUTTON');
    expect(getByRole('button', { name: 'Hidden Attribute', hidden: true }).tagName).toBe('BUTTON');
    expect(getByRole('button', { name: 'Aria Hidden Child', hidden: true }).tagName).toBe('BUTTON');
    expect(getByRole('button', { name: 'Display None', hidden: true }).tagName).toBe('BUTTON');
    expect(getByRole('button', { name: 'Visibility Hidden', hidden: true }).tagName).toBe('BUTTON');
    expect(getByRole('dialog', { name: 'Closed Modal', hidden: true }).tagName).toBe('DIALOG');
  });

  it('resolves multi-id aria-labelledby on dialogs', async () => {
    const { getByRole } = await render(ScopedTableComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const dialog = getByRole('dialog', { name: 'Confirm Deletion' });
    expect(dialog.getAttribute('data-testid')).toBe('confirm-dialog');
  });

  it('resolves label[for] inside detached containers, multiple labels per id, and wrapping label deduplication', () => {
    const detached = document.createElement('div');
    detached.innerHTML = `
      <label for="detached-input">Detached Label</label>
      <input id="detached-input" type="text" />

      <label for="multi-input">First Part</label>
      <label for="multi-input">Second Part</label>
      <input id="multi-input" type="text" />

      <label for="dedup-input">
        Same Label
        <input id="dedup-input" type="text" />
      </label>

      <label>
        Outer Label
        <label for="combo-input">Explicit Label</label>
        <input id="combo-input" type="text" />
      </label>
    `;

    expect(detached.isConnected).toBe(false);
    const queries = within(detached);

    expect(queries.getByRole('textbox', { name: 'Detached Label' }).id).toBe('detached-input');
    expect(queries.getByRole('textbox', { name: 'First Part Second Part' }).id).toBe('multi-input');

    // Wrapping <label for="dedup-input"> should not duplicate "Same Label"
    const dedupInput = queries.getByRole('textbox', { name: /^Same Label$/ });
    expect(dedupInput.id).toBe('dedup-input');

    // Distinct explicit + wrapping labels are combined without duplication
    const comboInput = queries.getByRole('textbox', { name: /Explicit Label/ });
    expect(comboInput.id).toBe('combo-input');
  });

  it('preserves CSS visibility override inside visibility: hidden/collapse and enforces display: none precedence', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <div style="visibility: hidden">
        <button type="button">Hidden By Visibility</button>
        <button type="button" style="visibility: visible">Visible Inside Hidden</button>
      </div>
      <div style="visibility: collapse">
        <button type="button">Hidden By Collapse</button>
        <button type="button" style="visibility: visible">Visible Inside Collapse</button>
      </div>
      <div style="display: none">
        <button type="button" style="visibility: visible">Visible Inside Display None</button>
      </div>
      <button type="button" style="display: none; visibility: visible">Self Display None</button>
    `;
    document.body.appendChild(host);

    try {
      const queries = within(host);

      expect(queries.queryByRole('button', { name: 'Hidden By Visibility' })).toBeNull();
      expect(queries.getByRole('button', { name: 'Visible Inside Hidden' }).tagName).toBe('BUTTON');

      expect(queries.queryByRole('button', { name: 'Hidden By Collapse' })).toBeNull();
      expect(queries.getByRole('button', { name: 'Visible Inside Collapse' }).tagName).toBe(
        'BUTTON',
      );

      expect(queries.queryByRole('button', { name: 'Visible Inside Display None' })).toBeNull();
      expect(queries.queryByRole('button', { name: 'Self Display None' })).toBeNull();

      expect(
        queries.getByRole('button', { name: 'Visible Inside Display None', hidden: true }).tagName,
      ).toBe('BUTTON');
    } finally {
      host.remove();
    }
  });

  it('preserves stateful RegExp lastIndex semantics by skipping hidden elements before matching name', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <button type="button" hidden>Action</button>
      <button type="button">Action</button>
    `;
    document.body.appendChild(host);

    try {
      const queries = within(host);
      const stickyMatcher = /Action/y;
      const matched = queries.getByRole('button', { name: stickyMatcher });
      expect(matched.hasAttribute('hidden')).toBe(false);
    } finally {
      host.remove();
    }
  });

  it('avoids quadratic DOM/style scans and exits early on queryByRole/getByRole', () => {
    const controlCount = 60;
    const nestingDepth = 8;
    const host = document.createElement('div');
    let parent: HTMLElement = host;
    for (let d = 0; d < nestingDepth; d++) {
      const wrapper = document.createElement('div');
      parent.appendChild(wrapper);
      parent = wrapper;
    }

    const form = document.createElement('form');
    parent.appendChild(form);

    for (let i = 0; i < controlCount; i++) {
      const row = document.createElement('div');
      const label = document.createElement('label');
      label.setAttribute('for', `perf-field-${i}`);
      label.textContent = `Field ${i}`;
      const input = document.createElement('input');
      input.id = `perf-field-${i}`;
      input.type = 'text';
      row.appendChild(label);
      row.appendChild(input);
      form.appendChild(row);
    }
    document.body.appendChild(host);

    const docQsaSpy = vi.spyOn(document, 'querySelectorAll');
    const computedStyleSpy = vi.spyOn(window, 'getComputedStyle');

    try {
      const queries = within(host);

      // Single-match query exits early on first match with at most 1 label[for] scan
      // and at most 1 getComputedStyle call per element in the matched control's ancestor chain.
      docQsaSpy.mockClear();
      computedStyleSpy.mockClear();
      const first = queries.getByRole('textbox', { name: 'Field 0' });
      expect(first.id).toBe('perf-field-0');
      expect(docQsaSpy.mock.calls.length).toBeLessThanOrEqual(1);
      // Ancestor chain: input + row + form + 8 wrappers + host + body + html = 14
      expect(computedStyleSpy.mock.calls.length).toBeLessThanOrEqual(nestingDepth + 6);

      // queryByRole stops at the first match and does not evaluate later candidates
      docQsaSpy.mockClear();
      computedStyleSpy.mockClear();
      const queriedFirst = queries.queryByRole('textbox', { name: 'Field 0' });
      expect(queriedFirst?.id).toBe('perf-field-0');
      expect(docQsaSpy.mock.calls.length).toBeLessThanOrEqual(1);
      expect(computedStyleSpy.mock.calls.length).toBeLessThanOrEqual(nestingDepth + 6);

      // queryAllByRole memoizes shared ancestors so getComputedStyle runs at most once per unique node
      docQsaSpy.mockClear();
      computedStyleSpy.mockClear();
      const all = queries.queryAllByRole('textbox');
      expect(all).toHaveLength(controlCount);
      expect(docQsaSpy.mock.calls.length).toBe(0);
      // Unique nodes: controlCount inputs + controlCount rows + (nestingDepth + 4) shared ancestors
      const maxUniqueNodes = controlCount * 2 + nestingDepth + 4;
      expect(computedStyleSpy.mock.calls.length).toBeLessThanOrEqual(maxUniqueNodes);

      // queryAllByRole with name matcher performs at most 1 document-wide label[for] scan
      docQsaSpy.mockClear();
      computedStyleSpy.mockClear();
      const allNamed = queries.queryAllByRole('textbox', { name: /Field \d+/ });
      expect(allNamed).toHaveLength(controlCount);
      expect(docQsaSpy.mock.calls.length).toBeLessThanOrEqual(1);
      expect(computedStyleSpy.mock.calls.length).toBeLessThanOrEqual(maxUniqueNodes);

      // Per-query caches are ephemeral: DOM mutations between calls are observed immediately
      first.hidden = true;
      expect(queries.queryByRole('textbox', { name: 'Field 0' })).toBeNull();
    } finally {
      docQsaSpy.mockRestore();
      computedStyleSpy.mockRestore();
      host.remove();
    }
  });

  it('skips prettyDOM during intermediate findBy*/findAllBy* polls and serializes once on timeout', async () => {
    const container = document.createElement('div');
    container.innerHTML = '<p>Initial content</p>';
    const commentSentinel = document.createComment('pretty-dom-sentinel');
    container.appendChild(commentSentinel);
    document.body.appendChild(container);

    const textContentDescriptor = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
    expect(textContentDescriptor?.get).toBeDefined();

    let prettyDomSerializations = 0;
    Object.defineProperty(commentSentinel, 'textContent', {
      configurable: true,
      get() {
        prettyDomSerializations++;
        return textContentDescriptor!.get!.call(this);
      },
    });

    try {
      const queries = within(container);

      // 1. Element appears after multiple failed polls -> 0 prettyDOM serializations
      let inserted = false;
      const insertTimer = setTimeout(() => {
        inserted = true;
        const wrapper = document.createElement('div');
        wrapper.innerHTML = `
          <label for="async-field">Async Label</label>
          <input id="async-field" type="text" placeholder="Async Placeholder" data-testid="async-input" />
          <button type="button" data-testid="async-btn">Async Action</button>
        `;
        container.appendChild(wrapper);
      }, 35);

      try {
        const resolved = await queries.findByTestId('async-btn', { timeout: 500, interval: 10 });
        expect(inserted).toBe(true);
        expect(resolved.textContent).toBe('Async Action');
        expect(prettyDomSerializations).toBe(0);

        // Verify all other findBy* / findAllBy* helpers also avoid prettyDOM when resolving
        await queries.findByText('Async Action', { timeout: 200, interval: 10 });
        await queries.findAllByText('Async Action', { timeout: 200, interval: 10 });
        await queries.findByRole(
          'button',
          { name: 'Async Action' },
          { timeout: 200, interval: 10 },
        );
        await queries.findAllByRole(
          'button',
          { name: 'Async Action' },
          { timeout: 200, interval: 10 },
        );
        await queries.findByLabelText('Async Label', { timeout: 200, interval: 10 });
        await queries.findAllByLabelText('Async Label', { timeout: 200, interval: 10 });
        await queries.findAllByTestId('async-btn', { timeout: 200, interval: 10 });
        await queries.findByPlaceholderText('Async Placeholder', { timeout: 200, interval: 10 });
        await queries.findAllByPlaceholderText('Async Placeholder', { timeout: 200, interval: 10 });
        expect(prettyDomSerializations).toBe(0);
      } finally {
        clearTimeout(insertTimer);
      }

      // 2. All 10 findBy* / findAllBy* helpers serialize DOM exactly once on timeout
      //    and match their corresponding getBy* / getAllBy* error message identically
      const timeoutOpts = { timeout: 35, interval: 10 };
      const cases: Array<{
        name: string;
        runGet: () => unknown;
        runFind: () => Promise<unknown>;
      }> = [
        {
          name: 'findByText',
          runGet: () => queries.getByText('Missing Text'),
          runFind: () => queries.findByText('Missing Text', timeoutOpts),
        },
        {
          name: 'findAllByText',
          runGet: () => queries.getAllByText('Missing Text'),
          runFind: () => queries.findAllByText('Missing Text', timeoutOpts),
        },
        {
          name: 'findByRole',
          runGet: () => queries.getByRole('alert', { name: 'Missing Alert' }),
          runFind: () => queries.findByRole('alert', { name: 'Missing Alert' }, timeoutOpts),
        },
        {
          name: 'findAllByRole',
          runGet: () => queries.getAllByRole('alert', { name: 'Missing Alert' }),
          runFind: () => queries.findAllByRole('alert', { name: 'Missing Alert' }, timeoutOpts),
        },
        {
          name: 'findByLabelText',
          runGet: () => queries.getByLabelText('Missing Label'),
          runFind: () => queries.findByLabelText('Missing Label', timeoutOpts),
        },
        {
          name: 'findAllByLabelText',
          runGet: () => queries.getAllByLabelText('Missing Label'),
          runFind: () => queries.findAllByLabelText('Missing Label', timeoutOpts),
        },
        {
          name: 'findByTestId',
          runGet: () => queries.getByTestId('missing-id'),
          runFind: () => queries.findByTestId('missing-id', timeoutOpts),
        },
        {
          name: 'findAllByTestId',
          runGet: () => queries.getAllByTestId('missing-id'),
          runFind: () => queries.findAllByTestId('missing-id', timeoutOpts),
        },
        {
          name: 'findByPlaceholderText',
          runGet: () => queries.getByPlaceholderText('Missing Placeholder'),
          runFind: () => queries.findByPlaceholderText('Missing Placeholder', timeoutOpts),
        },
        {
          name: 'findAllByPlaceholderText',
          runGet: () => queries.getAllByPlaceholderText('Missing Placeholder'),
          runFind: () => queries.findAllByPlaceholderText('Missing Placeholder', timeoutOpts),
        },
      ];

      for (const testCase of cases) {
        let expectedMessage = '';
        try {
          testCase.runGet();
        } catch (err) {
          expectedMessage = (err as Error).message;
        }
        expect(expectedMessage).not.toBe('');

        prettyDomSerializations = 0;
        let actualMessage = '';
        try {
          await testCase.runFind();
        } catch (err) {
          actualMessage = (err as Error).message;
        }

        expect(prettyDomSerializations, `${testCase.name} should format DOM once on timeout`).toBe(
          1,
        );
        expect(actualMessage, `${testCase.name} should match getBy* error format`).toBe(
          expectedMessage,
        );
      }
    } finally {
      delete (commentSentinel as { textContent?: string | null }).textContent;
      container.remove();
    }
  });

  it('re-throws non-sentinel errors from onPoll without masking them as missing-element errors', async () => {
    const { fixture, findByTestId, findAllByTestId } = await render(ScopedTableComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const detectChangesError = new Error('Change detection failed');
    const detectSpy = vi.spyOn(fixture, 'detectChanges').mockImplementation(() => {
      throw detectChangesError;
    });

    try {
      await expect(findByTestId('missing-element', { timeout: 30, interval: 10 })).rejects.toBe(
        detectChangesError,
      );
      await expect(findAllByTestId('missing-element', { timeout: 30, interval: 10 })).rejects.toBe(
        detectChangesError,
      );
    } finally {
      detectSpy.mockRestore();
    }
  });
});

@Component({
  selector: 'ah-extended-queries-host',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <div data-testid="form-scope">
      <input type="text" [value]="username()" />
      <input type="checkbox" value="Alice" checked />
      <input type="radio" value="Alice" checked />
      <textarea [value]="bio()"></textarea>

      <select data-testid="country-select">
        <option value="es">Spain</option>
        <option value="fr" selected>France</option>
      </select>

      <select multiple data-testid="skills-select">
        <option value="ts" selected>TypeScript</option>
        <option value="ng" selected>Angular</option>
        <option value="rs">Rust</option>
      </select>

      @if (asyncValue()) {
        <input type="text" [value]="asyncValue()!" data-testid="async-value-input" />
      }
    </div>

    <div data-testid="media-scope">
      <img src="hero.png" alt="Hero Banner" />
      <input type="image" src="go.png" alt="Submit Graphic" />
      <map name="regions">
        <area shape="rect" coords="0,0,10,10" href="#north" alt="North Region" />
      </map>
      <ah-custom-avatar alt="Custom Avatar Alt"></ah-custom-avatar>
      <div alt="Ignored Div Alt">Not an alt element</div>
      <input type="text" alt="Ignored Input Alt" value="plain" />

      @if (asyncAlt()) {
        <img src="badge.png" [alt]="asyncAlt()!" data-testid="async-alt-img" />
      }
    </div>

    <div data-testid="tooltip-scope">
      <button type="button" title="Save Draft">Save</button>
      <span title="Save Draft Copy">Copy</span>
      <svg viewBox="0 0 16 16">
        <title>Warning Icon</title>
        <g>
          <title>Nested Vector Title</title>
          <circle cx="8" cy="8" r="6"></circle>
        </g>
      </svg>

      @if (asyncTitle()) {
        <span [title]="asyncTitle()!" data-testid="async-title-el">Async Info</span>
      }
    </div>
  `,
})
class ExtendedQueriesHostComponent {
  readonly username = signal('Alice');
  readonly bio = signal('Frontend engineer');
  readonly asyncValue = signal<string | null>(null);
  readonly asyncAlt = signal<string | null>(null);
  readonly asyncTitle = signal<string | null>(null);
}

describe('ByDisplayValue, ByAltText, and ByTitle query families', () => {
  it('supports ByDisplayValue across inputs, textareas, single/multi selects, render(), within(), and async findBy*', async () => {
    const {
      component,
      getByTestId,
      getByDisplayValue,
      queryByDisplayValue,
      getAllByDisplayValue,
      queryAllByDisplayValue,
      findByDisplayValue,
      findAllByDisplayValue,
    } = await render(ExtendedQueriesHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    // Matches text input but excludes checkbox and radio with matching value="Alice"
    const aliceInputs = getAllByDisplayValue('Alice');
    expect(aliceInputs).toHaveLength(1);
    expect((aliceInputs[0] as HTMLInputElement).type).toBe('text');
    expect(getByDisplayValue('Alice')).toBe(aliceInputs[0]);

    // Textarea
    expect(getByDisplayValue('Frontend engineer').tagName).toBe('TEXTAREA');
    expect(queryByDisplayValue('Nonexistent')).toBeNull();
    expect(queryAllByDisplayValue('Nonexistent')).toEqual([]);

    // Single select matches selected option text only
    expect(getByDisplayValue('France').getAttribute('data-testid')).toBe('country-select');
    expect(queryByDisplayValue('Spain')).toBeNull();

    // Multi-select matches any selected option text
    expect(getByDisplayValue('TypeScript').getAttribute('data-testid')).toBe('skills-select');
    expect(getByDisplayValue('Angular').getAttribute('data-testid')).toBe('skills-select');
    expect(queryByDisplayValue('Rust')).toBeNull();

    // Scoped within()
    const scoped = within(getByTestId('form-scope'));
    expect(scoped.getByDisplayValue(/Frontend/)).toBe(getByDisplayValue('Frontend engineer'));
    expect(scoped.queryByDisplayValue('Spain')).toBeNull();

    // Error snapshots with prettyDOM
    expect(() => getByDisplayValue('Missing Value')).toThrow(
      /Unable to find element with display value: Missing Value[\s\S]*<select/,
    );
    expect(() => getAllByDisplayValue('Missing Value')).toThrow(
      /Unable to find any elements with display value: Missing Value[\s\S]*<select/,
    );

    // Async findByDisplayValue / findAllByDisplayValue with onPoll change detection
    setTimeout(() => {
      component.asyncValue.set('Loaded Value');
    }, 15);

    const asyncEl = await findByDisplayValue('Loaded Value', { timeout: 500, interval: 10 });
    expect(asyncEl.getAttribute('data-testid')).toBe('async-value-input');
    expect(await findAllByDisplayValue('Loaded Value', { timeout: 500, interval: 10 })).toEqual([
      asyncEl,
    ]);
    expect(await scoped.findByDisplayValue('Loaded Value')).toBe(asyncEl);
    expect(await scoped.findAllByDisplayValue('Loaded Value')).toEqual([asyncEl]);
  });

  it('supports ByAltText across img, input[type="image"], area, custom elements, render(), within(), and async findBy*', async () => {
    const {
      component,
      getByTestId,
      getByAltText,
      queryByAltText,
      getAllByAltText,
      queryAllByAltText,
      findByAltText,
      findAllByAltText,
    } = await render(ExtendedQueriesHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    expect(getByAltText('Hero Banner').tagName).toBe('IMG');
    expect(getByAltText('Submit Graphic').tagName).toBe('INPUT');
    expect(getByAltText('North Region').tagName).toBe('AREA');
    expect(getByAltText('Custom Avatar Alt').tagName).toBe('AH-CUSTOM-AVATAR');

    // Non-eligible elements with alt attribute are ignored
    expect(queryByAltText('Ignored Div Alt')).toBeNull();
    expect(queryByAltText('Ignored Input Alt')).toBeNull();
    expect(queryAllByAltText('Ignored')).toEqual([]);

    expect(getAllByAltText(/Banner|Graphic|Region|Avatar/)).toHaveLength(4);

    // Scoped within()
    const scoped = within(getByTestId('media-scope'));
    expect(scoped.getByAltText('Hero Banner').tagName).toBe('IMG');
    expect(within(getByTestId('form-scope')).queryByAltText('Hero Banner')).toBeNull();

    // Error snapshots with prettyDOM
    expect(() => getByAltText('Missing Alt')).toThrow(
      /Unable to find element with alt text: Missing Alt[\s\S]*Hero Banner/,
    );
    expect(() => getAllByAltText('Missing Alt')).toThrow(
      /Unable to find any elements with alt text: Missing Alt[\s\S]*Hero Banner/,
    );

    // Async findByAltText / findAllByAltText with onPoll
    setTimeout(() => {
      component.asyncAlt.set('Async Badge');
    }, 15);

    const asyncImg = await findByAltText('Async Badge', { timeout: 500, interval: 10 });
    expect(asyncImg.getAttribute('data-testid')).toBe('async-alt-img');
    expect(await findAllByAltText('Async Badge', { timeout: 500, interval: 10 })).toEqual([
      asyncImg,
    ]);
    expect(await scoped.findByAltText('Async Badge')).toBe(asyncImg);
    expect(await scoped.findAllByAltText('Async Badge')).toEqual([asyncImg]);
  });

  it('supports ByTitle across HTML title attributes, SVG <title> elements, render(), within(), and async findBy*', async () => {
    const {
      component,
      getByTestId,
      getByTitle,
      queryByTitle,
      getAllByTitle,
      queryAllByTitle,
      findByTitle,
      findAllByTitle,
    } = await render(ExtendedQueriesHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    expect(getByTitle('Save Draft').tagName).toBe('BUTTON');
    expect(getAllByTitle(/Save Draft/)).toHaveLength(2);
    expect(getByTitle('Warning Icon').tagName.toLowerCase()).toBe('title');
    expect(getByTitle('Nested Vector Title').tagName.toLowerCase()).toBe('title');
    expect(queryByTitle('Missing Title')).toBeNull();
    expect(queryAllByTitle('Missing Title')).toEqual([]);

    // Scoped within()
    const scoped = within(getByTestId('tooltip-scope'));
    expect(scoped.getByTitle('Warning Icon').textContent).toBe('Warning Icon');
    expect(within(getByTestId('form-scope')).queryByTitle('Save Draft')).toBeNull();

    // Error snapshots with prettyDOM
    expect(() => getByTitle('No Such Title')).toThrow(
      /Unable to find element with title: No Such Title[\s\S]*Save Draft/,
    );
    expect(() => getAllByTitle('No Such Title')).toThrow(
      /Unable to find any elements with title: No Such Title[\s\S]*Save Draft/,
    );

    // Async findByTitle / findAllByTitle with onPoll
    setTimeout(() => {
      component.asyncTitle.set('Async Tooltip');
    }, 15);

    const asyncEl = await findByTitle('Async Tooltip', { timeout: 500, interval: 10 });
    expect(asyncEl.getAttribute('data-testid')).toBe('async-title-el');
    expect(await findAllByTitle('Async Tooltip', { timeout: 500, interval: 10 })).toEqual([
      asyncEl,
    ]);
    expect(await scoped.findByTitle('Async Tooltip')).toBe(asyncEl);
    expect(await scoped.findAllByTitle('Async Tooltip')).toEqual([asyncEl]);
  });
});

@Component({
  selector: 'ah-landmarks-and-widgets-host',
  schemas: [NO_ERRORS_SCHEMA],
  template: `
    <header data-testid="top-header">Site Banner</header>
    <nav aria-label="Primary">
      <a href="/home" aria-current="page">Home</a>
      <a href="/step" aria-current="step">Step 2</a>
      <a href="/active" aria-current="true">Active</a>
      <a href="/custom-current" [attr.aria-current]="customCurrent">Custom Current</a>
      <a href="/inactive" aria-current="false">Inactive</a>
      <a href="/plain">Plain</a>
    </nav>

    <search aria-label="Site Search">
      <input type="search" aria-label="Search query" />
    </search>

    <main>
      <header data-testid="main-header">Main Nested Header</header>
      <footer data-testid="main-footer">Main Nested Footer</footer>

      <article aria-label="News Article">
        <header data-testid="article-header">Article Header</header>
        <header role="banner" data-testid="explicit-banner">Explicit Banner</header>
        <footer data-testid="article-footer">Article Footer</footer>
      </article>

      <aside aria-label="Related Links">
        <header data-testid="aside-header">Aside Header</header>
        <footer data-testid="aside-footer">Aside Footer</footer>
      </aside>

      <section aria-label="Filters" data-testid="named-section-label">
        <header data-testid="section-header">Section Header</header>
        <footer data-testid="section-footer">Section Footer</footer>
      </section>

      <section aria-labelledby="sec-heading" data-testid="named-section-labelledby">
        <h2 id="sec-heading">Summary Section</h2>
      </section>

      <section title="Titled Region" data-testid="named-section-title">
        <p>Region body</p>
      </section>

      <section data-testid="unnamed-section">
        <p>Unnamed section text</p>
      </section>

      <section aria-label="   " data-testid="whitespace-section">
        <p>Whitespace label</p>
      </section>

      <form aria-label="Checkout" data-testid="named-form">
        <input type="text" />
      </form>

      <form data-testid="unnamed-form">
        <input type="text" />
      </form>

      <progress value="70" max="100" aria-label="Upload Progress"></progress>
      <progress value="0.5" aria-label="Default Max Progress"></progress>
      <progress aria-label="Indeterminate Progress"></progress>

      <input type="range" min="10" max="90" value="50" aria-label="Volume" />
      <input type="range" aria-label="Default Range" />
      <input type="number" min="1" max="10" value="5" aria-label="Quantity" />
      <meter min="0" max="100" value="80" aria-label="Disk Usage"></meter>

      <div
        role="slider"
        aria-label="Rating"
        aria-valuemin="0"
        aria-valuemax="10"
        aria-valuenow="7"
        aria-valuetext="7 stars"
      ></div>

      <output aria-busy="true">Saving...</output>
      <div role="status" aria-busy="false">Saved</div>
      <div role="status">Idle Status</div>
      <hr />

      <div role="tablist" aria-label="Account Tabs">
        <button type="button" role="tab" aria-selected="true">Profile</button>
      </div>
      <div role="tabpanel" aria-label="Profile Panel">Panel Content</div>

      <button type="button" role="switch" aria-checked="true">Dark Mode</button>
      <div role="alertdialog" aria-label="Delete Warning">Are you sure?</div>
      <div role="tooltip" id="help-tip">Helpful hint</div>
      <span id="extra-desc">Extra details</span>
      <button type="button" aria-describedby="help-tip extra-desc">Described By</button>
      <button type="button" aria-description="Inline description">Inline Described</button>
      <button type="button" aria-description="Hidden Desc" hidden>Hidden Described</button>
      <button type="button" aria-description="Visible Desc">Visible Described</button>

      <div role="toolbar" aria-label="Formatting">
        <div role="menubar" aria-label="Main Menu">
          <div role="menu" aria-label="File Menu">
            <div role="menuitem">Open</div>
          </div>
        </div>
      </div>

      <div role="tree" aria-label="Files">
        <div role="treeitem" aria-selected="false">index.ts</div>
      </div>

      <div role="grid" aria-label="Data Grid">
        <div role="rowgroup">
          <div role="row">
            <div role="gridcell">Cell A</div>
          </div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">CPU</th>
            <td>42%</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="rowgroup">Total</th>
            <td>100%</td>
          </tr>
        </tfoot>
      </table>

      <div role="switch checkbox" aria-checked="true">Fallback Switch</div>
      <div role="notarole button">Invalid Leading Role</div>
      <div role="custom-role fallback-custom">Custom Fallback</div>
    </main>

    <footer data-testid="top-footer">Site Footer</footer>
  `,
})
class LandmarksAndWidgetsHostComponent {
  readonly customCurrent = 'unknown-token';
}

describe('HTML-AAM landmarks, widgets, fallback roles, and ByRoleOptions filters', () => {
  it('resolves implicit landmarks and enforces HTML-AAM contextual rules for header, footer, section, and form', async () => {
    const { getByRole, getAllByRole, queryByRole } = await render(
      LandmarksAndWidgetsHostComponent,
      {
        providers: [provideZonelessChangeDetection()],
      },
    );

    expect(getByRole('navigation', { name: 'Primary' }).tagName).toBe('NAV');
    expect(getByRole('main').tagName).toBe('MAIN');
    expect(getByRole('complementary', { name: 'Related Links' }).tagName).toBe('ASIDE');
    expect(getByRole('article', { name: 'News Article' }).tagName).toBe('ARTICLE');
    expect(getByRole('search', { name: 'Site Search' }).tagName).toBe('SEARCH');

    // <header> is banner only when top-level (or explicitly role="banner"), not inside sectioning landmarks
    const banners = getAllByRole('banner');
    expect(banners.map((el) => el.getAttribute('data-testid'))).toEqual([
      'top-header',
      'explicit-banner',
    ]);

    // <footer> is contentinfo only when top-level, not inside sectioning landmarks
    const contentinfos = getAllByRole('contentinfo');
    expect(contentinfos.map((el) => el.getAttribute('data-testid'))).toEqual(['top-footer']);

    // <section> is region only when it has a non-empty accessible name (aria-label, aria-labelledby, or title)
    const regions = getAllByRole('region');
    expect(regions.map((el) => el.getAttribute('data-testid'))).toEqual([
      'named-section-label',
      'named-section-labelledby',
      'named-section-title',
    ]);
    expect(queryByRole('region', { name: 'Unnamed section text' })).toBeNull();
    expect(getByRole('region', { name: 'Summary Section' }).getAttribute('data-testid')).toBe(
      'named-section-labelledby',
    );
    expect(getByRole('region', { name: 'Titled Region' }).getAttribute('data-testid')).toBe(
      'named-section-title',
    );

    // <form> is form only when it has a non-empty accessible name
    const forms = getAllByRole('form');
    expect(forms.map((el) => el.getAttribute('data-testid'))).toEqual(['named-form']);
    expect(getByRole('form', { name: 'Checkout' }).getAttribute('data-testid')).toBe('named-form');
  });

  it('resolves newly added implicit and explicit widget, status, and table roles', async () => {
    const { getByRole, getAllByRole } = await render(LandmarksAndWidgetsHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    expect(getAllByRole('progressbar')).toHaveLength(3);
    expect(getAllByRole('slider')).toHaveLength(3);
    expect(getAllByRole('status')).toHaveLength(3);
    expect(getByRole('separator').tagName).toBe('HR');
    expect(getByRole('meter', { name: 'Disk Usage' }).tagName).toBe('METER');

    expect(getByRole('tablist', { name: 'Account Tabs' })).toBeTruthy();
    expect(getByRole('tab', { name: 'Profile', selected: true })).toBeTruthy();
    expect(getByRole('tabpanel', { name: 'Profile Panel' })).toBeTruthy();
    expect(getByRole('switch', { name: 'Dark Mode', checked: true })).toBeTruthy();
    expect(getByRole('alertdialog', { name: 'Delete Warning' })).toBeTruthy();
    expect(getByRole('tooltip')).toBeTruthy();
    expect(getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();
    expect(getByRole('menubar', { name: 'Main Menu' })).toBeTruthy();
    expect(getByRole('menu', { name: 'File Menu' })).toBeTruthy();
    expect(getByRole('menuitem', { name: 'Open' })).toBeTruthy();
    expect(getByRole('tree', { name: 'Files' })).toBeTruthy();
    expect(getByRole('treeitem', { name: 'index.ts' })).toBeTruthy();
    expect(getByRole('grid', { name: 'Data Grid' })).toBeTruthy();
    expect(getByRole('gridcell', { name: 'Cell A' })).toBeTruthy();

    // Table rowgroup, rowheader, and columnheader distinction
    expect(getAllByRole('rowgroup')).toHaveLength(4); // div[role=rowgroup] + thead, tbody, tfoot
    expect(getAllByRole('columnheader').map((el) => el.textContent)).toEqual(['Metric', 'Value']);
    expect(getAllByRole('rowheader').map((el) => el.textContent)).toEqual(['CPU', 'Total']);
  });

  it('supports space-separated fallback role tokens with queryFallbacks', async () => {
    const { getByRole, queryByRole } = await render(LandmarksAndWidgetsHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    // Default matches first valid role token only
    expect(getByRole('switch', { name: 'Fallback Switch' })).toBeTruthy();
    expect(queryByRole('checkbox', { name: 'Fallback Switch' })).toBeNull();

    // queryFallbacks: true matches fallback tokens
    expect(getByRole('checkbox', { name: 'Fallback Switch', queryFallbacks: true })).toBeTruthy();
    expect(getByRole('switch', { name: 'Fallback Switch', queryFallbacks: true })).toBeTruthy();

    // Leading invalid role token is skipped in favor of first valid ARIA role token
    expect(getByRole('button', { name: 'Invalid Leading Role' })).toBeTruthy();
    expect(queryByRole('notarole', { name: 'Invalid Leading Role' })).toBeNull();

    // Non-standard role tokens still match first by default and any with queryFallbacks
    expect(getByRole('custom-role', { name: 'Custom Fallback' })).toBeTruthy();
    expect(queryByRole('fallback-custom', { name: 'Custom Fallback' })).toBeNull();
    expect(
      getByRole('fallback-custom', { name: 'Custom Fallback', queryFallbacks: true }),
    ).toBeTruthy();
  });

  it('filters ByRole by current, description, busy, and value options', async () => {
    const { getByRole, getAllByRole, queryByRole } = await render(
      LandmarksAndWidgetsHostComponent,
      {
        providers: [provideZonelessChangeDetection()],
      },
    );

    // current
    expect(getByRole('link', { current: 'page' }).textContent).toBe('Home');
    expect(getByRole('link', { current: 'step' }).textContent).toBe('Step 2');
    expect(getAllByRole('link', { current: true }).map((el) => el.textContent)).toEqual([
      'Active',
      'Custom Current',
    ]);
    expect(getAllByRole('link', { current: 'true' })).toHaveLength(2);
    expect(getAllByRole('link', { current: false }).map((el) => el.textContent)).toEqual([
      'Inactive',
      'Plain',
    ]);
    expect(getAllByRole('link', { current: 'false' })).toHaveLength(2);

    // busy
    expect(getByRole('status', { busy: true }).textContent).toBe('Saving...');
    expect(getAllByRole('status', { busy: false }).map((el) => el.textContent)).toEqual([
      'Saved',
      'Idle Status',
    ]);

    // description (aria-describedby & aria-description)
    expect(getByRole('button', { description: 'Helpful hint Extra details' }).textContent).toBe(
      'Described By',
    );
    expect(getByRole('button', { description: 'Inline description' }).textContent).toBe(
      'Inline Described',
    );
    expect(queryByRole('button', { description: 'Hidden Desc' })).toBeNull();
    expect(getByRole('button', { description: 'Hidden Desc', hidden: true }).textContent).toBe(
      'Hidden Described',
    );
    // Stateful RegExp description skips hidden elements first
    expect(getByRole('button', { description: /Visible Desc/y }).textContent).toBe(
      'Visible Described',
    );

    // value (ARIA and native range, number, progress, meter)
    const ariaSliderValue: ByRoleValueOptions = { min: 0, max: 10, now: 7, text: '7 stars' };
    expect(getByRole('slider', { value: ariaSliderValue })).toBeTruthy();
    expect(getByRole('slider', { value: { text: /7 stars/ } })).toBeTruthy();
    expect(queryByRole('slider', { value: { text: '8 stars' } })).toBeNull();

    expect(
      getByRole('slider', { value: { min: 10, max: 90, now: 50 } }).getAttribute('aria-label'),
    ).toBe('Volume');
    expect(
      getByRole('slider', { value: { min: 0, max: 100, now: 50 } }).getAttribute('aria-label'),
    ).toBe('Default Range');
    expect(
      getByRole('spinbutton', { value: { min: 1, max: 10, now: 5 } }).getAttribute('aria-label'),
    ).toBe('Quantity');
    expect(
      getByRole('progressbar', { value: { min: 0, max: 100, now: 70 } }).getAttribute('aria-label'),
    ).toBe('Upload Progress');
    expect(
      getByRole('progressbar', { value: { min: 0, max: 1, now: 0.5 } }).getAttribute('aria-label'),
    ).toBe('Default Max Progress');
    // Indeterminate progress has no numeric value.now
    expect(
      queryByRole('progressbar', { name: 'Indeterminate Progress', value: { now: 0 } }),
    ).toBeNull();
    expect(
      getByRole('meter', { value: { min: 0, max: 100, now: 80 } }).getAttribute('aria-label'),
    ).toBe('Disk Usage');
  });
});

@Component({
  selector: 'ah-matcher-and-strict-host',
  template: `
    <div data-testid="split-node" data-cy="split-cy"><span>Hello </span><strong>World</strong></div>
    <p data-testid="spaced-text" [textContent]="spacedText"></p>
    <p data-testid="accent-text">Café Latte</p>
    <span data-testid="number-text">42</span>
    <span class="badge">Status</span>
    <button type="button" class="action-btn">Status</button>

    <label class="visible-label" for="search-input">Search Term</label>
    <input id="search-input" type="text" placeholder="Type   query" value="Initial   Value" />
    <button type="button" aria-label="Search Term">Search Button</button>
    <label class="ignored-label" for="ignored-input">Ignored Label</label>
    <input id="ignored-input" type="text" />

    <img src="a.png" alt="Product   Photo" title="Preview   Title" />

    <div data-testid="duplicates">
      <p data-testid="dup-id">Duplicate Text</p>
      <p data-testid="dup-id">Duplicate Text</p>
      <button type="button">Duplicate Action</button>
      <button type="button">Duplicate Action</button>
      <label for="dup-a">Duplicate Label</label>
      <input id="dup-a" type="text" placeholder="Duplicate Placeholder" value="Duplicate Value" />
      <label for="dup-b">Duplicate Label</label>
      <input id="dup-b" type="text" placeholder="Duplicate Placeholder" value="Duplicate Value" />
      <img src="dup1.png" alt="Duplicate Alt" title="Duplicate Title" />
      <img src="dup2.png" alt="Duplicate Alt" title="Duplicate Title" />
    </div>

    @if (asyncText()) {
      <p data-testid="async-matcher-target">{{ asyncText() }}</p>
    }
  `,
})
class MatcherAndStrictHostComponent {
  readonly spacedText = '   Hello    Angular   ';
  readonly asyncText = signal<string | null>(null);
}

describe('MatcherFunction, MatcherOptions, SelectorMatcherOptions, configure(), and strict single queries', () => {
  const originalConfig = getConfig();

  afterEach(() => {
    configure(originalConfig);
  });

  it('supports MatcherFunction split-node matching, number matchers, and exact/normalizer options across render() and within()', async () => {
    const result = await render(MatcherAndStrictHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    // Split-node MatcherFunction receives (content, element)
    const splitMatcher: MatcherFunction = (_content, element) =>
      element?.tagName === 'DIV' &&
      (element.textContent ?? '').replace(/\s+/g, ' ').trim() === 'Hello World';
    expect(result.getByText(splitMatcher).getAttribute('data-testid')).toBe('split-node');

    // Number matcher
    expect(result.getByText(42).getAttribute('data-testid')).toBe('number-text');

    // exact: true (default) vs exact: false (case-insensitive substring)
    expect(result.queryByText('Angular')).toBeNull();
    expect(result.getByText('hello angular', { exact: false }).getAttribute('data-testid')).toBe(
      'spaced-text',
    );
    expect(result.getByText('Hello Angular').getAttribute('data-testid')).toBe('spaced-text');

    // trim & collapseWhitespace options and getDefaultNormalizer()
    expect(
      result.queryByText('Hello Angular', { trim: false, collapseWhitespace: false }),
    ).toBeNull();
    expect(
      result
        .getByText('   Hello    Angular   ', { trim: false, collapseWhitespace: false })
        .getAttribute('data-testid'),
    ).toBe('spaced-text');
    expect(
      result
        .getByText('Hello    Angular', { trim: true, collapseWhitespace: false })
        .getAttribute('data-testid'),
    ).toBe('spaced-text');
    expect(getDefaultNormalizer()('  a   b  ')).toBe('a b');
    expect(getDefaultNormalizer({ trim: false })('  a   b  ')).toBe(' a b ');
    expect(getDefaultNormalizer({ collapseWhitespace: false })('  a   b  ')).toBe('a   b');

    // Custom normalizer (e.g. stripping diacritics)
    const stripDiacritics = (text: string): string =>
      text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
    expect(
      result.getByText('Cafe Latte', { normalizer: stripDiacritics }).getAttribute('data-testid'),
    ).toBe('accent-text');

    // MatcherOptions on ByPlaceholderText, ByDisplayValue, ByAltText, ByTitle, and ByRole
    expect(result.getByPlaceholderText('type query', { exact: false }).id).toBe('search-input');
    expect(result.getByDisplayValue('initial value', { exact: false }).id).toBe('search-input');
    expect(result.getByAltText('product photo', { exact: false }).tagName).toBe('IMG');
    expect(result.getByTitle('preview title', { exact: false }).tagName).toBe('IMG');
    expect(
      result.getByRole('button', {
        name: (content) => content.toLowerCase() === 'search term',
      }).tagName,
    ).toBe('BUTTON');

    // Dual-signature findByText: (matcher, matcherOptions, waitForOptions) and (matcher, waitForOptions)
    setTimeout(() => {
      result.component.asyncText.set('Async   Matcher   Ready');
    }, 15);
    const foundWithBoth = await result.findByText(
      'async matcher',
      { exact: false },
      { timeout: 500, interval: 10 },
    );
    expect(foundWithBoth.getAttribute('data-testid')).toBe('async-matcher-target');

    const scoped = within(result.fixture.nativeElement as Element);
    const foundWithWaitOnly = await scoped.findByText('Async Matcher Ready', {
      timeout: 500,
      interval: 10,
    });
    expect(foundWithWaitOnly).toBe(foundWithBoth);
  });

  it('applies selector and ignore filtering in ByText and ByLabelText', async () => {
    const { getByText, getByLabelText, queryByLabelText } = await render(
      MatcherAndStrictHostComponent,
      {
        providers: [provideZonelessChangeDetection()],
      },
    );

    // Disambiguate duplicate text with selector
    expect(getByText('Status', { selector: 'button' }).tagName).toBe('BUTTON');
    expect(getByText('Status', { selector: 'span.badge' }).tagName).toBe('SPAN');

    // Default ignore excludes script and style; ignore: false includes them
    const rawHost = document.createElement('div');
    rawHost.innerHTML = `<style>.ignored-style { content: 'Style Secret'; }</style><script>const secret = 'Script Secret';</script>`;
    const rawQueries = within(rawHost);
    expect(rawQueries.queryByText('Style Secret', { exact: false })).toBeNull();
    expect(rawQueries.queryByText('Script Secret', { exact: false })).toBeNull();
    expect(rawQueries.getByText('Style Secret', { exact: false, ignore: false }).tagName).toBe(
      'STYLE',
    );
    expect(rawQueries.getByText('Script Secret', { exact: false, ignore: false }).tagName).toBe(
      'SCRIPT',
    );

    // Custom ignore selector
    expect(getByText('Status', { ignore: '.badge' }).tagName).toBe('BUTTON');

    // selector and ignore on ByLabelText
    expect(getByLabelText('Search Term', { selector: 'input' }).tagName).toBe('INPUT');
    expect(getByLabelText('Search Term', { selector: 'button' }).tagName).toBe('BUTTON');
    expect(queryByLabelText('Ignored Label', { ignore: '.ignored-label' })).toBeNull();
  });

  it('supports configure() and getConfig() for testIdAttribute, defaultIgnore, and getElementError', async () => {
    const { getByTestId, queryByTestId, getByText } = await render(MatcherAndStrictHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    expect(getConfig().testIdAttribute).toBe('data-testid');
    expect(getConfig().defaultIgnore).toBe('script, style');

    configure({ testIdAttribute: 'data-cy' });
    expect(getConfig().testIdAttribute).toBe('data-cy');
    expect(getByTestId('split-cy').getAttribute('data-testid')).toBe('split-node');
    expect(queryByTestId('split-node')).toBeNull();
    expect(() => getByTestId('missing-cy')).toThrow(
      /Unable to find element with data-cy: missing-cy/,
    );

    // Functional updater form
    configure((prev) => ({
      testIdAttribute: prev.testIdAttribute,
      defaultIgnore: 'script, style, .badge',
    }));
    expect(getByText('Status').tagName).toBe('BUTTON');

    // Custom getElementError
    configure({
      getElementError: (message) => new Error(`CUSTOM: ${message}`),
    });
    expect(() => getByTestId('missing-cy')).toThrow(/^CUSTOM: Unable to find element with data-cy/);
  });

  it('throws strict multi-match errors on queryBy*, getBy*, and findBy* across all 8 query families', async () => {
    const result = await render(MatcherAndStrictHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });
    const scoped = within(result.getByTestId('duplicates'));

    const singleChecks: Array<{
      query: () => HTMLElement | null;
      get: () => HTMLElement;
      find: () => Promise<HTMLElement>;
      pattern: RegExp;
    }> = [
      {
        query: () => scoped.queryByText('Duplicate Text'),
        get: () => scoped.getByText('Duplicate Text'),
        find: () => scoped.findByText('Duplicate Text', { timeout: 30, interval: 10 }),
        pattern: /Found multiple elements with text: Duplicate Text/,
      },
      {
        query: () => scoped.queryByRole('button', { name: 'Duplicate Action' }),
        get: () => scoped.getByRole('button', { name: 'Duplicate Action' }),
        find: () =>
          scoped.findByRole('button', { name: 'Duplicate Action' }, { timeout: 30, interval: 10 }),
        pattern: /Found multiple elements with role "button" and name "Duplicate Action"/,
      },
      {
        query: () => scoped.queryByLabelText('Duplicate Label'),
        get: () => scoped.getByLabelText('Duplicate Label'),
        find: () => scoped.findByLabelText('Duplicate Label', { timeout: 30, interval: 10 }),
        pattern: /Found multiple form controls with label: Duplicate Label/,
      },
      {
        query: () => scoped.queryByTestId('dup-id'),
        get: () => scoped.getByTestId('dup-id'),
        find: () => scoped.findByTestId('dup-id', { timeout: 30, interval: 10 }),
        pattern: /Found multiple elements with data-testid: dup-id/,
      },
      {
        query: () => scoped.queryByPlaceholderText('Duplicate Placeholder'),
        get: () => scoped.getByPlaceholderText('Duplicate Placeholder'),
        find: () =>
          scoped.findByPlaceholderText('Duplicate Placeholder', { timeout: 30, interval: 10 }),
        pattern: /Found multiple elements with placeholder text: Duplicate Placeholder/,
      },
      {
        query: () => scoped.queryByDisplayValue('Duplicate Value'),
        get: () => scoped.getByDisplayValue('Duplicate Value'),
        find: () => scoped.findByDisplayValue('Duplicate Value', { timeout: 30, interval: 10 }),
        pattern: /Found multiple elements with display value: Duplicate Value/,
      },
      {
        query: () => scoped.queryByAltText('Duplicate Alt'),
        get: () => scoped.getByAltText('Duplicate Alt'),
        find: () => scoped.findByAltText('Duplicate Alt', { timeout: 30, interval: 10 }),
        pattern: /Found multiple elements with alt text: Duplicate Alt/,
      },
      {
        query: () => scoped.queryByTitle('Duplicate Title'),
        get: () => scoped.getByTitle('Duplicate Title'),
        find: () => scoped.findByTitle('Duplicate Title', { timeout: 30, interval: 10 }),
        pattern: /Found multiple elements with title: Duplicate Title/,
      },
    ];

    for (const check of singleChecks) {
      expect(check.query).toThrow(check.pattern);
      expect(check.get).toThrow(check.pattern);
      await expect(check.find()).rejects.toThrow(check.pattern);
    }

    // Also verify RenderResult throws on duplicates directly
    expect(() => result.getByText('Status')).toThrow(/Found multiple elements with text: Status/);
  });

  it('indexes container IDs once in detached containers and preserves first-in-tree-order duplicate ID resolution', () => {
    const detached = document.createElement('div');
    const rowCount = 40;
    const rowsHtml: string[] = [];
    for (let i = 0; i < rowCount; i++) {
      rowsHtml.push(
        `<div><label for="detached-id-${i}">Row ${i}</label><input id="detached-id-${i}" type="text" /></div>`,
      );
    }
    rowsHtml.push(`
      <label for="dup-target">Duplicate Target</label>
      <input id="dup-target" data-order="first" type="text" />
      <input id="dup-target" data-order="second" type="text" />

      <label for="missing-target">Fallback Label <input id="nested-fallback" type="text" /></label>

      <label for="dedup-target">Dedup Control</label>
      <input id="dedup-target" aria-label="Dedup Control" type="text" />
    `);
    detached.innerHTML = rowsHtml.join('');

    expect(detached.isConnected).toBe(false);
    const queries = within(detached);

    const qsSpy = vi.spyOn(detached, 'querySelector');
    const qsaSpy = vi.spyOn(detached, 'querySelectorAll');

    try {
      const allRows = queries.queryAllByLabelText(/^Row \d+$/);
      expect(allRows).toHaveLength(rowCount);
      expect(allRows[0].id).toBe('detached-id-0');
      expect(allRows[rowCount - 1].id).toBe(`detached-id-${rowCount - 1}`);
      expect(qsSpy).not.toHaveBeenCalled();
      expect(qsaSpy.mock.calls.filter(([selector]) => selector === '[id]')).toHaveLength(1);

      qsSpy.mockClear();
      qsaSpy.mockClear();
      expect(queries.queryByLabelText('Row 0')?.id).toBe('detached-id-0');
      expect(qsSpy).not.toHaveBeenCalled();
      expect(qsaSpy.mock.calls.filter(([selector]) => selector === '[id]')).toHaveLength(1);

      // Duplicate IDs resolve to the first element in tree order
      const dupMatches = queries.queryAllByLabelText('Duplicate Target');
      expect(dupMatches).toHaveLength(1);
      expect(dupMatches[0].getAttribute('data-order')).toBe('first');
      expect(queries.getByLabelText('Duplicate Target').getAttribute('data-order')).toBe('first');

      // Missing htmlFor target falls back to nested control
      expect(queries.getByLabelText('Fallback Label').id).toBe('nested-fallback');

      // Control matched by both aria-label and label[for] is deduplicated
      expect(queries.queryAllByLabelText('Dedup Control')).toHaveLength(1);
      expect(queries.getByLabelText('Dedup Control').id).toBe('dedup-target');
    } finally {
      qsSpy.mockRestore();
      qsaSpy.mockRestore();
    }
  });

  it('preserves space-joined direct text matching on non-leaf elements', () => {
    const container = document.createElement('div');
    const nonLeaf = document.createElement('div');
    nonLeaf.setAttribute('data-testid', 'non-leaf');
    nonLeaf.appendChild(document.createTextNode('Prefix'));
    const child = document.createElement('span');
    child.textContent = 'Inner';
    nonLeaf.appendChild(child);
    nonLeaf.appendChild(document.createTextNode('Suffix'));
    container.appendChild(nonLeaf);

    const emptyLeading = document.createElement('section');
    emptyLeading.setAttribute('data-testid', 'empty-leading');
    emptyLeading.appendChild(document.createTextNode(''));
    emptyLeading.appendChild(document.createElement('b'));
    emptyLeading.appendChild(document.createTextNode('Tail'));
    container.appendChild(emptyLeading);

    const queries = within(container);
    expect(queries.getByText('Prefix Suffix')).toBe(nonLeaf);
    expect(queries.queryAllByText('Prefix Suffix')).toEqual([nonLeaf]);
    expect(queries.getByText('Inner')).toBe(child);
    expect(queries.getByText(' Tail', { trim: false, collapseWhitespace: false })).toBe(
      emptyLeading,
    );
  });

  it('short-circuits all seven non-role queryBy* queries once a duplicate match is found', () => {
    const container = document.createElement('div');
    const itemCount = 10;
    const html: string[] = [];
    for (let i = 0; i < itemCount; i++) {
      html.push(
        `<div data-testid="dup-tid">` +
          `<span class="dup-text">Same Text</span>` +
          `<label for="dup-lbl-${i}">Same Label</label>` +
          `<input id="dup-lbl-${i}" type="text" placeholder="Same Placeholder" value="Same Value" title="Same Title" />` +
          `<select><option selected>Same Select</option><option>Other</option></select>` +
          `<img src="a.png" alt="Same Alt" />` +
          `</div>`,
      );
    }
    container.innerHTML = html.join('');
    const queries = within(container);

    const assertEarlyExit = (
      runQuery: (matcher: MatcherFunction) => unknown,
      expectedText: string,
      errorPattern: RegExp,
    ): void => {
      let calls = 0;
      const countingMatcher: MatcherFunction = (content) => {
        if (content === expectedText) {
          calls++;
          return true;
        }
        return false;
      };
      expect(() => runQuery(countingMatcher)).toThrow(errorPattern);
      expect(calls).toBe(2);
    };

    assertEarlyExit(
      (matcher) => queries.queryByText(matcher),
      'Same Text',
      /Found multiple elements with text:/,
    );
    assertEarlyExit(
      (matcher) => queries.queryByLabelText(matcher),
      'Same Label',
      /Found multiple form controls with label:/,
    );
    assertEarlyExit(
      (matcher) => queries.queryByTestId(matcher),
      'dup-tid',
      /Found multiple elements with data-testid:/,
    );
    assertEarlyExit(
      (matcher) => queries.queryByPlaceholderText(matcher),
      'Same Placeholder',
      /Found multiple elements with placeholder text:/,
    );
    assertEarlyExit(
      (matcher) => queries.queryByDisplayValue(matcher),
      'Same Value',
      /Found multiple elements with display value:/,
    );
    assertEarlyExit(
      (matcher) => queries.queryByDisplayValue(matcher),
      'Same Select',
      /Found multiple elements with display value:/,
    );
    assertEarlyExit(
      (matcher) => queries.queryByAltText(matcher),
      'Same Alt',
      /Found multiple elements with alt text:/,
    );
    assertEarlyExit(
      (matcher) => queries.queryByTitle(matcher),
      'Same Title',
      /Found multiple elements with title:/,
    );

    // Also verify aria-label short-circuits before scanning <label> elements
    const ariaContainer = document.createElement('div');
    ariaContainer.innerHTML = `
      <button type="button" aria-label="Shared">One</button>
      <button type="button" aria-label="Shared">Two</button>
      <label for="never-visited">Shared</label>
      <input id="never-visited" type="text" />
    `;
    const ariaQsaSpy = vi.spyOn(ariaContainer, 'querySelectorAll');
    try {
      expect(() => within(ariaContainer).queryByLabelText('Shared')).toThrow(
        /Found multiple form controls with label: Shared/,
      );
      expect(ariaQsaSpy.mock.calls.map(([sel]) => sel)).toEqual(['[aria-label]']);
    } finally {
      ariaQsaSpy.mockRestore();
    }
  });
});
