/**
 * Tailwind CSS default responsive breakpoints (numeric pixel widths).
 *
 * @see https://tailwindcss.com/docs/responsive-design
 */
export const BREAKPOINTS_TAILWIND = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1536,
} as const;

/**
 * Bootstrap v5 default responsive breakpoints (numeric pixel widths).
 *
 * @see https://getbootstrap.com/docs/5.3/layout/breakpoints/
 */
export const BREAKPOINTS_BOOTSTRAP = {
  xs: 0,
  sm: 576,
  md: 768,
  lg: 992,
  xl: 1200,
  xxl: 1400,
} as const;

/**
 * Angular Material / CDK screen size breakpoints (numeric pixel widths).
 *
 * Matches Angular CDK `Breakpoints` screen size thresholds:
 * - `XSmall`: 0px – 599.9px
 * - `Small`: 600px – 959.9px
 * - `Medium`: 960px – 1279.9px
 * - `Large`: 1280px – 1919.9px
 * - `XLarge`: >= 1920px
 */
export const BREAKPOINTS_MATERIAL = {
  XSmall: 0,
  Small: 600,
  Medium: 960,
  Large: 1280,
  XLarge: 1920,
} as const;
