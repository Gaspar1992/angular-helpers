import { TestBed, type ComponentFixture } from '@angular/core/testing';

export interface UserEventTabOptions {
  shift?: boolean;
  focusTrap?: Element;
}

export interface UserEventOptions {
  /**
   * Optional function to advance fake timers (e.g. `vi.advanceTimersByTime` or `jest.advanceTimersByTime`).
   * Used when waiting for `delay` between user interaction steps so fake timers do not deadlock.
   */
  advanceTimers?: (ms: number) => void | Promise<void>;
  /**
   * Optional delay in milliseconds between consecutive user interaction steps (such as keystrokes
   * or clicks). Pass `null` to disable delays explicitly. Defaults to `0` when `advanceTimers` is
   * provided, or `null` otherwise.
   */
  delay?: number | null;
}

export interface UserEvent {
  click(target: HTMLElement): Promise<void>;
  dblClick(target: HTMLElement): Promise<void>;
  type(target: HTMLElement, text: string): Promise<void>;
  clear(target: HTMLElement): Promise<void>;
  selectOptions(
    target: HTMLElement,
    values: string | HTMLElement | Array<string | HTMLElement>,
  ): Promise<void>;
  deselectOptions(
    target: HTMLElement,
    values: string | HTMLElement | Array<string | HTMLElement>,
  ): Promise<void>;
  keyboard(text: string): Promise<void>;
  tab(options?: UserEventTabOptions): Promise<void>;
  hover(target: HTMLElement): Promise<void>;
  unhover(target: HTMLElement): Promise<void>;
  upload(target: HTMLElement, fileOrFiles: File | File[]): Promise<void>;
  copy(): Promise<DataTransfer | undefined>;
  cut(): Promise<DataTransfer | undefined>;
  paste(clipboardData?: DataTransfer | string): Promise<void>;
}

const FOCUSABLE_SELECTOR =
  'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"]), details > summary';

interface KeyDescriptor {
  key: string;
  code: string;
}

type KeyAction = 'press' | 'hold' | 'release';

interface KeyToken extends KeyDescriptor {
  action: KeyAction;
}

type ModifierFlags = Pick<KeyboardEventInit, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

const SPECIAL_KEYS: Record<string, KeyDescriptor> = {
  Enter: { key: 'Enter', code: 'Enter' },
  Escape: { key: 'Escape', code: 'Escape' },
  Esc: { key: 'Escape', code: 'Escape' },
  Tab: { key: 'Tab', code: 'Tab' },
  Backspace: { key: 'Backspace', code: 'Backspace' },
  Delete: { key: 'Delete', code: 'Delete' },
  Space: { key: ' ', code: 'Space' },
  ' ': { key: ' ', code: 'Space' },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp' },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown' },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft' },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight' },
  Home: { key: 'Home', code: 'Home' },
  End: { key: 'End', code: 'End' },
  Control: { key: 'Control', code: 'ControlLeft' },
  Ctrl: { key: 'Control', code: 'ControlLeft' },
  ControlLeft: { key: 'Control', code: 'ControlLeft' },
  ControlRight: { key: 'Control', code: 'ControlRight' },
  Meta: { key: 'Meta', code: 'MetaLeft' },
  MetaLeft: { key: 'Meta', code: 'MetaLeft' },
  MetaRight: { key: 'Meta', code: 'MetaRight' },
  Shift: { key: 'Shift', code: 'ShiftLeft' },
  ShiftLeft: { key: 'Shift', code: 'ShiftLeft' },
  ShiftRight: { key: 'Shift', code: 'ShiftRight' },
  Alt: { key: 'Alt', code: 'AltLeft' },
  AltLeft: { key: 'Alt', code: 'AltLeft' },
  AltRight: { key: 'Alt', code: 'AltRight' },
};

function syncChangeDetection(fixture?: ComponentFixture<unknown>): void {
  if (fixture) {
    fixture.detectChanges();
    return;
  }
  try {
    TestBed.tick();
  } catch {
    // Allow standalone DOM usage outside an active TestBed.
  }
}

function isDisabledControl(el: Element): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
    return true;
  }
  if ('disabled' in el && Boolean((el as HTMLButtonElement).disabled)) {
    return true;
  }
  const disabledFieldset = el.closest('fieldset[disabled]');
  if (disabledFieldset) {
    const firstLegend = disabledFieldset.querySelector(':scope > legend');
    if (!firstLegend || !firstLegend.contains(el)) {
      return true;
    }
  }
  return false;
}

function isHiddenForTab(el: HTMLElement): boolean {
  let current: HTMLElement | null = el;
  while (current) {
    if (current.hasAttribute('hidden')) {
      return true;
    }
    const computed = current.ownerDocument?.defaultView?.getComputedStyle?.(current);
    const display = current.style.display || computed?.display;
    const visibility = current.style.visibility || computed?.visibility;
    if (display === 'none' || visibility === 'hidden') {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

function createPointerOrMouseEvent(type: string, init: MouseEventInit = {}): Event {
  const eventInit: MouseEventInit = { bubbles: true, cancelable: true, ...init };
  if (type.startsWith('pointer') && typeof PointerEvent === 'function') {
    return new PointerEvent(type, eventInit);
  }
  return new MouseEvent(type, eventInit);
}

function dispatchHoverIn(target: HTMLElement): void {
  target.dispatchEvent(createPointerOrMouseEvent('pointerover'));
  target.dispatchEvent(createPointerOrMouseEvent('pointerenter', { bubbles: false }));
  target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
  target.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, cancelable: false }));
  target.dispatchEvent(createPointerOrMouseEvent('pointermove'));
  target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true }));
}

function dispatchHoverOut(target: HTMLElement): void {
  target.dispatchEvent(createPointerOrMouseEvent('pointermove'));
  target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true }));
  target.dispatchEvent(createPointerOrMouseEvent('pointerout'));
  target.dispatchEvent(createPointerOrMouseEvent('pointerleave', { bubbles: false }));
  target.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true }));
  target.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, cancelable: false }));
}

function focusElement(target: HTMLElement): void {
  if (target.ownerDocument?.activeElement !== target && typeof target.focus === 'function') {
    target.focus();
  }
}

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'image',
  'hidden',
]);

function isEditableTextControl(el: Element): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) {
    return true;
  }
  return el instanceof HTMLInputElement && !NON_TEXT_INPUT_TYPES.has(el.type);
}

function resolveKeyDescriptor(keyName: string): KeyDescriptor {
  const special = SPECIAL_KEYS[keyName];
  if (special) {
    return special;
  }
  if (keyName.length === 1) {
    return { key: keyName, code: keyName === ' ' ? 'Space' : `Key${keyName.toUpperCase()}` };
  }
  return { key: keyName, code: keyName };
}

function tokenizeKeyboardInput(text: string): KeyToken[] {
  const tokens: KeyToken[] = [];
  let i = 0;

  while (i < text.length) {
    if (text[i] === '{') {
      if (text[i + 1] === '{') {
        tokens.push({ key: '{', code: 'BracketLeft', action: 'press' });
        i += 2;
        continue;
      }
      const closeIndex = text.indexOf('}', i + 1);
      if (closeIndex !== -1) {
        const raw = text.slice(i + 1, closeIndex);
        let action: KeyAction = 'press';
        let keyName = raw;

        if (raw.length > 1 && raw.startsWith('/')) {
          action = 'release';
          keyName = raw.slice(1);
        } else if (raw.length > 1 && raw.endsWith('>')) {
          action = 'hold';
          keyName = raw.slice(0, -1);
        }

        if (keyName.length > 0) {
          tokens.push({ ...resolveKeyDescriptor(keyName), action });
        }
        i = closeIndex + 1;
        continue;
      }
    }

    const ch = text[i];
    tokens.push({
      key: ch,
      code: ch === ' ' ? 'Space' : `Key${ch.toUpperCase()}`,
      action: 'press',
    });
    i += 1;
  }

  return tokens;
}

function getFocusableElements(root: Element): HTMLElement[] {
  const candidates = Array.from(root.querySelectorAll<HTMLElement>('*')).filter(
    (el) => el.matches(FOCUSABLE_SELECTOR) && !isDisabledControl(el) && !isHiddenForTab(el),
  );

  const positive: Array<{ el: HTMLElement; tabIndex: number; order: number }> = [];
  const normal: HTMLElement[] = [];

  candidates.forEach((el, order) => {
    if (el.tabIndex > 0) {
      positive.push({ el, tabIndex: el.tabIndex, order });
    } else {
      normal.push(el);
    }
  });

  positive.sort((a, b) => a.tabIndex - b.tabIndex || a.order - b.order);
  return [...positive.map((item) => item.el), ...normal];
}

function createFileList(files: File[]): FileList {
  if (typeof DataTransfer === 'function') {
    const dt = new DataTransfer();
    for (const file of files) {
      dt.items.add(file);
    }
    return dt.files;
  }

  const list: Record<number | string | symbol, unknown> = {
    length: files.length,
    item(index: number): File | null {
      return files[index] ?? null;
    },
    *[Symbol.iterator](): IterableIterator<File> {
      yield* files;
    },
  };

  files.forEach((file, idx) => {
    list[idx] = file;
  });

  return list as unknown as FileList;
}

function resolveOptionMatches(
  select: HTMLSelectElement,
  values: string | HTMLElement | Array<string | HTMLElement>,
): HTMLOptionElement[] {
  const targets = Array.isArray(values) ? values : [values];
  const options = Array.from(select.options);
  const matched: HTMLOptionElement[] = [];

  for (const target of targets) {
    const option = options.find((opt) => {
      if (opt.disabled) {
        return false;
      }
      if (typeof target !== 'string') {
        return opt === target;
      }
      return (
        opt.value === target || opt.label === target || (opt.textContent ?? '').trim() === target
      );
    });
    if (option) {
      matched.push(option);
    }
  }

  return matched;
}

function resolveFileInput(target: HTMLElement): HTMLInputElement {
  if (target instanceof HTMLInputElement && target.type === 'file') {
    return target;
  }
  if (target instanceof HTMLLabelElement) {
    if (target.control instanceof HTMLInputElement && target.control.type === 'file') {
      return target.control;
    }
    const nested = target.querySelector<HTMLInputElement>('input[type="file"]');
    if (nested) {
      return nested;
    }
  }
  throw new Error('upload() target must be an <input type="file"> or its associated <label>.');
}

function createPlainTextDataTransfer(initialText = ''): DataTransfer {
  if (typeof DataTransfer === 'function') {
    const dt = new DataTransfer();
    if (initialText) {
      dt.setData('text/plain', initialText);
    }
    return dt;
  }

  const store = new Map<string, string>();
  if (initialText) {
    store.set('text/plain', initialText);
  }

  const normalizeFormat = (format: string): string => {
    const lower = format.toLowerCase();
    return lower === 'text' ? 'text/plain' : lower;
  };

  const dt = {
    dropEffect: 'none' as DataTransfer['dropEffect'],
    effectAllowed: 'uninitialized' as DataTransfer['effectAllowed'],
    files: createFileList([]),
    items: [] as unknown as DataTransferItemList,
    get types(): readonly string[] {
      return Array.from(store.keys());
    },
    getData(format: string): string {
      return store.get(normalizeFormat(format)) ?? '';
    },
    setData(format: string, data: string): void {
      store.set(normalizeFormat(format), String(data));
    },
    clearData(format?: string): void {
      if (format === undefined) {
        store.clear();
        return;
      }
      store.delete(normalizeFormat(format));
    },
  };

  return dt as unknown as DataTransfer;
}

function createClipboardEvent(
  type: 'copy' | 'cut' | 'paste',
  clipboardData: DataTransfer,
): ClipboardEvent {
  if (typeof ClipboardEvent === 'function') {
    try {
      const event = new ClipboardEvent(type, {
        bubbles: true,
        cancelable: true,
        clipboardData,
      });
      if (event.clipboardData) {
        return event;
      }
    } catch {
      // Fall back to Event with defined clipboardData when native constructor rejects fallback DataTransfer.
    }
  }

  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: clipboardData,
    configurable: true,
  });
  return event as ClipboardEvent;
}

function getSelectedText(target: HTMLElement, doc: Document): string {
  if (isEditableTextControl(target)) {
    const start = target.selectionStart ?? 0;
    const end = target.selectionEnd ?? start;
    return start < end ? target.value.slice(start, end) : '';
  }
  return doc.getSelection?.()?.toString() ?? '';
}

function setSelectionCaret(target: HTMLInputElement | HTMLTextAreaElement, position: number): void {
  try {
    target.setSelectionRange(position, position);
  } catch {
    // Some input types (e.g. email, number) do not support setSelectionRange.
  }
}

/**
 * Creates a native user-interaction helper that dispatches realistic focus, pointer,
 * keyboard, input, and change events, skips disabled controls, and runs Angular change
 * detection after each interaction (supporting both zoneless and Zone.js tests).
 *
 * Accepts optional timer configuration (`advanceTimers` and `delay`) for Testing Library
 * parity under Vitest or Jest fake timers.
 *
 * @param fixture Optional `ComponentFixture` to run `detectChanges()` on after each action.
 *   When omitted, `TestBed.tick()` is triggered instead.
 * @param options Optional timer configuration (`advanceTimers`, `delay`).
 */
export function createUserEvent(options?: UserEventOptions): UserEvent;
export function createUserEvent(
  fixture?: ComponentFixture<unknown>,
  options?: UserEventOptions,
): UserEvent;
export function createUserEvent(
  fixtureOrOptions?: ComponentFixture<unknown> | UserEventOptions,
  maybeOptions?: UserEventOptions,
): UserEvent {
  const isFixture =
    fixtureOrOptions !== undefined &&
    fixtureOrOptions !== null &&
    typeof (fixtureOrOptions as ComponentFixture<unknown>).detectChanges === 'function';
  const fixture = isFixture ? (fixtureOrOptions as ComponentFixture<unknown>) : undefined;
  const options = isFixture ? maybeOptions : (fixtureOrOptions as UserEventOptions | undefined);

  const advanceTimers = options?.advanceTimers;
  const resolvedDelay = options?.delay !== undefined ? options.delay : advanceTimers ? 0 : null;

  const wait = async (): Promise<void> => {
    if (resolvedDelay === null) {
      return;
    }
    const delayMs = Math.max(0, resolvedDelay);
    if (advanceTimers) {
      await advanceTimers(delayMs);
      await Promise.resolve();
      return;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, delayMs);
    });
  };

  let lastHovered: HTMLElement | null = null;
  const heldKeys = new Set<string>();
  let clipboardBuffer = '';

  const getModifierFlags = (activeKey?: string): ModifierFlags => ({
    ctrlKey: heldKeys.has('Control') || activeKey === 'Control',
    metaKey: heldKeys.has('Meta') || activeKey === 'Meta',
    shiftKey: heldKeys.has('Shift') || activeKey === 'Shift',
    altKey: heldKeys.has('Alt') || activeKey === 'Alt',
  });

  const getActiveTarget = (): { doc: Document; target: HTMLElement } => {
    const doc = fixture?.nativeElement?.ownerDocument ?? document;
    const target = doc.activeElement instanceof HTMLElement ? doc.activeElement : doc.body;
    return { doc, target };
  };

  const moveFocusByTab = (options?: UserEventTabOptions): void => {
    const doc = fixture?.nativeElement?.ownerDocument ?? document;
    const container: Element =
      options?.focusTrap ?? (fixture?.nativeElement as Element) ?? doc.body;
    const focusables = getFocusableElements(container);
    const active = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    const modifiers = getModifierFlags();
    const shiftKey = Boolean(options?.shift || modifiers.shiftKey);

    const keyTarget = active ?? container;
    const keyDown = new KeyboardEvent('keydown', {
      key: 'Tab',
      code: 'Tab',
      ...modifiers,
      shiftKey,
      bubbles: true,
      cancelable: true,
    });
    keyTarget.dispatchEvent(keyDown);

    let nextTarget: HTMLElement | null = active;
    if (!keyDown.defaultPrevented && focusables.length > 0) {
      const currentIndex = active ? focusables.indexOf(active) : -1;
      if (shiftKey) {
        nextTarget =
          currentIndex <= 0 ? focusables[focusables.length - 1] : focusables[currentIndex - 1];
      } else {
        nextTarget =
          currentIndex === -1 || currentIndex === focusables.length - 1
            ? focusables[0]
            : focusables[currentIndex + 1];
      }
      focusElement(nextTarget);
    }

    (nextTarget ?? keyTarget).dispatchEvent(
      new KeyboardEvent('keyup', {
        key: 'Tab',
        code: 'Tab',
        ...modifiers,
        shiftKey,
        bubbles: true,
      }),
    );
  };

  const dispatchKeySequence = async (initialTarget: HTMLElement, text: string): Promise<void> => {
    const tokens = tokenizeKeyboardInput(text);
    const doc = initialTarget.ownerDocument ?? document;
    let target = initialTarget;

    for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
      const token = tokens[tokenIndex];
      if (tokenIndex > 0) {
        await wait();
      }
      if (isDisabledControl(target)) {
        return;
      }

      if (token.action === 'release') {
        if (!heldKeys.has(token.key)) {
          continue;
        }
        heldKeys.delete(token.key);
        target.dispatchEvent(
          new KeyboardEvent('keyup', {
            key: token.key,
            code: token.code,
            ...getModifierFlags(),
            bubbles: true,
          }),
        );
        continue;
      }

      if (token.key === 'Tab' && token.action === 'press') {
        moveFocusByTab();
        if (doc.activeElement instanceof HTMLElement) {
          target = doc.activeElement;
        }
        continue;
      }

      if (token.action === 'hold') {
        heldKeys.add(token.key);
      }

      const keyDownModifiers = getModifierFlags(token.key);
      const keyDown = new KeyboardEvent('keydown', {
        key: token.key,
        code: token.code,
        ...keyDownModifiers,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(keyDown);

      const hasCommandModifier = Boolean(
        keyDownModifiers.ctrlKey || keyDownModifiers.metaKey || keyDownModifiers.altKey,
      );

      if (!keyDown.defaultPrevented && !hasCommandModifier) {
        if (isEditableTextControl(target) && !target.readOnly) {
          if (token.key === 'Backspace') {
            if (target.value.length > 0) {
              target.value = target.value.slice(0, -1);
              target.dispatchEvent(new Event('input', { bubbles: true }));
            }
          } else if (token.key === 'Delete') {
            if (target.value.length > 0) {
              target.value = target.value.slice(1);
              target.dispatchEvent(new Event('input', { bubbles: true }));
            }
          } else if (token.key === 'Enter') {
            if (target instanceof HTMLTextAreaElement) {
              target.value = `${target.value}\n`;
              target.dispatchEvent(new Event('input', { bubbles: true }));
            }
          } else if (token.key.length === 1) {
            target.value = `${target.value}${token.key}`;
            target.dispatchEvent(new Event('input', { bubbles: true }));
          }
        } else if (
          (token.key === 'Enter' && (target.tagName === 'BUTTON' || target.tagName === 'A')) ||
          (token.key === ' ' &&
            (target.tagName === 'BUTTON' ||
              (target instanceof HTMLInputElement && target.type === 'checkbox')))
        ) {
          target.click();
        }
      }

      if (token.action === 'press') {
        target.dispatchEvent(
          new KeyboardEvent('keyup', {
            key: token.key,
            code: token.code,
            ...getModifierFlags(),
            bubbles: true,
          }),
        );
      }
    }
  };

  return {
    async click(target: HTMLElement): Promise<void> {
      if (isDisabledControl(target)) {
        return;
      }
      dispatchHoverIn(target);
      target.dispatchEvent(createPointerOrMouseEvent('pointerdown'));
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      focusElement(target);
      target.dispatchEvent(createPointerOrMouseEvent('pointerup'));
      target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      target.click();
      await wait();
      syncChangeDetection(fixture);
    },

    async dblClick(target: HTMLElement): Promise<void> {
      if (isDisabledControl(target)) {
        return;
      }
      target.dispatchEvent(createPointerOrMouseEvent('pointerdown', { detail: 1 }));
      target.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 1 }),
      );
      focusElement(target);
      target.dispatchEvent(createPointerOrMouseEvent('pointerup', { detail: 1 }));
      target.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, cancelable: true, detail: 1 }),
      );
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));

      await wait();

      target.dispatchEvent(createPointerOrMouseEvent('pointerdown', { detail: 2 }));
      target.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 2 }),
      );
      target.dispatchEvent(createPointerOrMouseEvent('pointerup', { detail: 2 }));
      target.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, cancelable: true, detail: 2 }),
      );
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }));
      target.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }),
      );
      syncChangeDetection(fixture);
    },

    async type(target: HTMLElement, text: string): Promise<void> {
      if (isDisabledControl(target)) {
        return;
      }
      target.dispatchEvent(createPointerOrMouseEvent('pointerdown'));
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      focusElement(target);
      target.dispatchEvent(createPointerOrMouseEvent('pointerup'));
      target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

      await wait();
      await dispatchKeySequence(target, text);
      syncChangeDetection(fixture);
    },

    async clear(target: HTMLElement): Promise<void> {
      if (isDisabledControl(target)) {
        return;
      }
      focusElement(target);
      if (isEditableTextControl(target) && !target.readOnly && target.value !== '') {
        target.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Backspace',
            code: 'Backspace',
            bubbles: true,
            cancelable: true,
          }),
        );
        target.value = '';
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
        target.dispatchEvent(
          new KeyboardEvent('keyup', {
            key: 'Backspace',
            code: 'Backspace',
            bubbles: true,
          }),
        );
      }
      await wait();
      syncChangeDetection(fixture);
    },

    async selectOptions(
      target: HTMLElement,
      values: string | HTMLElement | Array<string | HTMLElement>,
    ): Promise<void> {
      if (isDisabledControl(target)) {
        return;
      }
      if (!(target instanceof HTMLSelectElement)) {
        throw new Error('selectOptions() target must be an <select> element.');
      }
      focusElement(target);
      const matched = resolveOptionMatches(target, values);
      if (matched.length === 0) {
        return;
      }
      if (target.multiple) {
        for (const option of matched) {
          option.selected = true;
        }
      } else {
        matched[matched.length - 1].selected = true;
      }
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      await wait();
      syncChangeDetection(fixture);
    },

    async deselectOptions(
      target: HTMLElement,
      values: string | HTMLElement | Array<string | HTMLElement>,
    ): Promise<void> {
      if (isDisabledControl(target)) {
        return;
      }
      if (!(target instanceof HTMLSelectElement) || !target.multiple) {
        throw new Error('deselectOptions() target must be a <select multiple> element.');
      }
      focusElement(target);
      const matched = resolveOptionMatches(target, values);
      if (matched.length === 0) {
        return;
      }
      for (const option of matched) {
        option.selected = false;
      }
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      await wait();
      syncChangeDetection(fixture);
    },

    async keyboard(text: string): Promise<void> {
      const doc = fixture?.nativeElement?.ownerDocument ?? document;
      const target = doc.activeElement instanceof HTMLElement ? doc.activeElement : doc.body;
      await dispatchKeySequence(target, text);
      await wait();
      syncChangeDetection(fixture);
    },

    async tab(options?: UserEventTabOptions): Promise<void> {
      moveFocusByTab(options);
      await wait();
      syncChangeDetection(fixture);
    },

    async hover(target: HTMLElement): Promise<void> {
      if (isDisabledControl(target)) {
        return;
      }
      if (lastHovered && lastHovered !== target) {
        dispatchHoverOut(lastHovered);
      }
      dispatchHoverIn(target);
      lastHovered = target;
      await wait();
      syncChangeDetection(fixture);
    },

    async unhover(target: HTMLElement): Promise<void> {
      if (isDisabledControl(target)) {
        return;
      }
      dispatchHoverOut(target);
      if (lastHovered === target) {
        lastHovered = null;
      }
      await wait();
      syncChangeDetection(fixture);
    },

    async upload(target: HTMLElement, fileOrFiles: File | File[]): Promise<void> {
      const input = resolveFileInput(target);
      if (isDisabledControl(input)) {
        return;
      }
      const files = Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles];
      const acceptedFiles = input.multiple ? files : files.slice(0, 1);

      focusElement(input);
      Object.defineProperty(input, 'files', {
        value: createFileList(acceptedFiles),
        configurable: true,
      });
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await wait();
      syncChangeDetection(fixture);
    },

    async copy(): Promise<DataTransfer | undefined> {
      const { doc, target } = getActiveTarget();
      if (isDisabledControl(target)) {
        return undefined;
      }

      const selectedText = getSelectedText(target, doc);
      const clipboardData = createPlainTextDataTransfer(selectedText);
      const event = createClipboardEvent('copy', clipboardData);
      target.dispatchEvent(event);

      if (!event.defaultPrevented) {
        clipboardBuffer = clipboardData.getData('text/plain') || clipboardData.getData('text');
      }

      await wait();
      syncChangeDetection(fixture);
      return event.defaultPrevented ? undefined : clipboardData;
    },

    async cut(): Promise<DataTransfer | undefined> {
      const { doc, target } = getActiveTarget();
      if (isDisabledControl(target)) {
        return undefined;
      }

      const selectedText = getSelectedText(target, doc);
      const clipboardData = createPlainTextDataTransfer(selectedText);
      const event = createClipboardEvent('cut', clipboardData);
      target.dispatchEvent(event);

      if (!event.defaultPrevented) {
        const editable = isEditableTextControl(target);
        if (!editable || !target.readOnly) {
          clipboardBuffer = clipboardData.getData('text/plain') || clipboardData.getData('text');
        }
        if (editable && !target.readOnly) {
          const start = target.selectionStart ?? 0;
          const end = target.selectionEnd ?? start;
          if (start < end) {
            target.value = `${target.value.slice(0, start)}${target.value.slice(end)}`;
            setSelectionCaret(target, start);
            target.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }
      }

      await wait();
      syncChangeDetection(fixture);
      return event.defaultPrevented ? undefined : clipboardData;
    },

    async paste(clipboardData?: DataTransfer | string): Promise<void> {
      const { target } = getActiveTarget();
      if (isDisabledControl(target)) {
        return;
      }

      let dt: DataTransfer;
      if (typeof clipboardData === 'string') {
        dt = createPlainTextDataTransfer(clipboardData);
      } else if (clipboardData) {
        dt = clipboardData;
      } else {
        dt = createPlainTextDataTransfer(clipboardBuffer);
      }

      const event = createClipboardEvent('paste', dt);
      target.dispatchEvent(event);

      if (!event.defaultPrevented && isEditableTextControl(target) && !target.readOnly) {
        const pastedText = dt.getData('text/plain') || dt.getData('text');
        const start = target.selectionStart ?? target.value.length;
        const end = target.selectionEnd ?? start;
        if (pastedText.length > 0 || start < end) {
          target.value = `${target.value.slice(0, start)}${pastedText}${target.value.slice(end)}`;
          setSelectionCaret(target, start + pastedText.length);
          target.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }

      await wait();
      syncChangeDetection(fixture);
    },
  };
}
