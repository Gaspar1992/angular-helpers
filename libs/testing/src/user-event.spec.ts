import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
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
});
