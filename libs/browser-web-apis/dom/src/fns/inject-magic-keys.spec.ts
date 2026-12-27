import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { describe, it, expect, vi, afterEach } from 'vitest';

import { injectMagicKeys } from './inject-magic-keys';

describe('injectMagicKeys', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context without an explicit injector', () => {
    expect(() => injectMagicKeys()).toThrow(/injectMagicKeys/);
  });

  it('should track single keys, multi-key chords, and current active key set', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const keys = injectMagicKeys();

      expect(keys.isActive()).toBe(true);
      expect(keys.current().size).toBe(0);
      expect(keys['shift']()).toBe(false);
      expect(keys['shift_ctrl_a']()).toBe(false);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control' }));
      expect(keys['shift']()).toBe(true);
      expect(keys['control']()).toBe(true);
      expect(keys['ctrl']()).toBe(true);
      expect(keys['shift_ctrl_a']()).toBe(false);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'A' }));
      expect(keys['a']()).toBe(true);
      expect(keys['shift_ctrl_a']()).toBe(true);
      expect(keys['Ctrl+Shift+A']()).toBe(true);
      expect(keys.current().has('shift')).toBe(true);
      expect(keys.current().has('control')).toBe(true);
      expect(keys.current().has('a')).toBe(true);

      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'a' }));
      expect(keys['a']()).toBe(false);
      expect(keys['shift_ctrl_a']()).toBe(false);
      expect(keys['shift']()).toBe(true);

      keys.stop();
    });
  });

  it('should cache one signal per normalized key or chord across repeated accesses', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const keys = injectMagicKeys();

      const metaK1 = keys['meta_k'];
      const metaK2 = keys['meta_k'];
      const cmdK = keys['cmd_k'];
      const plusForm = keys['Meta+K'];

      expect(metaK1).toBe(metaK2);
      expect(metaK1).toBe(cmdK);
      expect(metaK1).toBe(plusForm);

      const esc1 = keys['esc'];
      const escape1 = keys['escape'];
      expect(esc1).toBe(escape1);

      keys.stop();
    });
  });

  it('should resolve built-in and custom aliases including cmd, esc, ctrl, option, and space', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const keys = injectMagicKeys({
        aliasMap: {
          confirm: 'enter',
        },
      });

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(keys['esc']()).toBe(true);
      expect(keys['escape']()).toBe(true);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }));
      expect(keys['cmd_k']()).toBe(true);
      expect(keys['command_k']()).toBe(true);
      expect(keys['meta_k']()).toBe(true);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
      expect(keys['space']()).toBe(true);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(keys['confirm']()).toBe(true);

      keys.stop();
    });
  });

  it('should clean up non-modifier keys on macOS Meta keyup while preserving other held modifiers', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const keys = injectMagicKeys();

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK' }));

      expect(keys['meta_k']()).toBe(true);
      expect(keys['shift']()).toBe(true);
      expect(keys['k']()).toBe(true);

      // macOS releases Meta without firing keyup for 'k'
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Meta' }));

      expect(keys['meta']()).toBe(false);
      expect(keys['k']()).toBe(false);
      expect(keys['keyk']()).toBe(false);
      expect(keys['meta_k']()).toBe(false);
      expect(keys['shift']()).toBe(true);
      expect(keys.current().has('shift')).toBe(true);
      expect(keys.current().has('k')).toBe(false);

      keys.stop();
    });
  });

  it('should reset all pressed keys on window blur and focus', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const keys = injectMagicKeys();

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }));
      expect(keys['ctrl_k']()).toBe(true);

      window.dispatchEvent(new Event('blur'));
      expect(keys['ctrl_k']()).toBe(false);
      expect(keys['control']()).toBe(false);
      expect(keys.current().size).toBe(0);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      expect(keys['a']()).toBe(true);

      window.dispatchEvent(new Event('focus'));
      expect(keys['a']()).toBe(false);
      expect(keys.current().size).toBe(0);

      keys.stop();
    });
  });

  it('should ignore keydown events from editable inputs when ignoreInputs is true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const keys = injectMagicKeys({ ignoreInputs: true });
      const input = document.createElement('input');
      document.body.appendChild(input);

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
      expect(keys['k']()).toBe(false);
      expect(keys.current().size).toBe(0);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }));
      expect(keys['k']()).toBe(true);

      keys.stop();
      input.remove();
    });
  });

  it('should support Pausable pause(), resume(), stop(), and DestroyRef cleanup', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const keys = runInInjectionContext(child, () => injectMagicKeys({ immediate: false }));

    expect(keys.isActive()).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(keys['a']()).toBe(false);

    keys.resume();
    expect(keys.isActive()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(keys['a']()).toBe(true);

    // Pause clears held keys and stops tracking
    keys.pause();
    expect(keys.isActive()).toBe(false);
    expect(keys['a']()).toBe(false);
    expect(keys.current().size).toBe(0);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    expect(keys['b']()).toBe(false);

    keys.resume();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    expect(keys['b']()).toBe(true);

    child.destroy();
    expect(keys.isActive()).toBe(false);
    expect(keys['b']()).toBe(false);

    // Idempotent stop and resume after destroy
    keys.stop();
    keys.stop();
    keys.resume();
    expect(keys.isActive()).toBe(false);
  });

  it('should not be treated as a thenable and should work with explicit injector', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(Injector);
    const keys = injectMagicKeys({ injector });

    expect((keys as unknown as { then?: unknown }).then).toBeUndefined();
    keys.stop();
  });

  it('should be SSR-safe and return inert signals without touching window or document', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addWindowSpy = vi.spyOn(window, 'addEventListener');
    const addDocSpy = vi.spyOn(document, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const keys = injectMagicKeys();

      expect(keys.isActive()).toBe(false);
      expect(keys.current().size).toBe(0);
      expect(keys['meta_k']()).toBe(false);
      expect(keys['meta_k']).toBe(keys['cmd_k']);
      expect(addWindowSpy).not.toHaveBeenCalled();
      expect(addDocSpy).not.toHaveBeenCalled();

      keys.resume();
      expect(keys.isActive()).toBe(false);
      keys.pause();
      keys.stop();
    });
  });
});
