import {
  Component,
  Directive,
  EventEmitter,
  InjectionToken,
  Input,
  Output,
  Pipe,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
  type OnInit,
  type PipeTransform,
} from '@angular/core';
import { DeferBlockBehavior, DeferBlockState } from '@angular/core/testing';
import { render, type RenderTemplateOptions } from './render';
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

  it('should preserve defaults for omitted inputs in template mode and allow rerender() to update them including undefined', async () => {
    @Component({
      selector: 'app-omitted-inputs',
      template:
        '<p data-testid="count">{{ count() }}</p><p data-testid="label">{{ label }}</p><p data-testid="alias">{{ subtitle() ?? "empty" }}</p><p data-testid="required">{{ requiredTitle() }}</p>',
    })
    class OmittedInputsComponent {
      readonly count = input(7);
      @Input() label: string | undefined = 'default-label';
      readonly subtitle = input<string | undefined>('default-subtitle', { alias: 'subTitle' });
      readonly requiredTitle = input.required<string>();
    }

    const result = await render(OmittedInputsComponent, {
      template: '<app-omitted-inputs></app-omitted-inputs>',
      inputs: { requiredTitle: 'must-have' },
    });

    expect(result.component.count()).toBe(7);
    expect(result.component.label).toBe('default-label');
    expect(result.component.subtitle()).toBe('default-subtitle');
    expect(result.component.requiredTitle()).toBe('must-have');
    expect(result.getByTestId('count').textContent).toBe('7');
    expect(result.getByTestId('label').textContent).toBe('default-label');
    expect(result.getByTestId('alias').textContent).toBe('default-subtitle');
    expect(result.getByTestId('required').textContent).toBe('must-have');

    await result.rerender({ count: 99, label: 'updated-label', subtitle: 'updated-subtitle' });

    expect(result.component.count()).toBe(99);
    expect(result.component.label).toBe('updated-label');
    expect(result.component.subtitle()).toBe('updated-subtitle');
    expect(result.getByTestId('count').textContent).toBe('99');
    expect(result.getByTestId('label').textContent).toBe('updated-label');
    expect(result.getByTestId('alias').textContent).toBe('updated-subtitle');

    await result.rerender({ label: undefined, subtitle: undefined });

    expect(result.component.label).toBeUndefined();
    expect(result.component.subtitle()).toBeUndefined();
    expect(result.getByTestId('alias').textContent).toBe('empty');
  });

  it('should capture options.outputs emitted during ngOnInit, effect(), and afterNextRender() in direct templates without duplicate subscriptions', async () => {
    @Component({
      selector: 'app-startup-outputs',
      template: '<p data-testid="ready">{{ label() }}</p>',
    })
    class StartupOutputsComponent implements OnInit {
      readonly label = input('initial');
      readonly lifecycle = output<string>();
      @Output() legacyInit = new EventEmitter<string>();

      constructor() {
        effect(() => {
          this.lifecycle.emit(`effect:${this.label()}`);
        });

        afterNextRender(() => {
          this.lifecycle.emit('afterNextRender');
        });
      }

      ngOnInit(): void {
        this.lifecycle.emit('ngOnInit');
        this.legacyInit.emit('legacy-ngOnInit');
      }
    }

    const lifecycleSpy = vi.fn();
    const legacySpy = vi.fn();

    const result = await render(StartupOutputsComponent, {
      template: '<app-startup-outputs />',
      outputs: {
        lifecycle: lifecycleSpy,
        legacyInit: legacySpy,
      },
    });

    expect(lifecycleSpy).toHaveBeenCalledWith('ngOnInit');
    expect(lifecycleSpy).toHaveBeenCalledWith('effect:initial');
    expect(lifecycleSpy).toHaveBeenCalledWith('afterNextRender');
    expect(lifecycleSpy).toHaveBeenCalledTimes(3);
    expect(legacySpy).toHaveBeenCalledTimes(1);
    expect(legacySpy).toHaveBeenCalledWith('legacy-ngOnInit');

    // Verify no duplicate subscription fires on subsequent emissions
    result.component.lifecycle.emit('manual');
    expect(lifecycleSpy).toHaveBeenCalledTimes(4);
    expect(lifecycleSpy).toHaveBeenLastCalledWith('manual');
  });

  it('should capture startup options.outputs emitted inside @if host templates', async () => {
    @Component({
      selector: 'app-conditional-startup-outputs',
      template: '<span>conditional</span>',
    })
    class ConditionalStartupOutputsComponent implements OnInit {
      readonly lifecycle = output<string>();

      constructor() {
        effect(() => {
          this.lifecycle.emit('effect');
        });

        afterNextRender(() => {
          this.lifecycle.emit('afterNextRender');
        });
      }

      ngOnInit(): void {
        this.lifecycle.emit('ngOnInit');
      }
    }

    const lifecycleSpy = vi.fn();

    await render(ConditionalStartupOutputsComponent, {
      template: '@if (show) { <app-conditional-startup-outputs /> }',
      hostProperties: { show: true },
      outputs: {
        lifecycle: lifecycleSpy,
      },
    });

    expect(lifecycleSpy).toHaveBeenCalledWith('ngOnInit');
    expect(lifecycleSpy).toHaveBeenCalledWith('effect');
    expect(lifecycleSpy).toHaveBeenCalledWith('afterNextRender');
    expect(lifecycleSpy).toHaveBeenCalledTimes(3);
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
      } = await render(QueryShowcaseComponent);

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
      const { component, getByLabelText, getByRole, getByTestId, click, type } =
        await render(QueryShowcaseComponent);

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
      } = await render(QueryShowcaseComponent);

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

  describe('componentProviders, importOverrides, and childComponentOverrides', () => {
    it('overrides component-level providers via componentProviders on direct rendering path', async () => {
      const { Injectable, InjectionToken, inject } = await import('@angular/core');
      const { provideMockService } = await import('./mock-service');

      const LABEL_TOKEN = new InjectionToken<string>('LABEL_TOKEN');

      @Injectable()
      class LocalCounterService {
        getValue(): string {
          return 'real-local';
        }
      }

      @Injectable()
      class FactoryDepService {
        readonly prefix = 'dep';
      }

      @Injectable()
      class FactoryTargetService {
        getMessage(): string {
          return 'real-factory';
        }
      }

      @Injectable()
      class ClassTargetService {
        getKind(): string {
          return 'real-class';
        }
      }

      @Injectable()
      class MockClassTargetService {
        getKind(): string {
          return 'mock-class';
        }
      }

      @Injectable()
      class DirectClassService {
        getTag(): string {
          return 'direct-type-provider';
        }
      }

      @Component({
        selector: 'app-provider-host',
        providers: [
          LocalCounterService,
          FactoryDepService,
          FactoryTargetService,
          ClassTargetService,
          { provide: LABEL_TOKEN, useValue: 'real-label' },
        ],
        template: `
          <span data-testid="local">{{ local.getValue() }}</span>
          <span data-testid="factory">{{ factoryTarget.getMessage() }}</span>
          <span data-testid="class">{{ classTarget.getKind() }}</span>
          <span data-testid="label">{{ label }}</span>
          <span data-testid="direct">{{ direct?.getTag() ?? 'none' }}</span>
          <ng-content />
        `,
      })
      class ProviderHostComponent {
        readonly local = inject(LocalCounterService);
        readonly factoryTarget = inject(FactoryTargetService);
        readonly classTarget = inject(ClassTargetService);
        readonly label = inject(LABEL_TOKEN);
        readonly direct = inject(DirectClassService, { optional: true });
      }

      const directResult = await render(ProviderHostComponent, {
        componentProviders: [
          [provideMockService(LocalCounterService, { getValue: () => 'mock-local' })],
          {
            provide: FactoryTargetService,
            useFactory: (dep: FactoryDepService) => ({
              getMessage: () => `${dep.prefix}-factory`,
            }),
            deps: [FactoryDepService],
          },
          { provide: ClassTargetService, useClass: MockClassTargetService },
          { provide: LABEL_TOKEN, useValue: 'overridden-label', multi: false },
          DirectClassService,
        ],
      });

      expect(directResult.getByTestId('local').textContent).toBe('mock-local');
      expect(directResult.getByTestId('factory').textContent).toBe('dep-factory');
      expect(directResult.getByTestId('class').textContent).toBe('mock-class');
      expect(directResult.getByTestId('label').textContent).toBe('overridden-label');
      expect(directResult.getByTestId('direct').textContent).toBe('direct-type-provider');
    });

    it('overrides component-level providers via componentProviders on dynamic host template path', async () => {
      const { Injectable, InjectionToken, inject } = await import('@angular/core');

      const LABEL_TOKEN = new InjectionToken<string>('TEMPLATE_LABEL_TOKEN');

      @Injectable()
      class LocalCounterService {
        getValue(): string {
          return 'real-local';
        }
      }

      @Component({
        selector: 'app-provider-template-host',
        providers: [LocalCounterService, { provide: LABEL_TOKEN, useValue: 'real-label' }],
        template: `
          <span data-testid="local">{{ local.getValue() }}</span>
          <span data-testid="label">{{ label }}</span>
          <ng-content />
        `,
      })
      class ProviderTemplateHostComponent {
        readonly local = inject(LocalCounterService);
        readonly label = inject(LABEL_TOKEN);
      }

      const templateResult = await render(ProviderTemplateHostComponent, {
        template: '<app-provider-template-host>Projected</app-provider-template-host>',
        componentProviders: [
          { provide: LocalCounterService, useValue: { getValue: () => 'template-mock-local' } },
          { provide: LABEL_TOKEN, useValue: 'template-label' },
        ],
      });

      expect(templateResult.getByTestId('local').textContent).toBe('template-mock-local');
      expect(templateResult.getByTestId('label').textContent).toBe('template-label');
      expect(templateResult.getByText('Projected')).toBeTruthy();
    });

    it('swaps standalone child components via importOverrides (including MockComponent) on direct path', async () => {
      const { MockComponent } = await import('./mock-component');

      @Component({
        selector: 'app-heavy-child',
        template: '<p data-testid="heavy">REAL HEAVY CHILD {{ title() }}</p>',
      })
      class HeavyChildComponent {
        readonly title = input('');
      }

      @Component({
        selector: 'app-secondary-child',
        template: '<p data-testid="secondary">REAL SECONDARY</p>',
      })
      class SecondaryChildComponent {}

      @Component({
        selector: 'app-parent-with-children',
        imports: [HeavyChildComponent, SecondaryChildComponent],
        template: `
          <div data-testid="parent-shell">
            <app-heavy-child [title]="heading()">Fallback slot</app-heavy-child>
            <app-secondary-child />
            <ng-content />
          </div>
        `,
      })
      class ParentWithChildrenComponent {
        readonly heading = input('Dashboard');
      }

      const MockHeavyChild = MockComponent({
        selector: 'app-heavy-child',
        inputs: ['title'],
      });

      const directResult = await render(ParentWithChildrenComponent, {
        inputs: { heading: 'Overview' },
        importOverrides: {
          remove: [HeavyChildComponent],
          add: [MockHeavyChild],
        },
      });

      expect(directResult.queryByTestId('heavy')).toBeNull();
      expect(directResult.getByText('Fallback slot')).toBeTruthy();
      expect(directResult.getByTestId('secondary').textContent).toContain('REAL SECONDARY');
    });

    it('swaps standalone child components via array importOverrides on dynamic host template path', async () => {
      const { MockComponent } = await import('./mock-component');

      @Component({
        selector: 'app-heavy-child-tpl',
        template: '<p data-testid="heavy">REAL HEAVY</p>',
      })
      class HeavyChildComponent {}

      @Component({
        selector: 'app-secondary-child-tpl',
        template: '<p data-testid="secondary">REAL SECONDARY</p>',
      })
      class SecondaryChildComponent {}

      @Component({
        selector: 'app-parent-tpl-children',
        imports: [HeavyChildComponent, SecondaryChildComponent],
        template: `
          <app-heavy-child-tpl />
          <app-secondary-child-tpl />
          <ng-content />
        `,
      })
      class ParentTplChildrenComponent {}

      const MockHeavyChild = MockComponent({ selector: 'app-heavy-child-tpl' });
      const MockSecondaryChild = MockComponent({ selector: 'app-secondary-child-tpl' });

      const templateResult = await render(ParentTplChildrenComponent, {
        template: '<app-parent-tpl-children>Extra Content</app-parent-tpl-children>',
        importOverrides: [
          { remove: [HeavyChildComponent], add: [MockHeavyChild] },
          { remove: [SecondaryChildComponent], add: [MockSecondaryChild] },
        ],
      });

      expect(templateResult.queryByTestId('heavy')).toBeNull();
      expect(templateResult.queryByTestId('secondary')).toBeNull();
      expect(templateResult.getByText('Extra Content')).toBeTruthy();
    });

    it('replaces standalone imports completely via importOverrides set form', async () => {
      const { MockComponent } = await import('./mock-component');

      @Component({
        selector: 'app-heavy-child-set',
        template: '<p data-testid="heavy">REAL HEAVY</p>',
      })
      class HeavyChildComponent {}

      @Component({
        selector: 'app-parent-set-children',
        imports: [HeavyChildComponent],
        template: '<app-heavy-child-set />',
      })
      class ParentSetChildrenComponent {}

      const MockHeavyChild = MockComponent({ selector: 'app-heavy-child-set' });

      const setResult = await render(ParentSetChildrenComponent, {
        importOverrides: {
          set: [MockHeavyChild],
        },
      });

      expect(setResult.queryByTestId('heavy')).toBeNull();
    });

    it('overrides nested child component providers via childComponentOverrides on direct path', async () => {
      const { Injectable, inject } = await import('@angular/core');

      @Injectable()
      class NestedChildService {
        getStatus(): string {
          return 'real-child-status';
        }
      }

      @Component({
        selector: 'app-nested-child',
        providers: [NestedChildService],
        template: '<span data-testid="nested-status">{{ service.getStatus() }}</span>',
      })
      class NestedChildComponent {
        readonly service = inject(NestedChildService);
      }

      @Component({
        selector: 'app-outer-parent',
        imports: [NestedChildComponent],
        template: '<section><app-nested-child /></section>',
      })
      class OuterParentComponent {}

      const directResult = await render(OuterParentComponent, {
        childComponentOverrides: [
          {
            component: NestedChildComponent,
            override: {
              set: {
                providers: [
                  {
                    provide: NestedChildService,
                    useValue: { getStatus: () => 'overridden-child-status' },
                  },
                ],
              },
            },
          },
        ],
      });

      expect(directResult.getByTestId('nested-status').textContent).toBe('overridden-child-status');
    });

    it('overrides nested child component providers via childComponentOverrides on dynamic host template path', async () => {
      const { Injectable, inject } = await import('@angular/core');

      @Injectable()
      class NestedChildService {
        getStatus(): string {
          return 'real-child-status';
        }
      }

      @Component({
        selector: 'app-nested-child-tpl',
        providers: [NestedChildService],
        template: '<span data-testid="nested-status">{{ service.getStatus() }}</span>',
      })
      class NestedChildComponent {
        readonly service = inject(NestedChildService);
      }

      @Component({
        selector: 'app-outer-parent-tpl',
        imports: [NestedChildComponent],
        template: '<section><app-nested-child-tpl /><ng-content /></section>',
      })
      class OuterParentComponent {}

      const templateResult = await render(OuterParentComponent, {
        template: '<app-outer-parent-tpl>Host Slot</app-outer-parent-tpl>',
        childComponentOverrides: [
          {
            component: NestedChildComponent,
            override: {
              set: {
                providers: [
                  {
                    provide: NestedChildService,
                    useValue: { getStatus: () => 'template-overridden-child' },
                  },
                ],
              },
            },
          },
        ],
      });

      expect(templateResult.getByTestId('nested-status').textContent).toBe(
        'template-overridden-child',
      );
      expect(templateResult.getByText('Host Slot')).toBeTruthy();
    });
  });

  describe('@defer controls', () => {
    @Component({
      selector: 'app-deferred-panel',
      template: '<span data-testid="deferred-loaded">Loaded {{ label() }}</span>',
    })
    class DeferredPanelComponent {
      readonly label = input('panel');
    }

    @Component({
      selector: 'app-single-defer-host',
      imports: [DeferredPanelComponent],
      template: `
        @defer {
          <app-deferred-panel [label]="label()" />
        } @placeholder {
          <span data-testid="defer-placeholder">Placeholder</span>
        } @loading {
          <span data-testid="defer-loading">Loading...</span>
        } @error {
          <span data-testid="defer-error">Failed to load</span>
        }
      `,
    })
    class SingleDeferHostComponent {
      readonly label = input('widget');
    }

    @Component({
      selector: 'app-immediate-defer-host',
      imports: [DeferredPanelComponent],
      template: `
        @defer (on immediate) {
          <app-deferred-panel [label]="label()" />
        } @placeholder {
          <span data-testid="defer-placeholder">Placeholder</span>
        }
      `,
    })
    class ImmediateDeferHostComponent {
      readonly label = input('widget');
    }

    @Component({
      selector: 'app-multi-defer-host',
      imports: [DeferredPanelComponent],
      template: `
        <section data-testid="first-block">
          @defer (on immediate) {
            <app-deferred-panel label="first" />
          } @placeholder {
            <span>First placeholder</span>
          } @loading {
            <span>First loading</span>
          } @error {
            <span>First error</span>
          }
        </section>
        <section data-testid="second-block">
          @defer (on immediate) {
            <app-deferred-panel label="second" />
          } @placeholder {
            <span>Second placeholder</span>
          } @loading {
            <span>Second loading</span>
          } @error {
            <span>Second error</span>
          }
        </section>
      `,
    })
    class MultiDeferHostComponent {}

    it('supports DeferBlockBehavior.Manual and destructured renderDeferBlock() across placeholder, loading, complete, and error states', async () => {
      const { getByTestId, queryByTestId, renderDeferBlock } = await render(
        SingleDeferHostComponent,
        {
          inputs: { label: 'chart' },
          deferBlockBehavior: DeferBlockBehavior.Manual,
        },
      );

      expect(getByTestId('defer-placeholder').textContent).toBe('Placeholder');
      expect(queryByTestId('deferred-loaded')).toBeNull();

      await renderDeferBlock(DeferBlockState.Placeholder);
      expect(getByTestId('defer-placeholder').textContent).toBe('Placeholder');

      await renderDeferBlock(DeferBlockState.Loading);
      expect(getByTestId('defer-loading').textContent).toBe('Loading...');
      expect(queryByTestId('defer-placeholder')).toBeNull();

      await renderDeferBlock(DeferBlockState.Complete);
      expect(getByTestId('deferred-loaded').textContent).toBe('Loaded chart');
    });

    it('supports destructured renderDeferBlock() transitioning to Error state', async () => {
      const { getByTestId, renderDeferBlock } = await render(SingleDeferHostComponent, {
        deferBlockBehavior: DeferBlockBehavior.Manual,
      });

      expect(getByTestId('defer-placeholder').textContent).toBe('Placeholder');

      await renderDeferBlock(DeferBlockState.Error);
      expect(getByTestId('defer-error').textContent).toBe('Failed to load');
    });

    it('supports DeferBlockBehavior.Playthrough mode', async () => {
      const { getByTestId, queryByTestId } = await render(ImmediateDeferHostComponent, {
        inputs: { label: 'auto' },
        deferBlockBehavior: DeferBlockBehavior.Playthrough,
      });

      expect(getByTestId('deferred-loaded').textContent).toBe('Loaded auto');
      expect(queryByTestId('defer-placeholder')).toBeNull();
    });

    it('applies initial deferBlockStates for a single @defer block in Complete state', async () => {
      const completeResult = await render(SingleDeferHostComponent, {
        deferBlockBehavior: DeferBlockBehavior.Manual,
        deferBlockStates: DeferBlockState.Complete,
      });
      expect(completeResult.getByTestId('deferred-loaded').textContent).toBe('Loaded widget');
    });

    it('applies initial deferBlockStates for a single @defer block in Error state', async () => {
      const errorResult = await render(SingleDeferHostComponent, {
        deferBlockBehavior: DeferBlockBehavior.Manual,
        deferBlockStates: DeferBlockState.Error,
      });
      expect(errorResult.getByTestId('defer-error').textContent).toBe('Failed to load');
    });

    it('applies initial deferBlockStates for a single @defer block in Placeholder (0) state', async () => {
      const placeholderResult = await render(SingleDeferHostComponent, {
        deferBlockBehavior: DeferBlockBehavior.Manual,
        deferBlockStates: DeferBlockState.Placeholder,
      });
      expect(placeholderResult.getByTestId('defer-placeholder').textContent).toBe('Placeholder');
    });

    it('applies ordered deferBlockStates for multiple @defer blocks and supports targeting deferBlockIndex', async () => {
      const { getByTestId, renderDeferBlock } = await render(MultiDeferHostComponent, {
        deferBlockBehavior: DeferBlockBehavior.Manual,
        deferBlockStates: [DeferBlockState.Complete, DeferBlockState.Loading],
      });

      expect(getByTestId('first-block').textContent).toContain('Loaded first');
      expect(getByTestId('second-block').textContent).toContain('Second loading');

      await renderDeferBlock(DeferBlockState.Error, 0);
      await renderDeferBlock(DeferBlockState.Complete, 1);

      expect(getByTestId('first-block').textContent).toContain('First error');
      expect(getByTestId('second-block').textContent).toContain('Loaded second');
    });

    it('supports deferBlockBehavior Manual and deferBlockStates on component host-template rendering', async () => {
      const manualResult = await render(SingleDeferHostComponent, {
        template: '<div class="wrapper"><app-single-defer-host [label]="hostLabel" /></div>',
        hostProperties: { hostLabel: 'wrapped' },
        deferBlockBehavior: DeferBlockBehavior.Manual,
        deferBlockStates: DeferBlockState.Complete,
      });

      expect(manualResult.getByTestId('deferred-loaded').textContent).toBe('Loaded wrapped');
    });

    it('supports deferBlockBehavior Playthrough on component host-template rendering', async () => {
      const playthroughResult = await render(ImmediateDeferHostComponent, {
        template: '<app-immediate-defer-host />',
        inputs: { label: 'playthrough-wrapped' },
        deferBlockBehavior: DeferBlockBehavior.Playthrough,
      });

      expect(playthroughResult.getByTestId('deferred-loaded').textContent).toBe(
        'Loaded playthrough-wrapped',
      );
    });

    it('skips initial deferBlockStates when detectInitialChanges is false', async () => {
      const skipped = await render(SingleDeferHostComponent, {
        deferBlockBehavior: DeferBlockBehavior.Manual,
        deferBlockStates: DeferBlockState.Complete,
        detectInitialChanges: false,
      });

      expect(skipped.queryByTestId('deferred-loaded')).toBeNull();
    });

    it('handles empty deferBlockStates array as a no-op', async () => {
      const emptyStates = await render(SingleDeferHostComponent, {
        deferBlockBehavior: DeferBlockBehavior.Manual,
        deferBlockStates: [],
      });

      expect(emptyStates.getByTestId('defer-placeholder').textContent).toBe('Placeholder');
    });

    it('throws a clear error when renderDeferBlock() is called on a component with no @defer blocks', async () => {
      const noDeferResult = await render(TestComponent);
      await expect(noDeferResult.renderDeferBlock(DeferBlockState.Complete)).rejects.toThrow(
        /index 0.*0/i,
      );
    });

    it('throws a clear error naming requested index and available count for out-of-range renderDeferBlock() indices', async () => {
      const singleDeferResult = await render(SingleDeferHostComponent, {
        deferBlockBehavior: DeferBlockBehavior.Manual,
      });
      await expect(singleDeferResult.renderDeferBlock(DeferBlockState.Complete, 2)).rejects.toThrow(
        /index 2.*1/i,
      );
      await expect(
        singleDeferResult.renderDeferBlock(DeferBlockState.Complete, -1),
      ).rejects.toThrow(/index -1.*1/i);
    });

    it('throws a clear error when initial deferBlockStates exceeds available @defer blocks', async () => {
      await expect(
        render(SingleDeferHostComponent, {
          deferBlockBehavior: DeferBlockBehavior.Manual,
          deferBlockStates: [DeferBlockState.Complete, DeferBlockState.Complete],
        }),
      ).rejects.toThrow(/index 1.*1/i);
    });
  });

  describe('template-first render(template, options)', () => {
    const HIGHLIGHT_PREFIX = new InjectionToken<string>('HIGHLIGHT_PREFIX');

    @Directive({
      selector: '[appHighlight]',
      host: {
        '[style.backgroundColor]': 'color()',
        '[attr.data-highlight-label]': 'formattedLabel()',
      },
    })
    class HighlightDirective {
      private readonly prefix = inject(HIGHLIGHT_PREFIX, { optional: true }) ?? 'color';
      readonly color = input('yellow');
      protected formattedLabel(): string {
        return `${this.prefix}:${this.color()}`;
      }
    }

    @Pipe({
      name: 'exclaim',
    })
    class ExclaimPipe implements PipeTransform {
      private readonly suffix = inject(HIGHLIGHT_PREFIX, { optional: true }) ?? '!';
      transform(value: string, count = 1): string {
        return `${value}${this.suffix.repeat(count)}`;
      }
    }

    it('renders a standalone directive with hostProperties, providers, and rerender()', async () => {
      const result = await render(
        '<div data-testid="target" appHighlight [color]="color">{{ text }}</div>',
        {
          imports: [HighlightDirective],
          providers: [{ provide: HIGHLIGHT_PREFIX, useValue: 'bg' }],
          hostProperties: { color: 'red', text: 'Highlighted' },
        },
      );

      const target = result.getByTestId('target');
      expect(target.textContent).toBe('Highlighted');
      expect(target.style.backgroundColor).toBe('red');
      expect(target.getAttribute('data-highlight-label')).toBe('bg:red');
      expect(result.component.color).toBe('red');

      await result.rerender({ color: 'blue', text: 'Updated' });

      expect(target.textContent).toBe('Updated');
      expect(target.style.backgroundColor).toBe('blue');
      expect(target.getAttribute('data-highlight-label')).toBe('bg:blue');
      expect(result.component.color).toBe('blue');
    });

    it('renders a standalone pipe with hostProperties, providers, and rerender()', async () => {
      interface PipeHost {
        message: string;
        times: number;
      }

      const result = await render<PipeHost>(
        '<p data-testid="output">{{ message | exclaim: times }}</p>',
        {
          imports: [ExclaimPipe],
          providers: [{ provide: HIGHLIGHT_PREFIX, useValue: '!' }],
          hostProperties: { message: 'Hello', times: 2 },
        },
      );

      expect(result.getByTestId('output').textContent).toBe('Hello!!');
      expect(result.component.message).toBe('Hello');

      await result.rerender({ message: 'Angular', times: 3 });

      expect(result.getByTestId('output').textContent).toBe('Angular!!!');
    });

    it('supports Manual @defer controls and deferBlockStates in template-first rendering', async () => {
      const options: RenderTemplateOptions = {
        deferBlockBehavior: DeferBlockBehavior.Manual,
        deferBlockStates: DeferBlockState.Loading,
      };

      const { getByTestId, renderDeferBlock } = await render(
        `
        @defer (on immediate) {
          <span data-testid="tpl-complete">Done</span>
        } @placeholder {
          <span data-testid="tpl-placeholder">Idle</span>
        } @loading {
          <span data-testid="tpl-loading">Working</span>
        }
        `,
        options,
      );

      expect(getByTestId('tpl-loading').textContent).toBe('Working');

      await renderDeferBlock(DeferBlockState.Complete);
      expect(getByTestId('tpl-complete').textContent).toBe('Done');
    });

    it('supports Playthrough @defer behavior in template-first rendering', async () => {
      const playthrough = await render(
        `
        @defer (on immediate) {
          <span data-testid="tpl-auto">Auto Loaded</span>
        } @placeholder {
          <span>Idle</span>
        }
        `,
        {
          deferBlockBehavior: DeferBlockBehavior.Playthrough,
        },
      );

      expect(playthrough.getByTestId('tpl-auto').textContent).toBe('Auto Loaded');
    });

    it('supports childComponentOverrides in template-first rendering', async () => {
      const TOKEN = new InjectionToken<string>('TPL_CHILD_TOKEN');

      @Component({
        selector: 'app-tpl-child',
        providers: [{ provide: TOKEN, useValue: 'original' }],
        template: '<span data-testid="tpl-child">{{ token }}</span>',
      })
      class TemplateChildComponent {
        readonly token = inject(TOKEN);
      }

      const overridden = await render('<app-tpl-child />', {
        imports: [TemplateChildComponent],
        childComponentOverrides: [
          {
            component: TemplateChildComponent,
            override: {
              set: {
                providers: [{ provide: TOKEN, useValue: 'overridden' }],
              },
            },
          },
        ],
      });

      expect(overridden.getByTestId('tpl-child').textContent).toBe('overridden');
    });

    it('supports detectInitialChanges: false in template-first rendering', async () => {
      const deferredInit = await render('<p data-testid="lazy">{{ value }}</p>', {
        hostProperties: { value: 'after-detect' },
        detectInitialChanges: false,
      });

      expect(deferredInit.getByTestId('lazy').textContent).toBe('');
      deferredInit.fixture.detectChanges();
      expect(deferredInit.getByTestId('lazy').textContent).toBe('after-detect');
    });
  });
});
