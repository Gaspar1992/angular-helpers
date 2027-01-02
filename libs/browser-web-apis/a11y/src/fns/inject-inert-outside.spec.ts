import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectInertOutside } from './inject-inert-outside';

describe('injectInertOutside', () => {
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
    expect(() => injectInertOutside(dialog)).toThrow(/injectInertOutside/);
  });

  it('should return a safe no-op handle during SSR without mutating DOM attributes', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const sibling = document.createElement('main');
    const dialog = document.createElement('div');
    root.append(sibling, dialog);

    TestBed.runInInjectionContext(() => {
      const inert = injectInertOutside(dialog, { root });
      expect(inert.isActive()).toBe(false);

      inert.activate();
      expect(inert.isActive()).toBe(false);
      expect(sibling.hasAttribute('inert')).toBe(false);

      inert.toggle();
      expect(inert.isActive()).toBe(false);
      expect(sibling.hasAttribute('inert')).toBe(false);

      inert.deactivate();
      expect(sibling.hasAttribute('inert')).toBe(false);
    });
  });

  it('should mark sibling subtrees inert on activate and restore original attributes on deactivate', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const header = document.createElement('header');
    const main = document.createElement('main');
    const preInert = document.createElement('aside');
    preInert.setAttribute('inert', '');
    const overlayWrapper = document.createElement('div');
    const dialog = document.createElement('div');
    const overlaySibling = document.createElement('div');
    overlayWrapper.append(dialog, overlaySibling);

    root.append(header, main, preInert, overlayWrapper);

    TestBed.runInInjectionContext(() => {
      const inert = injectInertOutside(dialog, { root });
      expect(inert.isActive()).toBe(false);

      inert.activate();
      expect(inert.isActive()).toBe(true);
      expect(header.hasAttribute('inert')).toBe(true);
      expect(main.hasAttribute('inert')).toBe(true);
      expect(preInert.hasAttribute('inert')).toBe(true);
      expect(overlaySibling.hasAttribute('inert')).toBe(true);
      expect(dialog.hasAttribute('inert')).toBe(false);
      expect(overlayWrapper.hasAttribute('inert')).toBe(false);

      // Idempotent activate
      inert.activate();
      expect(inert.isActive()).toBe(true);

      inert.deactivate();
      expect(inert.isActive()).toBe(false);
      expect(header.hasAttribute('inert')).toBe(false);
      expect(main.hasAttribute('inert')).toBe(false);
      expect(overlaySibling.hasAttribute('inert')).toBe(false);
      // Pre-existing inert attribute must be preserved
      expect(preInert.hasAttribute('inert')).toBe(true);

      // toggle() activates and deactivates
      inert.toggle();
      expect(inert.isActive()).toBe(true);
      expect(header.hasAttribute('inert')).toBe(true);

      inert.toggle();
      expect(inert.isActive()).toBe(false);
      expect(header.hasAttribute('inert')).toBe(false);
    });
  });

  it('should coordinate nested overlays via WeakMap ref-counting and restore only on last release', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const appMain = document.createElement('main');
    const dialog1 = document.createElement('div');
    const dialog1Content = document.createElement('div');
    const dialog2 = document.createElement('div');
    dialog1.append(dialog1Content, dialog2);
    root.append(appMain, dialog1);

    TestBed.runInInjectionContext(() => {
      const outer = injectInertOutside(dialog1, { root });
      const inner = injectInertOutside(dialog2, { root });

      outer.activate();
      expect(appMain.hasAttribute('inert')).toBe(true);
      expect(dialog1Content.hasAttribute('inert')).toBe(false);

      // Nested inner modal activates -> appMain refCount = 2, dialog1Content refCount = 1
      inner.activate();
      expect(appMain.hasAttribute('inert')).toBe(true);
      expect(dialog1Content.hasAttribute('inert')).toBe(true);
      expect(dialog2.hasAttribute('inert')).toBe(false);

      // Closing inner modal restores dialog1Content, but keeps appMain inert for outer modal
      inner.deactivate();
      expect(dialog1Content.hasAttribute('inert')).toBe(false);
      expect(appMain.hasAttribute('inert')).toBe(true);

      // Closing outer modal releases final lock on appMain
      outer.deactivate();
      expect(appMain.hasAttribute('inert')).toBe(false);
    });
  });

  it('should preserve ARIA live regions by default and support preserveLiveRegions: false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const content = document.createElement('main');
    const announcer = document.createElement('div');
    announcer.setAttribute('data-live-announcer', '');
    const statusRegion = document.createElement('div');
    statusRegion.setAttribute('aria-live', 'polite');
    const dialog = document.createElement('div');
    root.append(content, announcer, statusRegion, dialog);

    TestBed.runInInjectionContext(() => {
      const preserved = injectInertOutside(dialog, { root });
      preserved.activate();
      expect(content.hasAttribute('inert')).toBe(true);
      expect(announcer.hasAttribute('inert')).toBe(false);
      expect(statusRegion.hasAttribute('inert')).toBe(false);
      preserved.deactivate();

      const strict = injectInertOutside(dialog, { root, preserveLiveRegions: false });
      strict.activate();
      expect(announcer.hasAttribute('inert')).toBe(true);
      expect(statusRegion.hasAttribute('inert')).toBe(true);
      strict.deactivate();
      expect(announcer.hasAttribute('inert')).toBe(false);
      expect(statusRegion.hasAttribute('inert')).toBe(false);
    });
  });

  it('should support Signal/ElementRef targets and automatically clean up on DestroyRef', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const sibling = document.createElement('main');
    const dialog = document.createElement('div');
    root.append(sibling, dialog);

    const dialogSig = signal<Element | ElementRef<Element> | null>(null);
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const inert = runInInjectionContext(childInjector as Injector, () =>
      injectInertOutside(dialogSig, { root }),
    );

    // Null signal target is a safe no-op
    inert.activate();
    expect(inert.isActive()).toBe(false);
    expect(sibling.hasAttribute('inert')).toBe(false);

    dialogSig.set(new ElementRef(dialog));
    inert.activate();
    expect(inert.isActive()).toBe(true);
    expect(sibling.hasAttribute('inert')).toBe(true);

    // Destroy releases locks automatically
    childInjector.destroy();
    expect(inert.isActive()).toBe(false);
    expect(sibling.hasAttribute('inert')).toBe(false);
  });
});
