import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectLiveAnnouncer } from './inject-live-announcer';

describe('injectLiveAnnouncer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.querySelectorAll('[data-live-announcer]').forEach((el) => el.remove());
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    document.querySelectorAll('[data-live-announcer]').forEach((el) => el.remove());
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectLiveAnnouncer()).toThrow(/injectLiveAnnouncer/);
  });

  it('should return a safe no-op handle during SSR without touching the DOM', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const announcer = injectLiveAnnouncer();
      expect(announcer.lastMessage()).toBeNull();

      expect(() => announcer.announce('Saved')).not.toThrow();
      expect(announcer.lastMessage()).toBeNull();
      expect(document.querySelector('[data-live-announcer]')).toBeNull();

      expect(() => announcer.clear()).not.toThrow();
      expect(announcer.lastMessage()).toBeNull();
    });
  });

  it('should announce polite and assertive messages, update lastMessage, and clear', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const announcer = injectLiveAnnouncer();
      expect(announcer.lastMessage()).toBeNull();

      announcer.announce('Item saved');
      expect(announcer.lastMessage()).toBe('Item saved');

      const liveEl = document.querySelector('[data-live-announcer]') as HTMLElement | null;
      expect(liveEl).not.toBeNull();
      expect(liveEl?.getAttribute('aria-live')).toBe('polite');
      expect(liveEl?.getAttribute('role')).toBe('status');

      vi.advanceTimersByTime(60);
      expect(liveEl?.textContent).toBe('Item saved');

      announcer.announce('Connection lost', 'assertive');
      expect(announcer.lastMessage()).toBe('Connection lost');
      vi.advanceTimersByTime(60);
      expect(liveEl?.getAttribute('aria-live')).toBe('assertive');
      expect(liveEl?.getAttribute('role')).toBe('alert');
      expect(liveEl?.textContent).toBe('Connection lost');

      // Empty message is ignored
      announcer.announce('');
      expect(announcer.lastMessage()).toBe('Connection lost');

      announcer.clear();
      expect(announcer.lastMessage()).toBeNull();
      expect(liveEl?.textContent).toBe('');
    });
  });

  it('should respect defaultPoliteness option and custom injector with DestroyRef cleanup', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const announcer = injectLiveAnnouncer({
      injector: childInjector as Injector,
      defaultPoliteness: 'assertive',
    });

    announcer.announce('Alert default');
    expect(announcer.lastMessage()).toBe('Alert default');
    vi.advanceTimersByTime(60);

    const liveEl = document.querySelector('[data-live-announcer]') as HTMLElement | null;
    expect(liveEl?.getAttribute('aria-live')).toBe('assertive');
    expect(liveEl?.textContent).toBe('Alert default');

    childInjector.destroy();

    // Calls after destroy are safe no-ops
    announcer.announce('After destroy');
    expect(announcer.lastMessage()).toBe('Alert default');
    announcer.clear();
    expect(announcer.lastMessage()).toBe('Alert default');
  });
});
