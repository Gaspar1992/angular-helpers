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

export interface PointerCoords {
  x?: number;
  y?: number;
  clientX?: number;
  clientY?: number;
  pageX?: number;
  pageY?: number;
  screenX?: number;
  screenY?: number;
}

export interface PointerAction {
  /** Pointer key sequence such as `'[MouseLeft]'`, `'[MouseRight]'`, `'[MouseLeft>]'`, `'[/MouseLeft]'`, or `'[TouchA]'`. */
  keys?: string;
  /** Target DOM element for this pointer step. Defaults to the active pointer target or `document.body`. */
  target?: Element;
  /** Coordinates for this pointer step (`x`/`y` map to `clientX`/`clientY` when not explicitly provided). */
  coords?: PointerCoords;
  /** Explicit pointer name (such as `'mouse'` or `'TouchA'`) for move-only steps. */
  pointerName?: string;
}

export type PointerInput = string | PointerAction | ReadonlyArray<string | PointerAction>;

export interface UserEvent {
  click(target: HTMLElement): Promise<void>;
  dblClick(target: HTMLElement): Promise<void>;
  tripleClick(target: HTMLElement): Promise<void>;
  pointer(input: PointerInput): Promise<void>;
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

function isFocusableCandidate(el: Element): boolean {
  switch (el.tagName) {
    case 'A':
      if (el.hasAttribute('href')) {
        return true;
      }
      break;
    case 'BUTTON':
    case 'SELECT':
    case 'TEXTAREA':
      return true;
    case 'INPUT':
      if (el.getAttribute('type')?.toLowerCase() !== 'hidden') {
        return true;
      }
      break;
    case 'SUMMARY':
      if (el.parentElement?.tagName === 'DETAILS') {
        return true;
      }
      break;
  }

  const tabIndexAttr = el.getAttribute('tabindex');
  return tabIndexAttr !== null && tabIndexAttr !== '-1';
}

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

function isElementSelfHidden(el: HTMLElement): boolean {
  if (
    el.hasAttribute('hidden') ||
    el.style.display === 'none' ||
    el.style.visibility === 'hidden'
  ) {
    return true;
  }

  if (el.style.display && el.style.visibility) {
    return false;
  }

  const computed = el.ownerDocument?.defaultView?.getComputedStyle?.(el);
  const display = el.style.display || computed?.display;
  const visibility = el.style.visibility || computed?.visibility;
  return display === 'none' || visibility === 'hidden';
}

function isHiddenForTab(el: HTMLElement, cache?: Map<HTMLElement, boolean>): boolean {
  const visited: HTMLElement[] = [];
  let current: HTMLElement | null = el;

  while (current) {
    const cached = cache?.get(current);
    if (cached !== undefined) {
      if (cache) {
        for (const node of visited) {
          cache.set(node, cached);
        }
      }
      return cached;
    }

    if (isElementSelfHidden(current)) {
      if (cache) {
        cache.set(current, true);
        for (const node of visited) {
          cache.set(node, true);
        }
      }
      return true;
    }

    visited.push(current);
    current = current.parentElement;
  }

  if (cache) {
    for (const node of visited) {
      cache.set(node, false);
    }
  }
  return false;
}

function createPointerOrMouseEvent(type: string, init: PointerEventInit = {}): Event {
  const eventInit: PointerEventInit = { bubbles: true, cancelable: true, ...init };
  if (type.startsWith('pointer') && typeof PointerEvent === 'function') {
    return new PointerEvent(type, eventInit);
  }
  return new MouseEvent(type, eventInit);
}

type PointerType = 'mouse' | 'touch';

interface PointerKeyDescriptor {
  pointerName: string;
  pointerType: PointerType;
  button: number;
  buttonBit: number;
}

interface PointerToken extends PointerKeyDescriptor {
  action: KeyAction;
}

interface PointerState {
  pointerId: number;
  pointerType: PointerType;
  isPrimary: boolean;
  target: Element | null;
  downTarget: Element | null;
  downButton: number | null;
  clientX: number;
  clientY: number;
  pageX: number;
  pageY: number;
  screenX: number;
  screenY: number;
  isDown: boolean;
  clickCount: number;
  lastClickTarget: Element | null;
  lastClickButton: number | null;
}

const MOUSE_POINTER_KEYS: Record<string, PointerKeyDescriptor> = {
  MouseLeft: { pointerName: 'mouse', pointerType: 'mouse', button: 0, buttonBit: 1 },
  MouseMiddle: { pointerName: 'mouse', pointerType: 'mouse', button: 1, buttonBit: 4 },
  MouseRight: { pointerName: 'mouse', pointerType: 'mouse', button: 2, buttonBit: 2 },
};

function resolvePointerKeyDescriptor(keyName: string): PointerKeyDescriptor {
  const mouseKey = MOUSE_POINTER_KEYS[keyName];
  if (mouseKey) {
    return mouseKey;
  }
  if (/^Touch[A-Za-z0-9_-]*$/.test(keyName)) {
    return {
      pointerName: keyName,
      pointerType: 'touch',
      button: 0,
      buttonBit: 1,
    };
  }
  throw new Error(`Unsupported pointer key: "${keyName}".`);
}

function tokenizePointerKeys(keys: string): PointerToken[] {
  const tokens: PointerToken[] = [];
  let i = 0;

  while (i < keys.length) {
    if (/\s/.test(keys[i])) {
      i += 1;
      continue;
    }

    if (keys[i] !== '[') {
      throw new Error(`Invalid pointer key syntax near "${keys.slice(i)}". Expected "[Key]".`);
    }

    const closeIndex = keys.indexOf(']', i + 1);
    if (closeIndex === -1) {
      throw new Error(`Unterminated pointer key token in "${keys}".`);
    }

    const raw = keys.slice(i + 1, closeIndex).trim();
    const match = /^(\/?)([A-Za-z0-9_-]+)(?:>(\d*)(\/?))?$/.exec(raw);
    if (!match) {
      throw new Error(`Invalid pointer key token "[${raw}]".`);
    }

    const [, leadingSlash, keyName, repeatRaw, trailingSlash] = match;
    if (leadingSlash && (repeatRaw !== undefined || trailingSlash)) {
      throw new Error(`Invalid pointer key token "[${raw}]".`);
    }

    const descriptor = resolvePointerKeyDescriptor(keyName);
    if (leadingSlash) {
      tokens.push({ ...descriptor, action: 'release' });
    } else if (repeatRaw !== undefined) {
      const repeatCount = repeatRaw.length > 0 ? Math.max(1, Number.parseInt(repeatRaw, 10)) : 1;
      for (let count = 0; count < repeatCount - 1; count++) {
        tokens.push({ ...descriptor, action: 'press' });
      }
      tokens.push({ ...descriptor, action: trailingSlash ? 'press' : 'hold' });
    } else {
      tokens.push({ ...descriptor, action: 'press' });
    }

    i = closeIndex + 1;
  }

  return tokens;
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
  const doc = root.ownerDocument ?? document;
  const showElement = typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_ELEMENT : 1;
  const walker = doc.createTreeWalker(root, showElement);
  const visibilityCache = new Map<HTMLElement, boolean>();
  const positive: Array<{ el: HTMLElement; tabIndex: number; order: number }> = [];
  const normal: HTMLElement[] = [];

  let order = 0;
  let current = walker.nextNode();
  while (current) {
    const el = current as HTMLElement;
    if (
      isFocusableCandidate(el) &&
      !isDisabledControl(el) &&
      !isHiddenForTab(el, visibilityCache)
    ) {
      if (el.tabIndex > 0) {
        positive.push({ el, tabIndex: el.tabIndex, order });
      } else {
        normal.push(el);
      }
      order += 1;
    }
    current = walker.nextNode();
  }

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
  const pressedMouseButtons = new Set<number>();
  const pointers = new Map<string, PointerState>();
  let nextPointerId = 2;
  let activePointerName = 'mouse';

  const getMouseButtonsMask = (): number => {
    let mask = 0;
    for (const bit of pressedMouseButtons) {
      mask |= bit;
    }
    return mask;
  };

  const hasActiveTouchPointer = (): boolean => {
    for (const state of pointers.values()) {
      if (state.pointerType === 'touch' && state.isDown) {
        return true;
      }
    }
    return false;
  };

  const getOrCreatePointer = (name: string, pointerType: PointerType): PointerState => {
    const existing = pointers.get(name);
    if (existing) {
      return existing;
    }
    const created: PointerState = {
      pointerId: pointerType === 'mouse' ? 1 : nextPointerId++,
      pointerType,
      isPrimary: pointerType === 'mouse' ? true : !hasActiveTouchPointer(),
      target: null,
      downTarget: null,
      downButton: null,
      clientX: 0,
      clientY: 0,
      pageX: 0,
      pageY: 0,
      screenX: 0,
      screenY: 0,
      isDown: false,
      clickCount: 0,
      lastClickTarget: null,
      lastClickButton: null,
    };
    pointers.set(name, created);
    return created;
  };

  const getModifierFlags = (activeKey?: string): ModifierFlags => ({
    ctrlKey: heldKeys.has('Control') || activeKey === 'Control',
    metaKey: heldKeys.has('Meta') || activeKey === 'Meta',
    shiftKey: heldKeys.has('Shift') || activeKey === 'Shift',
    altKey: heldKeys.has('Alt') || activeKey === 'Alt',
  });

  const getDefaultPointerTarget = (): Element => {
    const doc = fixture?.nativeElement?.ownerDocument ?? document;
    return doc.body;
  };

  const applyPointerCoords = (state: PointerState, coords?: PointerCoords): void => {
    if (!coords) {
      return;
    }
    const nextClientX = coords.clientX ?? coords.x ?? state.clientX;
    const nextClientY = coords.clientY ?? coords.y ?? state.clientY;
    state.clientX = nextClientX;
    state.clientY = nextClientY;
    state.pageX = coords.pageX ?? nextClientX;
    state.pageY = coords.pageY ?? nextClientY;
    state.screenX = coords.screenX ?? nextClientX;
    state.screenY = coords.screenY ?? nextClientY;
  };

  const buildPointerEventInit = (
    state: PointerState,
    overrides: PointerEventInit = {},
  ): PointerEventInit => {
    const buttons = state.pointerType === 'mouse' ? getMouseButtonsMask() : state.isDown ? 1 : 0;
    return {
      bubbles: true,
      cancelable: true,
      pointerId: state.pointerId,
      pointerType: state.pointerType,
      isPrimary: state.isPrimary,
      buttons,
      clientX: state.clientX,
      clientY: state.clientY,
      screenX: state.screenX,
      screenY: state.screenY,
      ...getModifierFlags(),
      ...overrides,
    };
  };

  const buildMouseEventInit = (
    state: PointerState,
    overrides: MouseEventInit = {},
  ): MouseEventInit => {
    const buttons = state.pointerType === 'mouse' ? getMouseButtonsMask() : state.isDown ? 1 : 0;
    return {
      bubbles: true,
      cancelable: true,
      buttons,
      clientX: state.clientX,
      clientY: state.clientY,
      screenX: state.screenX,
      screenY: state.screenY,
      ...getModifierFlags(),
      ...overrides,
    };
  };

  const movePointerTo = (
    state: PointerState,
    target: Element,
    coords?: PointerCoords,
    forceMoveEvent = false,
  ): void => {
    const previousTarget = state.target;
    const coordsChanged =
      coords !== undefined &&
      ((coords.clientX ?? coords.x ?? state.clientX) !== state.clientX ||
        (coords.clientY ?? coords.y ?? state.clientY) !== state.clientY ||
        (coords.pageX ?? state.pageX) !== state.pageX ||
        (coords.pageY ?? state.pageY) !== state.pageY ||
        (coords.screenX ?? state.screenX) !== state.screenX ||
        (coords.screenY ?? state.screenY) !== state.screenY);

    applyPointerCoords(state, coords);
    const targetChanged = previousTarget !== target;

    if (state.pointerType === 'mouse') {
      if (targetChanged && previousTarget && previousTarget.isConnected) {
        previousTarget.dispatchEvent(
          createPointerOrMouseEvent('pointerout', buildPointerEventInit(state)),
        );
        previousTarget.dispatchEvent(
          createPointerOrMouseEvent(
            'pointerleave',
            buildPointerEventInit(state, { bubbles: false, cancelable: false }),
          ),
        );
        previousTarget.dispatchEvent(new MouseEvent('mouseout', buildMouseEventInit(state)));
        previousTarget.dispatchEvent(
          new MouseEvent(
            'mouseleave',
            buildMouseEventInit(state, { bubbles: false, cancelable: false }),
          ),
        );
      }

      if (targetChanged) {
        target.dispatchEvent(
          createPointerOrMouseEvent('pointerover', buildPointerEventInit(state)),
        );
        target.dispatchEvent(
          createPointerOrMouseEvent(
            'pointerenter',
            buildPointerEventInit(state, { bubbles: false, cancelable: false }),
          ),
        );
        target.dispatchEvent(new MouseEvent('mouseover', buildMouseEventInit(state)));
        target.dispatchEvent(
          new MouseEvent(
            'mouseenter',
            buildMouseEventInit(state, { bubbles: false, cancelable: false }),
          ),
        );
      }

      if (targetChanged || coordsChanged || forceMoveEvent) {
        target.dispatchEvent(
          createPointerOrMouseEvent('pointermove', buildPointerEventInit(state)),
        );
        target.dispatchEvent(new MouseEvent('mousemove', buildMouseEventInit(state)));
      }

      state.target = target;
      lastHovered = target instanceof HTMLElement ? target : null;
      return;
    }

    state.target = target;
    if (state.isDown && (targetChanged || coordsChanged || forceMoveEvent)) {
      target.dispatchEvent(createPointerOrMouseEvent('pointermove', buildPointerEventInit(state)));
    }
  };

  const dispatchPointerDown = (
    state: PointerState,
    target: Element,
    token: PointerToken,
    coords?: PointerCoords,
  ): void => {
    if (isDisabledControl(target)) {
      return;
    }

    if (state.pointerType === 'mouse') {
      movePointerTo(state, target, coords, false);
    } else {
      applyPointerCoords(state, coords);
      state.target = target;
      state.isPrimary = !hasActiveTouchPointer();
    }

    if (state.pointerType === 'mouse') {
      pressedMouseButtons.add(token.buttonBit);
    } else {
      state.isDown = true;
    }

    if (state.lastClickTarget === target && state.lastClickButton === token.button) {
      state.clickCount += 1;
    } else {
      state.clickCount = 1;
      state.lastClickTarget = target;
      state.lastClickButton = token.button;
    }

    state.downTarget = target;
    state.downButton = token.button;

    const detail = state.clickCount;

    if (state.pointerType === 'touch') {
      target.dispatchEvent(createPointerOrMouseEvent('pointerover', buildPointerEventInit(state)));
      target.dispatchEvent(
        createPointerOrMouseEvent(
          'pointerenter',
          buildPointerEventInit(state, { bubbles: false, cancelable: false }),
        ),
      );
    }

    const pointerDown = createPointerOrMouseEvent(
      'pointerdown',
      buildPointerEventInit(state, { button: token.button, detail }),
    );
    target.dispatchEvent(pointerDown);

    const mouseDown = new MouseEvent(
      'mousedown',
      buildMouseEventInit(state, { button: token.button, detail }),
    );
    target.dispatchEvent(mouseDown);

    if (
      token.button === 0 &&
      !pointerDown.defaultPrevented &&
      !mouseDown.defaultPrevented &&
      target instanceof HTMLElement
    ) {
      focusElement(target);
    }

    if (token.button === 2) {
      target.dispatchEvent(
        new MouseEvent('contextmenu', buildMouseEventInit(state, { button: 2, detail })),
      );
    }
  };

  const dispatchPointerUp = (
    state: PointerState,
    target: Element,
    token: PointerToken,
    coords?: PointerCoords,
  ): void => {
    const isPressed =
      state.pointerType === 'mouse' ? pressedMouseButtons.has(token.buttonBit) : state.isDown;
    if (!isPressed) {
      return;
    }

    if (state.pointerType === 'mouse') {
      if (coords !== undefined || state.target !== target) {
        movePointerTo(state, target, coords, false);
      }
      pressedMouseButtons.delete(token.buttonBit);
    } else {
      applyPointerCoords(state, coords);
      state.target = target;
      state.isDown = false;
    }

    const detail = state.clickCount || 1;
    const downTarget = state.downTarget;
    state.downTarget = null;
    state.downButton = null;

    target.dispatchEvent(
      createPointerOrMouseEvent(
        'pointerup',
        buildPointerEventInit(state, { button: token.button, detail }),
      ),
    );

    if (state.pointerType === 'touch') {
      target.dispatchEvent(createPointerOrMouseEvent('pointerout', buildPointerEventInit(state)));
      target.dispatchEvent(
        createPointerOrMouseEvent(
          'pointerleave',
          buildPointerEventInit(state, { bubbles: false, cancelable: false }),
        ),
      );
    }

    target.dispatchEvent(
      new MouseEvent('mouseup', buildMouseEventInit(state, { button: token.button, detail })),
    );

    if (!isDisabledControl(target) && downTarget === target) {
      if (token.button === 0) {
        target.dispatchEvent(
          new MouseEvent('click', buildMouseEventInit(state, { button: 0, detail })),
        );
        if (detail === 2) {
          target.dispatchEvent(
            new MouseEvent('dblclick', buildMouseEventInit(state, { button: 0, detail: 2 })),
          );
        }
      } else if (token.button === 1) {
        target.dispatchEvent(
          new MouseEvent('auxclick', buildMouseEventInit(state, { button: 1, detail })),
        );
      }
    }
  };

  const getActiveTarget = (): { doc: Document; target: HTMLElement } => {
    const doc = fixture?.nativeElement?.ownerDocument ?? document;
    const target = doc.activeElement instanceof HTMLElement ? doc.activeElement : doc.body;
    return { doc, target };
  };

  const moveFocusByTab = (options?: UserEventTabOptions): void => {
    const doc = fixture?.nativeElement?.ownerDocument ?? document;
    const container: Element =
      options?.focusTrap ?? (fixture?.nativeElement as Element) ?? doc.body;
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
    if (!keyDown.defaultPrevented) {
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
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

    async tripleClick(target: HTMLElement): Promise<void> {
      if (isDisabledControl(target)) {
        return;
      }

      const modifiers = getModifierFlags();

      for (const detail of [1, 2, 3]) {
        if (detail > 1) {
          await wait();
        }
        target.dispatchEvent(
          createPointerOrMouseEvent('pointerdown', {
            button: 0,
            buttons: 1,
            detail,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            ...modifiers,
          }),
        );
        target.dispatchEvent(
          new MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: 1,
            detail,
            ...modifiers,
          }),
        );
        if (detail === 1) {
          focusElement(target);
        }
        target.dispatchEvent(
          createPointerOrMouseEvent('pointerup', {
            button: 0,
            buttons: 0,
            detail,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            ...modifiers,
          }),
        );
        target.dispatchEvent(
          new MouseEvent('mouseup', {
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: 0,
            detail,
            ...modifiers,
          }),
        );
        target.dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: 0,
            detail,
            ...modifiers,
          }),
        );
        if (detail === 2) {
          target.dispatchEvent(
            new MouseEvent('dblclick', {
              bubbles: true,
              cancelable: true,
              button: 0,
              buttons: 0,
              detail: 2,
              ...modifiers,
            }),
          );
        }
      }

      syncChangeDetection(fixture);
    },

    async pointer(input: PointerInput): Promise<void> {
      const steps: PointerAction[] = (Array.isArray(input) ? input : [input]).map((step) =>
        typeof step === 'string' ? { keys: step } : step,
      );

      for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) {
        if (stepIndex > 0) {
          await wait();
        }

        const step = steps[stepIndex];
        const tokens = step.keys ? tokenizePointerKeys(step.keys) : [];

        if (tokens.length === 0) {
          const pointerName = step.pointerName ?? activePointerName;
          const pointerType: PointerType = pointerName === 'mouse' ? 'mouse' : 'touch';
          const state = getOrCreatePointer(pointerName, pointerType);
          activePointerName = pointerName;
          const resolvedTarget =
            step.target ??
            (state.target && state.target.isConnected ? state.target : getDefaultPointerTarget());
          movePointerTo(state, resolvedTarget, step.coords, true);
          continue;
        }

        for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
          if (tokenIndex > 0) {
            await wait();
          }

          const token = tokens[tokenIndex];
          const state = getOrCreatePointer(token.pointerName, token.pointerType);
          activePointerName = token.pointerName;
          const resolvedTarget =
            step.target ??
            (state.target && state.target.isConnected ? state.target : getDefaultPointerTarget());

          if (token.action === 'hold') {
            dispatchPointerDown(state, resolvedTarget, token, step.coords);
          } else if (token.action === 'release') {
            dispatchPointerUp(state, resolvedTarget, token, step.coords);
          } else {
            dispatchPointerDown(state, resolvedTarget, token, step.coords);
            dispatchPointerUp(state, resolvedTarget, token, step.coords);
          }
        }
      }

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
      const mouseState = getOrCreatePointer('mouse', 'mouse');
      mouseState.target = target;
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
      const mouseState = pointers.get('mouse');
      if (mouseState && mouseState.target === target) {
        mouseState.target = null;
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
