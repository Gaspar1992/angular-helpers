import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectScrollLock } from './inject-scroll-lock';

describe('injectScrollLock', () => {
  let originalHtmlOverflow: string;
  let originalHtmlPaddingRight: string;
  let originalBodyOverflow: string;
  let originalBodyPaddingRight: string;

  beforeEach(() => {
    originalHtmlOverflow = document.documentElement.style.overflow;
    originalHtmlPaddingRight = document.documentElement.style.paddingRight;
    originalBodyOverflow = document.body.style.overflow;
    originalBodyPaddingRight = document.body.style.paddingRight;
  });

  afterEach(() => {
    document.documentElement.style.overflow = originalHtmlOverflow;
    document.documentElement.style.paddingRight = originalHtmlPaddingRight;
    document.body.style.overflow = originalBodyOverflow;
    document.body.style.paddingRight = originalBodyPaddingRight;
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectScrollLock()).toThrow(/injectScrollLock/);
  });

  it('should return a safe no-op handle during SSR without touching document styles', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    document.documentElement.style.overflow = 'auto';
    document.documentElement.style.paddingRight = '4px';

    TestBed.runInInjectionContext(() => {
      const scrollLock = injectScrollLock();
      expect(scrollLock.isLocked()).toBe(false);

      scrollLock.lock();
      expect(scrollLock.isLocked()).toBe(false);
      expect(document.documentElement.style.overflow).toBe('auto');
      expect(document.documentElement.style.paddingRight).toBe('4px');

      scrollLock.toggle();
      expect(scrollLock.isLocked()).toBe(false);
      expect(document.documentElement.style.overflow).toBe('auto');

      scrollLock.unlock();
      expect(document.documentElement.style.overflow).toBe('auto');
    });
  });

  it('should lock, unlock, and toggle scrolling on document.documentElement by default', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    document.documentElement.style.overflow = 'scroll';

    TestBed.runInInjectionContext(() => {
      const scrollLock = injectScrollLock();
      expect(scrollLock.isLocked()).toBe(false);

      scrollLock.lock();
      expect(scrollLock.isLocked()).toBe(true);
      expect(document.documentElement.style.overflow).toBe('hidden');

      // Calling lock() repeatedly on the same instance is idempotent
      scrollLock.lock();
      expect(scrollLock.isLocked()).toBe(true);

      scrollLock.unlock();
      expect(scrollLock.isLocked()).toBe(false);
      expect(document.documentElement.style.overflow).toBe('scroll');

      // Calling unlock() repeatedly is idempotent
      scrollLock.unlock();
      expect(scrollLock.isLocked()).toBe(false);

      // toggle() locks and unlocks
      scrollLock.toggle();
      expect(scrollLock.isLocked()).toBe(true);
      expect(document.documentElement.style.overflow).toBe('hidden');

      scrollLock.toggle();
      expect(scrollLock.isLocked()).toBe(false);
      expect(document.documentElement.style.overflow).toBe('scroll');
    });
  });

  it('should preserve lock across nested overlays until the final lock releases', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    document.documentElement.style.overflow = 'auto';
    document.documentElement.style.paddingRight = '8px';

    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1015);
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);

    TestBed.runInInjectionContext(() => {
      const drawerLock = injectScrollLock();
      const modalLock = injectScrollLock();

      drawerLock.lock();
      expect(drawerLock.isLocked()).toBe(true);
      expect(document.documentElement.style.overflow).toBe('hidden');
      expect(document.documentElement.style.paddingRight).toBe('23px');

      // Second lock on same element must not double-compensate padding-right
      modalLock.lock();
      expect(modalLock.isLocked()).toBe(true);
      expect(document.documentElement.style.overflow).toBe('hidden');
      expect(document.documentElement.style.paddingRight).toBe('23px');

      // Closing the top modal keeps background locked for the drawer
      modalLock.unlock();
      expect(modalLock.isLocked()).toBe(false);
      expect(drawerLock.isLocked()).toBe(true);
      expect(document.documentElement.style.overflow).toBe('hidden');
      expect(document.documentElement.style.paddingRight).toBe('23px');

      // Closing the drawer restores original inline styles
      drawerLock.unlock();
      expect(drawerLock.isLocked()).toBe(false);
      expect(document.documentElement.style.overflow).toBe('auto');
      expect(document.documentElement.style.paddingRight).toBe('8px');
    });
  });

  it('should compensate scrollbar width on document.body and respect compensateScrollbar: false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1020);
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);

    TestBed.runInInjectionContext(() => {
      const bodyLock = injectScrollLock(document.body);
      bodyLock.lock();
      expect(document.body.style.overflow).toBe('hidden');
      expect(document.body.style.paddingRight).toBe('20px');

      bodyLock.unlock();
      expect(document.body.style.overflow).toBe('');
      expect(document.body.style.paddingRight).toBe('');

      const noCompLock = injectScrollLock(document.documentElement, {
        compensateScrollbar: false,
      });
      noCompLock.lock();
      expect(document.documentElement.style.overflow).toBe('hidden');
      expect(document.documentElement.style.paddingRight).toBe('');

      noCompLock.unlock();
      expect(document.documentElement.style.overflow).toBe('');
    });
  });

  it('should support custom scrollable elements via Element, ElementRef, and Signal without scrollbar compensation', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1016);
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);

    const panel = document.createElement('div');
    panel.style.overflow = 'auto';
    panel.style.paddingRight = '10px';
    document.body.appendChild(panel);

    const panelSig = signal<Element | ElementRef<Element> | null>(null);

    try {
      TestBed.runInInjectionContext(() => {
        const sigLock = injectScrollLock(panelSig);

        // Null signal target is a safe no-op
        sigLock.lock();
        expect(sigLock.isLocked()).toBe(false);

        panelSig.set(new ElementRef(panel));
        sigLock.lock();
        expect(sigLock.isLocked()).toBe(true);
        expect(panel.style.overflow).toBe('hidden');
        // Non-root elements should not receive window scrollbar compensation
        expect(panel.style.paddingRight).toBe('10px');

        sigLock.unlock();
        expect(sigLock.isLocked()).toBe(false);
        expect(panel.style.overflow).toBe('auto');
        expect(panel.style.paddingRight).toBe('10px');
      });
    } finally {
      panel.remove();
    }
  });

  it('should release lock and restore styles on DestroyRef destroy with custom injector', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    document.documentElement.style.overflow = 'visible';

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const drawerInjector = createEnvironmentInjector([], parentInjector);
    const modalInjector = createEnvironmentInjector([], parentInjector);

    const drawerLock = injectScrollLock(undefined, { injector: drawerInjector as Injector });
    const modalLock = injectScrollLock(undefined, { injector: modalInjector as Injector });

    drawerLock.lock();
    modalLock.lock();
    expect(document.documentElement.style.overflow).toBe('hidden');

    // Destroying modal injector releases only modal's lock
    modalInjector.destroy();
    expect(modalLock.isLocked()).toBe(false);
    expect(document.documentElement.style.overflow).toBe('hidden');

    // Destroying drawer injector releases final lock and restores original style
    drawerInjector.destroy();
    expect(drawerLock.isLocked()).toBe(false);
    expect(document.documentElement.style.overflow).toBe('visible');
  });
});
