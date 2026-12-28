import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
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
});
