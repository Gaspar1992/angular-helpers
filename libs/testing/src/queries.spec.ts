import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { render, within } from './public-api';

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
    const comboInput = queries.getByRole('textbox', { name: 'Explicit Label' });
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
