import { computed, inject, Injector, PLATFORM_ID, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, WINDOW } from '@angular-helpers/core';
import { injectMediaQuery } from './inject-media-query';

/** Strategy used by breakpoint shortcut signals and `active()`. */
export type BreakpointsStrategy = 'min-width' | 'max-width';

/** Supported CSS length units for threshold breakpoint definitions. */
export type BreakpointUnit =
  | 'px'
  | 'em'
  | 'rem'
  | 'vw'
  | 'vh'
  | 'vmin'
  | 'vmax'
  | 'ch'
  | 'ex'
  | 'cm'
  | 'mm'
  | 'in'
  | 'pt'
  | 'pc';

/** A numeric pixel width or CSS length string (e.g. `768`, `'768px'`, `'48rem'`). */
export type BreakpointValue = number | `${number}${BreakpointUnit}`;

/** Reserved method names on `BreakpointsRef` that cannot be used as threshold breakpoint keys. */
export type ReservedBreakpointKey =
  | 'greater'
  | 'greaterOrEqual'
  | 'smaller'
  | 'smallerOrEqual'
  | 'between'
  | 'isGreater'
  | 'isGreaterOrEqual'
  | 'isSmaller'
  | 'isSmallerOrEqual'
  | 'isInBetween'
  | 'current'
  | 'active';

/** Threshold breakpoint map rejecting keys that collide with `BreakpointsRef` methods. */
export type BreakpointsMap<K extends string> = Readonly<Record<K, BreakpointValue>> &
  Partial<Record<Extract<K, ReservedBreakpointKey>, never>>;

export interface BreakpointsOptions<K extends string = string> extends InjectorOptions {
  /** Fallback values on SSR when using raw CSS query maps (or threshold maps without `ssrWidth`). */
  defaultValues?: Partial<Record<K, boolean>>;
  /**
   * Media query strategy for shortcut signals (`bp[key]`) and `active()`.
   * - `'min-width'` (default): mobile-first (`bp[key]` matches `>= key`, `active()` returns largest match).
   * - `'max-width'`: desktop-first (`bp[key]` matches `<= key`, `active()` returns smallest match).
   */
  strategy?: BreakpointsStrategy;
  /** Viewport width in pixels used to deterministically evaluate breakpoints on the server (SSR). */
  ssrWidth?: number;
}

/** Reactive and synchronous responsive breakpoint helpers returned for threshold maps. */
export type BreakpointsRef<K extends string> = Record<K, Signal<boolean>> & {
  /** Signal that is `true` when viewport width is strictly greater than breakpoint `k` (`> k`). */
  greater(k: K): Signal<boolean>;
  /** Signal that is `true` when viewport width is greater than or equal to breakpoint `k` (`>= k`). */
  greaterOrEqual(k: K): Signal<boolean>;
  /** Signal that is `true` when viewport width is strictly smaller than breakpoint `k` (`< k`). */
  smaller(k: K): Signal<boolean>;
  /** Signal that is `true` when viewport width is smaller than or equal to breakpoint `k` (`<= k`). */
  smallerOrEqual(k: K): Signal<boolean>;
  /** Signal that is `true` when viewport width is at least `a` and strictly less than `b` (`a <= w < b`). */
  between(a: K, b: K): Signal<boolean>;
  /** Synchronous check for whether viewport width is strictly greater than breakpoint `k` (`> k`). */
  isGreater(k: K): boolean;
  /** Synchronous check for whether viewport width is greater than or equal to breakpoint `k` (`>= k`). */
  isGreaterOrEqual(k: K): boolean;
  /** Synchronous check for whether viewport width is strictly smaller than breakpoint `k` (`< k`). */
  isSmaller(k: K): boolean;
  /** Synchronous check for whether viewport width is smaller than or equal to breakpoint `k` (`<= k`). */
  isSmallerOrEqual(k: K): boolean;
  /** Synchronous check for whether viewport width is at least `a` and strictly less than `b` (`a <= w < b`). */
  isInBetween(a: K, b: K): boolean;
  /** Reactive signal of all currently matching breakpoint keys in ascending width order. */
  current(): Signal<K[]>;
  /** Reactive signal of the active breakpoint key (or `''` when none match). */
  active(): Signal<K | ''>;
};

const CSS_LENGTH_RE =
  /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|em|rem|vw|vh|vmin|vmax|ch|ex|cm|mm|in|pt|pc)$/i;

const RESERVED_KEYS: ReadonlySet<string> = new Set<ReservedBreakpointKey>([
  'greater',
  'greaterOrEqual',
  'smaller',
  'smallerOrEqual',
  'between',
  'isGreater',
  'isGreaterOrEqual',
  'isSmaller',
  'isSmallerOrEqual',
  'isInBetween',
  'current',
  'active',
]);

const BOUNDARY_DELTA = 0.1;

function isThresholdValue(value: BreakpointValue | string): value is BreakpointValue {
  return typeof value === 'number' || CSS_LENGTH_RE.test(value.trim());
}

function isThresholdMap<K extends string>(
  breakpoints: Readonly<Record<K, BreakpointValue | string>>,
  options?: BreakpointsOptions<K>,
): breakpoints is Readonly<Record<K, BreakpointValue>> {
  const keys = Object.keys(breakpoints) as K[];
  if (keys.length === 0) {
    return options?.strategy !== undefined || options?.ssrWidth !== undefined;
  }
  return keys.every((key) => isThresholdValue(breakpoints[key]));
}

function roundBoundary(value: number): number {
  return Number(value.toFixed(4));
}

function formatCssValue(value: BreakpointValue, delta?: number): string {
  if (typeof value === 'number') {
    const adjusted = delta !== undefined ? roundBoundary(value + delta) : value;
    return `${adjusted}px`;
  }

  const trimmed = value.trim();
  if (delta === undefined) {
    return trimmed;
  }

  const match = CSS_LENGTH_RE.exec(trimmed);
  if (!match) {
    return trimmed;
  }

  const numeric = Number(match[1]);
  const unit = match[2];
  return `${roundBoundary(numeric + delta)}${unit}`;
}

function toPixels(value: BreakpointValue): number {
  if (typeof value === 'number') {
    return value;
  }

  const match = CSS_LENGTH_RE.exec(value.trim());
  if (!match) {
    return 0;
  }

  const numeric = Number(match[1]);
  const unit = match[2].toLowerCase();

  switch (unit) {
    case 'px':
      return numeric;
    case 'rem':
    case 'em':
      return numeric * 16;
    case 'ch':
    case 'ex':
      return numeric * 8;
    case 'in':
      return numeric * 96;
    case 'cm':
      return numeric * (96 / 2.54);
    case 'mm':
      return numeric * (96 / 25.4);
    case 'pt':
      return numeric * (96 / 72);
    case 'pc':
      return numeric * 16;
    default:
      return numeric;
  }
}

/**
 * Combines responsive breakpoint definitions into reactive signals and range helpers.
 *
 * - Pass a numeric or CSS length map (e.g. `BREAKPOINTS_TAILWIND` or `{ sm: 640, md: '48rem' }`)
 *   to receive a `BreakpointsRef<K>` with shortcut signals, reactive helpers (`greater`,
 *   `greaterOrEqual`, `smaller`, `smallerOrEqual`, `between`), synchronous checks (`isGreater`,
 *   `isGreaterOrEqual`, `isSmaller`, `isSmallerOrEqual`, `isInBetween`), `current()`, `active()`,
 *   `strategy`, and deterministic `ssrWidth` evaluation.
 * - Pass a raw CSS media query string map (e.g. `{ xl: '(min-width: 1200px)' }`) to receive
 *   a flat `Record<K, Signal<boolean>>`.
 *
 * Layers directly on top of `injectMediaQuery`.
 */
export function injectBreakpoints<K extends string>(
  breakpoints: BreakpointsMap<K>,
  options?: BreakpointsOptions<K>,
): BreakpointsRef<K>;
export function injectBreakpoints<K extends string>(
  breakpoints: Record<K, string>,
  options?: BreakpointsOptions<K>,
): Record<K, Signal<boolean>>;
export function injectBreakpoints<K extends string>(
  breakpoints: Readonly<Record<K, BreakpointValue | string>>,
  options?: BreakpointsOptions<K>,
): BreakpointsRef<K> | Record<K, Signal<boolean>> {
  return assertInjector(injectBreakpoints, options?.injector, () => {
    const resolvedInjector = inject(Injector);

    if (!isThresholdMap(breakpoints, options)) {
      const result = {} as Record<K, Signal<boolean>>;

      for (const key of Object.keys(breakpoints) as K[]) {
        const query = breakpoints[key] as string;
        const defaultValue = options?.defaultValues?.[key];
        result[key] = injectMediaQuery(query, { defaultValue, injector: resolvedInjector });
      }

      return result;
    }

    const keys = Object.keys(breakpoints) as K[];
    for (const key of keys) {
      if (RESERVED_KEYS.has(key)) {
        throw new Error(
          `injectBreakpoints: Breakpoint key "${key}" collides with a reserved BreakpointsRef property.`,
        );
      }
    }

    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const isBrowser = isPlatformBrowser(platformId);
    const supportsMatchMedia = isBrowser && !!win && 'matchMedia' in win;
    const strategy: BreakpointsStrategy = options?.strategy ?? 'min-width';
    const ssrWidth = options?.ssrWidth;

    const queryCache = new Map<string, Signal<boolean>>();

    const getQuerySignal = (query: string, defaultValue: boolean): Signal<boolean> => {
      const cached = queryCache.get(query);
      if (cached) {
        return cached;
      }
      const sig = injectMediaQuery(query, { defaultValue, injector: resolvedInjector });
      queryCache.set(query, sig);
      return sig;
    };

    const matchSync = (query: string, ssrEval: () => boolean): boolean => {
      if (supportsMatchMedia) {
        return win!.matchMedia(query).matches;
      }
      return ssrWidth !== undefined ? ssrEval() : false;
    };

    const greater = (k: K): Signal<boolean> => {
      const query = `(min-width: ${formatCssValue(breakpoints[k], BOUNDARY_DELTA)})`;
      const defaultValue = ssrWidth !== undefined ? ssrWidth > toPixels(breakpoints[k]) : false;
      return getQuerySignal(query, defaultValue);
    };

    const greaterOrEqual = (k: K): Signal<boolean> => {
      const query = `(min-width: ${formatCssValue(breakpoints[k])})`;
      const defaultValue =
        ssrWidth !== undefined
          ? ssrWidth >= toPixels(breakpoints[k])
          : (options?.defaultValues?.[k] ?? false);
      return getQuerySignal(query, defaultValue);
    };

    const smaller = (k: K): Signal<boolean> => {
      const query = `(max-width: ${formatCssValue(breakpoints[k], -BOUNDARY_DELTA)})`;
      const defaultValue = ssrWidth !== undefined ? ssrWidth < toPixels(breakpoints[k]) : false;
      return getQuerySignal(query, defaultValue);
    };

    const smallerOrEqual = (k: K): Signal<boolean> => {
      const query = `(max-width: ${formatCssValue(breakpoints[k])})`;
      const defaultValue =
        ssrWidth !== undefined
          ? ssrWidth <= toPixels(breakpoints[k])
          : (options?.defaultValues?.[k] ?? false);
      return getQuerySignal(query, defaultValue);
    };

    const between = (a: K, b: K): Signal<boolean> => {
      const query = `(min-width: ${formatCssValue(breakpoints[a])}) and (max-width: ${formatCssValue(breakpoints[b], -BOUNDARY_DELTA)})`;
      const defaultValue =
        ssrWidth !== undefined
          ? ssrWidth >= toPixels(breakpoints[a]) && ssrWidth < toPixels(breakpoints[b])
          : false;
      return getQuerySignal(query, defaultValue);
    };

    const isGreater = (k: K): boolean =>
      matchSync(
        `(min-width: ${formatCssValue(breakpoints[k], BOUNDARY_DELTA)})`,
        () => ssrWidth! > toPixels(breakpoints[k]),
      );

    const isGreaterOrEqual = (k: K): boolean =>
      matchSync(
        `(min-width: ${formatCssValue(breakpoints[k])})`,
        () => ssrWidth! >= toPixels(breakpoints[k]),
      );

    const isSmaller = (k: K): boolean =>
      matchSync(
        `(max-width: ${formatCssValue(breakpoints[k], -BOUNDARY_DELTA)})`,
        () => ssrWidth! < toPixels(breakpoints[k]),
      );

    const isSmallerOrEqual = (k: K): boolean =>
      matchSync(
        `(max-width: ${formatCssValue(breakpoints[k])})`,
        () => ssrWidth! <= toPixels(breakpoints[k]),
      );

    const isInBetween = (a: K, b: K): boolean =>
      matchSync(
        `(min-width: ${formatCssValue(breakpoints[a])}) and (max-width: ${formatCssValue(breakpoints[b], -BOUNDARY_DELTA)})`,
        () => ssrWidth! >= toPixels(breakpoints[a]) && ssrWidth! < toPixels(breakpoints[b]),
      );

    const shortcuts = {} as Record<K, Signal<boolean>>;
    for (const key of keys) {
      shortcuts[key] = strategy === 'min-width' ? greaterOrEqual(key) : smallerOrEqual(key);
    }

    const sortedKeys = [...keys].sort(
      (a, b) => toPixels(breakpoints[a]) - toPixels(breakpoints[b]),
    );

    const currentSignal: Signal<K[]> = computed(() => sortedKeys.filter((key) => shortcuts[key]()));

    const activeSignal: Signal<K | ''> = computed(() => {
      const matched = currentSignal();
      if (matched.length === 0) {
        return '';
      }
      return strategy === 'min-width' ? matched[matched.length - 1] : matched[0];
    });

    const ref = {
      ...shortcuts,
      greater,
      greaterOrEqual,
      smaller,
      smallerOrEqual,
      between,
      isGreater,
      isGreaterOrEqual,
      isSmaller,
      isSmallerOrEqual,
      isInBetween,
      current: () => currentSignal,
      active: () => activeSignal,
    } as BreakpointsRef<K>;

    return ref;
  });
}
