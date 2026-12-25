import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { injectBreakpoints } from './inject-breakpoints';
import {
  BREAKPOINTS_BOOTSTRAP,
  BREAKPOINTS_MATERIAL,
  BREAKPOINTS_TAILWIND,
} from './breakpoints.presets';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

describe('injectBreakpoints', () => {
  let listeners: Record<string, ((event: MediaQueryListEvent) => void)[]> = {};
  let matchesValue: Record<string, boolean> = {};
  let matchMediaMock: ReturnType<typeof vi.fn>;

  const emitChange = (query: string, matches: boolean): void => {
    matchesValue[query] = matches;
    listeners[query]?.forEach((l) => l({ matches } as MediaQueryListEvent));
  };

  beforeEach(() => {
    listeners = {};
    matchesValue = {};

    matchMediaMock = vi.fn().mockImplementation((query: string) => {
      if (!listeners[query]) {
        listeners[query] = [];
      }
      return {
        matches: matchesValue[query] ?? false,
        media: query,
        onchange: null,
        addEventListener: vi
          .fn()
          .mockImplementation((_event: string, listener: (e: MediaQueryListEvent) => void) => {
            listeners[query].push(listener);
          }),
        removeEventListener: vi
          .fn()
          .mockImplementation((_event: string, listener: (e: MediaQueryListEvent) => void) => {
            listeners[query] = listeners[query].filter((l) => l !== listener);
          }),
        dispatchEvent: vi.fn(),
      };
    });

    vi.stubGlobal('matchMedia', matchMediaMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should throw an error when called outside an injection context', () => {
    expect(() => injectBreakpoints({ xl: '(min-width: 1200px)' })).toThrow(/injectBreakpoints/);
  });

  it('should return default values on server platform', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const breakpoints = injectBreakpoints(
        { xl: '(min-width: 1200px)', md: '(min-width: 768px)' },
        { defaultValues: { xl: false, md: true } },
      );
      expect(breakpoints.xl()).toBe(false);
      expect(breakpoints.md()).toBe(true);
    });
  });

  it('should track multiple queries and update reactively', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      matchesValue['(min-width: 1200px)'] = false;
      matchesValue['(min-width: 768px)'] = true;

      const breakpoints = injectBreakpoints({
        xl: '(min-width: 1200px)',
        md: '(min-width: 768px)',
      });

      expect(breakpoints.xl()).toBe(false);
      expect(breakpoints.md()).toBe(true);

      // Change xl query to match
      matchesValue['(min-width: 1200px)'] = true;
      listeners['(min-width: 1200px)']?.forEach((l) => l({ matches: true } as MediaQueryListEvent));

      expect(breakpoints.xl()).toBe(true);
      expect(breakpoints.md()).toBe(true);
    });
  });

  describe('presets', () => {
    it('should export expected numeric widths for Tailwind, Bootstrap, and Material presets', () => {
      expect(BREAKPOINTS_TAILWIND).toEqual({
        sm: 640,
        md: 768,
        lg: 1024,
        xl: 1280,
        '2xl': 1536,
      });

      expect(BREAKPOINTS_BOOTSTRAP).toEqual({
        xs: 0,
        sm: 576,
        md: 768,
        lg: 992,
        xl: 1200,
        xxl: 1400,
      });

      expect(BREAKPOINTS_MATERIAL).toEqual({
        XSmall: 0,
        Small: 600,
        Medium: 960,
        Large: 1280,
        XLarge: 1920,
      });
    });

    it('should throw an error naming injectBreakpoints when called outside injection context with a preset', () => {
      expect(() => injectBreakpoints(BREAKPOINTS_TAILWIND)).toThrow(/injectBreakpoints/);
    });
  });

  describe('numeric and unit-string threshold maps', () => {
    it('should generate exact inclusive/exclusive boundary media queries for numeric maps', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      TestBed.runInInjectionContext(() => {
        matchesValue['(min-width: 768px)'] = true;
        matchesValue['(min-width: 768.1px)'] = true;
        matchesValue['(max-width: 767.9px)'] = false;
        matchesValue['(max-width: 768px)'] = false;
        matchesValue['(min-width: 768px) and (max-width: 1023.9px)'] = true;

        const bp = injectBreakpoints({ sm: 640, md: 768, lg: 1024 });

        expect(bp.greaterOrEqual('md')()).toBe(true);
        expect(bp.greater('md')()).toBe(true);
        expect(bp.smaller('md')()).toBe(false);
        expect(bp.smallerOrEqual('md')()).toBe(false);
        expect(bp.between('md', 'lg')()).toBe(true);

        expect(matchMediaMock).toHaveBeenCalledWith('(min-width: 768px)');
        expect(matchMediaMock).toHaveBeenCalledWith('(min-width: 768.1px)');
        expect(matchMediaMock).toHaveBeenCalledWith('(max-width: 767.9px)');
        expect(matchMediaMock).toHaveBeenCalledWith('(max-width: 768px)');
        expect(matchMediaMock).toHaveBeenCalledWith('(min-width: 768px) and (max-width: 1023.9px)');

        // Reactive update on between('md', 'lg')
        emitChange('(min-width: 768px) and (max-width: 1023.9px)', false);
        expect(bp.between('md', 'lg')()).toBe(false);

        // Reactive update on smaller('md')
        emitChange('(max-width: 767.9px)', true);
        expect(bp.smaller('md')()).toBe(true);
      });
    });

    it('should support CSS length unit-string maps and mixed numeric/unit maps', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      TestBed.runInInjectionContext(() => {
        matchesValue['(min-width: 48rem)'] = true;
        matchesValue['(min-width: 48.1rem)'] = true;
        matchesValue['(max-width: 47.9rem)'] = false;
        matchesValue['(min-width: 40rem) and (max-width: 47.9rem)'] = false;

        const bp = injectBreakpoints({ sm: '40rem', md: '48rem', lg: 1024 });

        expect(bp.greaterOrEqual('md')()).toBe(true);
        expect(bp.greater('md')()).toBe(true);
        expect(bp.smaller('md')()).toBe(false);
        expect(bp.between('sm', 'md')()).toBe(false);

        expect(matchMediaMock).toHaveBeenCalledWith('(min-width: 48rem)');
        expect(matchMediaMock).toHaveBeenCalledWith('(min-width: 48.1rem)');
        expect(matchMediaMock).toHaveBeenCalledWith('(max-width: 47.9rem)');
        expect(matchMediaMock).toHaveBeenCalledWith('(min-width: 40rem) and (max-width: 47.9rem)');
      });
    });

    it('should cache reactive helper signals and allow calling helpers outside original injection context', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const bp = TestBed.runInInjectionContext(() => injectBreakpoints(BREAKPOINTS_TAILWIND));

      // Called outside injection context using captured injector
      const md1 = bp.greaterOrEqual('md');
      const md2 = bp.greaterOrEqual('md');
      expect(md1).toBe(md2);
      expect(bp.md).toBe(md1);

      const range1 = bp.between('md', 'lg');
      const range2 = bp.between('md', 'lg');
      expect(range1).toBe(range2);
    });
  });

  describe('synchronous check helpers', () => {
    it('should evaluate all five synchronous checks via matchMedia in browser', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      TestBed.runInInjectionContext(() => {
        matchesValue['(min-width: 768.1px)'] = true;
        matchesValue['(min-width: 768px)'] = true;
        matchesValue['(max-width: 1023.9px)'] = true;
        matchesValue['(max-width: 1024px)'] = true;
        matchesValue['(min-width: 768px) and (max-width: 1023.9px)'] = true;

        const bp = injectBreakpoints(BREAKPOINTS_TAILWIND);

        expect(bp.isGreater('md')).toBe(true);
        expect(bp.isGreaterOrEqual('md')).toBe(true);
        expect(bp.isSmaller('lg')).toBe(true);
        expect(bp.isSmallerOrEqual('lg')).toBe(true);
        expect(bp.isInBetween('md', 'lg')).toBe(true);

        matchesValue['(min-width: 768px) and (max-width: 1023.9px)'] = false;
        expect(bp.isInBetween('md', 'lg')).toBe(false);
      });
    });
  });

  describe('strategy, current(), and active()', () => {
    it('should derive current() and active() in ascending width order for min-width strategy', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      TestBed.runInInjectionContext(() => {
        matchesValue['(min-width: 640px)'] = true;
        matchesValue['(min-width: 768px)'] = true;
        matchesValue['(min-width: 1024px)'] = false;

        // Intentionally unsorted key order
        const bp = injectBreakpoints({ lg: 1024, sm: 640, md: 768 });
        const current = bp.current();
        const active = bp.active();

        expect(current()).toEqual(['sm', 'md']);
        expect(active()).toBe('md');

        // Grow viewport past lg
        emitChange('(min-width: 1024px)', true);
        expect(current()).toEqual(['sm', 'md', 'lg']);
        expect(active()).toBe('lg');

        // Shrink below all breakpoints
        emitChange('(min-width: 640px)', false);
        emitChange('(min-width: 768px)', false);
        emitChange('(min-width: 1024px)', false);
        expect(current()).toEqual([]);
        expect(active()).toBe('');
      });
    });

    it('should support max-width strategy for shortcuts, current(), and active()', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      TestBed.runInInjectionContext(() => {
        matchesValue['(max-width: 640px)'] = false;
        matchesValue['(max-width: 768px)'] = true;
        matchesValue['(max-width: 1024px)'] = true;

        const bp = injectBreakpoints({ lg: 1024, sm: 640, md: 768 }, { strategy: 'max-width' });

        expect(bp.sm()).toBe(false);
        expect(bp.md()).toBe(true);
        expect(bp.lg()).toBe(true);
        expect(bp.current()()).toEqual(['md', 'lg']);
        expect(bp.active()()).toBe('md');

        // Shrink viewport to <= 640px
        emitChange('(max-width: 640px)', true);
        expect(bp.current()()).toEqual(['sm', 'md', 'lg']);
        expect(bp.active()()).toBe('sm');

        // Grow viewport above all breakpoints
        emitChange('(max-width: 640px)', false);
        emitChange('(max-width: 768px)', false);
        emitChange('(max-width: 1024px)', false);
        expect(bp.current()()).toEqual([]);
        expect(bp.active()()).toBe('');
      });
    });
  });

  describe('server-side rendering (ssrWidth)', () => {
    it('should deterministically evaluate all signals, sync checks, current(), and active() against ssrWidth', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      TestBed.runInInjectionContext(() => {
        const bp = injectBreakpoints(BREAKPOINTS_TAILWIND, { ssrWidth: 1024 });

        // Shortcut signals (min-width strategy)
        expect(bp.sm()).toBe(true);
        expect(bp.md()).toBe(true);
        expect(bp.lg()).toBe(true);
        expect(bp.xl()).toBe(false);
        expect(bp['2xl']()).toBe(false);

        // Reactive helpers
        expect(bp.greaterOrEqual('lg')()).toBe(true);
        expect(bp.greater('lg')()).toBe(false);
        expect(bp.greater('md')()).toBe(true);
        expect(bp.smallerOrEqual('lg')()).toBe(true);
        expect(bp.smaller('lg')()).toBe(false);
        expect(bp.smaller('xl')()).toBe(true);
        expect(bp.between('md', 'lg')()).toBe(false);
        expect(bp.between('lg', 'xl')()).toBe(true);

        // Synchronous helpers
        expect(bp.isGreaterOrEqual('lg')).toBe(true);
        expect(bp.isGreater('lg')).toBe(false);
        expect(bp.isGreater('md')).toBe(true);
        expect(bp.isSmallerOrEqual('lg')).toBe(true);
        expect(bp.isSmaller('lg')).toBe(false);
        expect(bp.isSmaller('xl')).toBe(true);
        expect(bp.isInBetween('md', 'lg')).toBe(false);
        expect(bp.isInBetween('lg', 'xl')).toBe(true);

        // Derived current() and active()
        expect(bp.current()()).toEqual(['sm', 'md', 'lg']);
        expect(bp.active()()).toBe('lg');
      });
    });

    it('should evaluate ssrWidth with max-width strategy, Material preset, and rem units', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      TestBed.runInInjectionContext(() => {
        const maxBp = injectBreakpoints(BREAKPOINTS_TAILWIND, {
          strategy: 'max-width',
          ssrWidth: 800,
        });
        expect(maxBp.sm()).toBe(false);
        expect(maxBp.md()).toBe(false);
        expect(maxBp.lg()).toBe(true);
        expect(maxBp.current()()).toEqual(['lg', 'xl', '2xl']);
        expect(maxBp.active()()).toBe('lg');

        const materialBp = injectBreakpoints(BREAKPOINTS_MATERIAL, { ssrWidth: 400 });
        expect(materialBp.XSmall()).toBe(true);
        expect(materialBp.Small()).toBe(false);
        expect(materialBp.between('XSmall', 'Small')()).toBe(true);
        expect(materialBp.active()()).toBe('XSmall');

        const bootstrapBp = injectBreakpoints(BREAKPOINTS_BOOTSTRAP, { ssrWidth: 1200 });
        expect(bootstrapBp.active()()).toBe('xl');

        const remBp = injectBreakpoints(
          { sm: '40rem', md: '48rem', lg: '64rem' },
          { ssrWidth: 800 },
        );
        expect(remBp.sm()).toBe(true);
        expect(remBp.md()).toBe(true);
        expect(remBp.lg()).toBe(false);
        expect(remBp.active()()).toBe('md');
      });
    });

    it('should return false for synchronous checks on server when ssrWidth is omitted', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      TestBed.runInInjectionContext(() => {
        const bp = injectBreakpoints(BREAKPOINTS_TAILWIND);
        expect(bp.isGreater('md')).toBe(false);
        expect(bp.isGreaterOrEqual('md')).toBe(false);
        expect(bp.isSmaller('md')).toBe(false);
        expect(bp.isSmallerOrEqual('md')).toBe(false);
        expect(bp.isInBetween('md', 'lg')).toBe(false);
        expect(bp.current()()).toEqual([]);
        expect(bp.active()()).toBe('');
      });
    });
  });

  describe('reserved key collision guard', () => {
    it('should reject reserved BreakpointsRef method names at compile time and runtime', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      TestBed.runInInjectionContext(() => {
        expect(() =>
          // @ts-expect-error reserved BreakpointsRef key 'greater' must be rejected
          injectBreakpoints({ greater: 640, md: 768 }),
        ).toThrow(/collides with a reserved BreakpointsRef property/);
      });
    });
  });

  describe('CSS length parsing safety', () => {
    it('should parse decimal CSS lengths and handle long repeated-digit inputs in linear time', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      TestBed.runInInjectionContext(() => {
        const decimalBp = injectBreakpoints({ tiny: '.5rem', half: '40.5rem' } as const, {
          ssrWidth: 650,
        });
        expect(decimalBp.tiny()).toBe(true);
        expect(decimalBp.half()).toBe(true);

        const pathological = `${'0'.repeat(40_000)}!`;
        const start = performance.now();
        const rawBp = injectBreakpoints({ custom: pathological });
        const elapsedMs = performance.now() - start;

        expect(rawBp.custom()).toBe(false);
        expect(elapsedMs).toBeLessThan(100);
      });
    });
  });
});
