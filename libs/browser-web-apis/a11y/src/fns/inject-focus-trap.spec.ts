import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
  Injector,
  NgZone,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectFocusTrap } from './inject-focus-trap';

function dispatchKey(key: string, options: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  document.dispatchEvent(event);
  return event;
}

describe('injectFocusTrap', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  afterEach(() => {
    root.remove();
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context', () => {
    const dialog = document.createElement('div');
    expect(() => injectFocusTrap(dialog)).toThrow(/injectFocusTrap/);
  });

  it('should return a safe no-op handle during SSR without attaching listeners', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addSpy = vi.spyOn(document, 'addEventListener');
    const dialog = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog);
      expect(trap.isActive()).toBe(false);
      expect(() => trap.activate()).not.toThrow();
      expect(trap.isActive()).toBe(false);
      expect(() => trap.focusFirst()).not.toThrow();
      expect(() => trap.deactivate()).not.toThrow();
      expect(addSpy).not.toHaveBeenCalled();
    });
  });

  it('should auto-focus the first focusable element on activate and restore focus on deactivate', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const trigger = document.createElement('button');
    trigger.textContent = 'Open';
    const dialog = document.createElement('div');
    const firstBtn = document.createElement('button');
    const secondBtn = document.createElement('button');
    dialog.append(firstBtn, secondBtn);
    root.append(trigger, dialog);

    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog);
      expect(trap.isActive()).toBe(false);

      trap.activate();
      expect(trap.isActive()).toBe(true);
      expect(document.activeElement).toBe(firstBtn);

      // Calling activate() again while active is idempotent and preserves prior focus
      secondBtn.focus();
      trap.activate();
      expect(document.activeElement).toBe(secondBtn);

      trap.deactivate();
      expect(trap.isActive()).toBe(false);
      expect(document.activeElement).toBe(trigger);

      // Calling deactivate() when inactive is a safe no-op
      expect(() => trap.deactivate()).not.toThrow();
    });
  });

  it('should respect autoFocus: false and restoreFocus: false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const trigger = document.createElement('button');
    const dialog = document.createElement('div');
    const input = document.createElement('input');
    dialog.appendChild(input);
    root.append(trigger, dialog);

    trigger.focus();

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog, { autoFocus: false, restoreFocus: false });

      trap.activate();
      expect(trap.isActive()).toBe(true);
      expect(document.activeElement).toBe(trigger);

      trap.focusFirst();
      expect(document.activeElement).toBe(input);

      trap.deactivate();
      expect(document.activeElement).toBe(input);
    });
  });

  it('should support initialFocus as a CSS selector, ElementRef, or Signal', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const dialog = document.createElement('div');
    const firstBtn = document.createElement('button');
    const primaryBtn = document.createElement('button');
    primaryBtn.className = 'primary-action';
    dialog.append(firstBtn, primaryBtn);
    root.appendChild(dialog);

    TestBed.runInInjectionContext(() => {
      const selectorTrap = injectFocusTrap(dialog, { initialFocus: '.primary-action' });
      selectorTrap.activate();
      expect(document.activeElement).toBe(primaryBtn);
      selectorTrap.deactivate();

      const refTrap = injectFocusTrap(new ElementRef(dialog), {
        initialFocus: new ElementRef(primaryBtn),
      });
      refTrap.activate();
      expect(document.activeElement).toBe(primaryBtn);
      refTrap.deactivate();

      const initialSig = signal<Element | null>(primaryBtn);
      const signalTrap = injectFocusTrap(dialog, { initialFocus: initialSig });
      signalTrap.activate();
      expect(document.activeElement).toBe(primaryBtn);
      signalTrap.deactivate();

      // Missing selector falls back to first focusable element
      const fallbackTrap = injectFocusTrap(dialog, { initialFocus: '.does-not-exist' });
      fallbackTrap.activate();
      expect(document.activeElement).toBe(firstBtn);
      fallbackTrap.deactivate();
    });
  });

  it('should wrap Tab and Shift+Tab between first and last focusable elements', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const dialog = document.createElement('div');
    const first = document.createElement('button');
    const middle = document.createElement('input');
    const last = document.createElement('a');
    last.href = '#close';
    const outside = document.createElement('button');
    dialog.append(first, middle, last);
    root.append(dialog, outside);

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog);
      trap.activate();
      expect(document.activeElement).toBe(first);

      // Shift+Tab on first wraps to last
      const shiftTabFromFirst = dispatchKey('Tab', { shiftKey: true });
      expect(shiftTabFromFirst.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(last);

      // Tab on last wraps to first
      const tabFromLast = dispatchKey('Tab');
      expect(tabFromLast.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(first);

      // Tab on middle does not prevent default (lets browser move naturally)
      middle.focus();
      const tabFromMiddle = dispatchKey('Tab');
      expect(tabFromMiddle.defaultPrevented).toBe(false);

      // Tab when focus escaped outside pulls focus back to first
      outside.focus();
      const tabFromOutside = dispatchKey('Tab');
      expect(tabFromOutside.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(first);

      // Shift+Tab when focus escaped outside pulls focus back to last
      outside.focus();
      const shiftTabFromOutside = dispatchKey('Tab', { shiftKey: true });
      expect(shiftTabFromOutside.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(last);

      trap.deactivate();
    });
  });

  it('should skip hidden, display:none, visibility:hidden, disabled, inert, and negative tabindex elements', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const dialog = document.createElement('div');

    const disabledBtn = document.createElement('button');
    disabledBtn.disabled = true;

    const hiddenBtn = document.createElement('button');
    hiddenBtn.hidden = true;

    const displayNoneWrapper = document.createElement('div');
    displayNoneWrapper.style.display = 'none';
    const hiddenChildBtn = document.createElement('button');
    displayNoneWrapper.appendChild(hiddenChildBtn);

    const visibilityHiddenBtn = document.createElement('button');
    visibilityHiddenBtn.style.visibility = 'hidden';

    const inertWrapper = document.createElement('div');
    inertWrapper.setAttribute('inert', '');
    const inertBtn = document.createElement('button');
    inertWrapper.appendChild(inertBtn);

    const negTabindexDiv = document.createElement('div');
    negTabindexDiv.setAttribute('tabindex', '-1');

    const hiddenInput = document.createElement('input');
    hiddenInput.type = 'hidden';

    const visibleFirst = document.createElement('button');
    const visibleLast = document.createElement('div');
    visibleLast.setAttribute('tabindex', '0');

    dialog.append(
      disabledBtn,
      hiddenBtn,
      displayNoneWrapper,
      visibilityHiddenBtn,
      inertWrapper,
      negTabindexDiv,
      hiddenInput,
      visibleFirst,
      visibleLast,
    );
    root.appendChild(dialog);

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog);
      trap.activate();
      expect(document.activeElement).toBe(visibleFirst);

      dispatchKey('Tab', { shiftKey: true });
      expect(document.activeElement).toBe(visibleLast);

      dispatchKey('Tab');
      expect(document.activeElement).toBe(visibleFirst);

      trap.deactivate();
    });
  });

  it('should discover and cycle focusable elements inside open shadow roots', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const dialog = document.createElement('div');
    const lightBtn = document.createElement('button');
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowBtn = document.createElement('button');
    shadow.appendChild(shadowBtn);
    dialog.append(lightBtn, host);
    root.appendChild(dialog);

    const shadowFocusSpy = vi.spyOn(shadowBtn, 'focus');
    const lightFocusSpy = vi.spyOn(lightBtn, 'focus');

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog);
      trap.activate();
      expect(lightFocusSpy).toHaveBeenCalledTimes(1);

      // Simulate activeElement on lightBtn -> Shift+Tab wraps into shadowBtn
      const activeElSpy = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(lightBtn);
      dispatchKey('Tab', { shiftKey: true });
      expect(shadowFocusSpy).toHaveBeenCalledTimes(1);

      // Simulate activeElement inside open shadow root (document.activeElement = host, shadow.activeElement = shadowBtn)
      activeElSpy.mockReturnValue(host);
      vi.spyOn(shadow, 'activeElement', 'get').mockReturnValue(shadowBtn);

      dispatchKey('Tab');
      expect(lightFocusSpy).toHaveBeenCalledTimes(2);

      trap.deactivate();
    });
  });

  it('should support initialFocus selectors inside open shadow roots and slotted elements', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const dialog = document.createElement('div');
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowInput = document.createElement('input');
    shadowInput.className = 'deep-input';
    const slot = document.createElement('slot');
    shadow.append(shadowInput, slot);

    const slottedBtn = document.createElement('button');
    host.appendChild(slottedBtn);
    dialog.appendChild(host);
    root.appendChild(dialog);

    const shadowInputFocusSpy = vi.spyOn(shadowInput, 'focus');
    const slottedBtnFocusSpy = vi.spyOn(slottedBtn, 'focus');

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog, { initialFocus: '.deep-input' });
      trap.activate();
      expect(shadowInputFocusSpy).toHaveBeenCalledTimes(1);

      // Simulate activeElement on shadowInput -> Shift+Tab wraps to slottedBtn
      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(host);
      vi.spyOn(shadow, 'activeElement', 'get').mockReturnValue(shadowInput);
      dispatchKey('Tab', { shiftKey: true });
      expect(slottedBtnFocusSpy).toHaveBeenCalledTimes(1);

      trap.deactivate();
    });
  });

  it('should skip focusable elements inside closed details except the first summary', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const dialog = document.createElement('div');
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'More info';
    const hiddenInsideDetails = document.createElement('button');
    details.append(summary, hiddenInsideDetails);
    const closeBtn = document.createElement('button');
    dialog.append(details, closeBtn);
    root.appendChild(dialog);

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog);
      trap.activate();
      expect(document.activeElement).toBe(summary);

      // Shift+Tab from summary wraps directly to closeBtn (skipping hiddenInsideDetails)
      dispatchKey('Tab', { shiftKey: true });
      expect(document.activeElement).toBe(closeBtn);

      trap.deactivate();
    });
  });

  it('should handle empty containers by focusing container with tabindex="-1" and cleaning up on deactivate', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const trigger = document.createElement('button');
    const emptyDialog = document.createElement('div');
    emptyDialog.textContent = 'No interactive controls here';
    root.append(trigger, emptyDialog);

    trigger.focus();

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(emptyDialog);
      expect(emptyDialog.hasAttribute('tabindex')).toBe(false);

      trap.activate();
      expect(emptyDialog.getAttribute('tabindex')).toBe('-1');
      expect(document.activeElement).toBe(emptyDialog);

      const tabEvent = dispatchKey('Tab');
      expect(tabEvent.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(emptyDialog);

      const shiftTabEvent = dispatchKey('Tab', { shiftKey: true });
      expect(shiftTabEvent.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(emptyDialog);

      trap.deactivate();
      expect(emptyDialog.hasAttribute('tabindex')).toBe(false);
      expect(document.activeElement).toBe(trigger);
    });
  });

  it('should preserve pre-existing tabindex on empty containers on deactivate', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const emptyDialog = document.createElement('div');
    emptyDialog.setAttribute('tabindex', '0');
    root.appendChild(emptyDialog);

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(emptyDialog);
      trap.activate();
      expect(document.activeElement).toBe(emptyDialog);

      trap.deactivate();
      expect(emptyDialog.getAttribute('tabindex')).toBe('0');
    });
  });

  it('should invoke onEscape when Escape is pressed while active', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const dialog = document.createElement('div');
    const btn = document.createElement('button');
    dialog.appendChild(btn);
    root.appendChild(dialog);

    const onEscape = vi.fn();

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog, { onEscape });

      // Not active yet -> Escape ignored
      dispatchKey('Escape');
      expect(onEscape).not.toHaveBeenCalled();

      trap.activate();
      dispatchKey('Escape');
      expect(onEscape).toHaveBeenCalledTimes(1);

      // Other keys do not trigger onEscape
      dispatchKey('Enter');
      expect(onEscape).toHaveBeenCalledTimes(1);

      trap.deactivate();
      dispatchKey('Escape');
      expect(onEscape).toHaveBeenCalledTimes(1);
    });
  });

  it('should support reactive Signal targets, custom injector, and restore focus on DestroyRef destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const trigger = document.createElement('button');
    const dialog = document.createElement('div');
    const dialogBtn = document.createElement('button');
    dialog.appendChild(dialogBtn);
    root.append(trigger, dialog);

    trigger.focus();

    const targetSig = signal<Element | null>(null);
    const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));

    const trap = injectFocusTrap(targetSig, { injector: childInjector as Injector });

    // Signal initially null -> activate sets active without throwing
    trap.activate();
    expect(trap.isActive()).toBe(true);
    trap.deactivate();

    // Once signal resolves, activate focuses inside dialog
    targetSig.set(dialog);
    trigger.focus();
    trap.activate();
    expect(document.activeElement).toBe(dialogBtn);

    // Destroying injector deactivates trap and restores focus to trigger
    childInjector.destroy();
    expect(trap.isActive()).toBe(false);
    expect(document.activeElement).toBe(trigger);

    // Listeners are removed after destroy
    runInInjectionContext(TestBed.inject(EnvironmentInjector), () => {
      const tabEvent = dispatchKey('Tab');
      expect(tabEvent.defaultPrevented).toBe(false);
    });
  });

  it('should attach keydown outside NgZone, keep typing and Tab out of zone, and re-enter NgZone only for onEscape', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const dialog = document.createElement('div');
    const first = document.createElement('input');
    const last = document.createElement('button');
    dialog.append(first, last);
    root.appendChild(dialog);

    const onEscape = vi.fn();

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog, { onEscape });
      trap.activate();

      expect(runOutsideAngular).toHaveBeenCalledTimes(1);
      expect(run).not.toHaveBeenCalled();

      // Typing keys and Tab/Shift+Tab trigger 0 NgZone.run calls
      for (const key of ['a', 'b', 'c', 'Enter', 'ArrowDown']) {
        dispatchKey(key);
      }
      dispatchKey('Tab', { shiftKey: true });
      expect(document.activeElement).toBe(last);
      dispatchKey('Tab');
      expect(document.activeElement).toBe(first);
      expect(run).not.toHaveBeenCalled();

      // Escape with onEscape re-enters NgZone once
      dispatchKey('Escape');
      expect(onEscape).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledTimes(1);

      trap.deactivate();
    });
  });

  it('should respect runOutsideAngular: false and work in zoneless mode when NgZone is null', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const dialog = document.createElement('div');
    const first = document.createElement('button');
    const last = document.createElement('button');
    dialog.append(first, last);
    root.appendChild(dialog);

    const onEscape = vi.fn();

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog, { runOutsideAngular: false, onEscape });
      trap.activate();

      expect(runOutsideAngular).not.toHaveBeenCalled();

      dispatchKey('Tab', { shiftKey: true });
      expect(document.activeElement).toBe(last);

      dispatchKey('Escape');
      expect(onEscape).toHaveBeenCalledTimes(1);
      expect(run).not.toHaveBeenCalled();

      trap.deactivate();
    });

    // Zoneless mode: NgZone provided as null
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: null },
      ],
    });

    const zonelessEscape = vi.fn();
    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog, { onEscape: zonelessEscape });
      trap.activate();
      expect(document.activeElement).toBe(first);

      dispatchKey('Tab', { shiftKey: true });
      expect(document.activeElement).toBe(last);

      dispatchKey('Escape');
      expect(zonelessEscape).toHaveBeenCalledTimes(1);

      trap.deactivate();
    });
  });

  it('should call getComputedStyle only on focusable candidates and their unique ancestors at most once per element', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const dialog = document.createElement('div');
    const sharedSection = document.createElement('section');
    const firstBtn = document.createElement('button');
    const secondBtn = document.createElement('button');
    sharedSection.append(firstBtn, secondBtn);

    // Add 50 non-focusable sibling elements that should never be passed to getComputedStyle
    const nonFocusableWrapper = document.createElement('div');
    for (let i = 0; i < 50; i++) {
      const p = document.createElement('p');
      const span = document.createElement('span');
      span.textContent = `item-${i}`;
      p.appendChild(span);
      nonFocusableWrapper.appendChild(p);
    }

    dialog.append(sharedSection, nonFocusableWrapper);
    root.appendChild(dialog);

    const styleCounts = new Map<Element, number>();
    const originalGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
      styleCounts.set(el, (styleCounts.get(el) ?? 0) + 1);
      return originalGetComputedStyle(el);
    });

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog, { autoFocus: false });
      trap.activate();
      firstBtn.focus();

      styleCounts.clear();
      dispatchKey('Tab', { shiftKey: true });
      expect(document.activeElement).toBe(secondBtn);

      // Only dialog, sharedSection, firstBtn, and secondBtn should have been checked — each once
      expect(styleCounts.get(dialog)).toBe(1);
      expect(styleCounts.get(sharedSection)).toBe(1);
      expect(styleCounts.get(firstBtn)).toBe(1);
      expect(styleCounts.get(secondBtn)).toBe(1);
      expect(styleCounts.size).toBe(4);
      expect(styleCounts.has(nonFocusableWrapper)).toBe(false);

      trap.deactivate();
    });
  });

  it('should call querySelector once per root or shadow root scope on an initialFocus miss', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const dialog = document.createElement('div');
    const nestedContainer = document.createElement('div');
    for (let i = 0; i < 20; i++) {
      const child = document.createElement('div');
      child.appendChild(document.createElement('span'));
      nestedContainer.appendChild(child);
    }
    const shadowHost = document.createElement('div');
    const shadow = shadowHost.attachShadow({ mode: 'open' });
    const shadowChild = document.createElement('div');
    shadowChild.appendChild(document.createElement('span'));
    shadow.appendChild(shadowChild);

    const fallbackBtn = document.createElement('button');
    dialog.append(nestedContainer, shadowHost, fallbackBtn);
    root.appendChild(dialog);

    const elementQuerySpy = vi.spyOn(Element.prototype, 'querySelector');
    const shadowQuerySpy = vi.spyOn(shadow, 'querySelector');

    TestBed.runInInjectionContext(() => {
      const trap = injectFocusTrap(dialog, { initialFocus: '.never-matches' });
      trap.activate();

      // Called once on dialog light-DOM root and once on the open shadow root
      expect(elementQuerySpy).toHaveBeenCalledTimes(1);
      expect(elementQuerySpy).toHaveBeenCalledWith('.never-matches');
      expect(shadowQuerySpy).toHaveBeenCalledTimes(1);
      expect(shadowQuerySpy).toHaveBeenCalledWith('.never-matches');
      expect(document.activeElement).toBe(fallbackBtn);

      trap.deactivate();
    });
  });
});
