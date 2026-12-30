import { DOCUMENT, Injectable, InjectionToken, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  DEFAULT_ALLOWED_ATTRIBUTES,
  DEFAULT_ALLOWED_TAGS,
  sanitizeHtmlString,
  sanitizeUrlAttributesInSubtree,
  sanitizeUrlString,
} from '../internal/validators-core';

export interface SanitizerConfig {
  allowedTags?: string[];
  allowedAttributes?: Record<string, string[]>;
  enableDefaultTrustedTypesPolicy?: boolean;
  allowedScriptOrigins?: string[];
}

export interface TrustedHTML {
  toString(): string;
}

export interface TrustedScript {
  toString(): string;
}

export interface TrustedScriptURL {
  toString(): string;
}

export interface TrustedTypePolicyOptions {
  createHTML?: (input: string) => string;
  createScript?: (input: string) => string;
  createScriptURL?: (input: string) => string;
}

export interface TrustedTypePolicy {
  readonly name?: string;
  createHTML(input: string): TrustedHTML | string;
  createScript?(input: string): TrustedScript | string;
  createScriptURL?(input: string): TrustedScriptURL | string;
}

interface TrustedTypePolicyFactory {
  createPolicy(policyName: string, policyOptions?: TrustedTypePolicyOptions): TrustedTypePolicy;
}

interface W3CSanitizerElement {
  name: string;
  attributes?: string[];
}

interface W3CSanitizerConfig {
  elements: W3CSanitizerElement[];
  attributes: string[];
}

interface LegacySanitizerConfig {
  allowElements: string[];
  allowAttributes: Record<string, string[]>;
}

interface LegacySanitizer {
  sanitizeToString?(input: string): string;
}

interface ElementWithSetHTML extends Omit<HTMLElement, 'setHTML'> {
  setHTML(input: string, options?: { sanitizer?: W3CSanitizerConfig }): void;
}

interface WindowWithSanitizerApis extends Omit<Window, 'trustedTypes' | 'Sanitizer'> {
  trustedTypes?: TrustedTypePolicyFactory;
  __ttPolicies?: Map<string, TrustedTypePolicy>;
  Sanitizer?: new (config: LegacySanitizerConfig) => LegacySanitizer;
}

export const SANITIZER_CONFIG = new InjectionToken<SanitizerConfig>('SANITIZER_CONFIG');

/**
 * Service for structured input sanitization to defend against XSS, URL injection, and unsafe HTML.
 *
 * This service is defense-in-depth and DOES NOT replace a Content Security Policy (CSP).
 * Always configure a proper CSP alongside using this service.
 *
 * Delegates to shared pure helpers in `internal/validators-core` so Signal Forms and Reactive Forms
 * validators share the exact same sanitization logic.
 *
 * @example
 * const clean = sanitizer.sanitizeHtml('<b>Hello</b><script>alert(1)</script>');
 * // → '<b>Hello</b>'
 *
 * @example
 * const url = sanitizer.sanitizeUrl('javascript:alert(1)');
 * // → null
 */
@Injectable()
export class InputSanitizerService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly document = inject(DOCUMENT, { optional: true });

  private readonly allowedTags: readonly string[];
  private readonly allowedAttributes: Readonly<Record<string, readonly string[]>>;
  private readonly allowedScriptOrigins: ReadonlySet<string>;
  private readonly trustedTypesPolicy?: TrustedTypePolicy;
  private nativeSanitizerConfig?: W3CSanitizerConfig;
  private legacySanitizerConfig?: LegacySanitizerConfig;
  private legacySanitizer?: LegacySanitizer;
  private legacySanitizerCtor?: WindowWithSanitizerApis['Sanitizer'];
  private scratchDiv?: HTMLElement;

  constructor() {
    const config = inject(SANITIZER_CONFIG, { optional: true }) ?? {};
    this.allowedTags = config.allowedTags ?? DEFAULT_ALLOWED_TAGS;
    this.allowedAttributes = config.allowedAttributes ?? DEFAULT_ALLOWED_ATTRIBUTES;
    this.allowedScriptOrigins = this.normalizeAllowedScriptOrigins(config.allowedScriptOrigins);

    const win =
      typeof window !== 'undefined' ? (window as unknown as WindowWithSanitizerApis) : undefined;
    if (win?.trustedTypes) {
      const tt = win.trustedTypes;
      const policyName = config.enableDefaultTrustedTypesPolicy
        ? 'default'
        : '@angular-helpers/security';

      const globalTtPolicies = win.__ttPolicies ?? new Map<string, TrustedTypePolicy>();
      win.__ttPolicies = globalTtPolicies;

      if (globalTtPolicies.has(policyName)) {
        this.trustedTypesPolicy = globalTtPolicies.get(policyName);
      } else {
        try {
          const policyOptions: TrustedTypePolicyOptions = {
            createHTML: (input: string) => {
              return sanitizeHtmlString(input, {
                allowedTags: this.allowedTags,
                allowedAttributes: this.allowedAttributes,
                document: this.document ?? undefined,
              });
            },
          };

          if (policyName === 'default') {
            policyOptions.createScript = () => {
              throw new TypeError(
                'TrustedTypes default policy: dynamic script evaluation is blocked by @angular-helpers/security',
              );
            };
            policyOptions.createScriptURL = (input: string) => {
              return this.validateScriptUrl(input);
            };
          }

          this.trustedTypesPolicy = tt.createPolicy(policyName, policyOptions);
          globalTtPolicies.set(policyName, this.trustedTypesPolicy);
        } catch {
          // Fallback if policy creation fails or policy already exists
        }
      }
    }
  }

  /**
   * Returns true when HTML sanitization can operate via browser DOMParser
   * or an injected Angular DOCUMENT (including SSR).
   */
  isSupported(): boolean {
    const hasBrowserDomParser =
      isPlatformBrowser(this.platformId) && typeof DOMParser !== 'undefined';
    const hasInjectedDocument =
      typeof this.document?.implementation?.createHTMLDocument === 'function';
    return hasBrowserDomParser || hasInjectedDocument;
  }

  /**
   * Parses and sanitizes an HTML string, keeping only allowed tags and attributes.
   * Leverages the native browser Sanitizer API (e.g. Element.prototype.setHTML) if available
   * on browser platforms, falling back to a DOMParser or injected Document allowlist sanitizer
   * on unsupported browsers and SSR.
   *
   * @throws {Error} When neither browser DOMParser nor a usable injected Document is available.
   */
  sanitizeHtml(input: string): string {
    if (!this.isSupported()) {
      throw new Error(
        'sanitizeHtml requires a browser environment or an injected Document (DOMParser unavailable)',
      );
    }

    if (isPlatformBrowser(this.platformId)) {
      // 1. Try native Element.prototype.setHTML (modern W3C Sanitizer API)
      if (typeof Element !== 'undefined' && 'setHTML' in Element.prototype) {
        let tempDiv: ElementWithSetHTML | undefined;
        try {
          tempDiv = this.getScratchDiv() as unknown as ElementWithSetHTML;
          const config = this.getNativeSanitizerConfig();
          tempDiv.setHTML(input, { sanitizer: config });
          sanitizeUrlAttributesInSubtree(
            tempDiv as unknown as HTMLElement,
            this.document ?? undefined,
          );
          return tempDiv.innerHTML;
        } catch {
          // Fallback on error
        } finally {
          if (tempDiv) {
            tempDiv.innerHTML = '';
          }
        }
      }

      // 2. Try older Sanitizer API spec draft (implemented in some legacy Chrome versions)
      const win =
        typeof window !== 'undefined' ? (window as unknown as WindowWithSanitizerApis) : undefined;
      if (win?.Sanitizer !== undefined) {
        let tempDiv: HTMLElement | undefined;
        try {
          const sanitizer = this.getLegacySanitizer(win.Sanitizer);
          if (typeof sanitizer.sanitizeToString === 'function') {
            tempDiv = this.getScratchDiv();
            tempDiv.innerHTML = sanitizer.sanitizeToString(input);
            sanitizeUrlAttributesInSubtree(tempDiv, this.document ?? undefined);
            return tempDiv.innerHTML;
          }
        } catch {
          // Fallback on error
        } finally {
          if (tempDiv) {
            tempDiv.innerHTML = '';
          }
        }
      }
    }

    // 3. Fallback to DOMParser or injected Document allowlist sanitizer
    return sanitizeHtmlString(input, {
      allowedTags: this.allowedTags,
      allowedAttributes: this.allowedAttributes,
      document: this.document ?? undefined,
    });
  }

  private getScratchDiv(): HTMLElement {
    if (!this.scratchDiv) {
      const doc = this.document ?? document;
      this.scratchDiv = doc.createElement('div');
    }
    return this.scratchDiv;
  }

  private getNativeSanitizerConfig(): W3CSanitizerConfig {
    if (!this.nativeSanitizerConfig) {
      this.nativeSanitizerConfig = this.buildNativeSanitizerConfig();
    }
    return this.nativeSanitizerConfig;
  }

  private getLegacySanitizerConfig(): LegacySanitizerConfig {
    if (!this.legacySanitizerConfig) {
      this.legacySanitizerConfig = this.buildLegacySanitizerConfig();
    }
    return this.legacySanitizerConfig;
  }

  private getLegacySanitizer(
    SanitizerCtor: NonNullable<WindowWithSanitizerApis['Sanitizer']>,
  ): LegacySanitizer {
    if (!this.legacySanitizer || this.legacySanitizerCtor !== SanitizerCtor) {
      const config = this.getLegacySanitizerConfig();
      this.legacySanitizer = new SanitizerCtor(config);
      this.legacySanitizerCtor = SanitizerCtor;
    }
    return this.legacySanitizer;
  }

  private buildNativeSanitizerConfig(): W3CSanitizerConfig {
    const seen = new Set<string>();
    const elements: W3CSanitizerElement[] = [];

    for (const tag of this.allowedTags) {
      const name = tag.toLowerCase();
      if (seen.has(name)) continue;
      seen.add(name);

      const attrs = this.allowedAttributes[tag] ?? this.allowedAttributes[name];
      if (attrs && attrs.length > 0) {
        elements.push({ name, attributes: Array.from(new Set(attrs)) });
      } else {
        elements.push({ name });
      }
    }

    return {
      elements,
      attributes: [],
    };
  }

  private buildLegacySanitizerConfig(): LegacySanitizerConfig {
    const allowElements = Array.from(new Set(this.allowedTags.map((tag) => tag.toLowerCase())));
    const allowedTagSet = new Set(allowElements);
    const allowAttributes: Record<string, string[]> = {};

    for (const [tag, attrs] of Object.entries(this.allowedAttributes)) {
      const tagName = tag.toLowerCase();
      if (!allowedTagSet.has(tagName)) continue;

      for (const attr of attrs) {
        if (!allowAttributes[attr]) {
          allowAttributes[attr] = [];
        }
        if (!allowAttributes[attr].includes(tagName)) {
          allowAttributes[attr].push(tagName);
        }
      }
    }

    return {
      allowElements,
      allowAttributes,
    };
  }

  private normalizeAllowedScriptOrigins(origins?: readonly string[]): Set<string> {
    const normalized = new Set<string>();
    if (!origins) return normalized;

    for (const origin of origins) {
      try {
        const parsed = new URL(origin);
        if (parsed.protocol === 'https:' && parsed.origin !== 'null') {
          normalized.add(parsed.origin);
        }
      } catch {
        // Ignore malformed origin entries
      }
    }

    return normalized;
  }

  private validateScriptUrl(input: string): string {
    if (!input || !input.trim()) {
      throw new TypeError(
        'TrustedTypes default policy: unsafe script URL blocked by @angular-helpers/security',
      );
    }

    const rawOrigin = typeof window !== 'undefined' ? window.location?.origin : undefined;
    const currentOrigin = rawOrigin && rawOrigin !== 'null' ? rawOrigin : undefined;

    let parsed: URL;
    try {
      parsed = currentOrigin ? new URL(input, currentOrigin) : new URL(input);
    } catch {
      throw new TypeError(
        'TrustedTypes default policy: unsafe script URL blocked by @angular-helpers/security',
      );
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new TypeError(
        'TrustedTypes default policy: unsafe script URL blocked by @angular-helpers/security',
      );
    }

    const isSameOrigin = currentOrigin !== undefined && parsed.origin === currentOrigin;
    if (isSameOrigin) {
      return parsed.toString();
    }

    if (parsed.protocol === 'https:' && this.allowedScriptOrigins.has(parsed.origin)) {
      return parsed.toString();
    }

    throw new TypeError(
      'TrustedTypes default policy: untrusted script URL origin blocked by @angular-helpers/security',
    );
  }

  /**
   * Returns a TrustedHTML object if a Trusted Types policy is available,
   * otherwise returns the sanitized HTML string.
   */
  getTrustedHtml(input: string): TrustedHTML | string {
    if (this.trustedTypesPolicy) {
      return this.trustedTypesPolicy.createHTML(input);
    }
    return this.sanitizeHtml(input);
  }

  /**
   * Validates and normalizes a URL string.
   * Returns the normalized URL only for `http:` and `https:` schemes.
   * Returns `null` for `javascript:`, `data:`, `vbscript:`, relative URLs, or malformed input.
   */
  sanitizeUrl(input: string): string | null {
    return sanitizeUrlString(input);
  }

  /**
   * Escapes HTML special characters for safe text interpolation.
   * Use this when inserting user content into HTML text nodes or attributes.
   */
  escapeHtml(input: string): string {
    if (!input) return '';

    return input
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#x27;');
  }

  /**
   * Safely parses a JSON string. Returns the parsed value on success, `null` on any error.
   * Does NOT use `eval` or `Function` — uses JSON.parse only.
   */
  sanitizeJson(input: string): unknown | null {
    if (!input) return null;

    try {
      return JSON.parse(input);
    } catch {
      return null;
    }
  }
}
