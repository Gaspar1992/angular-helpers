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
    vi.useRealTimers();
    document.querySelectorAll('[data-live-announcer]').forEach((el) => el.remove());
  });

  it('creates a persistent sr-only role="status" container and announces messages', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const service = TestBed.inject(LiveAnnouncerService);

    const liveEl = document.querySelector('[data-live-announcer]') as HTMLElement | null;
    expect(liveEl).not.toBeNull();
    expect(liveEl?.getAttribute('role')).toBe('status');
    expect(liveEl?.getAttribute('aria-live')).toBe('polite');
    expect(liveEl?.getAttribute('aria-atomic')).toBe('true');

    service.announce('TypeScript code copied to clipboard');
    expect(liveEl?.textContent).toBe('');

    vi.advanceTimersByTime(60);
    expect(liveEl?.textContent).toBe('TypeScript code copied to clipboard');

    // Re-announcing identical text clears then re-populates
    service.announce('TypeScript code copied to clipboard');
    expect(liveEl?.textContent).toBe('');
    vi.advanceTimersByTime(60);
    expect(liveEl?.textContent).toBe('TypeScript code copied to clipboard');

    // Assertive announcement switches politeness
    service.announce('Critical error', 'assertive');
    vi.advanceTimersByTime(60);
    expect(liveEl?.getAttribute('aria-live')).toBe('assertive');
    expect(liveEl?.getAttribute('role')).toBe('alert');
    expect(liveEl?.textContent).toBe('Critical error');

    service.clear();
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
  });

  it('reuses existing live container, cancels pending timers on rapid calls, and cleans up on destroy', () => {
    const existing = document.createElement('div');
    existing.setAttribute('data-live-announcer', '');
    document.body.appendChild(existing);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const service = TestBed.inject(LiveAnnouncerService);

    expect(document.querySelectorAll('[data-live-announcer]').length).toBe(1);

    service.announce('First');
    service.announce('Second');
    vi.advanceTimersByTime(60);
    expect(existing.textContent).toBe('Second');

    service.ngOnDestroy();
    expect(document.querySelector('[data-live-announcer]')).toBeNull();
  });
});
