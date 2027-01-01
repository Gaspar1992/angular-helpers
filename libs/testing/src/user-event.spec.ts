import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUserEvent, render } from './public-api';

@Component({
  selector: 'ah-user-event-form',
  template: `
    <div>
      <label for="name">Name</label>
      <input
        id="name"
        type="text"
        [value]="name()"
        (input)="name.set($any($event.target).value)"
        (keydown)="lastKey.set($event.key)"
      />

      <label for="bio">Bio</label>
      <textarea id="bio" [value]="bio()" (input)="bio.set($any($event.target).value)"></textarea>

      <label for="country">Country</label>
      <select id="country" (change)="country.set($any($event.target).value)">
        <option value="es">Spain</option>
        <option value="us">United States</option>
        <option value="jp" disabled>Japan</option>
      </select>

      <label for="tags">Tags</label>
      <select id="tags" multiple (change)="onTagsChange($event)">
        <option value="angular">Angular</option>
        <option value="signals">Signals</option>
        <option value="vitest">Vitest</option>
      </select>

      <label for="agree">Agree</label>
      <input
        id="agree"
        type="checkbox"
        [checked]="agreed()"
        (change)="agreed.set($any($event.target).checked)"
      />

      <label for="avatar">Upload Avatar</label>
      <input id="avatar" type="file" multiple (change)="onFileChange($event)" />

      <input
        id="single-file"
        type="file"
        aria-label="Single File"
        (change)="onSingleFile($event)"
      />

      <button
        type="button"
        (click)="clicks.set(clicks() + 1)"
        (dblclick)="dblClicks.set(dblClicks() + 1)"
        (mouseenter)="hovered.set(true)"
        (mouseleave)="hovered.set(false)"
      >
        Interactive Button
      </button>

      <button type="button" disabled (click)="disabledClicks.set(disabledClicks() + 1)">
        Disabled Button
      </button>

      <input id="disabled-input" type="text" disabled value="locked" />
      <select id="disabled-select" disabled>
        <option value="a">A</option>
      </select>
      <input id="disabled-file" type="file" disabled aria-label="Disabled Upload" />

      <fieldset disabled>
        <legend>
          <button type="button" (click)="legendClicks.set(legendClicks() + 1)">Legend Btn</button>
        </legend>
        <button type="button" (click)="fieldsetClicks.set(fieldsetClicks() + 1)">
          Inside Disabled Fieldset
        </button>
      </fieldset>

      <p data-testid="summary">
        {{ name() }}|{{ country() }}|{{ clicks() }}|{{ dblClicks() }}|{{ hovered() }}
      </p>
    </div>
  `,
})
class UserEventFormComponent {
  readonly name = signal('');
  readonly bio = signal('');
  readonly lastKey = signal('');
  readonly country = signal('es');
  readonly tags = signal<string[]>([]);
  readonly agreed = signal(false);
  readonly uploadedNames = signal<string[]>([]);
  readonly singleFileName = signal<string>('');
  readonly clicks = signal(0);
  readonly dblClicks = signal(0);
  readonly hovered = signal(false);
  readonly disabledClicks = signal(0);
  readonly legendClicks = signal(0);
  readonly fieldsetClicks = signal(0);

  onTagsChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.tags.set(Array.from(select.selectedOptions).map((opt) => opt.value));
  }

  onFileChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.uploadedNames.set(Array.from(input.files ?? []).map((f) => f.name));
  }

  onSingleFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.singleFileName.set(input.files?.[0]?.name ?? '');
  }
}

describe('createUserEvent and RenderResult.user', () => {
  it('supports click, dblClick, hover, unhover, type, clear, and updates zoneless signals', async () => {
    const { component, user, getByRole, getByLabelText, getByTestId } = await render(
      UserEventFormComponent,
      {
        providers: [provideZonelessChangeDetection()],
      },
    );

    const nameInput = getByLabelText('Name') as HTMLInputElement;
    await user.type(nameInput, 'Ada{Backspace}a{Delete}');
    expect(document.activeElement).toBe(nameInput);
    expect(component.name()).toBe('da');

    await user.clear(nameInput);
    expect(component.name()).toBe('');
    expect(nameInput.value).toBe('');

    await user.type(nameInput, 'Grace');
    expect(component.name()).toBe('Grace');

    const bio = getByLabelText('Bio') as HTMLTextAreaElement;
    await user.type(bio, 'Line 1{Enter}Line 2{{ok}');
    expect(component.bio()).toBe('Line 1\nLine 2{ok}');

    const button = getByRole('button', { name: 'Interactive Button' });
    await user.hover(button);
    expect(component.hovered()).toBe(true);
    expect(getByTestId('summary').textContent).toContain('true');

    await user.unhover(button);
    expect(component.hovered()).toBe(false);

    await user.click(button);
    expect(component.clicks()).toBe(1);

    await user.dblClick(button);
    expect(component.dblClicks()).toBe(1);
    expect(getByTestId('summary').textContent).toContain('Grace|es|');
  });

  it('supports selectOptions and deselectOptions for single and multiple selects', async () => {
    const { component, user, getByLabelText } = await render(UserEventFormComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const country = getByLabelText('Country') as HTMLSelectElement;
    await user.selectOptions(country, 'United States');
    expect(country.value).toBe('us');
    expect(component.country()).toBe('us');

    // Disabled option is skipped
    await user.selectOptions(country, 'jp');
    expect(country.value).toBe('us');

    // deselectOptions throws on single select
    await expect(user.deselectOptions(country, 'us')).rejects.toThrow(
      /must be a <select multiple> element/,
    );

    const tags = getByLabelText('Tags') as HTMLSelectElement;
    const vitestOption = tags.querySelector<HTMLOptionElement>('option[value="vitest"]')!;
    await user.selectOptions(tags, ['angular', vitestOption]);
    expect(component.tags()).toEqual(['angular', 'vitest']);

    await user.deselectOptions(tags, 'angular');
    expect(component.tags()).toEqual(['vitest']);

    // Non-select target throws
    const nameInput = getByLabelText('Name');
    await expect(user.selectOptions(nameInput, 'a')).rejects.toThrow(/must be an <select> element/);
  });

  it('supports keyboard() and tab() navigation (forward, shift, and wrapping)', async () => {
    const { component, user, getByLabelText, getByRole } = await render(UserEventFormComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const nameInput = getByLabelText('Name') as HTMLInputElement;
    const bio = getByLabelText('Bio') as HTMLTextAreaElement;
    const checkbox = getByLabelText('Agree') as HTMLInputElement;
    const button = getByRole('button', { name: 'Interactive Button' });

    await user.tab();
    expect(document.activeElement).toBe(nameInput);

    await user.keyboard('Hi{Tab}Notes');
    expect(component.name()).toBe('Hi');
    expect(document.activeElement).toBe(bio);
    expect(component.bio()).toBe('Notes');

    await user.tab({ shift: true });
    expect(document.activeElement).toBe(nameInput);

    // Space toggles checkbox, Enter clicks button
    checkbox.focus();
    await user.keyboard('{Space}');
    expect(component.agreed()).toBe(true);

    button.focus();
    await user.keyboard('{Enter}');
    expect(component.clicks()).toBe(1);

    expect(component.lastKey()).toBe('Tab');
    nameInput.focus();
    await user.keyboard('{Escape}');
    expect(component.lastKey()).toBe('Escape');
  });

  it('supports upload() for single, multiple, and label targets', async () => {
    const { component, user, getByLabelText, query } = await render(UserEventFormComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const f1 = new File(['hello'], 'avatar.png', { type: 'image/png' });
    const f2 = new File(['world'], 'banner.png', { type: 'image/png' });

    const avatarInput = getByLabelText('Upload Avatar') as HTMLInputElement;
    await user.upload(avatarInput, [f1, f2]);
    expect(component.uploadedNames()).toEqual(['avatar.png', 'banner.png']);
    expect(avatarInput.files?.length).toBe(2);
    expect(avatarInput.files?.item(0)?.name).toBe('avatar.png');

    // Single file input only accepts first file
    const singleInput = getByLabelText('Single File') as HTMLInputElement;
    await user.upload(singleInput, [f1, f2]);
    expect(component.singleFileName()).toBe('avatar.png');
    expect(singleInput.files?.length).toBe(1);

    // Label target resolves associated file input
    const label = query('label[for="avatar"]') as HTMLLabelElement;
    await user.upload(label, f2);
    expect(component.uploadedNames()).toEqual(['banner.png']);

    // Invalid upload target throws
    await expect(user.upload(getByLabelText('Name'), f1)).rejects.toThrow(
      /must be an <input type="file">/,
    );
  });

  it('skips disabled controls and respects disabled fieldsets (allowing first legend)', async () => {
    const { component, user, getByRole, getByLabelText, query } = await render(
      UserEventFormComponent,
      {
        providers: [provideZonelessChangeDetection()],
      },
    );

    const disabledBtn = getByRole('button', { name: 'Disabled Button' });
    await user.click(disabledBtn);
    await user.dblClick(disabledBtn);
    await user.hover(disabledBtn);
    await user.unhover(disabledBtn);
    expect(component.disabledClicks()).toBe(0);

    const disabledInput = query('#disabled-input') as HTMLInputElement;
    await user.type(disabledInput, 'nope');
    await user.clear(disabledInput);
    expect(disabledInput.value).toBe('locked');

    const disabledSelect = query('#disabled-select') as HTMLSelectElement;
    await user.selectOptions(disabledSelect, 'a');
    await user.deselectOptions(disabledSelect, 'a');

    const disabledFile = getByLabelText('Disabled Upload') as HTMLInputElement;
    await user.upload(disabledFile, new File(['x'], 'x.txt'));
    expect(disabledFile.files?.length ?? 0).toBe(0);

    await user.click(getByRole('button', { name: 'Inside Disabled Fieldset' }));
    expect(component.fieldsetClicks()).toBe(0);

    await user.click(getByRole('button', { name: 'Legend Btn' }));
    expect(component.legendClicks()).toBe(1);
  });

  it('works with standalone createUserEvent() (without fixture) and in default Zone/non-zoneless tests', async () => {
    const { component, getByLabelText, getByRole } = await render(UserEventFormComponent);
    const user = createUserEvent();

    await user.type(getByLabelText('Name'), 'Standalone');
    await user.click(getByRole('button', { name: 'Interactive Button' }));

    expect(component.name()).toBe('Standalone');
    expect(component.clicks()).toBe(1);
  });

  it('handles hover transitions between two elements and positive tabIndex ordering', async () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <button id="b0" type="button">Zero</button>
      <button id="b2" type="button" tabindex="2">Two</button>
      <button id="b1" type="button" tabindex="1">One</button>
      <button id="b-hidden" type="button" hidden>Hidden</button>
      <button id="b-none" type="button" style="display: none">None</button>
    `;
    document.body.appendChild(container);
    try {
      const user = createUserEvent();
      const b0 = container.querySelector<HTMLButtonElement>('#b0')!;
      const b1 = container.querySelector<HTMLButtonElement>('#b1')!;
      const b2 = container.querySelector<HTMLButtonElement>('#b2')!;

      let leftB0 = false;
      b0.addEventListener('mouseleave', () => {
        leftB0 = true;
      });
      await user.hover(b0);
      await user.hover(b1);
      expect(leftB0).toBe(true);

      b0.blur();
      await user.tab({ focusTrap: container });
      expect(document.activeElement).toBe(b1);
      await user.tab({ focusTrap: container });
      expect(document.activeElement).toBe(b2);
      await user.tab({ focusTrap: container });
      expect(document.activeElement).toBe(b0);
      await user.tab({ focusTrap: container });
      expect(document.activeElement).toBe(b1);
      await user.tab({ shift: true, focusTrap: container });
      expect(document.activeElement).toBe(b0);
    } finally {
      container.remove();
    }
  });

  it('supports press-and-hold keyboard modifier chords without inserting command characters', async () => {
    const { component, user, getByLabelText } = await render(UserEventFormComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const nameInput = getByLabelText('Name') as HTMLInputElement;
    const bio = getByLabelText('Bio') as HTMLTextAreaElement;
    await user.type(nameInput, 'Hello');

    const events: Array<{
      type: string;
      key: string;
      code: string;
      ctrlKey: boolean;
      metaKey: boolean;
      shiftKey: boolean;
      altKey: boolean;
    }> = [];
    const record = (event: KeyboardEvent): void => {
      events.push({
        type: event.type,
        key: event.key,
        code: event.code,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      });
    };
    nameInput.addEventListener('keydown', record);
    nameInput.addEventListener('keyup', record);

    await user.keyboard('{Control>}k{/Control}');
    expect(component.name()).toBe('Hello');
    expect(events).toEqual([
      {
        type: 'keydown',
        key: 'Control',
        code: 'ControlLeft',
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        altKey: false,
      },
      {
        type: 'keydown',
        key: 'k',
        code: 'KeyK',
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        altKey: false,
      },
      {
        type: 'keyup',
        key: 'k',
        code: 'KeyK',
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        altKey: false,
      },
      {
        type: 'keyup',
        key: 'Control',
        code: 'ControlLeft',
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
      },
    ]);

    events.length = 0;
    await user.keyboard(
      '{Meta>}a{/Meta}{Alt>}x{/Alt}{Ctrl>}s{/Ctrl}{ControlRight>}p{/ControlRight}',
    );
    expect(component.name()).toBe('Hello');
    expect(events.find((e) => e.type === 'keydown' && e.key === 'a')?.metaKey).toBe(true);
    expect(events.find((e) => e.type === 'keydown' && e.key === 'x')?.altKey).toBe(true);
    expect(events.find((e) => e.type === 'keydown' && e.key === 's')?.ctrlKey).toBe(true);
    expect(events.find((e) => e.type === 'keydown' && e.code === 'ControlRight')?.ctrlKey).toBe(
      true,
    );

    // Shift still allows character typing
    events.length = 0;
    await user.keyboard('{ShiftRight>}!{/ShiftRight}');
    expect(component.name()).toBe('Hello!');
    expect(events.find((e) => e.type === 'keydown' && e.key === '!')?.shiftKey).toBe(true);

    // Reverse tab navigation via {Shift>}{Tab}{/Shift}
    bio.focus();
    expect(document.activeElement).toBe(bio);
    await user.keyboard('{Shift>}{Tab}{/Shift}');
    expect(document.activeElement).toBe(nameInput);
  });

  it('persists held modifier state across calls and ignores unheld/duplicate releases', async () => {
    const { component, user, getByLabelText } = await render(UserEventFormComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const nameInput = getByLabelText('Name') as HTMLInputElement;
    const bio = getByLabelText('Bio') as HTMLTextAreaElement;
    nameInput.focus();

    const observed: Array<{ type: string; key: string; ctrlKey: boolean; shiftKey: boolean }> = [];
    nameInput.addEventListener('keydown', (e) => {
      observed.push({ type: e.type, key: e.key, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey });
    });
    nameInput.addEventListener('keyup', (e) => {
      observed.push({ type: e.type, key: e.key, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey });
    });

    // Unheld release is ignored
    await user.keyboard('{/Control}{/Alt}');
    expect(observed).toEqual([]);

    // Hold Control across separate keyboard() calls
    await user.keyboard('{Control>}');
    await user.keyboard('z');
    expect(component.name()).toBe('');
    expect(observed.find((e) => e.type === 'keydown' && e.key === 'z')?.ctrlKey).toBe(true);

    // Release once; duplicate release does not emit a second keyup
    await user.keyboard('{/Control}{/Control}');
    expect(observed.filter((e) => e.type === 'keyup' && e.key === 'Control')).toHaveLength(1);

    // Hold Shift across calls and verify user.tab() moves focus backwards
    bio.focus();
    await user.keyboard('{Shift>}');
    await user.tab();
    expect(document.activeElement).toBe(nameInput);
    await user.keyboard('{/Shift}');
  });

  it('supports copy(), cut(), and paste() with internal clipboard, string, and DataTransfer payloads', async () => {
    const { component, user, getByLabelText } = await render(UserEventFormComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const nameInput = getByLabelText('Name') as HTMLInputElement;
    const bio = getByLabelText('Bio') as HTMLTextAreaElement;

    await user.type(nameInput, 'Angular Helpers');
    nameInput.setSelectionRange(0, 7);

    const copied = await user.copy();
    expect(copied?.getData('text/plain')).toBe('Angular');
    expect(copied?.types).toContain('text/plain');
    expect(component.name()).toBe('Angular Helpers');

    // Paste copied buffer into bio
    bio.focus();
    await user.paste();
    expect(component.bio()).toBe('Angular');

    // Replace partial selection with string payload
    bio.setSelectionRange(0, 7);
    await user.paste('Signals');
    expect(component.bio()).toBe('Signals');

    // Cut selected range from nameInput and paste into bio
    nameInput.focus();
    nameInput.setSelectionRange(8, 15);
    const cutData = await user.cut();
    expect(cutData?.getData('text/plain')).toBe('Helpers');
    expect(component.name()).toBe('Angular ');

    bio.focus();
    bio.setSelectionRange(bio.value.length, bio.value.length);
    await user.paste();
    expect(component.bio()).toBe('SignalsHelpers');

    // Paste using explicit DataTransfer object (reusing copied DataTransfer and testing setData/clearData)
    if (copied) {
      copied.setData('text/plain', 'Custom');
      expect(copied.getData('text')).toBe('Custom');
      bio.setSelectionRange(0, bio.value.length);
      await user.paste(copied);
      expect(component.bio()).toBe('Custom');

      copied.clearData('text/plain');
      expect(copied.getData('text/plain')).toBe('');
      copied.setData('text/plain', 'Temp');
      copied.clearData();
      expect(copied.getData('text/plain')).toBe('');
    }
  });

  it('respects defaultPrevented cancellation and disabled/readonly controls for clipboard actions', async () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <input id="editable" type="text" value="alpha beta" />
      <input id="readonly" type="text" value="read only" readonly />
      <input id="disabled" type="text" value="locked" disabled />
      <p id="selectable">paragraph text</p>
    `;
    document.body.appendChild(container);
    try {
      const user = createUserEvent();
      const editable = container.querySelector<HTMLInputElement>('#editable')!;
      const readonlyInput = container.querySelector<HTMLInputElement>('#readonly')!;
      const disabledInput = container.querySelector<HTMLInputElement>('#disabled')!;
      const paragraph = container.querySelector<HTMLParagraphElement>('#selectable')!;

      // Seed clipboard with known value from non-editable selection
      paragraph.tabIndex = 0;
      paragraph.focus();
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      const paraCopy = await user.copy();
      expect(paraCopy?.getData('text/plain')).toBe('paragraph text');
      selection?.removeAllRanges();

      // Prevent copy, cut, and paste
      const prevent = (e: Event): void => e.preventDefault();
      editable.addEventListener('copy', prevent);
      editable.addEventListener('cut', prevent);
      editable.addEventListener('paste', prevent);

      editable.focus();
      editable.setSelectionRange(0, 5);
      expect(await user.copy()).toBeUndefined();
      expect(await user.cut()).toBeUndefined();
      expect(editable.value).toBe('alpha beta');

      await user.paste('blocked');
      expect(editable.value).toBe('alpha beta');

      // Remove preventDefault listeners and verify clipboard still has 'paragraph text'
      editable.removeEventListener('copy', prevent);
      editable.removeEventListener('cut', prevent);
      editable.removeEventListener('paste', prevent);

      editable.setSelectionRange(0, 5);
      await user.paste();
      expect(editable.value).toBe('paragraph text beta');

      // Readonly input allows copy, but ignores cut and paste mutations
      let readonlyInputEvents = 0;
      readonlyInput.addEventListener('input', () => {
        readonlyInputEvents += 1;
      });
      readonlyInput.focus();
      readonlyInput.setSelectionRange(0, 4);
      const roCopy = await user.copy();
      expect(roCopy?.getData('text/plain')).toBe('read');

      await user.cut();
      await user.paste('changed');
      expect(readonlyInput.value).toBe('read only');
      expect(readonlyInputEvents).toBe(0);

      // Disabled control skips copy, cut, and paste completely
      let disabledEvents = 0;
      disabledInput.addEventListener('copy', () => {
        disabledEvents += 1;
      });
      disabledInput.addEventListener('cut', () => {
        disabledEvents += 1;
      });
      disabledInput.addEventListener('paste', () => {
        disabledEvents += 1;
      });
      Object.defineProperty(document, 'activeElement', {
        value: disabledInput,
        configurable: true,
      });
      try {
        expect(await user.copy()).toBeUndefined();
        expect(await user.cut()).toBeUndefined();
        await user.paste('nope');
        expect(disabledInput.value).toBe('locked');
        expect(disabledEvents).toBe(0);
      } finally {
        Reflect.deleteProperty(document, 'activeElement');
      }
    } finally {
      container.remove();
    }
  });

  it('uses native DataTransfer and ClipboardEvent constructors when available and handles empty selections', async () => {
    const input = document.createElement('input');
    input.type = 'text';
    input.value = 'abc';
    document.body.appendChild(input);

    const originalDataTransfer = globalThis.DataTransfer;
    const originalClipboardEvent = globalThis.ClipboardEvent;

    class FakeDataTransfer {
      private readonly data = new Map<string, string>();
      setData(format: string, value: string): void {
        this.data.set(format, value);
      }
      getData(format: string): string {
        return this.data.get(format) ?? '';
      }
    }

    class FakeClipboardEvent extends Event {
      readonly clipboardData: DataTransfer | null;
      constructor(type: string, init?: ClipboardEventInit) {
        super(type, init);
        this.clipboardData = init?.clipboardData ?? null;
      }
    }

    try {
      Object.defineProperty(globalThis, 'DataTransfer', {
        value: FakeDataTransfer,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'ClipboardEvent', {
        value: FakeClipboardEvent,
        configurable: true,
        writable: true,
      });

      const user = createUserEvent();
      input.focus();
      input.setSelectionRange(1, 1);

      // Collapsed selection copies/cuts empty text without mutating value
      const emptyCopy = await user.copy();
      expect(emptyCopy?.getData('text/plain')).toBe('');
      await user.cut();
      expect(input.value).toBe('abc');

      // Non-empty selection uses native constructors
      input.setSelectionRange(0, 2);
      const copied = await user.copy();
      expect(copied).toBeInstanceOf(FakeDataTransfer);
      expect(copied?.getData('text/plain')).toBe('ab');

      let receivedEvent: Event | null = null;
      input.addEventListener('paste', (e) => {
        receivedEvent = e;
      });
      input.setSelectionRange(3, 3);
      await user.paste();
      expect(receivedEvent).toBeInstanceOf(FakeClipboardEvent);
      expect(input.value).toBe('abcab');
    } finally {
      Object.defineProperty(globalThis, 'DataTransfer', {
        value: originalDataTransfer,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'ClipboardEvent', {
        value: originalClipboardEvent,
        configurable: true,
        writable: true,
      });
      input.remove();
    }
  });

  describe('timer options (advanceTimers and delay)', () => {
    @Component({
      selector: 'ah-debounced-search',
      template: `
        <label for="search">Search</label>
        <input id="search" type="text" (input)="onInput($any($event.target).value)" />
        <button type="button" (click)="triggerToast()">Notify</button>
        <p data-testid="debounced">{{ committed() }}</p>
        @if (toastVisible()) {
          <p data-testid="toast">Saved!</p>
        }
      `,
    })
    class DebouncedSearchComponent {
      readonly committed = signal('');
      readonly toastVisible = signal(false);
      private timerId: ReturnType<typeof setTimeout> | null = null;

      onInput(value: string): void {
        if (this.timerId !== null) {
          clearTimeout(this.timerId);
        }
        this.timerId = setTimeout(() => {
          this.committed.set(value);
        }, 100);
      }

      triggerToast(): void {
        setTimeout(() => {
          this.toastVisible.set(true);
        }, 150);
      }
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it('advances fake timers during delayed interactions via createUserEvent(fixture, options)', async () => {
      vi.useFakeTimers();
      const { fixture, component, getByLabelText, getByRole, findByTestId } =
        await render(DebouncedSearchComponent);

      const advanceTimers = vi.fn((ms: number) => {
        vi.advanceTimersByTime(ms);
      });
      const user = createUserEvent(fixture, { advanceTimers, delay: 40 });

      const input = getByLabelText('Search') as HTMLInputElement;
      await user.type(input, 'ng');
      expect(input.value).toBe('ng');
      expect(advanceTimers).toHaveBeenCalledWith(40);
      expect(component.committed()).toBe('');

      const debouncedEl = await findByTestId('debounced');
      vi.advanceTimersByTime(100);
      fixture.detectChanges();
      expect(debouncedEl.textContent).toContain('ng');

      await user.click(getByRole('button', { name: 'Notify' }));
      const toast = await findByTestId('toast');
      expect(toast.textContent).toContain('Saved!');
    });

    it('forwards userEventOptions from render() to RenderResult.user', async () => {
      vi.useFakeTimers();
      const advanceTimers = vi.fn((ms: number) => {
        vi.advanceTimersByTime(ms);
      });

      const { user, getByLabelText, getByRole, findByText } = await render(
        DebouncedSearchComponent,
        {
          userEventOptions: { advanceTimers, delay: 25 },
        },
      );

      await user.type(getByLabelText('Search'), 'abc');
      expect(advanceTimers).toHaveBeenCalledWith(25);
      expect(await findByText('abc')).toBeTruthy();

      await user.click(getByRole('button', { name: 'Notify' }));
      expect(await findByText('Saved!')).toBeTruthy();
    });

    it('supports standalone createUserEvent(options) without a fixture and defaults delay to 0 with advanceTimers', async () => {
      vi.useFakeTimers();
      const advanceTimers = vi.fn((ms: number) => {
        vi.advanceTimersByTime(ms);
      });

      const input = document.createElement('input');
      document.body.appendChild(input);

      try {
        const user = createUserEvent({ advanceTimers });
        await user.type(input, 'hi');
        expect(input.value).toBe('hi');
        expect(advanceTimers).toHaveBeenCalledWith(0);

        const noDelayAdvance = vi.fn();
        const instantUser = createUserEvent({ advanceTimers: noDelayAdvance, delay: null });
        await instantUser.click(input);
        expect(noDelayAdvance).not.toHaveBeenCalled();
      } finally {
        input.remove();
      }
    });

    it('waits using real timers when delay is configured without advanceTimers', async () => {
      const button = document.createElement('button');
      document.body.appendChild(button);

      try {
        const user = createUserEvent({ delay: 15 });
        const start = performance.now();
        await user.dblClick(button);
        expect(performance.now() - start).toBeGreaterThanOrEqual(10);
      } finally {
        button.remove();
      }
    });
  });

  describe('pointer() and tripleClick()', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('dispatches pointerdown, mousedown (button: 2), contextmenu, pointerup, and mouseup on [MouseRight]', async () => {
      const target = document.createElement('div');
      document.body.appendChild(target);

      const targetEvents: Array<{ type: string; button: number; buttons: number }> = [];
      for (const type of ['pointerdown', 'mousedown', 'contextmenu', 'pointerup', 'mouseup']) {
        target.addEventListener(type, (event) => {
          const mouseEvent = event as MouseEvent;
          targetEvents.push({
            type,
            button: mouseEvent.button,
            buttons: mouseEvent.buttons,
          });
        });
      }

      const bodyEvents: string[] = [];
      const bodyListeners = ['pointerdown', 'mousedown', 'contextmenu', 'pointerup', 'mouseup'].map(
        (type) => {
          const handler = () => bodyEvents.push(type);
          document.body.addEventListener(type, handler);
          return { type, handler };
        },
      );

      try {
        const user = createUserEvent();

        await user.pointer('[MouseRight]');
        expect(bodyEvents).toEqual([
          'pointerdown',
          'mousedown',
          'contextmenu',
          'pointerup',
          'mouseup',
        ]);

        await user.pointer({ keys: '[MouseRight]', target });
        expect(targetEvents).toEqual([
          { type: 'pointerdown', button: 2, buttons: 2 },
          { type: 'mousedown', button: 2, buttons: 2 },
          { type: 'contextmenu', button: 2, buttons: 2 },
          { type: 'pointerup', button: 2, buttons: 0 },
          { type: 'mouseup', button: 2, buttons: 0 },
        ]);
      } finally {
        for (const { type, handler } of bodyListeners) {
          document.body.removeEventListener(type, handler);
        }
        target.remove();
      }
    });

    it('simulates press-move-release drag-and-drop with coordinates, hover transitions, and buttons bitmask', async () => {
      const source = document.createElement('div');
      const dest = document.createElement('div');
      document.body.append(source, dest);

      const log: Array<{
        el: string;
        type: string;
        button: number;
        buttons: number;
        clientX: number;
        clientY: number;
      }> = [];

      const trackedTypes = [
        'pointerover',
        'pointerenter',
        'mouseover',
        'mouseenter',
        'pointermove',
        'mousemove',
        'pointerout',
        'pointerleave',
        'mouseout',
        'mouseleave',
        'pointerdown',
        'mousedown',
        'pointerup',
        'mouseup',
        'click',
      ];

      for (const [elName, el] of [
        ['source', source],
        ['dest', dest],
      ] as const) {
        for (const type of trackedTypes) {
          el.addEventListener(type, (event) => {
            const mouseEvent = event as MouseEvent;
            log.push({
              el: elName,
              type,
              button: mouseEvent.button,
              buttons: mouseEvent.buttons,
              clientX: mouseEvent.clientX,
              clientY: mouseEvent.clientY,
            });
          });
        }
      }

      try {
        const user = createUserEvent();
        await user.pointer([
          { keys: '[MouseLeft>]', target: source },
          { target: dest, coords: { x: 40, y: 20 } },
          { keys: '[/MouseLeft]' },
        ]);

        const sourceDown = log.find((e) => e.el === 'source' && e.type === 'pointerdown');
        expect(sourceDown).toMatchObject({ button: 0, buttons: 1 });

        const sourceLeave = log.find((e) => e.el === 'source' && e.type === 'mouseleave');
        expect(sourceLeave).toMatchObject({ buttons: 1, clientX: 40, clientY: 20 });

        const destEnter = log.find((e) => e.el === 'dest' && e.type === 'mouseenter');
        expect(destEnter).toMatchObject({ buttons: 1, clientX: 40, clientY: 20 });

        const destPointerMove = log.find((e) => e.el === 'dest' && e.type === 'pointermove');
        expect(destPointerMove).toMatchObject({ buttons: 1, clientX: 40, clientY: 20 });

        const destMouseMove = log.find((e) => e.el === 'dest' && e.type === 'mousemove');
        expect(destMouseMove).toMatchObject({ buttons: 1, clientX: 40, clientY: 20 });

        const destUp = log.find((e) => e.el === 'dest' && e.type === 'pointerup');
        expect(destUp).toMatchObject({ button: 0, buttons: 0, clientX: 40, clientY: 20 });

        const destMouseUp = log.find((e) => e.el === 'dest' && e.type === 'mouseup');
        expect(destMouseUp).toMatchObject({ button: 0, buttons: 0, clientX: 40, clientY: 20 });

        // Dragging from source to dest should not fire a click event on release
        expect(log.some((e) => e.type === 'click')).toBe(false);
      } finally {
        source.remove();
        dest.remove();
      }
    });

    it('supports [MouseMiddle], double clicks, chorded buttons, touch pointers, and held keyboard modifiers', async () => {
      const target = document.createElement('button');
      target.type = 'button';
      document.body.appendChild(target);

      const events: Array<{
        type: string;
        button: number;
        buttons: number;
        detail: number;
        shiftKey: boolean;
        ctrlKey: boolean;
        pointerType?: string;
        pointerId?: number;
        isPrimary?: boolean;
      }> = [];

      for (const type of [
        'pointerdown',
        'pointermove',
        'pointerup',
        'mousedown',
        'mouseup',
        'click',
        'dblclick',
        'auxclick',
      ]) {
        target.addEventListener(type, (event) => {
          const e = event as PointerEvent;
          events.push({
            type,
            button: e.button,
            buttons: e.buttons,
            detail: e.detail,
            shiftKey: e.shiftKey,
            ctrlKey: e.ctrlKey,
            pointerType: e.pointerType,
            pointerId: e.pointerId,
            isPrimary: e.isPrimary,
          });
        });
      }

      try {
        const user = createUserEvent();

        // Held keyboard modifiers carry into pointer events
        await user.keyboard('{Shift>}{Control>}');
        await user.pointer({ keys: '[MouseMiddle]', target });
        const auxClick = events.find((e) => e.type === 'auxclick');
        expect(auxClick).toMatchObject({
          button: 1,
          buttons: 0,
          shiftKey: true,
          ctrlKey: true,
        });
        await user.keyboard('{/Shift}{/Control}');

        // Consecutive left clicks fire click (detail 1, 2) and dblclick
        events.length = 0;
        await user.pointer({ keys: '[MouseLeft][MouseLeft]', target });
        expect(events.filter((e) => e.type === 'click').map((e) => e.detail)).toEqual([1, 2]);
        expect(events.filter((e) => e.type === 'dblclick')).toHaveLength(1);

        // Chorded mouse buttons combine buttons bitmask (left 1 | right 2 = 3)
        events.length = 0;
        await user.pointer([
          { keys: '[MouseLeft>]', target },
          { keys: '[MouseRight>]', target },
          { keys: '[/MouseRight]', target },
          { keys: '[/MouseLeft]', target },
        ]);
        const rightDown = events.find((e) => e.type === 'mousedown' && e.button === 2);
        expect(rightDown?.buttons).toBe(3);

        // Named touch pointers track unique pointerId and touch moves while down
        events.length = 0;
        await user.pointer([
          { keys: '[TouchA>]', target, coords: { x: 10, y: 15 } },
          { target, coords: { x: 30, y: 45 } },
          { keys: '[TouchB>]', target, coords: { x: 60, y: 75 } },
          { keys: '[/TouchB]' },
          { keys: '[/TouchA]' },
        ]);
        const touchMoves = events.filter((e) => e.type === 'pointermove');
        expect(touchMoves).toHaveLength(1);
        expect(touchMoves[0].buttons).toBe(1);

        // Unpressed release is a safe no-op
        events.length = 0;
        await user.pointer({ keys: '[/MouseLeft]', target });
        expect(events).toEqual([]);
      } finally {
        target.remove();
      }
    });

    it('falls back cleanly to MouseEvent when PointerEvent is unavailable and rejects invalid pointer keys', async () => {
      const target = document.createElement('div');
      document.body.appendChild(target);

      const originalPointerEvent = globalThis.PointerEvent;
      Object.defineProperty(globalThis, 'PointerEvent', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      const received: Event[] = [];
      target.addEventListener('pointerdown', (e) => received.push(e));
      target.addEventListener('pointerup', (e) => received.push(e));

      try {
        const user = createUserEvent();
        await user.pointer({ keys: '[MouseLeft]', target });
        expect(received).toHaveLength(2);
        expect(received[0]).toBeInstanceOf(MouseEvent);

        await expect(user.pointer('[UnknownKey]')).rejects.toThrow(/Unsupported pointer key/);
        await expect(user.pointer('MouseLeft')).rejects.toThrow(/Invalid pointer key syntax/);
        await expect(user.pointer('[MouseLeft')).rejects.toThrow(/Unterminated pointer key token/);
      } finally {
        Object.defineProperty(globalThis, 'PointerEvent', {
          value: originalPointerEvent,
          configurable: true,
          writable: true,
        });
        target.remove();
      }
    });

    it('supports tripleClick() with detail 1, 2, 3, single dblclick, zoneless updates, and skips disabled controls', async () => {
      const { component, user, getByRole } = await render(UserEventFormComponent, {
        providers: [provideZonelessChangeDetection()],
      });

      const button = getByRole('button', { name: 'Interactive Button' });
      const disabledBtn = getByRole('button', { name: 'Disabled Button' });

      const clickDetails: number[] = [];
      let dblClickCount = 0;
      button.addEventListener('click', (e) => clickDetails.push((e as MouseEvent).detail));
      button.addEventListener('dblclick', () => {
        dblClickCount += 1;
      });

      await user.tripleClick(button);
      expect(clickDetails).toEqual([1, 2, 3]);
      expect(dblClickCount).toBe(1);
      expect(component.clicks()).toBe(3);
      expect(component.dblClicks()).toBe(1);

      // Disabled controls receive zero events
      const disabledEvents: string[] = [];
      for (const type of [
        'pointerdown',
        'mousedown',
        'pointerup',
        'mouseup',
        'click',
        'dblclick',
      ]) {
        disabledBtn.addEventListener(type, () => disabledEvents.push(type));
      }
      await user.tripleClick(disabledBtn);
      expect(disabledEvents).toEqual([]);
      expect(component.disabledClicks()).toBe(0);
    });

    it('honors advanceTimers and delay between multi-step pointer() actions and tripleClick() under fake timers', async () => {
      vi.useFakeTimers();
      const advanceTimers = vi.fn((ms: number) => {
        vi.advanceTimersByTime(ms);
      });

      const { component, user, getByRole } = await render(UserEventFormComponent, {
        providers: [provideZonelessChangeDetection()],
        userEventOptions: { advanceTimers, delay: 20 },
      });

      const button = getByRole('button', { name: 'Interactive Button' });

      await user.pointer([
        { keys: '[MouseLeft>]', target: button },
        { target: button, coords: { x: 12, y: 8 } },
        { keys: '[/MouseLeft]' },
      ]);
      expect(advanceTimers).toHaveBeenCalledTimes(2);
      expect(advanceTimers).toHaveBeenCalledWith(20);
      expect(component.clicks()).toBe(1);

      advanceTimers.mockClear();
      await user.tripleClick(button);
      expect(advanceTimers).toHaveBeenCalledTimes(2);
      expect(advanceTimers).toHaveBeenCalledWith(20);
      expect(component.clicks()).toBe(4);
      expect(component.dblClicks()).toBe(1);
    });
  });

  describe('Tab focus discovery optimizations', () => {
    it('preserves exact document order across mixed focusable element types and skips non-focusables', async () => {
      const container = document.createElement('div');
      container.innerHTML = `
        <a id="a-no-href">Not a link</a>
        <a id="a-href" href="#section">Link</a>
        <input id="hidden-lower" type="hidden" value="x" />
        <input id="hidden-upper" type="HIDDEN" value="y" />
        <input id="text-input" type="text" />
        <div id="tab-neg" tabindex="-1">Negative tabindex</div>
        <div id="tab-zero" tabindex="0">Zero tabindex</div>
        <select id="select-el"><option value="1">One</option></select>
        <div id="orphan-wrapper"><summary id="orphan-summary">Orphan summary</summary></div>
        <details id="details-el"><summary id="details-summary">Details summary</summary></details>
        <textarea id="textarea-el"></textarea>
        <button id="btn-el" type="button">Button</button>
      `;
      document.body.appendChild(container);
      try {
        const user = createUserEvent();
        const visited: string[] = [];
        for (let i = 0; i < 7; i++) {
          await user.tab({ focusTrap: container });
          visited.push((document.activeElement as HTMLElement).id);
        }
        expect(visited).toEqual([
          'a-href',
          'text-input',
          'tab-zero',
          'select-el',
          'details-summary',
          'textarea-el',
          'btn-el',
        ]);
      } finally {
        container.remove();
      }
    });

    it('orders positive tabindex values ascending with document-order tie-breaking before normal focusables', async () => {
      const container = document.createElement('div');
      container.innerHTML = `
        <button id="normal-1" type="button">Normal 1</button>
        <button id="pos-2-first" type="button" tabindex="2">Pos 2 First</button>
        <a id="pos-1" href="#one" tabindex="1">Pos 1</a>
        <input id="pos-2-second" type="text" tabindex="2" />
        <div id="normal-2" tabindex="0">Normal 2</div>
      `;
      document.body.appendChild(container);
      try {
        const user = createUserEvent();
        const visited: string[] = [];
        for (let i = 0; i < 5; i++) {
          await user.tab({ focusTrap: container });
          visited.push((document.activeElement as HTMLElement).id);
        }
        expect(visited).toEqual(['pos-1', 'pos-2-first', 'pos-2-second', 'normal-1', 'normal-2']);
      } finally {
        container.remove();
      }
    });

    it('respects hidden, inline, and CSS-computed visibility on ancestors (including above focusTrap) without stale caching across presses', async () => {
      const style = document.createElement('style');
      style.textContent = `
        .css-display-none { display: none; }
        .css-visibility-hidden { visibility: hidden; }
      `;
      document.head.appendChild(style);

      const outer = document.createElement('div');
      outer.innerHTML = `
        <div id="trap">
          <button id="visible-1" type="button">Visible 1</button>
          <div hidden><button id="in-hidden-attr" type="button">Hidden attr</button></div>
          <div style="display: none"><button id="in-inline-none" type="button">Inline none</button></div>
          <div style="visibility: hidden"><button id="in-inline-vis" type="button">Inline vis</button></div>
          <div class="css-display-none"><button id="in-css-none" type="button">CSS none</button></div>
          <div class="css-visibility-hidden"><button id="in-css-vis" type="button">CSS vis</button></div>
          <div id="dynamic-wrapper" class="css-display-none">
            <button id="dynamic-btn" type="button">Dynamic</button>
          </div>
          <button id="visible-2" type="button">Visible 2</button>
        </div>
      `;
      document.body.appendChild(outer);
      try {
        const user = createUserEvent();
        const trap = outer.querySelector('#trap')!;
        const dynamicWrapper = outer.querySelector('#dynamic-wrapper')!;

        await user.tab({ focusTrap: trap });
        expect((document.activeElement as HTMLElement).id).toBe('visible-1');

        await user.tab({ focusTrap: trap });
        expect((document.activeElement as HTMLElement).id).toBe('visible-2');

        // Reveal dynamic wrapper between Tab presses to verify cache is per-call, never stale
        dynamicWrapper.classList.remove('css-display-none');
        await user.tab({ shift: true, focusTrap: trap });
        expect((document.activeElement as HTMLElement).id).toBe('dynamic-btn');

        // Hide ancestor above focusTrap: no descendant should receive focus
        outer.setAttribute('hidden', '');
        const previousActive = document.activeElement as HTMLElement;
        await user.tab({ focusTrap: trap });
        expect(document.activeElement).toBe(previousActive);
      } finally {
        outer.remove();
        style.remove();
      }
    });

    it('respects disabled fieldsets while keeping controls inside the first legend focusable via Tab', async () => {
      const container = document.createElement('div');
      container.innerHTML = `
        <button id="before" type="button">Before</button>
        <fieldset disabled>
          <legend><button id="first-legend-btn" type="button">First Legend</button></legend>
          <legend><button id="second-legend-btn" type="button">Second Legend</button></legend>
          <input id="fieldset-input" type="text" />
          <button id="fieldset-btn" type="button">Disabled Fieldset Button</button>
        </fieldset>
        <button id="after" type="button">After</button>
      `;
      document.body.appendChild(container);
      try {
        const user = createUserEvent();
        const visited: string[] = [];
        for (let i = 0; i < 3; i++) {
          await user.tab({ focusTrap: container });
          visited.push((document.activeElement as HTMLElement).id);
        }
        expect(visited).toEqual(['before', 'first-legend-btn', 'after']);
      } finally {
        container.remove();
      }
    });

    it('makes zero getComputedStyle calls when Tab keydown calls preventDefault() and memoizes shared ancestors otherwise', async () => {
      const container = document.createElement('div');
      const sharedParent = document.createElement('div');
      const wrapper = document.createElement('div');
      sharedParent.appendChild(wrapper);
      for (let i = 0; i < 10; i++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = `memo-btn-${i}`;
        btn.textContent = `Btn ${i}`;
        wrapper.appendChild(btn);
      }
      container.appendChild(sharedParent);
      document.body.appendChild(container);

      const gcsSpy = vi.spyOn(window, 'getComputedStyle');
      try {
        const user = createUserEvent();
        const firstBtn = container.querySelector<HTMLButtonElement>('#memo-btn-0')!;
        const secondBtn = container.querySelector<HTMLButtonElement>('#memo-btn-1')!;
        firstBtn.focus();

        // Prevented Tab keydown must skip DOM focus discovery completely
        const keyupEvents: string[] = [];
        const preventTab = (e: KeyboardEvent): void => {
          if (e.key === 'Tab') {
            e.preventDefault();
          }
        };
        const recordKeyup = (e: KeyboardEvent): void => {
          keyupEvents.push(e.key);
        };
        firstBtn.addEventListener('keydown', preventTab);
        firstBtn.addEventListener('keyup', recordKeyup);

        gcsSpy.mockClear();
        await user.tab({ focusTrap: container });
        expect(gcsSpy).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(firstBtn);
        expect(keyupEvents).toEqual(['Tab']);

        // Unprevented Tab keydown computes style for each shared ancestor at most once
        firstBtn.removeEventListener('keydown', preventTab);
        gcsSpy.mockClear();
        await user.tab({ focusTrap: container });
        expect(document.activeElement).toBe(secondBtn);

        const sharedParentCalls = gcsSpy.mock.calls.filter(([el]) => el === sharedParent).length;
        const wrapperCalls = gcsSpy.mock.calls.filter(([el]) => el === wrapper).length;
        expect(sharedParentCalls).toBe(1);
        expect(wrapperCalls).toBe(1);
      } finally {
        gcsSpy.mockRestore();
        container.remove();
      }
    });
  });
});
