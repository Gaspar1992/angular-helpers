import {
  computed,
  inject,
  InjectionToken,
  signal,
  untracked,
  type Provider,
  type Signal,
} from '@angular/core';
import { injectPlatform, type InjectorOptions } from '@angular-helpers/core';
import {
  FormArray,
  FormGroup,
  FormResetEvent,
  FormSubmittedEvent,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { withControlEvents } from './form-signal.internal';

/**
 * Visibility filter controlling which validation errors are included in
 * {@link formErrorSummarySignal}.
 *
 * - `'all'`: include every active validation error (default).
 * - `'touched'`: include errors only on controls where `control.touched` is `true`.
 * - `'dirty'`: include errors only on controls where `control.dirty` is `true`.
 * - `'submitted'`: include errors only after the form has been submitted (and before reset).
 */
export type FormErrorVisibility = 'all' | 'touched' | 'dirty' | 'submitted';

/**
 * Contextual metadata passed to message resolvers and custom formatters.
 */
export interface FormErrorMessageContext {
  /** Dot-separated path to the control (e.g. `'address.zip'`, `'items.0.name'`, or `''` for root). */
  readonly path: string;
  /** Ordered path segments from the root control to the failing control. */
  readonly segments: readonly (string | number)[];
  /** Validation error key from `control.errors` (e.g. `'required'`, `'minlength'`). */
  readonly key: string;
  /** Raw validation error payload associated with `key`. */
  readonly error: unknown;
  /** Human-readable field label resolved from `labels` or humanized from `segments`. */
  readonly label: string;
  /** Reference to the failing `AbstractControl`. */
  readonly control: AbstractControl;
}

/**
 * Static error message string or formatter function for a specific error key.
 */
export type FormErrorMessageResolver = string | ((context: FormErrorMessageContext) => string);

/**
 * Map of error keys (or `'<path>.<key>'` overrides) to message strings or resolver functions.
 */
export type FormErrorMessageMap = Readonly<Record<string, FormErrorMessageResolver>>;

/**
 * Custom message formatter evaluated before local, injected, and default message maps.
 * Return `null` or `undefined` to fall back to the next message source.
 */
export type FormErrorMessageFormatter = (
  context: FormErrorMessageContext,
) => string | null | undefined;

/**
 * Structured validation error entry emitted by {@link formErrorSummarySignal}.
 */
export interface FormErrorSummaryEntry {
  /** Dot-separated path to the control (empty string `''` for the root control itself). */
  readonly path: string;
  /** Ordered path segments from the root control to the failing control. */
  readonly segments: readonly (string | number)[];
  /** Validation error key from `control.errors`. */
  readonly key: string;
  /** Raw validation error payload associated with `key`. */
  readonly error: unknown;
  /** Resolved human-readable message suitable for WCAG 2.2 3.3.1 / 3.3.3 error summaries. */
  readonly message: string;
  /** Resolved human-readable field label. */
  readonly label: string;
  /** Whether the failing control is currently touched. */
  readonly touched: boolean;
  /** Whether the failing control is currently dirty. */
  readonly dirty: boolean;
  /** Reference to the failing `AbstractControl`. */
  readonly control: AbstractControl;
}

/**
 * Configuration options for {@link formErrorSummarySignal}.
 */
export interface FormErrorSummaryOptions extends InjectorOptions {
  /**
   * Controls when errors appear in the summary. Accepts a static mode or a reactive signal.
   * Defaults to `'all'`.
   */
  readonly visibility?: FormErrorVisibility | Signal<FormErrorVisibility>;
  /**
   * When `true`, traverses disabled controls and includes their errors if present.
   * Defaults to `false` (disabled controls are skipped).
   */
  readonly includeDisabled?: boolean;
  /**
   * Local error message overrides keyed by `'<path>.<key>'` or `'<key>'`.
   * Takes precedence over {@link FORM_ERROR_MESSAGES} and built-in defaults.
   */
  readonly messages?: FormErrorMessageMap;
  /**
   * Optional custom formatter called for every error entry. Returning `null` or `undefined`
   * falls back to local `messages`, {@link FORM_ERROR_MESSAGES}, and built-in defaults.
   */
  readonly formatMessage?: FormErrorMessageFormatter;
  /**
   * Optional map of control paths (e.g. `'address.zip'`) to human-readable field labels
   * used in default and custom messages.
   */
  readonly labels?: Readonly<Record<string, string>>;
  /**
   * Optional external signal indicating whether the form has been submitted.
   * Combined with automatic `FormSubmittedEvent` / `FormResetEvent` tracking.
   */
  readonly submitted?: Signal<boolean>;
  /**
   * Optional custom DOM element resolver used by `focusControl()` and `focusFirstError()`.
   */
  readonly resolveElement?: (path: string, document: Document) => HTMLElement | null;
}

/**
 * Readonly signal bundle and SSR-safe focus helpers returned by {@link formErrorSummarySignal}.
 */
export interface FormErrorSummarySignal {
  /** Deterministically ordered list of active validation error entries. */
  readonly errors: Signal<readonly FormErrorSummaryEntry[]>;
  /** Total number of active validation error entries. */
  readonly count: Signal<number>;
  /** Whether at least one validation error entry is active. */
  readonly hasErrors: Signal<boolean>;
  /** First active validation error entry, or `null` when none are active. */
  readonly firstError: Signal<FormErrorSummaryEntry | null>;
  /** Number of `FormResetEvent` emissions observed on the root control. */
  readonly resetCount: Signal<number>;
  /** Number of `FormSubmittedEvent` emissions observed on the root control. */
  readonly submittedCount: Signal<number>;
  /** Whether the form is currently in a submitted state. */
  readonly submitted: Signal<boolean>;
  /**
   * Focuses the DOM element associated with the given control path, element ID, or error entry.
   * Returns `true` if an element was focused, or `false` on SSR or if no matching element exists.
   */
  focusControl(target: string | FormErrorSummaryEntry, options?: FocusOptions): boolean;
  /**
   * Focuses the DOM element associated with the first active error entry.
   * Returns `true` if an element was focused, or `false` on SSR or when there are no errors.
   */
  focusFirstError(options?: FocusOptions): boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function humanizeSegment(segment: string | number): string {
  if (typeof segment === 'number') {
    return `Item ${segment + 1}`;
  }
  const spaced = segment
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!spaced) {
    return 'This field';
  }
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

function resolveLabel(
  path: string,
  segments: readonly (string | number)[],
  labels: Readonly<Record<string, string>> | undefined,
): string {
  if (labels && Object.prototype.hasOwnProperty.call(labels, path)) {
    return labels[path];
  }
  if (segments.length === 0) {
    return 'This form';
  }
  return humanizeSegment(segments[segments.length - 1]);
}

const DEFAULT_FORM_ERROR_MESSAGES: FormErrorMessageMap = {
  required: ({ label }) => `${label} is required. Enter a value to continue.`,
  requiredTrue: ({ label }) => `${label} must be checked to continue.`,
  email: ({ label }) => `${label} must be a valid email address (for example, name@example.com).`,
  minlength: ({ label, error }) => {
    if (isRecord(error) && typeof error['requiredLength'] === 'number') {
      const actual =
        typeof error['actualLength'] === 'number' ? ` (currently ${error['actualLength']})` : '';
      return `${label} must be at least ${error['requiredLength']} characters${actual}.`;
    }
    return `${label} is too short. Enter more characters.`;
  },
  maxlength: ({ label, error }) => {
    if (isRecord(error) && typeof error['requiredLength'] === 'number') {
      const actual =
        typeof error['actualLength'] === 'number' ? ` (currently ${error['actualLength']})` : '';
      return `${label} must be no more than ${error['requiredLength']} characters${actual}.`;
    }
    return `${label} is too long. Shorten the value.`;
  },
  min: ({ label, error }) => {
    if (isRecord(error) && typeof error['min'] === 'number') {
      return `${label} must be at least ${error['min']}.`;
    }
    return `${label} is below the minimum allowed value.`;
  },
  max: ({ label, error }) => {
    if (isRecord(error) && typeof error['max'] === 'number') {
      return `${label} must be no more than ${error['max']}.`;
    }
    return `${label} exceeds the maximum allowed value.`;
  },
  pattern: ({ label }) =>
    `${label} does not match the required format. Check the value and try again.`,
};

/**
 * Injection token providing global error message templates for {@link formErrorSummarySignal}.
 */
export const FORM_ERROR_MESSAGES = new InjectionToken<FormErrorMessageMap>('FORM_ERROR_MESSAGES', {
  factory: () => ({ ...DEFAULT_FORM_ERROR_MESSAGES }),
});

/**
 * Configures global validation error messages for {@link formErrorSummarySignal}
 * within the current Angular injector hierarchy (root, route, or component level).
 */
export function provideFormErrorMessages(messages: FormErrorMessageMap): Provider {
  return {
    provide: FORM_ERROR_MESSAGES,
    useValue: messages,
  };
}

function lookupMessage(
  map: FormErrorMessageMap | null | undefined,
  context: FormErrorMessageContext,
): string | undefined {
  if (!map) {
    return undefined;
  }
  const pathKey = context.path ? `${context.path}.${context.key}` : context.key;
  const resolver =
    (Object.prototype.hasOwnProperty.call(map, pathKey) ? map[pathKey] : undefined) ??
    (Object.prototype.hasOwnProperty.call(map, context.key) ? map[context.key] : undefined);

  if (typeof resolver === 'string') {
    return resolver;
  }
  if (typeof resolver === 'function') {
    return resolver(context);
  }
  return undefined;
}

function resolveErrorMessage(
  context: FormErrorMessageContext,
  localMessages: FormErrorMessageMap | undefined,
  globalMessages: FormErrorMessageMap | null,
  formatMessage: FormErrorMessageFormatter | undefined,
): string {
  if (formatMessage) {
    const formatted = formatMessage(context);
    if (typeof formatted === 'string') {
      return formatted;
    }
  }

  const fromLocal = lookupMessage(localMessages, context);
  if (fromLocal !== undefined) {
    return fromLocal;
  }

  const fromGlobal = lookupMessage(globalMessages, context);
  if (fromGlobal !== undefined) {
    return fromGlobal;
  }

  const fromDefault = lookupMessage(DEFAULT_FORM_ERROR_MESSAGES, context);
  if (fromDefault !== undefined) {
    return fromDefault;
  }

  if (typeof context.error === 'string' && context.error.trim().length > 0) {
    return context.error;
  }

  if (
    isRecord(context.error) &&
    typeof context.error['message'] === 'string' &&
    context.error['message'].trim().length > 0
  ) {
    return context.error['message'];
  }

  return `${context.label} is invalid (${context.key}). Please review and correct this value.`;
}

function matchesVisibility(
  control: AbstractControl,
  visibility: FormErrorVisibility,
  isSubmitted: boolean,
): boolean {
  switch (visibility) {
    case 'touched':
      return control.touched;
    case 'dirty':
      return control.dirty;
    case 'submitted':
      return isSubmitted;
    case 'all':
    default:
      return true;
  }
}

function escapeAttributeValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function findControlElement(doc: Document, target: string): HTMLElement | null {
  if (!target) {
    return null;
  }

  const byId = doc.getElementById(target);
  if (byId) {
    return byId;
  }

  if (target.includes('.')) {
    const byHyphenId = doc.getElementById(target.replaceAll('.', '-'));
    if (byHyphenId) {
      return byHyphenId;
    }
  }

  const escapedTarget = escapeAttributeValue(target);
  const directSelectors = [
    `[data-control-path="${escapedTarget}"]`,
    `[name="${escapedTarget}"]`,
    `[formcontrolname="${escapedTarget}"]`,
  ];

  for (const selector of directSelectors) {
    const el = doc.querySelector<HTMLElement>(selector);
    if (el) {
      return el;
    }
  }

  if (target.includes('.')) {
    const parts = target.split('.');
    const leaf = escapeAttributeValue(parts[parts.length - 1]);
    const containerSelectors = parts
      .slice(0, -1)
      .map((part) => {
        const escaped = escapeAttributeValue(part);
        return `:is([formgroupname="${escaped}"], [formarrayname="${escaped}"])`;
      })
      .join(' ');

    if (containerSelectors) {
      try {
        const scoped = doc.querySelector<HTMLElement>(
          `${containerSelectors} [formcontrolname="${leaf}"]`,
        );
        if (scoped) {
          return scoped;
        }
      } catch {
        // Fallback for DOM implementations without :is() support
      }
    }

    const leafEl = doc.querySelector<HTMLElement>(`[formcontrolname="${leaf}"]`);
    if (leafEl) {
      return leafEl;
    }
  }

  return null;
}

/**
 * Recursively traverses an Angular `AbstractControl`, `FormGroup`, `FormArray`, or `FormRecord`
 * tree through a single `control.events` subscription and emits a deterministic, WCAG 2.2
 * (3.3.1 & 3.3.3) compliant validation error summary with SSR-safe focus helpers.
 */
export function formErrorSummarySignal(
  control: AbstractControl,
  options?: FormErrorSummaryOptions,
): FormErrorSummarySignal {
  return withControlEvents(formErrorSummarySignal, control, options?.injector, (subscribe) => {
    const platform = injectPlatform();
    const globalMessages = inject(FORM_ERROR_MESSAGES, { optional: true });
    const includeDisabled = options?.includeDisabled === true;
    const visibilityOption = options?.visibility ?? 'all';

    const revision = signal(0);
    const resetCount = signal(0);
    const submittedCount = signal(0);
    const internalSubmitted = signal(false);

    subscribe((event) => {
      if (event instanceof FormResetEvent) {
        internalSubmitted.set(false);
        resetCount.update((count) => count + 1);
      } else if (event instanceof FormSubmittedEvent) {
        internalSubmitted.set(true);
        submittedCount.update((count) => count + 1);
      }
      revision.update((count) => count + 1);
    });

    const submitted = computed(
      () => internalSubmitted() || (options?.submitted ? options.submitted() : false),
    );

    const errors = computed<readonly FormErrorSummaryEntry[]>(() => {
      // Establish reactive dependency on control.events updates
      revision();

      const visibility: FormErrorVisibility =
        typeof visibilityOption === 'function' ? visibilityOption() : visibilityOption;
      const isSubmitted = submitted();
      const entries: FormErrorSummaryEntry[] = [];

      const visit = (
        current: AbstractControl,
        path: string,
        segments: readonly (string | number)[],
      ): void => {
        if (!includeDisabled && current.disabled) {
          return;
        }

        const controlErrors: ValidationErrors | null = current.errors;
        if (controlErrors && matchesVisibility(current, visibility, isSubmitted)) {
          const label = resolveLabel(path, segments, options?.labels);
          for (const key of Object.keys(controlErrors)) {
            const error = controlErrors[key];
            const context: FormErrorMessageContext = {
              path,
              segments,
              key,
              error,
              label,
              control: current,
            };
            const message = resolveErrorMessage(
              context,
              options?.messages,
              globalMessages,
              options?.formatMessage,
            );
            entries.push({
              path,
              segments,
              key,
              error,
              message,
              label,
              touched: current.touched,
              dirty: current.dirty,
              control: current,
            });
          }
        }

        if (current instanceof FormArray) {
          const children = current.controls;
          for (let index = 0; index < children.length; index++) {
            const childPath = path ? `${path}.${index}` : `${index}`;
            visit(children[index], childPath, [...segments, index]);
          }
        } else if (current instanceof FormGroup) {
          const children = current.controls;
          for (const key of Object.keys(children)) {
            const child = children[key];
            if (child) {
              const childPath = path ? `${path}.${key}` : key;
              visit(child, childPath, [...segments, key]);
            }
          }
        }
      };

      visit(control, '', []);
      return entries;
    });

    const count = computed(() => errors().length);
    const hasErrors = computed(() => count() > 0);
    const firstError = computed<FormErrorSummaryEntry | null>(() => errors()[0] ?? null);

    const focusControl = (
      target: string | FormErrorSummaryEntry,
      focusOptions?: FocusOptions,
    ): boolean => {
      if (!platform.isBrowser || !platform.document) {
        return false;
      }

      const targetPath = typeof target === 'string' ? target : target.path;
      const element = options?.resolveElement
        ? options.resolveElement(targetPath, platform.document)
        : findControlElement(platform.document, targetPath);

      if (element && typeof element.focus === 'function') {
        element.focus(focusOptions);
        return true;
      }

      return false;
    };

    const focusFirstError = (focusOptions?: FocusOptions): boolean => {
      const first = untracked(firstError);
      if (!first) {
        return false;
      }
      return focusControl(first.path, focusOptions);
    };

    return {
      errors,
      count,
      hasErrors,
      firstError,
      resetCount: resetCount.asReadonly(),
      submittedCount: submittedCount.asReadonly(),
      submitted,
      focusControl,
      focusFirstError,
    };
  });
}
