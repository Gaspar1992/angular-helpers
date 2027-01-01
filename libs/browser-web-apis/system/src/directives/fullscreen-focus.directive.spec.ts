import '@angular/compiler';
import {
  ElementRef,
  EnvironmentInjector,
  Injector,
  NgZone,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BehaviorSubject } from 'rxjs';
import { FullscreenFocusDirective } from './fullscreen-focus.directive';
import { FullscreenService } from '../services/fullscreen.service';
import { render, RenderResult } from '@angular-helpers/testing';

class MockFullscreenService {
  watchSubject = new BehaviorSubject<boolean>(false);
  isSupported = vi.fn().mockReturnValue(true);
  toggle = vi.fn().mockResolvedValue(undefined);
  watch = vi.fn().mockImplementation(() => this.watchSubject.asObservable());
  isFullscreen = false;
  fullscreenElement: HTMLElement | null = null;
}

describe('FullscreenFocusDirective', () => {
  let result: RenderResult<any>;
  let fullscreenService: MockFullscreenService;
  let container: HTMLDivElement;
  let btn1: HTMLButtonElement;
  let btn2: HTMLButtonElement;

  beforeEach(async () => {
    result = await render(FullscreenFocusDirective, {
      template: `<div fullscreenFocus><button id="b1">First</button><button id="b2">Second</button></div>`,
      providers: [{ provide: FullscreenService, useClass: MockFullscreenService }],
    });

    fullscreenService = result.fixture.debugElement.injector.get(
      FullscreenService,
    ) as unknown as MockFullscreenService;

    container = result.fixture.nativeElement.querySelector('div');
    btn1 = result.fixture.nativeElement.querySelector('#b1');
    btn2 = result.fixture.nativeElement.querySelector('#b2');
  });

  afterEach(() => {
    result.fixture.destroy();
  });

  it('should create container with fullscreenFocus directive', () => {
    expect(container).toBeTruthy();
    expect(container.hasAttribute('fullscreenFocus')).toBe(true);
  });

  it('should toggle fullscreen on click and swallow rejected toggle promises', async () => {
    container.click();
    expect(fullscreenService.toggle).toHaveBeenCalledWith(container);

    fullscreenService.toggle.mockRejectedValueOnce(new Error('Blocked'));
    await expect(
      result.fixture.debugElement.children[0].injector.get(FullscreenFocusDirective).onClick(),
    ).resolves.toBeUndefined();
  });

  it('should ignore keydown when fullscreen is not active', () => {
    const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    container.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('should focus host and preventDefault on Tab when fullscreen is active and no focusable elements have dimensions', () => {
    btn1.hidden = true;
    btn2.hidden = true;

    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);

    const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(container);
  });

  it('should restore focus to the previously focused element when exiting fullscreen entered via click', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Open fullscreen';
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const directive =
      result.fixture.debugElement.children[0].injector.get(FullscreenFocusDirective);
    await directive.onClick();

    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);
    btn1.focus();
    expect(document.activeElement).toBe(btn1);

    fullscreenService.fullscreenElement = null;
    fullscreenService.watchSubject.next(false);
    expect(document.activeElement).toBe(trigger);

    trigger.remove();
  });

  it('should restore focus to the previously focused element when entering fullscreen without onClick', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'External trigger';
    document.body.appendChild(trigger);
    trigger.focus();

    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);
    btn2.focus();
    expect(document.activeElement).toBe(btn2);

    fullscreenService.fullscreenElement = null;
    fullscreenService.watchSubject.next(false);
    expect(document.activeElement).toBe(trigger);

    trigger.remove();
  });

  it('should ignore detached trigger elements when restoring focus on fullscreen exit', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Detached trigger';
    document.body.appendChild(trigger);
    trigger.focus();

    const focusSpy = vi.spyOn(trigger, 'focus');

    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);
    btn1.focus();

    trigger.remove();

    fullscreenService.fullscreenElement = null;
    fullscreenService.watchSubject.next(false);
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('should clear captured trigger focus if toggle rejects', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Rejected trigger';
    document.body.appendChild(trigger);
    trigger.focus();

    const focusSpy = vi.spyOn(trigger, 'focus');
    fullscreenService.toggle.mockRejectedValueOnce(new Error('Blocked'));

    const directive =
      result.fixture.debugElement.children[0].injector.get(FullscreenFocusDirective);
    await directive.onClick();

    // Subsequent programmatic fullscreen enter/exit with a different active element
    btn1.focus();
    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);
    btn2.focus();

    fullscreenService.fullscreenElement = null;
    fullscreenService.watchSubject.next(false);
    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(btn1);

    trigger.remove();
  });

  it('should trap focus forward and backward on Tab / Shift+Tab when fullscreen is active', () => {
    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);

    for (const el of [btn1, btn2]) {
      Object.defineProperty(el, 'offsetWidth', { value: 100, configurable: true });
      Object.defineProperty(el, 'offsetHeight', { value: 30, configurable: true });
    }

    // Forward Tab from last element wraps to first
    btn2.focus();
    const tabFromLast = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    container.dispatchEvent(tabFromLast);
    expect(tabFromLast.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(btn1);

    // Forward Tab from first element does not wrap
    const tabFromFirst = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    container.dispatchEvent(tabFromFirst);
    expect(tabFromFirst.defaultPrevented).toBe(false);

    // Shift+Tab from first element wraps to last
    btn1.focus();
    const shiftTabFromFirst = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      cancelable: true,
    });
    container.dispatchEvent(shiftTabFromFirst);
    expect(shiftTabFromFirst.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(btn2);

    // Shift+Tab from last element does not wrap
    const shiftTabFromLast = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      cancelable: true,
    });
    container.dispatchEvent(shiftTabFromLast);
    expect(shiftTabFromLast.defaultPrevented).toBe(false);
  });

  it('should move focus to the first visible focusable descendant on fullscreen entry', () => {
    for (const el of [btn1, btn2]) {
      Object.defineProperty(el, 'offsetWidth', { value: 100, configurable: true });
      Object.defineProperty(el, 'offsetHeight', { value: 30, configurable: true });
    }

    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();

    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);

    expect(document.activeElement).toBe(btn1);

    trigger.remove();
  });

  it('should fall back to host focus and clean up temporary tabindex="-1" on fullscreen exit', () => {
    btn1.hidden = true;
    btn2.hidden = true;

    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();

    // Simulate a host without tabindex at fullscreen entry
    container.removeAttribute('tabindex');
    expect(container.hasAttribute('tabindex')).toBe(false);

    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);

    expect(container.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(container);

    fullscreenService.fullscreenElement = null;
    fullscreenService.watchSubject.next(false);

    expect(container.hasAttribute('tabindex')).toBe(false);
    expect(document.activeElement).toBe(trigger);

    trigger.remove();
  });

  it('should trap Tab and Shift+Tab at document level when activeElement is outside the host', () => {
    for (const el of [btn1, btn2]) {
      Object.defineProperty(el, 'offsetWidth', { value: 100, configurable: true });
      Object.defineProperty(el, 'offsetHeight', { value: 30, configurable: true });
    }

    const externalBtn = document.createElement('button');
    externalBtn.textContent = 'Background button';
    document.body.appendChild(externalBtn);

    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);

    // Move focus to external element and press Tab -> wraps to btn1
    externalBtn.focus();
    expect(document.activeElement).toBe(externalBtn);

    const forwardTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      cancelable: true,
      bubbles: true,
    });
    externalBtn.dispatchEvent(forwardTab);
    expect(forwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(btn1);

    // Move focus to external element and press Shift+Tab -> wraps to btn2
    externalBtn.focus();
    const backwardTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      cancelable: true,
      bubbles: true,
    });
    externalBtn.dispatchEvent(backwardTab);
    expect(backwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(btn2);

    // Shift+Tab from host itself wraps to btn2
    container.focus();
    const shiftTabFromHost = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      cancelable: true,
      bubbles: true,
    });
    container.dispatchEvent(shiftTabFromHost);
    expect(shiftTabFromHost.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(btn2);

    // Escape is never blocked
    const escapeEvent = new KeyboardEvent('keydown', {
      key: 'Escape',
      cancelable: true,
      bubbles: true,
    });
    document.dispatchEvent(escapeEvent);
    expect(escapeEvent.defaultPrevented).toBe(false);

    externalBtn.remove();
  });

  it('should remove document keydown listener on fullscreen exit and on destroy', () => {
    const removeListenerSpy = vi.spyOn(document, 'removeEventListener');

    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);

    fullscreenService.fullscreenElement = null;
    fullscreenService.watchSubject.next(false);

    expect(removeListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function));

    const tabAfterExit = new KeyboardEvent('keydown', {
      key: 'Tab',
      cancelable: true,
      bubbles: true,
    });
    document.dispatchEvent(tabAfterExit);
    expect(tabAfterExit.defaultPrevented).toBe(false);

    // Enter fullscreen again and destroy without exiting
    removeListenerSpy.mockClear();
    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);

    result.fixture.destroy();
    expect(removeListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function));

    const tabAfterDestroy = new KeyboardEvent('keydown', {
      key: 'Tab',
      cancelable: true,
      bubbles: true,
    });
    document.dispatchEvent(tabAfterDestroy);
    expect(tabAfterDestroy.defaultPrevented).toBe(false);

    removeListenerSpy.mockRestore();
  });

  it('should activate fullscreen on Enter and Space when target is the host element', () => {
    const enterEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      cancelable: true,
      bubbles: true,
    });
    container.dispatchEvent(enterEvent);
    expect(enterEvent.defaultPrevented).toBe(true);
    expect(fullscreenService.toggle).toHaveBeenCalledTimes(1);
    expect(fullscreenService.toggle).toHaveBeenCalledWith(container);

    const spaceEvent = new KeyboardEvent('keydown', {
      key: ' ',
      cancelable: true,
      bubbles: true,
    });
    container.dispatchEvent(spaceEvent);
    expect(spaceEvent.defaultPrevented).toBe(true);
    expect(fullscreenService.toggle).toHaveBeenCalledTimes(2);
  });

  it('should not toggle fullscreen on click or keydown from nested interactive descendants', () => {
    btn1.click();
    expect(fullscreenService.toggle).not.toHaveBeenCalled();

    const childEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      cancelable: true,
      bubbles: true,
    });
    btn1.dispatchEvent(childEnter);
    expect(childEnter.defaultPrevented).toBe(false);
    expect(fullscreenService.toggle).not.toHaveBeenCalled();

    const childSpace = new KeyboardEvent('keydown', {
      key: ' ',
      cancelable: true,
      bubbles: true,
    });
    btn1.dispatchEvent(childSpace);
    expect(childSpace.defaultPrevented).toBe(false);
    expect(fullscreenService.toggle).not.toHaveBeenCalled();
  });

  it('should apply container ARIA semantics (tabindex="0", role="dialog", aria-modal="true") without role="button"', () => {
    expect(container.getAttribute('tabindex')).toBe('0');
    expect(container.getAttribute('role')).toBeNull();
    expect(container.getAttribute('aria-pressed')).toBeNull();
    expect(container.getAttribute('aria-modal')).toBeNull();

    fullscreenService.fullscreenElement = container;
    fullscreenService.watchSubject.next(true);

    expect(container.getAttribute('role')).toBe('dialog');
    expect(container.getAttribute('aria-modal')).toBe('true');
    expect(container.getAttribute('aria-pressed')).toBeNull();

    fullscreenService.fullscreenElement = null;
    fullscreenService.watchSubject.next(false);

    expect(container.getAttribute('role')).toBeNull();
    expect(container.getAttribute('aria-modal')).toBeNull();
  });
});

describe('FullscreenFocusDirective host variants', () => {
  it('should ignore clicks on descendants inside nested interactive elements but toggle on plain descendants', async () => {
    const nestedRender = await render(FullscreenFocusDirective, {
      template: `<div fullscreenFocus><button id="nested-btn"><span id="btn-icon">Icon</span></button><span id="plain-text">Label</span></div>`,
      providers: [{ provide: FullscreenService, useClass: MockFullscreenService }],
    });
    const nestedService = nestedRender.fixture.debugElement.injector.get(
      FullscreenService,
    ) as unknown as MockFullscreenService;
    const nestedHost = nestedRender.fixture.nativeElement.querySelector('div') as HTMLDivElement;
    const btnIcon = nestedRender.fixture.nativeElement.querySelector(
      '#btn-icon',
    ) as HTMLSpanElement;
    const plainText = nestedRender.fixture.nativeElement.querySelector(
      '#plain-text',
    ) as HTMLSpanElement;

    btnIcon.click();
    expect(nestedService.toggle).not.toHaveBeenCalled();

    plainText.click();
    expect(nestedService.toggle).toHaveBeenCalledTimes(1);
    expect(nestedService.toggle).toHaveBeenCalledWith(nestedHost);

    nestedRender.fixture.destroy();
  });

  it('should expose role="button" and aria-pressed on non-native hosts without interactive descendants', async () => {
    const leafRender = await render(FullscreenFocusDirective, {
      template: `<div fullscreenFocus fullscreenAriaLabel="Toggle preview fullscreen"><span>Preview</span></div>`,
      providers: [{ provide: FullscreenService, useClass: MockFullscreenService }],
    });
    const leafService = leafRender.fixture.debugElement.injector.get(
      FullscreenService,
    ) as unknown as MockFullscreenService;
    const leafHost = leafRender.fixture.nativeElement.querySelector('div') as HTMLDivElement;

    expect(leafHost.getAttribute('tabindex')).toBe('0');
    expect(leafHost.getAttribute('role')).toBe('button');
    expect(leafHost.getAttribute('aria-pressed')).toBe('false');
    expect(leafHost.getAttribute('aria-label')).toBe('Toggle preview fullscreen');
    expect(leafHost.getAttribute('aria-modal')).toBeNull();

    leafService.fullscreenElement = leafHost;
    leafService.watchSubject.next(true);

    expect(leafHost.getAttribute('role')).toBe('button');
    expect(leafHost.getAttribute('aria-pressed')).toBe('true');
    expect(leafHost.getAttribute('aria-modal')).toBeNull();

    leafService.fullscreenElement = null;
    leafService.watchSubject.next(false);

    expect(leafHost.getAttribute('aria-pressed')).toBe('false');

    leafRender.fixture.destroy();
  });

  it('should respect author tabindex, role, and aria-label on container hosts', async () => {
    const customRender = await render(FullscreenFocusDirective, {
      template: `<div fullscreenFocus tabindex="-1" role="region" aria-label="Custom region" fullscreenAriaLabel="Ignored"><button>Child</button></div>`,
      providers: [{ provide: FullscreenService, useClass: MockFullscreenService }],
    });
    const customService = customRender.fixture.debugElement.injector.get(
      FullscreenService,
    ) as unknown as MockFullscreenService;
    const customHost = customRender.fixture.nativeElement.querySelector('div') as HTMLDivElement;

    expect(customHost.getAttribute('tabindex')).toBe('-1');
    expect(customHost.getAttribute('role')).toBe('region');
    expect(customHost.getAttribute('aria-label')).toBe('Custom region');

    customService.fullscreenElement = customHost;
    customService.watchSubject.next(true);
    expect(customHost.getAttribute('role')).toBe('region');
    expect(customHost.getAttribute('aria-modal')).toBe('true');

    customService.fullscreenElement = null;
    customService.watchSubject.next(false);
    expect(customHost.getAttribute('role')).toBe('region');
    expect(customHost.getAttribute('aria-modal')).toBeNull();

    customRender.fixture.destroy();
  });

  it('should not set aria-label when author provides aria-labelledby', async () => {
    const labelledByRender = await render(FullscreenFocusDirective, {
      template: `<div fullscreenFocus aria-labelledby="heading-1" fullscreenAriaLabel="Ignored"><span>Item</span></div>`,
      providers: [{ provide: FullscreenService, useClass: MockFullscreenService }],
    });
    const labelledByHost = labelledByRender.fixture.nativeElement.querySelector(
      'div',
    ) as HTMLDivElement;

    expect(labelledByHost.getAttribute('aria-label')).toBeNull();

    labelledByRender.fixture.destroy();
  });

  it('should not add tabindex or role="button" on native button hosts while managing aria-pressed', async () => {
    const nativeButtonRender = await render(FullscreenFocusDirective, {
      template: `<button fullscreenFocus>Fullscreen</button>`,
      providers: [{ provide: FullscreenService, useClass: MockFullscreenService }],
    });
    const nativeBtn = nativeButtonRender.fixture.nativeElement.querySelector(
      'button',
    ) as HTMLButtonElement;

    expect(nativeBtn.hasAttribute('tabindex')).toBe(false);
    expect(nativeBtn.getAttribute('role')).toBeNull();
    expect(nativeBtn.getAttribute('aria-pressed')).toBe('false');

    nativeButtonRender.fixture.destroy();
  });

  it('should attach document keydown listener outside NgZone and trigger 0 NgZone.run calls on typing and Tab', async () => {
    const zoneRender = await render(FullscreenFocusDirective, {
      template: `<div fullscreenFocus><button id="z1">First</button><button id="z2">Second</button></div>`,
      providers: [{ provide: FullscreenService, useClass: MockFullscreenService }],
    });

    const service = zoneRender.fixture.debugElement.injector.get(
      FullscreenService,
    ) as unknown as MockFullscreenService;
    const ngZone = zoneRender.fixture.debugElement.injector.get(NgZone);
    const runOutsideSpy = vi.spyOn(ngZone, 'runOutsideAngular');
    const runSpy = vi.spyOn(ngZone, 'run');

    const host = zoneRender.fixture.nativeElement.querySelector('div') as HTMLDivElement;
    const z1 = zoneRender.fixture.nativeElement.querySelector('#z1') as HTMLButtonElement;
    const z2 = zoneRender.fixture.nativeElement.querySelector('#z2') as HTMLButtonElement;

    runOutsideSpy.mockClear();
    runSpy.mockClear();

    service.fullscreenElement = host;
    service.watchSubject.next(true);

    expect(runOutsideSpy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(z1);

    // Typing keys and Tab wrapping should not re-enter NgZone
    for (const key of ['a', 'b', 'Enter']) {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    }
    const shiftTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(z2);
    expect(runSpy).not.toHaveBeenCalled();

    zoneRender.fixture.destroy();
  });

  it('should work in zoneless mode when NgZone is null', () => {
    const host = document.createElement('div');
    const zl1 = document.createElement('button');
    const zl2 = document.createElement('button');
    host.append(zl1, zl2);
    document.body.appendChild(host);

    const mockService = new MockFullscreenService();
    const envInjector = TestBed.inject(EnvironmentInjector);
    const zonelessInjector = Injector.create({
      parent: envInjector,
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ElementRef, useValue: new ElementRef(host) },
        { provide: FullscreenService, useValue: mockService },
        { provide: NgZone, useValue: null },
      ],
    });

    const directive = runInInjectionContext(zonelessInjector, () => new FullscreenFocusDirective());
    directive.ngOnInit();

    mockService.fullscreenElement = host;
    mockService.watchSubject.next(true);
    expect(document.activeElement).toBe(zl1);

    const shiftTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(zl2);

    directive.ngOnDestroy();
    host.remove();
  });

  it('should filter hidden elements via attributes and computed styles without reading offsetWidth or offsetHeight', async () => {
    const visRender = await render(FullscreenFocusDirective, {
      template: `
        <div fullscreenFocus>
          <button id="hidden-attr" hidden>Hidden attr</button>
          <div style="display: none"><button id="display-none-child">Display none child</button></div>
          <div inert><button id="inert-child">Inert child</button></div>
          <button id="vis-hidden" style="visibility: hidden">Visibility hidden</button>
          <button id="visible-first">Visible first</button>
          <button id="visible-last">Visible last</button>
        </div>
      `,
      providers: [{ provide: FullscreenService, useClass: MockFullscreenService }],
    });

    const service = visRender.fixture.debugElement.injector.get(
      FullscreenService,
    ) as unknown as MockFullscreenService;
    const host = visRender.fixture.nativeElement.querySelector('div') as HTMLDivElement;
    const visibleFirst = visRender.fixture.nativeElement.querySelector(
      '#visible-first',
    ) as HTMLButtonElement;
    const visibleLast = visRender.fixture.nativeElement.querySelector(
      '#visible-last',
    ) as HTMLButtonElement;

    const offsetWidthSpy = vi.fn(() => 100);
    const offsetHeightSpy = vi.fn(() => 30);
    for (const btn of Array.from(host.querySelectorAll('button'))) {
      Object.defineProperty(btn, 'offsetWidth', { get: offsetWidthSpy, configurable: true });
      Object.defineProperty(btn, 'offsetHeight', { get: offsetHeightSpy, configurable: true });
    }

    service.fullscreenElement = host;
    service.watchSubject.next(true);
    expect(document.activeElement).toBe(visibleFirst);

    const shiftTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(visibleLast);

    const forwardTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(forwardTab);
    expect(forwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(visibleFirst);

    expect(offsetWidthSpy).not.toHaveBeenCalled();
    expect(offsetHeightSpy).not.toHaveBeenCalled();

    visRender.fixture.destroy();
  });
});
