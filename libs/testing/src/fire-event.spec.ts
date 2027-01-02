import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configure, createEvent, fireEvent, getConfig, render, screen } from './public-api';

@Component({
  selector: 'ah-fire-event-demo',
  template: `
    <div
      data-testid="scroll-box"
      (scroll)="scrollCount.set(scrollCount() + 1)"
      (wheel)="wheelDelta.set($any($event).deltaY ?? 0)"
      (dragstart)="dragState.set('started')"
      (dragenter)="dragState.set('entered')"
      (dragover)="onDragOver($event)"
      (dragleave)="dragState.set('left')"
      (drop)="onDrop($event)"
      (dragend)="dragState.set('ended')"
      (animationstart)="animationState.set('start')"
      (animationend)="animationState.set($any($event).animationName || 'end')"
      (animationiteration)="animationState.set('iter')"
      (transitionend)="transitionState.set($any($event).propertyName || 'done')"
      (pointerdown)="pointerState.set('down:' + ($any($event).pointerType || 'unknown'))"
      (pointermove)="pointerState.set('move')"
      (pointerup)="pointerState.set('up')"
      (pointercancel)="pointerState.set('cancel')"
      (touchstart)="touchState.set('start')"
      (touchmove)="touchState.set('move')"
      (touchend)="touchState.set('end')"
      (touchcancel)="touchState.set('cancel')"
      (copy)="clipboardState.set('copy')"
      (cut)="clipboardState.set('cut')"
      (paste)="clipboardState.set('paste')"
      (custom-ping)="customDetail.set($any($event).detail)"
    >
      <span data-testid="scroll-count">{{ scrollCount() }}</span>
      <span data-testid="wheel-delta">{{ wheelDelta() }}</span>
      <span data-testid="drag-state">{{ dragState() }}</span>
      <span data-testid="drop-payload">{{ dropPayload() }}</span>
      <span data-testid="animation-state">{{ animationState() }}</span>
      <span data-testid="transition-state">{{ transitionState() }}</span>
      <span data-testid="pointer-state">{{ pointerState() }}</span>
      <span data-testid="touch-state">{{ touchState() }}</span>
      <span data-testid="clipboard-state">{{ clipboardState() }}</span>
      <span data-testid="custom-detail">{{ customDetail() }}</span>
    </div>

    <form data-testid="form" (submit)="onSubmit($event)" (reset)="resetCount.set(resetCount() + 1)">
      <input
        data-testid="name-input"
        type="text"
        (focus)="focusState.set('focused')"
        (blur)="focusState.set('blurred')"
        (focusin)="focusBubbleState.set('in')"
        (focusout)="focusBubbleState.set('out')"
        (input)="nameValue.set($any($event.target).value)"
        (select)="selected.set(true)"
        (invalid)="invalidCount.set(invalidCount() + 1)"
      />
      <input
        data-testid="agree-checkbox"
        type="checkbox"
        (change)="agreed.set($any($event.target).checked)"
      />
      <input
        data-testid="file-input"
        type="file"
        (change)="fileCount.set($any($event.target).files?.length ?? 0)"
      />
      <button
        type="button"
        data-testid="action-btn"
        (click)="clickCount.set(clickCount() + 1)"
        (dblclick)="dblClickCount.set(dblClickCount() + 1)"
        (contextmenu)="onContextMenu($event)"
        (mousedown)="mouseState.set('down')"
        (mouseup)="mouseState.set('up')"
        (mouseenter)="mouseState.set('enter')"
        (mouseleave)="mouseState.set('leave')"
        (mousemove)="mouseState.set('move')"
        (mouseover)="mouseState.set('over')"
        (mouseout)="mouseState.set('out')"
        (focus)="mouseState.set('focus')"
        (blur)="mouseState.set('blur')"
        (keydown)="lastKey.set($any($event).key)"
        (keyup)="lastKeyUp.set($any($event).key)"
      >
        Action
      </button>
      <img
        data-testid="avatar"
        src="avatar.png"
        alt="avatar"
        (load)="mediaState.set('loaded')"
        (error)="mediaState.set('error')"
      />
    </form>

    <span data-testid="name-value">{{ nameValue() }}</span>
    <span data-testid="agreed">{{ agreed() }}</span>
    <span data-testid="file-count">{{ fileCount() }}</span>
    <span data-testid="focus-state">{{ focusState() }}</span>
    <span data-testid="focus-bubble-state">{{ focusBubbleState() }}</span>
    <span data-testid="submit-count">{{ submitCount() }}</span>
    <span data-testid="reset-count">{{ resetCount() }}</span>
    <span data-testid="click-count">{{ clickCount() }}</span>
    <span data-testid="dblclick-count">{{ dblClickCount() }}</span>
    <span data-testid="mouse-state">{{ mouseState() }}</span>
    <span data-testid="last-key">{{ lastKey() }}</span>
    <span data-testid="last-key-up">{{ lastKeyUp() }}</span>
    <span data-testid="selected">{{ selected() }}</span>
    <span data-testid="invalid-count">{{ invalidCount() }}</span>
    <span data-testid="media-state">{{ mediaState() }}</span>
  `,
  host: {
    '(window:resize)': 'resizeCount.set(resizeCount() + 1)',
    '(document:keydown)': 'docKey.set($any($event).key)',
  },
})
class FireEventDemoComponent {
  readonly scrollCount = signal(0);
  readonly wheelDelta = signal(0);
  readonly dragState = signal('idle');
  readonly dropPayload = signal('');
  readonly animationState = signal('idle');
  readonly transitionState = signal('idle');
  readonly pointerState = signal('idle');
  readonly touchState = signal('idle');
  readonly clipboardState = signal('idle');
  readonly customDetail = signal('');
  readonly nameValue = signal('');
  readonly agreed = signal(false);
  readonly fileCount = signal(0);
  readonly focusState = signal('idle');
  readonly focusBubbleState = signal('idle');
  readonly submitCount = signal(0);
  readonly resetCount = signal(0);
  readonly clickCount = signal(0);
  readonly dblClickCount = signal(0);
  readonly mouseState = signal('idle');
  readonly lastKey = signal('');
  readonly lastKeyUp = signal('');
  readonly selected = signal(false);
  readonly invalidCount = signal(0);
  readonly mediaState = signal('idle');
  readonly resizeCount = signal(0);
  readonly docKey = signal('');
  preventNextContextMenu = false;

  onSubmit(event: Event): void {
    event.preventDefault();
    this.submitCount.set(this.submitCount() + 1);
  }

  onDragOver(event: Event): void {
    event.preventDefault();
    this.dragState.set('over');
  }

  onDrop(event: Event): void {
    event.preventDefault();
    this.dragState.set('dropped');
    const dataTransfer = (event as Event & { dataTransfer?: { text?: string } }).dataTransfer;
    this.dropPayload.set(dataTransfer?.text ?? 'dropped');
  }

  onContextMenu(event: Event): void {
    if (this.preventNextContextMenu) {
      event.preventDefault();
    }
    this.mouseState.set('contextmenu');
  }
}

describe('fireEvent and createEvent', () => {
  const originalConfig = getConfig();

  afterEach(() => {
    configure(originalConfig);
  });

  it('dispatches CustomEvent, returns dispatchEvent boolean, and updates bindings without manual detectChanges() (zoneless)', async () => {
    const { getByTestId } = await render(FireEventDemoComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const box = getByTestId('scroll-box');
    const result = fireEvent(box, new CustomEvent('custom-ping', { detail: 'ok', bubbles: true }));

    expect(result).toBe(true);
    expect(getByTestId('custom-detail').textContent).toBe('ok');

    // Verify false return value when preventDefault() is called on a cancelable event
    const form = getByTestId('form');
    const submitResult = fireEvent.submit(form);
    expect(submitResult).toBe(false);
    expect(getByTestId('submit-count').textContent).toBe('1');
  });

  it('dispatches low-level DOM shorthand events with automatic change detection in zoneless mode', async () => {
    const { getByTestId, component } = await render(FireEventDemoComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const box = getByTestId('scroll-box');
    const input = getByTestId('name-input') as HTMLInputElement;
    const checkbox = getByTestId('agree-checkbox') as HTMLInputElement;
    const fileInput = getByTestId('file-input') as HTMLInputElement;
    const button = getByTestId('action-btn');
    const form = getByTestId('form');
    const img = getByTestId('avatar');

    fireEvent.scroll(box);
    expect(getByTestId('scroll-count').textContent).toBe('1');

    fireEvent.wheel(box, { deltaY: 120 });
    expect(getByTestId('wheel-delta').textContent).toBe('120');

    fireEvent.focus(input);
    expect(getByTestId('focus-state').textContent).toBe('focused');
    fireEvent.blur(input);
    expect(getByTestId('focus-state').textContent).toBe('blurred');
    fireEvent.focusIn(input);
    expect(getByTestId('focus-bubble-state').textContent).toBe('in');
    fireEvent.focusOut(input);
    expect(getByTestId('focus-bubble-state').textContent).toBe('out');

    fireEvent.input(input, { target: { value: 'Ada' } });
    expect(input.value).toBe('Ada');
    expect(getByTestId('name-value').textContent).toBe('Ada');

    fireEvent.change(checkbox, { target: { checked: true } });
    expect(checkbox.checked).toBe(true);
    expect(getByTestId('agreed').textContent).toBe('true');

    const file = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [file] } });
    expect(getByTestId('file-count').textContent).toBe('1');

    fireEvent.select(input);
    expect(getByTestId('selected').textContent).toBe('true');
    fireEvent.invalid(input);
    expect(getByTestId('invalid-count').textContent).toBe('1');
    fireEvent.reset(form);
    expect(getByTestId('reset-count').textContent).toBe('1');

    fireEvent.click(button);
    expect(getByTestId('click-count').textContent).toBe('1');
    fireEvent.dblClick(button);
    fireEvent.doubleClick(button);
    expect(getByTestId('dblclick-count').textContent).toBe('2');

    component.preventNextContextMenu = true;
    expect(fireEvent.contextMenu(button)).toBe(false);
    expect(getByTestId('mouse-state').textContent).toBe('contextmenu');

    fireEvent.mouseDown(button);
    expect(getByTestId('mouse-state').textContent).toBe('down');
    fireEvent.mouseUp(button);
    expect(getByTestId('mouse-state').textContent).toBe('up');
    fireEvent.mouseEnter(button);
    expect(getByTestId('mouse-state').textContent).toBe('enter');
    fireEvent.mouseLeave(button);
    expect(getByTestId('mouse-state').textContent).toBe('leave');
    fireEvent.mouseMove(button);
    expect(getByTestId('mouse-state').textContent).toBe('move');
    fireEvent.mouseOver(button);
    expect(getByTestId('mouse-state').textContent).toBe('over');
    fireEvent.mouseOut(button);
    expect(getByTestId('mouse-state').textContent).toBe('out');

    fireEvent.keyDown(button, { key: 'Enter' });
    expect(getByTestId('last-key').textContent).toBe('Enter');
    fireEvent.keyUp(button, { key: 'Enter' });
    expect(getByTestId('last-key-up').textContent).toBe('Enter');

    fireEvent.dragStart(box);
    expect(getByTestId('drag-state').textContent).toBe('started');
    fireEvent.dragEnter(box);
    expect(getByTestId('drag-state').textContent).toBe('entered');
    expect(fireEvent.dragOver(box)).toBe(false);
    expect(getByTestId('drag-state').textContent).toBe('over');
    fireEvent.dragLeave(box);
    expect(getByTestId('drag-state').textContent).toBe('left');
    expect(
      fireEvent.drop(box, {
        dataTransfer: { text: 'payload-1' } as unknown as DataTransfer,
      }),
    ).toBe(false);
    expect(getByTestId('drag-state').textContent).toBe('dropped');
    expect(getByTestId('drop-payload').textContent).toBe('payload-1');
    fireEvent.dragEnd(box);
    expect(getByTestId('drag-state').textContent).toBe('ended');

    fireEvent.animationStart(box);
    expect(getByTestId('animation-state').textContent).toBe('start');
    fireEvent.animationEnd(box, { animationName: 'fade-in' });
    expect(getByTestId('animation-state').textContent).toBe('fade-in');
    fireEvent.animationIteration(box);
    expect(getByTestId('animation-state').textContent).toBe('iter');
    fireEvent.transitionEnd(box, { propertyName: 'opacity' });
    expect(getByTestId('transition-state').textContent).toBe('opacity');

    fireEvent.pointerDown(box, { pointerType: 'pen' });
    expect(getByTestId('pointer-state').textContent).toBe('down:pen');
    fireEvent.pointerMove(box);
    expect(getByTestId('pointer-state').textContent).toBe('move');
    fireEvent.pointerUp(box);
    expect(getByTestId('pointer-state').textContent).toBe('up');
    fireEvent.pointerCancel(box);
    expect(getByTestId('pointer-state').textContent).toBe('cancel');

    fireEvent.touchStart(box);
    expect(getByTestId('touch-state').textContent).toBe('start');
    fireEvent.touchMove(box);
    expect(getByTestId('touch-state').textContent).toBe('move');
    fireEvent.touchEnd(box);
    expect(getByTestId('touch-state').textContent).toBe('end');
    fireEvent.touchCancel(box);
    expect(getByTestId('touch-state').textContent).toBe('cancel');

    fireEvent.copy(box);
    expect(getByTestId('clipboard-state').textContent).toBe('copy');
    fireEvent.cut(box);
    expect(getByTestId('clipboard-state').textContent).toBe('cut');
    fireEvent.paste(box);
    expect(getByTestId('clipboard-state').textContent).toBe('paste');

    fireEvent.load(img);
    expect(getByTestId('media-state').textContent).toBe('loaded');
    fireEvent.error(img);
    expect(getByTestId('media-state').textContent).toBe('error');
  });

  it('works with Zone.js (default TestBed change detection) as well as window and document events', async () => {
    const { component, getByTestId } = await render(FireEventDemoComponent);

    fireEvent.resize(window);
    expect(component.resizeCount()).toBe(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(component.docKey()).toBe('Escape');

    fireEvent.input(getByTestId('name-input'), { target: { value: 'Grace' } });
    expect(getByTestId('name-value').textContent).toBe('Grace');
  });

  it('supports events on portaled elements queried via screen', async () => {
    const { component, getByTestId } = await render(FireEventDemoComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const portal = document.createElement('button');
    portal.textContent = 'Portal Close';
    portal.addEventListener('click', () => component.clickCount.set(99));
    document.body.appendChild(portal);

    try {
      fireEvent.click(screen.getByText('Portal Close'));
      expect(getByTestId('click-count').textContent).toBe('99');
    } finally {
      portal.remove();
    }
  });

  it('creates configured Event instances via createEvent without dispatching them', async () => {
    const { getByTestId } = await render(FireEventDemoComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const input = getByTestId('name-input') as HTMLInputElement;
    const inputEvent = createEvent.input(input, { target: { value: 'Linus' } });
    expect(inputEvent).toBeInstanceOf(Event);
    expect(inputEvent.type).toBe('input');
    expect(inputEvent.bubbles).toBe(true);
    expect(input.value).toBe('Linus');
    // Not dispatched yet, so component signal is still empty
    expect(getByTestId('name-value').textContent).toBe('');

    const dispatched = fireEvent(input, inputEvent);
    expect(dispatched).toBe(true);
    expect(getByTestId('name-value').textContent).toBe('Linus');

    // Generic createEvent(eventName, target, init)
    const box = getByTestId('scroll-box');
    const custom = createEvent('custom-ping', box, { bubbles: true, detail: 'created' });
    expect(custom.type).toBe('custom-ping');
    expect((custom as Event & { detail?: string }).detail).toBe('created');
    expect(getByTestId('custom-detail').textContent).toBe('');

    fireEvent(box, custom);
    expect(getByTestId('custom-detail').textContent).toBe('created');
  });

  it('falls back safely to Event when specialized constructors are unavailable in the environment', () => {
    const scope = globalThis as unknown as Record<string, unknown>;
    const savedDrag = scope['DragEvent'];
    const savedTouch = scope['TouchEvent'];
    const savedPointer = scope['PointerEvent'];

    try {
      scope['DragEvent'] = undefined;
      scope['TouchEvent'] = undefined;
      scope['PointerEvent'] = undefined;

      const div = document.createElement('div');
      const dropEvent = createEvent.drop(div, {
        dataTransfer: { effectAllowed: 'copy' } as unknown as DataTransfer,
      });
      expect(dropEvent).toBeInstanceOf(Event);
      expect(dropEvent.type).toBe('drop');
      expect(
        (dropEvent as Event & { dataTransfer?: { effectAllowed: string } }).dataTransfer
          ?.effectAllowed,
      ).toBe('copy');

      const touchEvent = createEvent.touchStart(div);
      expect(touchEvent).toBeInstanceOf(Event);
      expect(touchEvent.type).toBe('touchstart');

      const pointerEvent = createEvent.pointerDown(div, { pointerId: 7, pointerType: 'touch' });
      expect(pointerEvent).toBeInstanceOf(MouseEvent);
      expect((pointerEvent as Event & { pointerId?: number }).pointerId).toBe(7);
    } finally {
      scope['DragEvent'] = savedDrag;
      scope['TouchEvent'] = savedTouch;
      scope['PointerEvent'] = savedPointer;
    }
  });

  it('respects configure({ eventWrapper }) override and cleans up destroyed fixtures', async () => {
    const { fixture, getByTestId } = await render(FireEventDemoComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const wrapperCalls: string[] = [];
    configure({
      eventWrapper: <T>(cb: () => T): T => {
        wrapperCalls.push('before');
        const res = cb();
        wrapperCalls.push('after');
        return res;
      },
    });

    const button = getByTestId('action-btn');
    fireEvent.click(button);

    expect(wrapperCalls).toEqual(['before', 'after']);
    // Custom wrapper did not run detectChanges(), so DOM still reflects 0
    expect(getByTestId('click-count').textContent).toBe('0');

    // Restore default wrapper and destroy fixture; subsequent fireEvent must not throw
    configure(originalConfig);
    const detectSpy = vi.spyOn(fixture, 'detectChanges');
    fixture.destroy();

    const orphan = document.createElement('button');
    expect(() => fireEvent.click(orphan)).not.toThrow();
    expect(detectSpy).not.toHaveBeenCalled();
  });

  it('respects detectInitialChanges: false by skipping automatic change detection on fireEvent', async () => {
    const { fixture, component } = await render(FireEventDemoComponent, {
      providers: [provideZonelessChangeDetection()],
      detectInitialChanges: false,
    });

    const detectSpy = vi.spyOn(fixture, 'detectChanges');
    const button = fixture.nativeElement.querySelector('[data-testid="action-btn"]') as HTMLElement;
    fireEvent.click(button);

    expect(detectSpy).not.toHaveBeenCalled();
    expect(component.clickCount()).toBe(1);
    // View was never checked automatically
    expect(fixture.nativeElement.querySelector('[data-testid="click-count"]')?.textContent).toBe(
      '',
    );
  });

  it('works cleanly with standalone DOM elements outside render()', () => {
    const el = document.createElement('div');
    const spy = vi.fn();
    el.addEventListener('scroll', spy);

    expect(fireEvent.scroll(el)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);

    // Patching a read-only property on target twice via Object.defineProperty fallback
    const customTarget = document.createElement('div');
    Object.defineProperty(customTarget, 'customReadOnly', {
      value: 'initial',
      writable: false,
      configurable: true,
    });
    fireEvent.click(customTarget, { target: { customReadOnly: 'updated' } });
    expect((customTarget as unknown as { customReadOnly: string }).customReadOnly).toBe('updated');
  });

  it('falls back to TestBed.tick() when no render() fixtures are mounted', () => {
    TestBed.configureTestingModule({
      imports: [FireEventDemoComponent],
      providers: [provideZonelessChangeDetection()],
    });
    const fixture = TestBed.createComponent(FireEventDemoComponent);
    fixture.detectChanges();

    const box = fixture.nativeElement.querySelector('[data-testid="scroll-box"]') as HTMLElement;
    fireEvent.scroll(box);
    expect(fixture.nativeElement.querySelector('[data-testid="scroll-count"]')?.textContent).toBe(
      '1',
    );
    fixture.destroy();
  });

  it('supports all pointer event shorthands from pointerOver through lostPointerCapture', () => {
    const el = document.createElement('div');
    const received: string[] = [];
    const pointerEvents = [
      ['pointerOver', 'pointerover'],
      ['pointerEnter', 'pointerenter'],
      ['pointerDown', 'pointerdown'],
      ['pointerMove', 'pointermove'],
      ['pointerUp', 'pointerup'],
      ['pointerCancel', 'pointercancel'],
      ['pointerOut', 'pointerout'],
      ['pointerLeave', 'pointerleave'],
      ['gotPointerCapture', 'gotpointercapture'],
      ['lostPointerCapture', 'lostpointercapture'],
    ] as const;

    for (const [, domName] of pointerEvents) {
      el.addEventListener(domName, (ev) => received.push(ev.type));
    }

    for (const [method] of pointerEvents) {
      fireEvent[method](el, { pointerId: 1 });
    }

    expect(received).toEqual(pointerEvents.map(([, domName]) => domName));
  });

  it('registers template-string render() fixtures and cleans them up on destroy', async () => {
    const { fixture, getByTestId } = await render(
      `<button data-testid="tpl-btn" (click)="count = count + 1">{{ count }}</button>`,
      {
        hostProperties: { count: 0 },
      },
    );

    expect(getByTestId('tpl-btn').textContent?.trim()).toBe('0');
    fireEvent.click(getByTestId('tpl-btn'));
    expect(getByTestId('tpl-btn').textContent?.trim()).toBe('1');

    const detectSpy = vi.spyOn(fixture, 'detectChanges');
    fixture.destroy();
    fireEvent.resize(window);
    expect(detectSpy).not.toHaveBeenCalled();
  });
});
