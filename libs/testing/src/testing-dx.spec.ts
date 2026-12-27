import { Component, input, output, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from './render';

@Component({
  selector: 'ah-test-greeting',
  template: `
    <label for="name-input">Full Name</label>
    <input
      id="name-input"
      type="text"
      placeholder="Enter your name"
      [value]="draft()"
      (input)="draft.set($any($event.target).value)"
    />
    <h2>Hello {{ name() }}</h2>
    @if (savedBanner()) {
      <p data-testid="saved-banner">Saved {{ savedBanner() }}</p>
    }
    <button type="button" (click)="onSave()">Save Greeting</button>
  `,
})
class TestGreetingComponent {
  readonly name = input('World');
  readonly saved = output<string>();
  readonly draft = signal('');
  readonly savedBanner = signal<string | null>(null);

  onSave(): void {
    const value = this.draft() || this.name();
    this.saved.emit(value);
    setTimeout(() => {
      this.savedBanner.set(value);
    }, 15);
  }
}

describe('Testing DX (T2)', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('supports semantic queries, element events, async findBy*, rerender, and typed outputs', async () => {
    const onSaved = vi.fn<(val: string) => void>();

    const {
      getByText,
      getByRole,
      getByLabelText,
      getByPlaceholderText,
      queryByTestId,
      findByTestId,
      click,
      type,
      rerender,
    } = await render(TestGreetingComponent, {
      providers: [provideZonelessChangeDetection()],
      inputs: { name: 'Angular' },
      outputs: { saved: onSaved },
    });

    expect(getByText('Hello Angular').tagName).toBe('H2');
    expect(getByLabelText('Full Name').id).toBe('name-input');
    expect(getByPlaceholderText('Enter your name').id).toBe('name-input');
    expect(queryByTestId('saved-banner')).toBeNull();

    const inputEl = getByLabelText('Full Name');
    type(inputEl, 'Ada');

    const btn = getByRole('button', { name: 'Save Greeting' });
    click(btn);
    expect(onSaved).toHaveBeenCalledWith('Ada');

    const banner = await findByTestId('saved-banner', { timeout: 500, interval: 10 });
    expect(banner.textContent).toContain('Saved Ada');

    await rerender({ name: 'v22' });
    expect(getByText('Hello v22').tagName).toBe('H2');
  });
});
