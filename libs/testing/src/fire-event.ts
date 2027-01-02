import { defaultEventWrapper } from './mounted-fixtures.internal';
import { getConfig } from './queries';

export type FireEventTarget = Element | Document | Window;

export type FireEventTargetProperties = Record<string, unknown>;

export type FireEventInit<TInit extends EventInit = EventInit> = TInit & {
  target?: FireEventTargetProperties;
};

export interface FireEventInitMap {
  scroll: UIEventInit;
  resize: UIEventInit;
  submit: SubmitEventInit;
  reset: EventInit;
  focus: FocusEventInit;
  blur: FocusEventInit;
  focusIn: FocusEventInit;
  focusOut: FocusEventInit;
  input: InputEventInit;
  change: EventInit;
  invalid: EventInit;
  select: EventInit;
  click: MouseEventInit;
  dblClick: MouseEventInit;
  doubleClick: MouseEventInit;
  contextMenu: MouseEventInit;
  mouseDown: MouseEventInit;
  mouseUp: MouseEventInit;
  mouseEnter: MouseEventInit;
  mouseLeave: MouseEventInit;
  mouseMove: MouseEventInit;
  mouseOver: MouseEventInit;
  mouseOut: MouseEventInit;
  keyDown: KeyboardEventInit;
  keyUp: KeyboardEventInit;
  dragStart: DragEventInit;
  dragEnter: DragEventInit;
  dragOver: DragEventInit;
  dragLeave: DragEventInit;
  drop: DragEventInit;
  dragEnd: DragEventInit;
  wheel: WheelEventInit;
  touchStart: TouchEventInit;
  touchMove: TouchEventInit;
  touchEnd: TouchEventInit;
  touchCancel: TouchEventInit;
  load: UIEventInit;
  error: EventInit;
  animationStart: AnimationEventInit;
  animationEnd: AnimationEventInit;
  animationIteration: AnimationEventInit;
  transitionEnd: TransitionEventInit;
  copy: ClipboardEventInit;
  cut: ClipboardEventInit;
  paste: ClipboardEventInit;
  pointerOver: PointerEventInit;
  pointerEnter: PointerEventInit;
  pointerDown: PointerEventInit;
  pointerMove: PointerEventInit;
  pointerUp: PointerEventInit;
  pointerCancel: PointerEventInit;
  pointerOut: PointerEventInit;
  pointerLeave: PointerEventInit;
  gotPointerCapture: PointerEventInit;
  lostPointerCapture: PointerEventInit;
}

export type FireEventType = keyof FireEventInitMap;

export type CreateEventFunction = (
  eventName: string,
  target: FireEventTarget,
  init?: FireEventInit<Record<string, unknown>>,
) => Event;

export type CreateEventMethods = {
  [K in FireEventType]: (
    target: FireEventTarget,
    init?: FireEventInit<FireEventInitMap[K]>,
  ) => Event;
};

export type CreateEventObject = CreateEventFunction & CreateEventMethods;

export type FireEventFunction = (target: FireEventTarget, event: Event) => boolean;

export type FireEventMethods = {
  [K in FireEventType]: (
    target: FireEventTarget,
    init?: FireEventInit<FireEventInitMap[K]>,
  ) => boolean;
};

export type FireEventObject = FireEventFunction & FireEventMethods;

type EventConstructorName =
  | 'Event'
  | 'UIEvent'
  | 'FocusEvent'
  | 'InputEvent'
  | 'MouseEvent'
  | 'KeyboardEvent'
  | 'DragEvent'
  | 'WheelEvent'
  | 'TouchEvent'
  | 'AnimationEvent'
  | 'TransitionEvent'
  | 'ClipboardEvent'
  | 'PointerEvent';

type EventDescriptor = readonly [
  eventName: string,
  constructorName: EventConstructorName,
  bubbles: boolean,
  cancelable: boolean,
];

type EventConstructor = new (type: string, eventInitDict?: Record<string, unknown>) => Event;

const EVENT_DESCRIPTORS: Record<FireEventType, EventDescriptor> = {
  scroll: ['scroll', 'UIEvent', false, false],
  resize: ['resize', 'UIEvent', false, false],
  submit: ['submit', 'Event', true, true],
  reset: ['reset', 'Event', true, true],
  focus: ['focus', 'FocusEvent', false, false],
  blur: ['blur', 'FocusEvent', false, false],
  focusIn: ['focusin', 'FocusEvent', true, false],
  focusOut: ['focusout', 'FocusEvent', true, false],
  input: ['input', 'InputEvent', true, false],
  change: ['change', 'Event', true, false],
  invalid: ['invalid', 'Event', false, true],
  select: ['select', 'Event', true, false],
  click: ['click', 'MouseEvent', true, true],
  dblClick: ['dblclick', 'MouseEvent', true, true],
  doubleClick: ['dblclick', 'MouseEvent', true, true],
  contextMenu: ['contextmenu', 'MouseEvent', true, true],
  mouseDown: ['mousedown', 'MouseEvent', true, true],
  mouseUp: ['mouseup', 'MouseEvent', true, true],
  mouseEnter: ['mouseenter', 'MouseEvent', false, false],
  mouseLeave: ['mouseleave', 'MouseEvent', false, false],
  mouseMove: ['mousemove', 'MouseEvent', true, true],
  mouseOver: ['mouseover', 'MouseEvent', true, true],
  mouseOut: ['mouseout', 'MouseEvent', true, true],
  keyDown: ['keydown', 'KeyboardEvent', true, true],
  keyUp: ['keyup', 'KeyboardEvent', true, true],
  dragStart: ['dragstart', 'DragEvent', true, true],
  dragEnter: ['dragenter', 'DragEvent', true, true],
  dragOver: ['dragover', 'DragEvent', true, true],
  dragLeave: ['dragleave', 'DragEvent', true, false],
  drop: ['drop', 'DragEvent', true, true],
  dragEnd: ['dragend', 'DragEvent', true, false],
  wheel: ['wheel', 'WheelEvent', true, true],
  touchStart: ['touchstart', 'TouchEvent', true, true],
  touchMove: ['touchmove', 'TouchEvent', true, true],
  touchEnd: ['touchend', 'TouchEvent', true, true],
  touchCancel: ['touchcancel', 'TouchEvent', true, false],
  load: ['load', 'UIEvent', false, false],
  error: ['error', 'Event', false, false],
  animationStart: ['animationstart', 'AnimationEvent', true, false],
  animationEnd: ['animationend', 'AnimationEvent', true, false],
  animationIteration: ['animationiteration', 'AnimationEvent', true, false],
  transitionEnd: ['transitionend', 'TransitionEvent', true, true],
  copy: ['copy', 'ClipboardEvent', true, true],
  cut: ['cut', 'ClipboardEvent', true, true],
  paste: ['paste', 'ClipboardEvent', true, true],
  pointerOver: ['pointerover', 'PointerEvent', true, true],
  pointerEnter: ['pointerenter', 'PointerEvent', false, false],
  pointerDown: ['pointerdown', 'PointerEvent', true, true],
  pointerMove: ['pointermove', 'PointerEvent', true, true],
  pointerUp: ['pointerup', 'PointerEvent', true, true],
  pointerCancel: ['pointercancel', 'PointerEvent', true, false],
  pointerOut: ['pointerout', 'PointerEvent', true, true],
  pointerLeave: ['pointerleave', 'PointerEvent', false, false],
  gotPointerCapture: ['gotpointercapture', 'PointerEvent', true, false],
  lostPointerCapture: ['lostpointercapture', 'PointerEvent', true, false],
};

function getPropertyDescriptor(obj: object, key: string): PropertyDescriptor | undefined {
  let current: object | null = obj;
  while (current !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(current, key);
    if (descriptor) {
      return descriptor;
    }
    current = Object.getPrototypeOf(current) as object | null;
  }
  return undefined;
}

function applyTargetProperties(
  target: FireEventTarget,
  properties: FireEventTargetProperties,
): void {
  const record = target as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(properties)) {
    const descriptor = getPropertyDescriptor(target, key);
    if (descriptor?.set) {
      try {
        descriptor.set.call(target, value);
        continue;
      } catch {
        // Fall through to Object.defineProperty (e.g. HTMLInputElement.files with a mock File[])
      }
    }

    if (descriptor && !descriptor.writable) {
      if (descriptor.configurable) {
        Object.defineProperty(target, key, {
          configurable: true,
          enumerable: descriptor.enumerable ?? true,
          value,
        });
      }
      continue;
    }

    try {
      record[key] = value;
    } catch {
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: true,
        value,
      });
    }
  }
}

function resolveEventConstructor(constructorName: EventConstructorName): EventConstructor {
  const scope = globalThis as unknown as Record<string, unknown>;
  const candidate = scope[constructorName];
  if (typeof candidate === 'function') {
    return candidate as EventConstructor;
  }
  if (constructorName === 'PointerEvent' && typeof scope['MouseEvent'] === 'function') {
    return scope['MouseEvent'] as EventConstructor;
  }
  return Event as unknown as EventConstructor;
}

function createEventFromDescriptor(
  eventName: string,
  constructorName: EventConstructorName,
  target: FireEventTarget,
  defaultInit: EventInit,
  init?: FireEventInit<Record<string, unknown>>,
): Event {
  const { target: targetProperties, ...eventProperties } = init ?? {};

  if (targetProperties && typeof targetProperties === 'object') {
    applyTargetProperties(target, targetProperties);
  }

  const mergedInit: Record<string, unknown> = {
    ...defaultInit,
    ...eventProperties,
  };

  const Ctor = resolveEventConstructor(constructorName);
  let event: Event;
  try {
    event = new Ctor(eventName, mergedInit);
  } catch {
    event = new Event(eventName, {
      bubbles: Boolean(mergedInit['bubbles']),
      cancelable: Boolean(mergedInit['cancelable']),
      composed: Boolean(mergedInit['composed']),
    });
  }

  for (const [key, value] of Object.entries(eventProperties)) {
    if (key === 'bubbles' || key === 'cancelable' || key === 'composed' || value === undefined) {
      continue;
    }
    const existing = (event as unknown as Record<string, unknown>)[key];
    if (existing === undefined || existing === null) {
      try {
        Object.defineProperty(event, key, {
          value,
          configurable: true,
          enumerable: true,
        });
      } catch {
        // Ignore non-configurable native event properties
      }
    }
  }

  return event;
}

function dispatchDomEvent(target: FireEventTarget, event: Event): boolean {
  const wrapper = getConfig().eventWrapper ?? defaultEventWrapper;
  return wrapper(() => target.dispatchEvent(event));
}

function buildCreateEvent(): CreateEventObject {
  const fn = ((
    eventName: string,
    target: FireEventTarget,
    init?: FireEventInit<Record<string, unknown>>,
  ): Event => createEventFromDescriptor(eventName, 'Event', target, {}, init)) as CreateEventObject;

  const methods = fn as unknown as Record<
    FireEventType,
    (target: FireEventTarget, init?: FireEventInit<EventInit>) => Event
  >;

  for (const [key, [eventName, constructorName, bubbles, cancelable]] of Object.entries(
    EVENT_DESCRIPTORS,
  ) as Array<[FireEventType, EventDescriptor]>) {
    methods[key] = (target: FireEventTarget, init?: FireEventInit<EventInit>): Event =>
      createEventFromDescriptor(
        eventName,
        constructorName,
        target,
        { bubbles, cancelable },
        init as FireEventInit<Record<string, unknown>> | undefined,
      );
  }

  return fn;
}

function buildFireEvent(eventCreator: CreateEventObject): FireEventObject {
  const fn = ((target: FireEventTarget, event: Event): boolean =>
    dispatchDomEvent(target, event)) as FireEventObject;

  const methods = fn as unknown as Record<
    FireEventType,
    (target: FireEventTarget, init?: FireEventInit<EventInit>) => boolean
  >;
  const creators = eventCreator as unknown as Record<
    FireEventType,
    (target: FireEventTarget, init?: FireEventInit<EventInit>) => Event
  >;

  for (const key of Object.keys(EVENT_DESCRIPTORS) as FireEventType[]) {
    methods[key] = (target: FireEventTarget, init?: FireEventInit<EventInit>): boolean =>
      dispatchDomEvent(target, creators[key](target, init));
  }

  return fn;
}

/**
 * Creates a configured DOM `Event` instance without dispatching it.
 * Supports both `createEvent(eventName, target, init)` and typed shorthands such as `createEvent.input(el, { target: { value: 'Ada' } })`.
 */
export const createEvent: CreateEventObject = /*#__PURE__*/ buildCreateEvent();

/**
 * Dispatches a DOM `Event` or `CustomEvent` inside `getConfig().eventWrapper` (synchronizing Angular change detection across mounted fixtures).
 * Supports both `fireEvent(target, event)` and typed shorthands such as `fireEvent.scroll(el)` or `fireEvent.input(el, { target: { value: 'Ada' } })`.
 */
export const fireEvent: FireEventObject = /*#__PURE__*/ buildFireEvent(createEvent);
