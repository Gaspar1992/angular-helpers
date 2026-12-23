import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, afterEach } from 'vitest';
import { ApiVariantPreferenceService } from './api-variant-preference.service';

describe('ApiVariantPreferenceService', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    window.localStorage.clear();
  });

  it('defaults to null and persists variant selections to localStorage', () => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection()],
    });

    const service = TestBed.inject(ApiVariantPreferenceService);
    expect(service.preferred()).toBeNull();

    service.setVariant('fn');
    expect(service.preferred()).toBe('fn');
    expect(window.localStorage.getItem('ah-preferred-api-variant')).toBe('fn');

    service.setVariant('service');
    expect(service.preferred()).toBe('service');
    expect(window.localStorage.getItem('ah-preferred-api-variant')).toBe('service');
  });

  it('restores persisted variant preference from localStorage and ignores invalid values', () => {
    window.localStorage.setItem('ah-preferred-api-variant', 'fn');
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection()],
    });

    const service = TestBed.inject(ApiVariantPreferenceService);
    expect(service.preferred()).toBe('fn');

    TestBed.resetTestingModule();
    window.localStorage.setItem('ah-preferred-api-variant', 'invalid-variant');
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection()],
    });

    const fallbackService = TestBed.inject(ApiVariantPreferenceService);
    expect(fallbackService.preferred()).toBeNull();
  });

  it('returns null and skips localStorage access on the server platform', () => {
    window.localStorage.setItem('ah-preferred-api-variant', 'fn');
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: PLATFORM_ID, useValue: 'server' }],
    });

    const service = TestBed.inject(ApiVariantPreferenceService);
    expect(service.preferred()).toBeNull();

    service.setVariant('service');
    expect(service.preferred()).toBe('service');
    expect(window.localStorage.getItem('ah-preferred-api-variant')).toBe('fn');
  });
});
