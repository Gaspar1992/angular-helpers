import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LiveAnnouncerService } from './live-announcer.service';

describe('LiveAnnouncerService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.querySelectorAll('[data-live-announcer]').forEach((el) => el.remove());
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    document.querySelectorAll('[data-live-announcer]').forEach((el) => el.remove());
  });

  it('lazily creates a visually-hidden role="status" container and announces polite and assertive messages', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const service = TestBed.inject(LiveAnnouncerService);

    // Lazy creation: no element until first announce()
    expect(document.querySelector('[data-live-announcer]')).toBeNull();

    service.announce('TypeScript code copied to clipboard');

    const liveEl = document.querySelector('[data-live-announcer]') as HTMLElement | null;
    expect(liveEl).not.toBeNull();
    expect(liveEl?.getAttribute('role')).toBe('status');
    expect(liveEl?.getAttribute('aria-live')).toBe('polite');
    expect(liveEl?.getAttribute('aria-atomic')).toBe('true');
    expect(liveEl?.style.position).toBe('absolute');
    expect(liveEl?.style.width).toBe('1px');
    expect(liveEl?.style.height).toBe('1px');
    expect(liveEl?.style.overflow).toBe('hidden');
    expect(liveEl?.textContent).toBe('');

    vi.advanceTimersByTime(60);
    expect(liveEl?.textContent).toBe('TypeScript code copied to clipboard');

    // Re-announcing identical text clears then re-populates
    service.announce('TypeScript code copied to clipboard');
    expect(liveEl?.textContent).toBe('');
    vi.advanceTimersByTime(60);
    expect(liveEl?.textContent).toBe('TypeScript code copied to clipboard');

    // Assertive announcement switches politeness and role
    service.announce('Critical error', 'assertive');
    vi.advanceTimersByTime(60);
    expect(liveEl?.getAttribute('aria-live')).toBe('assertive');
    expect(liveEl?.getAttribute('role')).toBe('alert');
    expect(liveEl?.textContent).toBe('Critical error');

    // Switching back to polite restores status role
    service.announce('Back to normal', 'polite');
    vi.advanceTimersByTime(60);
    expect(liveEl?.getAttribute('aria-live')).toBe('polite');
    expect(liveEl?.getAttribute('role')).toBe('status');
    expect(liveEl?.textContent).toBe('Back to normal');

    service.clear();
    expect(liveEl?.textContent).toBe('');
  });

  it('cancels pending timers when clear() is called', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const service = TestBed.inject(LiveAnnouncerService);

    service.announce('Pending message');
    service.clear();
    vi.advanceTimersByTime(60);

    const liveEl = document.querySelector('[data-live-announcer]') as HTMLElement | null;
    expect(liveEl?.textContent).toBe('');
  });

  it('is a safe no-op on the server platform', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    const service = TestBed.inject(LiveAnnouncerService);

    expect(document.querySelector('[data-live-announcer]')).toBeNull();
    expect(() => service.announce('Server message')).not.toThrow();
    expect(() => service.clear()).not.toThrow();
    vi.advanceTimersByTime(60);
    expect(document.querySelector('[data-live-announcer]')).toBeNull();
  });

  it('reuses existing live container, cancels pending timers on rapid calls, and preserves external node on destroy', () => {
    const existing = document.createElement('div');
    existing.setAttribute('data-live-announcer', '');
    document.body.appendChild(existing);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const service = TestBed.inject(LiveAnnouncerService);

    service.announce('First');
    service.announce('Second');

    expect(document.querySelectorAll('[data-live-announcer]').length).toBe(1);
    expect(existing.getAttribute('aria-live')).toBe('polite');
    expect(existing.getAttribute('role')).toBe('status');
    expect(existing.getAttribute('aria-atomic')).toBe('true');

    vi.advanceTimersByTime(60);
    expect(existing.textContent).toBe('Second');

    // DestroyRef cleanup cancels pending timers without removing an externally-owned node
    service.announce('After destroy');
    TestBed.resetTestingModule();
    vi.advanceTimersByTime(60);
    expect(document.body.contains(existing)).toBe(true);
    expect(existing.textContent).toBe('');
  });

  it('removes an internally-created live region and cancels pending timers on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const service = TestBed.inject(LiveAnnouncerService);

    service.announce('Owned announcement');
    expect(document.querySelectorAll('[data-live-announcer]').length).toBe(1);

    TestBed.resetTestingModule();
    vi.advanceTimersByTime(60);
    expect(document.querySelector('[data-live-announcer]')).toBeNull();
  });
});
