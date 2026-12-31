import {
  DestroyRef,
  inject,
  Injector,
  NgZone,
  PLATFORM_ID,
  signal,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  assertInjector,
  createPausable,
  type InjectorOptions,
  type Pausable,
  type PausableOptions,
  WINDOW,
} from '@angular-helpers/core';

import {
  type EventTargetInput,
  type InjectEventListenerOptions,
  injectEventListener,
} from './inject-event-listener';
import { isEditableEventTarget } from './keyboard-utils.internal';

/**
 * Default alias map used to normalize key and chord names in `injectMagicKeys`.
 */
const DEFAULT_MAGIC_KEYS_ALIAS_MAP: Readonly<Record<string, string>> = {
  ctrl: 'control',
  command: 'meta',
  cmd: 'meta',
  option: 'alt',
  opt: 'alt',
  esc: 'escape',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  space: ' ',
  spacebar: ' ',
  del: 'delete',
  return: 'enter',
};

const MODIFIER_KEYS = new Set(['control', 'shift', 'alt', 'meta', 'altgraph']);
const CHORD_SEPARATOR_PATTERN = /(?<=[^+_-])[+_-](?=.)/;

/**
 * Configuration options for `injectMagicKeys`.
 */
export interface MagicKeysOptions extends InjectorOptions, PausableOptions {
  /**
   * Event target to listen for `keydown` and `keyup` events on. Defaults to `WINDOW`.
   */
  target?: EventTargetInput;
  /**
   * Whether keyboard listeners are passive. Defaults to `true`.
   */
  passive?: boolean;
  /**
   * Custom alias mappings merged on top of the built-in aliases (such as `cmd` -> `meta`
   * and `esc` -> `escape`).
   */
  aliasMap?: Readonly<Record<string, string>>;
  /**
   * Ignore `keydown` events originating from editable elements (`INPUT`, `TEXTAREA`,
   * `SELECT`, or `contenteditable` subtrees). Defaults to `false`.
   */
  ignoreInputs?: boolean;
}

/**
 * Base lifecycle and state members exposed on `MagicKeysRef`.
 */
export interface MagicKeysBase extends Pausable {
  /** Readonly signal containing the set of currently pressed normalized key names. */
  readonly current: Signal<ReadonlySet<string>>;
}

/**
 * Proxy-backed reactive map returned by `injectMagicKeys`.
 *
 * Access any key or chord property (e.g. `keys['meta_k']`, `keys['ctrl_k']`,
 * `keys['shift_ctrl_a']`, `keys['escape']`) to obtain a cached `Signal<boolean>`.
 */
export type MagicKeysRef = MagicKeysBase & Readonly<Record<string, Signal<boolean>>>;

interface CachedKeySignalEntry {
  readonly parts: readonly string[];
  readonly sig: WritableSignal<boolean>;
  readonly readonlySig: Signal<boolean>;
}

function buildAliasMap(custom?: Readonly<Record<string, string>>): Record<string, string> {
  const merged: Record<string, string> = { ...DEFAULT_MAGIC_KEYS_ALIAS_MAP };
  if (custom) {
    for (const [alias, target] of Object.entries(custom)) {
      merged[alias.toLowerCase()] = target.toLowerCase();
    }
  }
  return merged;
}

function parseChordParts(prop: string, aliasMap: Readonly<Record<string, string>>): string[] {
  const lower = prop.toLowerCase();
  const rawParts = lower.length <= 1 ? [lower] : lower.split(CHORD_SEPARATOR_PATTERN);
  const normalized = new Set<string>();

  for (const part of rawParts) {
    const trimmed = part === ' ' ? ' ' : part.trim();
    if (!trimmed) {
      continue;
    }
    normalized.add(aliasMap[trimmed] ?? trimmed);
  }

  return Array.from(normalized).sort();
}

function isModifierCode(code: string): boolean {
  return (
    code.startsWith('control') ||
    code.startsWith('shift') ||
    code.startsWith('alt') ||
    code.startsWith('meta')
  );
}

/**
 * Tracks pressed keyboard keys and multi-key chords reactively via a Proxy-backed map of
 * cached `Signal<boolean>` entries and a `current: Signal<ReadonlySet<string>>`.
 *
 * Includes alias normalization (`cmd` -> `meta`, `esc` -> `escape`, `ctrl` -> `control`, etc.),
 * macOS `Meta` keyup cleanup for non-modifier keys, automatic reset on `window` `blur`/`focus`,
 * optional `ignoreInputs` filtering, and `Pausable` lifecycle controls.
 *
 * SSR-safe: returns inert signals and no-op `Pausable` controls on the server without accessing
 * `window` or `document`.
 */
export function injectMagicKeys(options?: MagicKeysOptions): MagicKeysRef {
  return assertInjector(injectMagicKeys, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const ngZone = inject(NgZone, { optional: true });
    const isBrowser = isPlatformBrowser(platformId);
    const aliasMap = buildAliasMap(options?.aliasMap);

    const activeKeys = new Set<string>();
    const activeCodes = new Set<string>();
    const currentSig = signal<ReadonlySet<string>>(new Set());
    const signalCache = new Map<string, CachedKeySignalEntry>();

    const isPartActive = (part: string): boolean => activeKeys.has(part) || activeCodes.has(part);

    const isEntryActive = (parts: readonly string[]): boolean =>
      parts.length > 0 && parts.every(isPartActive);

    const syncSignals = (): void => {
      currentSig.set(new Set(activeKeys));
      for (const entry of signalCache.values()) {
        entry.sig.set(isEntryActive(entry.parts));
      }
    };

    const syncSignalsInZone = (): void => {
      if (ngZone) {
        ngZone.run(syncSignals);
      } else {
        syncSignals();
      }
    };

    const resetKeys = (): void => {
      if (activeKeys.size === 0 && activeCodes.size === 0) {
        return;
      }
      activeKeys.clear();
      activeCodes.clear();
      syncSignalsInZone();
    };

    let controller: Pausable;

    if (!isBrowser) {
      controller = createPausable({
        enabled: false,
        immediate: options?.immediate,
        destroyRef,
        onStart: () => {},
      });
    } else {
      const injector = inject(Injector);
      const win = inject(WINDOW);
      const resolvedTarget: EventTargetInput = options?.target !== undefined ? options.target : win;
      const passive = options?.passive ?? true;
      const ignoreInputs = options?.ignoreInputs ?? false;

      const listenerOptions: InjectEventListenerOptions = {
        injector,
        passive,
        runOutsideAngular: true,
      };

      const onKeyDown = (event: KeyboardEvent): void => {
        if (ignoreInputs && isEditableEventTarget(event)) {
          return;
        }
        const key = event.key?.toLowerCase();
        const code = event.code?.toLowerCase();
        let changed = false;

        if (key && !activeKeys.has(key)) {
          activeKeys.add(key);
          changed = true;
        }
        if (code && !activeCodes.has(code)) {
          activeCodes.add(code);
          changed = true;
        }

        if (changed) {
          syncSignalsInZone();
        }
      };

      const onKeyUp = (event: KeyboardEvent): void => {
        const key = event.key?.toLowerCase();
        const code = event.code?.toLowerCase();
        let changed = false;

        if (key === 'meta') {
          // On macOS, keyup events for non-modifier keys are suppressed while Meta is held.
          for (const activeKey of Array.from(activeKeys)) {
            if (activeKey === 'meta' || !MODIFIER_KEYS.has(activeKey)) {
              activeKeys.delete(activeKey);
              changed = true;
            }
          }
          for (const activeCode of Array.from(activeCodes)) {
            if (activeCode.startsWith('meta') || !isModifierCode(activeCode)) {
              activeCodes.delete(activeCode);
              changed = true;
            }
          }
        } else {
          if (key && activeKeys.delete(key)) {
            changed = true;
          }
          if (code && activeCodes.delete(code)) {
            changed = true;
          }
        }

        if (changed) {
          syncSignalsInZone();
        }
      };

      controller = createPausable({
        enabled: true,
        immediate: options?.immediate,
        destroyRef,
        onStart: () => {
          const cleanups: (() => void)[] = [
            injectEventListener<KeyboardEvent>(
              resolvedTarget,
              'keydown',
              onKeyDown,
              listenerOptions,
            ),
            injectEventListener<KeyboardEvent>(resolvedTarget, 'keyup', onKeyUp, listenerOptions),
          ];

          if (win) {
            cleanups.push(
              injectEventListener(win, 'blur', resetKeys, {
                injector,
                passive: true,
                runOutsideAngular: true,
              }),
              injectEventListener(win, 'focus', resetKeys, {
                injector,
                passive: true,
                runOutsideAngular: true,
              }),
            );
          }

          return () => {
            for (const cleanup of cleanups) {
              cleanup();
            }
          };
        },
        onStop: resetKeys,
      });
    }

    const base: MagicKeysBase = {
      current: currentSig.asReadonly(),
      isActive: controller.isActive,
      pause: controller.pause,
      resume: controller.resume,
      stop: controller.stop,
    };

    const getOrCreateSignal = (prop: string): Signal<boolean> => {
      const parts = parseChordParts(prop, aliasMap);
      const cacheKey = parts.join('\0');
      let entry = signalCache.get(cacheKey);
      if (!entry) {
        const sig = signal<boolean>(isEntryActive(parts));
        entry = {
          parts,
          sig,
          readonlySig: sig.asReadonly(),
        };
        signalCache.set(cacheKey, entry);
      }
      return entry.readonlySig;
    };

    return new Proxy(base as MagicKeysRef, {
      get(target, prop, receiver) {
        if (typeof prop === 'symbol') {
          return Reflect.get(target, prop, receiver);
        }
        if (prop === 'then') {
          return undefined;
        }
        if (prop in base || prop in Object.prototype) {
          return Reflect.get(target, prop, receiver);
        }
        return getOrCreateSignal(prop);
      },
    });
  });
}
