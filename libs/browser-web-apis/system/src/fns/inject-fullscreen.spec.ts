import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectFullscreen } from './inject-fullscreen';

type FullscreenDocument = Document & {
  fullscreenEnabled?: boolean;
  fullscreenElement?: Element | null;
  exitFullscreen?: () => Promise<void>;
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void>;
};

type FullscreenElement = HTMLElement & {
  requestFullscreen?: () => Promise<void>;
  webkitRequestFullscreen?: () => Promise<void>;
};

function setDocProp<K extends keyof FullscreenDocument>(key: K, value: FullscreenDocument[K]) {
  Object.defineProperty(document, key, {
    value,
    writable: true,
    configurable: true,
  });
}

describe('injectFullscreen', () => {
  let exitFullscreenMock: ReturnType<typeof vi.fn>;
  let docElRequestFullscreenMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setDocProp('fullscreenEnabled', true);
    setDocProp('fullscreenElement', null);
    delete (document as FullscreenDocument).webkitFullscreenEnabled;
    delete (document as FullscreenDocument).webkitFullscreenElement;
    delete (document as FullscreenDocument).webkitExitFullscreen;

    exitFullscreenMock = vi.fn().mockImplementation(async () => {
      setDocProp('fullscreenElement', null);
    });
    setDocProp('exitFullscreen', exitFullscreenMock as unknown as () => Promise<void>);

    docElRequestFullscreenMock = vi.fn().mockImplementation(async () => {
      setDocProp('fullscreenElement', document.documentElement);
    });
    (document.documentElement as FullscreenElement).requestFullscreen =
      docElRequestFullscreenMock as unknown as () => Promise<void>;
  });

  afterEach(() => {
    setDocProp('fullscreenElement', null);
    delete (document as FullscreenDocument).webkitFullscreenEnabled;
    delete (document as FullscreenDocument).webkitFullscreenElement;
    delete (document as FullscreenDocument).webkitExitFullscreen;
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectFullscreen()).toThrow(/injectFullscreen/);
  });

  it('should preserve unbound document-wide behavior and custom injector option', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const fs = injectFullscreen({ injector: child });
    expect(fs.isSupported()).toBe(true);
    expect(fs.isFullscreen()).toBe(false);
    expect(fs.fullscreenElement()).toBeNull();

    // Unbound enter() defaults to document.documentElement
    await fs.enter();
    expect(docElRequestFullscreenMock).toHaveBeenCalledTimes(1);
    expect(fs.isFullscreen()).toBe(true);
    expect(fs.fullscreenElement()).toBe(document.documentElement);

    // Unbound exit() exits document fullscreen
    await fs.exit();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(1);
    expect(fs.isFullscreen()).toBe(false);
    expect(fs.fullscreenElement()).toBeNull();

    // Unbound toggle() enters then exits
    const customEl = document.createElement('div') as FullscreenElement;
    customEl.requestFullscreen = vi.fn().mockImplementation(async () => {
      setDocProp('fullscreenElement', customEl);
    });

    await fs.toggle(customEl);
    expect(customEl.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(fs.isFullscreen()).toBe(true);
    expect(fs.fullscreenElement()).toBe(customEl);

    await fs.toggle();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(2);
    expect(fs.isFullscreen()).toBe(false);

    child.destroy();
  });

  it('should bind to Element, ElementRef, and reactive Signal targets', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const elA = document.createElement('div') as FullscreenElement;
    const elB = document.createElement('div') as FullscreenElement;
    elA.requestFullscreen = vi.fn().mockImplementation(async () => {
      setDocProp('fullscreenElement', elA);
    });
    elB.requestFullscreen = vi.fn().mockImplementation(async () => {
      setDocProp('fullscreenElement', elB);
    });

    const targetSig = signal<Element | ElementRef<Element> | undefined>(undefined);

    await TestBed.runInInjectionContext(async () => {
      const fsFromEl = injectFullscreen(elA);
      const fsFromRef = injectFullscreen(new ElementRef(elB));
      const fsFromSig = injectFullscreen(targetSig);

      // Deferred viewChild()-style signal starts undefined: enter() returns early, does not fullscreen documentElement
      expect(fsFromSig.isFullscreen()).toBe(false);
      await fsFromSig.enter();
      expect(docElRequestFullscreenMock).not.toHaveBeenCalled();
      expect(fsFromSig.isFullscreen()).toBe(false);

      // Resolve signal to elA
      targetSig.set(elA);
      await fsFromSig.enter();
      expect(elA.requestFullscreen).toHaveBeenCalledTimes(1);
      expect(fsFromSig.isFullscreen()).toBe(true);
      expect(fsFromSig.fullscreenElement()).toBe(elA);
      expect(fsFromEl.fullscreenElement()).toBeNull(); // before fullscreenchange event

      // Dispatch fullscreenchange so all instances sync
      document.dispatchEvent(new Event('fullscreenchange'));
      expect(fsFromEl.isFullscreen()).toBe(true);
      expect(fsFromEl.fullscreenElement()).toBe(elA);
      expect(fsFromRef.isFullscreen()).toBe(false);
      expect(fsFromRef.fullscreenElement()).toBe(elA);

      // Switching signal target to ElementRef(elB) reactively updates scoped isFullscreen
      targetSig.set(new ElementRef(elB));
      expect(fsFromSig.isFullscreen()).toBe(false);

      // Entering fullscreen on elB via fsFromRef
      await fsFromRef.enter();
      document.dispatchEvent(new Event('fullscreenchange'));
      expect(fsFromRef.isFullscreen()).toBe(true);
      expect(fsFromSig.isFullscreen()).toBe(true);
      expect(fsFromEl.isFullscreen()).toBe(false);
      expect(fsFromEl.fullscreenElement()).toBe(elB);
    });
  });

  it('should isolate multi-element exit() and toggle() calls to the bound target', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const elA = document.createElement('div') as FullscreenElement;
    const elB = document.createElement('div') as FullscreenElement;
    elA.requestFullscreen = vi.fn().mockImplementation(async () => {
      setDocProp('fullscreenElement', elA);
    });
    elB.requestFullscreen = vi.fn().mockImplementation(async () => {
      setDocProp('fullscreenElement', elB);
    });

    await TestBed.runInInjectionContext(async () => {
      const fsA = injectFullscreen(elA);
      const fsB = injectFullscreen(elB);

      await fsA.enter();
      document.dispatchEvent(new Event('fullscreenchange'));

      expect(fsA.isFullscreen()).toBe(true);
      expect(fsB.isFullscreen()).toBe(false);

      // Calling exit() on fsB should NOT exit elA's fullscreen
      await fsB.exit();
      expect(exitFullscreenMock).not.toHaveBeenCalled();
      expect(fsA.isFullscreen()).toBe(true);

      // Calling toggle() on fsB enters fullscreen on elB because fsB is not fullscreen
      await fsB.toggle();
      expect(elB.requestFullscreen).toHaveBeenCalledTimes(1);
      document.dispatchEvent(new Event('fullscreenchange'));
      expect(fsB.isFullscreen()).toBe(true);
      expect(fsA.isFullscreen()).toBe(false);

      // Calling exit() on fsB now exits fullscreen
      await fsB.exit();
      expect(exitFullscreenMock).toHaveBeenCalledTimes(1);
      expect(fsB.isFullscreen()).toBe(false);
      expect(fsB.fullscreenElement()).toBeNull();
    });
  });

  it('should support ElementRef and Signal arguments in enter() and toggle()', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = document.createElement('div') as FullscreenElement;
    el.requestFullscreen = vi.fn().mockImplementation(async () => {
      setDocProp('fullscreenElement', el);
    });

    await TestBed.runInInjectionContext(async () => {
      const fs = injectFullscreen();

      // Passing a null signal to enter() returns early without fullscreening documentElement
      const nullSig = signal<Element | null>(null);
      await fs.enter(nullSig);
      expect(docElRequestFullscreenMock).not.toHaveBeenCalled();

      // Passing ElementRef to enter()
      await fs.enter(new ElementRef(el));
      expect(el.requestFullscreen).toHaveBeenCalledTimes(1);
      expect(fs.fullscreenElement()).toBe(el);

      await fs.exit();
      expect(fs.fullscreenElement()).toBeNull();

      // Passing Signal to toggle()
      const elSig = signal<Element | null>(el);
      await fs.toggle(elSig);
      expect(el.requestFullscreen).toHaveBeenCalledTimes(2);
      expect(fs.isFullscreen()).toBe(true);
    });
  });

  it('should support autoExit on destroy without unhandled rejections', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);

    // 1. autoExit: true exits fullscreen on destroy when active
    const elA = document.createElement('div') as FullscreenElement;
    elA.requestFullscreen = vi.fn().mockImplementation(async () => {
      setDocProp('fullscreenElement', elA);
    });
    const child1 = createEnvironmentInjector([], parent);
    const fs1 = injectFullscreen(elA, { injector: child1, autoExit: true });

    await fs1.enter();
    expect(fs1.isFullscreen()).toBe(true);

    child1.destroy();
    await Promise.resolve();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(1);

    // 2. autoExit: true does NOT exit another element's fullscreen
    const elB = document.createElement('div') as FullscreenElement;
    setDocProp('fullscreenElement', elB);
    const child2 = createEnvironmentInjector([], parent);
    injectFullscreen(elA, { injector: child2, autoExit: true });

    child2.destroy();
    await Promise.resolve();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(1);

    // 3. autoExit: false / omitted does NOT exit fullscreen on destroy
    setDocProp('fullscreenElement', elA);
    const child3 = createEnvironmentInjector([], parent);
    injectFullscreen(elA, { injector: child3 });

    child3.destroy();
    await Promise.resolve();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(1);

    // 4. Browser rejection during autoExit teardown is caught silently
    exitFullscreenMock.mockRejectedValueOnce(new Error('Document not active'));
    setDocProp('fullscreenElement', elA);
    const child4 = createEnvironmentInjector([], parent);
    injectFullscreen(elA, { injector: child4, autoExit: true });

    expect(() => child4.destroy()).not.toThrow();
    await Promise.resolve();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(2);
  });

  it('should support webkit prefix fallbacks and webkitfullscreenchange events', async () => {
    setDocProp('fullscreenEnabled', undefined);
    setDocProp('fullscreenElement', undefined);
    setDocProp('exitFullscreen', undefined);
    setDocProp('webkitFullscreenEnabled', true);
    setDocProp('webkitFullscreenElement', null);

    const webkitExitMock = vi.fn().mockImplementation(async () => {
      setDocProp('webkitFullscreenElement', null);
    });
    setDocProp('webkitExitFullscreen', webkitExitMock as unknown as () => Promise<void>);

    const webkitEl = document.createElement('div') as FullscreenElement;
    delete webkitEl.requestFullscreen;
    webkitEl.webkitRequestFullscreen = vi.fn().mockImplementation(async () => {
      setDocProp('webkitFullscreenElement', webkitEl);
    });

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const fs = injectFullscreen(webkitEl);
      expect(fs.isSupported()).toBe(true);
      expect(fs.isFullscreen()).toBe(false);

      await fs.enter();
      expect(webkitEl.webkitRequestFullscreen).toHaveBeenCalledTimes(1);
      expect(fs.isFullscreen()).toBe(true);
      expect(fs.fullscreenElement()).toBe(webkitEl);

      // Simulate external webkitfullscreenchange exit
      setDocProp('webkitFullscreenElement', null);
      document.dispatchEvent(new Event('webkitfullscreenchange'));
      expect(fs.isFullscreen()).toBe(false);
      expect(fs.fullscreenElement()).toBeNull();

      // Re-enter and exit via webkitExitFullscreen
      await fs.enter();
      await fs.exit();
      expect(webkitExitMock).toHaveBeenCalledTimes(1);
      expect(fs.isFullscreen()).toBe(false);
    });
  });

  it('should throw when enter() is called in an unsupported browser', async () => {
    setDocProp('fullscreenEnabled', false);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const fs = injectFullscreen();
      expect(fs.isSupported()).toBe(false);
      await expect(fs.enter()).rejects.toThrow('Fullscreen API not supported in this browser');
    });
  });

  it('should be SSR-safe on server platform', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const targetSig = signal<Element | null>(null);
    const fs = injectFullscreen(targetSig, { injector: child, autoExit: true });

    expect(fs.isSupported()).toBe(false);
    expect(fs.isFullscreen()).toBe(false);
    expect(fs.fullscreenElement()).toBeNull();
    await expect(fs.exit()).resolves.toBeUndefined();
    await expect(fs.enter()).rejects.toThrow('Fullscreen API not supported in this browser');

    expect(() => child.destroy()).not.toThrow();
  });
});
