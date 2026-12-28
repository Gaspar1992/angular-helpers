import {
  Component,
  EventEmitter,
  Input,
  Output,
  input,
  output,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { render } from './render';
import { vi } from 'vitest';

@Component({
  selector: 'app-test',
  template:
    '<form id="my-form"><button (click)="onClick()">Click {{data()}}</button><input name="username" type="text" [value]="text" (input)="text = $any($event.target).value"><input name="password" type="password" (input)="pass = $any($event.target).value"></form>',
})
class TestComponent {
  data = input(1);
  val = 1;
  text = 'initial';
  pass = '';

  // Signal output
  action = output<number>();
  // Classic output
  @Output() legacyAction = new EventEmitter<string>();

  onClick() {
    this.val = 2;
    this.action.emit(this.data());
    this.legacyAction.emit('legacy');
  }
}

describe('render', () => {
  it('should render component and allow querying and clicking', async () => {
    const actionSpy = vi.fn();
    const legacySpy = vi.fn();

    const result = await render(TestComponent, {
      inputs: { data: 5 },
      outputs: {
        action: actionSpy,
        legacyAction: legacySpy,
      },
    });

    expect(result.component.data()).toBe(5);
    expect(result.query('button')?.textContent).toContain('Click 5');

    result.click('button');
    expect(result.component.val).toBe(2);

    // Verify outputs were bound and triggered correctly
    expect(actionSpy).toHaveBeenCalledWith(5);
    expect(legacySpy).toHaveBeenCalledWith('legacy');
  });

  it('should support typing realistically', async () => {
    const result = await render(TestComponent);
    result.type('[name="username"]', 'hello');
    expect(result.component.text).toBe('hello');
  });

  it('should support fillForm', async () => {
    const result = await render(TestComponent);
    result.fillForm('#my-form', { username: 'john', password: '123' });

    expect(result.component.text).toBe('john');
    expect(result.component.pass).toBe('123');
  });

  it('should support dynamic host templates with hostProperties', async () => {
    const result = await render(TestComponent, {
      template: '<app-test [data]="hostData"></app-test>',
      hostProperties: { hostData: 42 },
      inputs: { data: 10 },
    });

    expect(result.component).toBeDefined();
    expect(result.component.data()).toBe(42);
    expect(result.queryAll('input').length).toBe(2);
  });

  it('should apply initial options.inputs and support rerender() on custom host templates with projected content', async () => {
    @Component({
      selector: 'app-projected-card',
      template:
        '<section><span data-testid="count">{{ data() }}</span><span data-testid="label">{{ label }}</span><ng-content /></section>',
    })
    class ProjectedCardComponent {
      readonly data = input(1);
      @Input() label = 'default';
    }

    const result = await render(ProjectedCardComponent, {
      providers: [provideZonelessChangeDetection()],
      template: '<app-projected-card>Slot content</app-projected-card>',
      inputs: { data: 10, label: 'initial' },
    });

    expect(result.component.data()).toBe(10);
    expect(result.component.label).toBe('initial');
    expect(result.getByTestId('count').textContent).toBe('10');
    expect(result.getByTestId('label').textContent).toBe('initial');
    expect(result.getByText('Slot content')).toBeTruthy();

    await result.rerender({ data: 20, label: 'updated' });

    expect(result.component.data()).toBe(20);
    expect(result.component.label).toBe('updated');
    expect(result.getByTestId('count').textContent).toBe('20');
    expect(result.getByTestId('label').textContent).toBe('updated');
  });

  it('should mount conditional host templates controlled by hostProperties and bridge inputs', async () => {
    const result = await render(TestComponent, {
      providers: [provideZonelessChangeDetection()],
      template: '@if (show) { <app-test /> }',
      hostProperties: { show: true },
      inputs: { data: 15 },
    });

    expect(result.component).toBeDefined();
    expect(result.component.data()).toBe(15);
    expect(result.query('button')?.textContent).toContain('Click 15');

    await result.rerender({ data: 30 });

    expect(result.component.data()).toBe(30);
    expect(result.query('button')?.textContent).toContain('Click 30');
  });

  it('should preserve explicit template bindings while bridging other unbound inputs', async () => {
    @Component({
      selector: 'app-dual-input',
      template:
        '<p data-testid="data">{{ data() }}</p><p data-testid="subtitle">{{ subtitle() }}</p>',
    })
    class DualInputComponent {
      readonly data = input(1);
      readonly subtitle = input('none', { alias: 'subTitle' });
    }

    const result = await render(DualInputComponent, {
      providers: [provideZonelessChangeDetection()],
      template: '<app-dual-input [data]="hostData"></app-dual-input>',
      hostProperties: { hostData: 42 },
      inputs: { data: 10, subtitle: 'from-inputs' },
    });

    expect(result.component.data()).toBe(42);
    expect(result.component.subtitle()).toBe('from-inputs');
    expect(result.getByTestId('data').textContent).toBe('42');
    expect(result.getByTestId('subtitle').textContent).toBe('from-inputs');

    await result.rerender({ subtitle: 'rerendered-alias' });

    expect(result.component.data()).toBe(42);
    expect(result.component.subtitle()).toBe('rerendered-alias');
    expect(result.getByTestId('subtitle').textContent).toBe('rerendered-alias');
  });

  it('should throw errors when elements are not found', async () => {
    const result = await render(TestComponent, { detectInitialChanges: false });
    expect(() => result.click('#non-existent')).toThrow(/Element not found for selector/);
    expect(() => result.type('#non-existent', 'val')).toThrow(/Element not found for selector/);
    expect(() => result.fillForm('#non-existent-form', {})).toThrow(/Form not found for selector/);
  });

  it('should throw error when component is not found in custom template', async () => {
    await expect(
      render(TestComponent, { template: '<div>No component here</div>' }),
    ).rejects.toThrow(/Could not find directive or component/);
  });

  describe('expanded queries, ARIA roles, element events, and destructuring', () => {
    @Component({
      selector: 'app-query-showcase',
      template: `
        <h1>Dashboard</h1>
        <p data-testid="status-text">{{ status() }}</p>
        @if (showError()) {
          <div role="alert" data-testid="error-banner">Something went wrong</div>
        }
        <label for="email-field">Primary Email</label>
        <input
          id="email-field"
          type="email"
          placeholder="you@example.com"
          [value]="email()"
          (input)="email.set($any($event.target).value)"
        />
        <label>
          Search Note
          <input type="text" placeholder="Filter items..." />
        </label>
        <input aria-label="Secondary Email" placeholder="backup@example.com" />
        <ul data-testid="item-list">
          <li data-testid="row">Item Alpha</li>
          <li data-testid="row">Item Beta</li>
          <li data-testid="row">Item Gamma</li>
        </ul>
        <select aria-label="Country">
          <option value="es">Spain</option>
          <option value="us">United States</option>
        </select>
        <input type="radio" name="plan" aria-label="Pro Plan" />
        <dialog open aria-label="Confirm Dialog">Confirm action</dialog>
        <img src="avatar.png" alt="User Avatar" />
        <button type="button" (click)="triggerAsyncLoad()">Load Async</button>
        @if (asyncItems().length > 0) {
          @for (item of asyncItems(); track item) {
            <span data-testid="async-chip" class="chip">{{ item }}</span>
          }
        }
      `,
    })
    class QueryShowcaseComponent {
      readonly status = signal('Idle');
      readonly showError = signal(false);
      readonly email = signal('');
      readonly asyncItems = signal<string[]>([]);

      triggerAsyncLoad(): void {
        this.status.set('Loading');
        setTimeout(() => {
          this.status.set('Loaded');
          this.asyncItems.set(['One', 'Two']);
        }, 20);
      }
    }

    it('supports queryBy*, getBy*, getAllBy*, and queryAllBy* across all 5 query families', async () => {
      const {
        getByText,
        queryByText,
        getAllByText,
        queryAllByText,
        getByRole,
        queryByRole,
        getAllByRole,
        queryAllByRole,
        getByLabelText,
        queryByLabelText,
        getAllByLabelText,
        queryAllByLabelText,
        getByTestId,
        queryByTestId,
        getAllByTestId,
        queryAllByTestId,
        getByPlaceholderText,
        queryByPlaceholderText,
        getAllByPlaceholderText,
        queryAllByPlaceholderText,
      } = await render(QueryShowcaseComponent, {
        providers: [provideZonelessChangeDetection()],
      });

      // Text
      expect(getByText('Dashboard').tagName).toBe('H1');
      expect(queryByText('Non-existent')).toBeNull();
      expect(() => getByText('Non-existent')).toThrow(/Unable to find element with text/);
      expect(getAllByText(/Item /)).toHaveLength(3);
      expect(queryAllByText('Non-existent')).toEqual([]);
      expect(() => getAllByText('Non-existent')).toThrow(/Unable to find any elements with text/);

      // Role (including expanded implicit roles)
      expect(getByRole('heading', { name: 'Dashboard' }).tagName).toBe('H1');
      expect(getByRole('list').tagName).toBe('UL');
      expect(getAllByRole('listitem')).toHaveLength(3);
      expect(getAllByRole('option')).toHaveLength(2);
      expect(getByRole('radio', { name: 'Pro Plan' }).tagName).toBe('INPUT');
      expect(getByRole('combobox', { name: 'Country' }).tagName).toBe('SELECT');
      expect(getByRole('dialog', { name: 'Confirm Dialog' }).tagName).toBe('DIALOG');
      expect(getByRole('img', { name: 'User Avatar' }).tagName).toBe('IMG');
      expect(queryByRole('alert')).toBeNull();
      expect(queryAllByRole('alert')).toEqual([]);
      expect(() => getByRole('alert')).toThrow(/Unable to find element with role "alert"/);
      expect(() => getAllByRole('alert')).toThrow(/Unable to find any elements with role "alert"/);

      // LabelText
      expect(getByLabelText('Primary Email').id).toBe('email-field');
      expect(getAllByLabelText(/Email/)).toHaveLength(2);
      expect(queryByLabelText('Missing Label')).toBeNull();
      expect(queryAllByLabelText('Missing Label')).toEqual([]);
      expect(() => getByLabelText('Missing Label')).toThrow(
        /Unable to find form control with label/,
      );
      expect(() => getAllByLabelText('Missing Label')).toThrow(
        /Unable to find any form controls with label/,
      );

      // TestId
      expect(getByTestId('status-text').textContent).toContain('Idle');
      expect(queryByTestId('error-banner')).toBeNull();
      expect(getAllByTestId('row')).toHaveLength(3);
      expect(queryAllByTestId('missing-id')).toEqual([]);
      expect(() => getByTestId('missing-id')).toThrow(/Unable to find element with data-testid/);
      expect(() => getAllByTestId('missing-id')).toThrow(
        /Unable to find any elements with data-testid/,
      );

      // PlaceholderText
      expect(getByPlaceholderText('you@example.com').id).toBe('email-field');
      expect(getAllByPlaceholderText(/example\.com/)).toHaveLength(2);
      expect(queryByPlaceholderText('Missing placeholder')).toBeNull();
      expect(queryAllByPlaceholderText('Missing placeholder')).toEqual([]);
      expect(() => getByPlaceholderText('Missing placeholder')).toThrow(
        /Unable to find element with placeholder text/,
      );
      expect(() => getAllByPlaceholderText('Missing placeholder')).toThrow(
        /Unable to find any elements with placeholder text/,
      );
    });

    it('supports element-targeted click() and type() with automatic change detection', async () => {
      const { component, getByLabelText, getByRole, getByTestId, click, type } = await render(
        QueryShowcaseComponent,
        {
          providers: [provideZonelessChangeDetection()],
        },
      );

      const emailInput = getByLabelText('Primary Email');
      type(emailInput, 'ada@angular.dev');
      expect(component.email()).toBe('ada@angular.dev');

      const loadBtn = getByRole('button', { name: 'Load Async' });
      click(loadBtn);
      expect(getByTestId('status-text').textContent).toContain('Loading');
    });

    it('supports async findBy* and findAllBy* across all 5 query families in zoneless mode', async () => {
      const {
        component,
        getByRole,
        findByText,
        findAllByText,
        findByRole,
        findAllByRole,
        findByLabelText,
        findAllByLabelText,
        findByTestId,
        findAllByTestId,
        findByPlaceholderText,
        findAllByPlaceholderText,
        click,
      } = await render(QueryShowcaseComponent, {
        providers: [provideZonelessChangeDetection()],
      });

      click(getByRole('button', { name: 'Load Async' }));

      setTimeout(() => {
        component.showError.set(true);
      }, 20);

      expect((await findByText('Loaded', { timeout: 500, interval: 10 })).tagName).toBe('P');
      expect(await findAllByText(/One|Two/, { timeout: 500, interval: 10 })).toHaveLength(2);
      expect(
        (await findByRole('alert', undefined, { timeout: 500, interval: 10 })).textContent,
      ).toContain('Something went wrong');
      expect(
        await findAllByRole('listitem', undefined, { timeout: 500, interval: 10 }),
      ).toHaveLength(3);
      expect((await findByLabelText('Search Note')).tagName).toBe('INPUT');
      expect(await findAllByLabelText(/Email/)).toHaveLength(2);
      expect((await findByTestId('error-banner', { timeout: 500, interval: 10 })).tagName).toBe(
        'DIV',
      );
      expect(await findAllByTestId('async-chip', { timeout: 500, interval: 10 })).toHaveLength(2);
      expect((await findByPlaceholderText('Filter items...')).tagName).toBe('INPUT');
      expect(await findAllByPlaceholderText(/example\.com/)).toHaveLength(2);

      await expect(findByText('Will Never Appear', { timeout: 40, interval: 10 })).rejects.toThrow(
        /Unable to find element with text/,
      );
    });
  });
});
