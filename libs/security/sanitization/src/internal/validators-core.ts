/**
 * Internal validator helpers shared by both Reactive Forms validators
 * (`SecurityValidators`) and Signal Forms validators (`@angular-helpers/security/signal-forms`).
 *
 * All helpers in this module are pure and side-effect free. Browser-only helpers
 * (those using DOMParser) are clearly marked and throw when called outside a browser.
 *
 * This module is INTERNAL — not part of the public API surface.
 */

export type PasswordScore = 0 | 1 | 2 | 3 | 4;

export type PasswordLabel = 'very-weak' | 'weak' | 'fair' | 'strong' | 'very-strong';

export interface PasswordAssessment {
  score: PasswordScore;
  label: PasswordLabel;
  entropy: number;
  feedback: string[];
}

const COMMON_PASSWORDS = new Set([
  'password',
  '123456',
  'qwerty',
  'letmein',
  'admin',
  'welcome',
  '111111',
  'abc123',
  'monkey',
  'master',
  'login',
  'pass',
]);

const ALPHA_SEQUENCES = 'abcdefghijklmnopqrstuvwxyz';
const DIGIT_SEQUENCES = '0123456789';
const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

const SCORE_LABELS: Record<PasswordScore, PasswordLabel> = {
  0: 'very-weak',
  1: 'weak',
  2: 'fair',
  3: 'strong',
  4: 'very-strong',
};

/**
 * Entropy-based password assessment. Pure function — safe to call outside Angular context.
 *
 * Thresholds (bits of entropy):
 * - 0 (very-weak):  < 28
 * - 1 (weak):       28–35
 * - 2 (fair):       36–49
 * - 3 (strong):     50–69
 * - 4 (very-strong): ≥ 70
 */
export function assessPasswordStrength(password: string): PasswordAssessment {
  if (!password) {
    return {
      score: 0,
      label: 'very-weak',
      entropy: 0,
      feedback: ['Password cannot be empty'],
    };
  }

  const feedback: string[] = [];
  const chars = [...password];
  const length = chars.length;

  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSymbol = /[!@#$%^&*()\-_=+[\]{}|;:'",.<>/?\\`~]/.test(password);
  const hasExtended = chars.some((c) => c.codePointAt(0)! > 127);

  let poolSize = 0;
  if (hasLower) poolSize += 26;
  if (hasUpper) poolSize += 26;
  if (hasDigit) poolSize += 10;
  if (hasSymbol) poolSize += 32;
  if (hasExtended) poolSize += 64;
  if (poolSize === 0) poolSize = 26;

  let entropy = length * Math.log2(poolSize);

  const hasAlphaSeq = containsSequence(password.toLowerCase(), ALPHA_SEQUENCES, 3);
  const hasDigitSeq = containsSequence(password, DIGIT_SEQUENCES, 3);
  const hasRepeat = /(.)\1{2,}/.test(password);
  const hasKeyboard = KEYBOARD_ROWS.some((row) => containsSequence(password.toLowerCase(), row, 4));

  if (hasAlphaSeq || hasDigitSeq) {
    entropy *= 0.8;
    feedback.push('Avoid predictable sequences (abc, 123)');
  }

  if (hasRepeat) {
    entropy *= 0.9;
    feedback.push('Avoid repeated characters');
  }

  if (hasKeyboard) {
    entropy *= 0.85;
    feedback.push('Avoid keyboard patterns (qwerty, asdf)');
  }

  if (length < 8) {
    feedback.push('Use at least 8 characters');
  }

  if (!hasUpper) feedback.push('Add uppercase letters');
  if (!hasDigit) feedback.push('Add numbers');
  if (!hasSymbol) feedback.push('Add special characters');

  const isCommon = COMMON_PASSWORDS.has(password.toLowerCase());

  let score = entropyToScore(entropy);

  if (isCommon) {
    score = Math.min(score, 1) as PasswordScore;
    if (!feedback.includes('Use at least 8 characters')) {
      feedback.push('This is a commonly used password');
    }
  }

  return {
    score,
    label: SCORE_LABELS[score],
    entropy: Math.round(entropy * 100) / 100,
    feedback,
  };
}

function entropyToScore(entropy: number): PasswordScore {
  if (entropy < 28) return 0;
  if (entropy < 36) return 1;
  if (entropy < 50) return 2;
  if (entropy < 70) return 3;
  return 4;
}

function containsSequence(input: string, sequence: string, minLength: number): boolean {
  for (let i = 0; i <= sequence.length - minLength; i++) {
    if (input.includes(sequence.substring(i, i + minLength))) return true;
  }
  return false;
}

/**
 * URL safety check. Returns the normalized URL when the scheme is allowed, `null` otherwise.
 * Malformed URLs, relative URLs, and blocked schemes all return `null`.
 */
export function sanitizeUrlString(
  input: string,
  allowedSchemes: readonly string[] = ['http:', 'https:'],
): string | null {
  if (!input) return null;
  try {
    const url = new URL(input);
    return allowedSchemes.includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Boolean helper around `sanitizeUrlString`. `true` when the URL is well-formed and allowed.
 */
export function isUrlSafe(
  input: string,
  allowedSchemes: readonly string[] = ['http:', 'https:'],
): boolean {
  return sanitizeUrlString(input, allowedSchemes) !== null;
}

const SCRIPT_INJECTION_PATTERN = /<\s*script\b|javascript:|on\w{1,30}\s*=/i;

/**
 * Lightweight check for common script-injection sentinels. Complements (does NOT replace)
 * a full HTML sanitizer or Content Security Policy.
 */
export function containsScriptInjection(input: string): boolean {
  if (!input) return false;
  return SCRIPT_INJECTION_PATTERN.test(input);
}

const SQL_HINT_PATTERNS: readonly RegExp[] = [
  /'\s*or\s+'?1'?\s*=\s*'?1/i,
  /--\s*$/m,
  /;\s*--/,
  /\/\*/,
  /\bunion\s+select\b/i,
];

/**
 * Heuristic check for SQL-injection sentinel strings.
 * Intended as defense-in-depth for client-side form inputs; never a substitute for parameterized queries.
 */
export function containsSqlInjectionHints(input: string): boolean {
  if (!input) return false;
  return SQL_HINT_PATTERNS.some((pattern) => pattern.test(input));
}

export const DEFAULT_ALLOWED_TAGS: readonly string[] = [
  'b',
  'i',
  'em',
  'strong',
  'a',
  'p',
  'br',
  'ul',
  'ol',
  'li',
  'span',
];

export const DEFAULT_ALLOWED_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  a: ['href'],
};

const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'data', 'poster']);

type AllowedAttributesSetMap = Readonly<Record<string, ReadonlySet<string>>>;

function buildAllowedAttributesMap(
  allowedAttributes: Readonly<Record<string, readonly string[]>>,
): AllowedAttributesSetMap {
  const map: Record<string, ReadonlySet<string>> = Object.create(null);
  for (const [tag, attrs] of Object.entries(allowedAttributes)) {
    map[tag] = new Set(attrs);
  }
  return map;
}

const DEFAULT_ALLOWED_TAGS_SET: ReadonlySet<string> = new Set(DEFAULT_ALLOWED_TAGS);
const DEFAULT_ALLOWED_ATTRIBUTES_MAP: AllowedAttributesSetMap = buildAllowedAttributesMap(
  DEFAULT_ALLOWED_ATTRIBUTES,
);

const customAllowedTagsCache = new WeakMap<readonly string[], ReadonlySet<string>>();
const customAllowedAttributesCache = new WeakMap<
  Readonly<Record<string, readonly string[]>>,
  AllowedAttributesSetMap
>();
const ssrDocumentCache = new WeakMap<Document, Document>();

let cachedDomParserCtor: typeof DOMParser | undefined;
let cachedDomParser: DOMParser | undefined;

function getDomParser(): DOMParser | undefined {
  if (typeof DOMParser === 'undefined') {
    cachedDomParserCtor = undefined;
    cachedDomParser = undefined;
    return undefined;
  }
  if (cachedDomParserCtor !== DOMParser || !cachedDomParser) {
    cachedDomParserCtor = DOMParser;
    cachedDomParser = new DOMParser();
  }
  return cachedDomParser;
}

function getDetachedSsrDocument(hostDocument: Document): Document {
  let detached = ssrDocumentCache.get(hostDocument);
  if (!detached) {
    detached = hostDocument.implementation.createHTMLDocument('');
    ssrDocumentCache.set(hostDocument, detached);
  }
  return detached;
}

function getAllowedTagsSet(allowedTags?: readonly string[]): ReadonlySet<string> {
  if (!allowedTags || allowedTags === DEFAULT_ALLOWED_TAGS) {
    return DEFAULT_ALLOWED_TAGS_SET;
  }
  let cached = customAllowedTagsCache.get(allowedTags);
  if (!cached) {
    cached = new Set(allowedTags);
    customAllowedTagsCache.set(allowedTags, cached);
  }
  return cached;
}

function getAllowedAttributesMap(
  allowedAttributes?: Readonly<Record<string, readonly string[]>>,
): AllowedAttributesSetMap {
  if (!allowedAttributes || allowedAttributes === DEFAULT_ALLOWED_ATTRIBUTES) {
    return DEFAULT_ALLOWED_ATTRIBUTES_MAP;
  }
  let cached = customAllowedAttributesCache.get(allowedAttributes);
  if (!cached) {
    cached = buildAllowedAttributesMap(allowedAttributes);
    customAllowedAttributesCache.set(allowedAttributes, cached);
  }
  return cached;
}

export interface HtmlSanitizerOptions {
  allowedTags?: readonly string[];
  allowedAttributes?: Readonly<Record<string, readonly string[]>>;
  document?: Document;
}

/**
 * Sanitizes an HTML string by allowlist. Uses global `DOMParser` when available,
 * or falls back to an injected `Document` (e.g. Angular `DOCUMENT` during SSR)
 * via `document.implementation.createHTMLDocument('')`.
 *
 * @throws {Error} When neither `DOMParser` nor a usable `Document` is available.
 */
export function sanitizeHtmlString(input: string, options: HtmlSanitizerOptions = {}): string {
  if (!input) return '';

  const parser = getDomParser();
  let doc: Document;
  let clearBodyAfterUse = false;

  if (parser) {
    doc = parser.parseFromString(input, 'text/html');
  } else if (typeof options.document?.implementation?.createHTMLDocument === 'function') {
    doc = getDetachedSsrDocument(options.document);
    clearBodyAfterUse = true;
  } else {
    throw new Error(
      'sanitizeHtmlString requires a browser environment or an injected Document (DOMParser unavailable)',
    );
  }

  const allowedTags = getAllowedTagsSet(options.allowedTags);
  const allowedAttributes = getAllowedAttributesMap(options.allowedAttributes);
  const body = doc.body;
  if (!body) return '';

  const dom = resolveDomAccessors(doc, options.document);

  if (clearBodyAfterUse) {
    try {
      body.innerHTML = input;
      processHtmlNode(body, allowedTags, allowedAttributes, dom);
      return body.innerHTML;
    } finally {
      body.innerHTML = '';
    }
  }

  processHtmlNode(body, allowedTags, allowedAttributes, dom);
  return body.innerHTML;
}

/**
 * Returns `true` when sanitizing `input` produces the same string (i.e. nothing was stripped).
 * Empty strings are considered safe.
 *
 * @throws {Error} When neither `DOMParser` nor a usable `Document` is available.
 */
export function isHtmlSafe(input: string, options: HtmlSanitizerOptions = {}): boolean {
  if (!input) return true;
  return sanitizeHtmlString(input, options) === input;
}

const STRIP_SUBTREE_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed']);
const ELEMENT_NODE_TYPE = 1;

interface DomAccessors {
  getNodeType(node: Node): unknown;
  getChildNodes(node: Node): unknown;
  getFirstChild(node: Node): Node | null;
  getNextSibling(node: Node): Node | null;
  getTagName(element: Element): unknown;
  getAttributes(element: Element): unknown;
  removeChild(parent: Node, child: Node): void;
  insertBefore(parent: Node, newNode: Node, referenceNode: Node | null): void;
  removeAttribute(element: Element, name: string): void;
}

interface DomConstructorView {
  Node?: { prototype?: object };
  Element?: { prototype?: object };
}

const domAccessorsCache = new WeakMap<object, DomAccessors>();

function findPrototypeDescriptor(
  prototypes: readonly (object | null | undefined)[],
  prop: string,
): PropertyDescriptor | undefined {
  for (const startProto of prototypes) {
    let current: object | null = startProto ?? null;
    while (current !== null) {
      const desc = Object.getOwnPropertyDescriptor(current, prop);
      if (desc) return desc;
      current = Object.getPrototypeOf(current);
    }
  }
  return undefined;
}

function resolveGetter<T extends object>(
  prototypes: readonly (object | null | undefined)[],
  prop: string,
): (target: T) => unknown {
  const desc = findPrototypeDescriptor(prototypes, prop);
  const getter = desc?.get;
  if (typeof getter === 'function') {
    return (target: T) => getter.call(target);
  }
  return (target: T) => (target as Record<string, unknown>)[prop];
}

function resolveMethod<T extends object, Args extends unknown[]>(
  prototypes: readonly (object | null | undefined)[],
  prop: string,
): (target: T, ...args: Args) => void {
  const desc = findPrototypeDescriptor(prototypes, prop);
  const method = desc?.value;
  if (typeof method === 'function') {
    return (target: T, ...args: Args) => {
      (method as (this: T, ...a: Args) => unknown).apply(target, args);
    };
  }
  return (target: T, ...args: Args) => {
    const fn = (target as Record<string, unknown>)[prop];
    if (typeof fn === 'function') {
      (fn as (this: T, ...a: Args) => unknown).apply(target, args);
    }
  };
}

function isInPrototypeChain(proto: object | null | undefined, target: object): proto is object {
  return (
    proto !== null &&
    proto !== undefined &&
    typeof proto === 'object' &&
    Object.prototype.isPrototypeOf.call(proto, target)
  );
}

function resolveDomAccessors(
  doc: Document | null | undefined,
  sourceDocument?: Document,
  fallbackNode?: Element,
): DomAccessors {
  const sampleNode = doc?.body ?? fallbackNode ?? null;
  const bodyProto = sampleNode ? (Object.getPrototypeOf(sampleNode) as object | null) : null;
  const activeView = (doc?.defaultView ?? sourceDocument?.defaultView ?? null) as
    | (Window & DomConstructorView)
    | null;
  const globalView =
    typeof globalThis !== 'undefined' ? (globalThis as unknown as DomConstructorView) : undefined;

  const viewNodeProto =
    sampleNode && isInPrototypeChain(activeView?.Node?.prototype, sampleNode)
      ? activeView?.Node?.prototype
      : undefined;
  const viewElementProto =
    sampleNode && isInPrototypeChain(activeView?.Element?.prototype, sampleNode)
      ? activeView?.Element?.prototype
      : undefined;
  const globalNodeProto =
    sampleNode && isInPrototypeChain(globalView?.Node?.prototype, sampleNode)
      ? globalView?.Node?.prototype
      : undefined;
  const globalElementProto =
    sampleNode && isInPrototypeChain(globalView?.Element?.prototype, sampleNode)
      ? globalView?.Element?.prototype
      : undefined;

  const cacheKey = viewNodeProto ?? (bodyProto !== Object.prototype ? bodyProto : null);
  if (cacheKey !== null && typeof cacheKey === 'object') {
    const cached = domAccessorsCache.get(cacheKey);
    if (cached) return cached;
  }

  const nodeProtos: readonly (object | null | undefined)[] = [
    viewNodeProto,
    bodyProto,
    globalNodeProto,
  ];
  const elementProtos: readonly (object | null | undefined)[] = [
    viewElementProto,
    bodyProto,
    globalElementProto,
  ];

  const getNodeType = resolveGetter<Node>(nodeProtos, 'nodeType');
  const getChildNodes = resolveGetter<Node>(nodeProtos, 'childNodes');
  const getFirstChildRaw = resolveGetter<Node>(nodeProtos, 'firstChild');
  const getNextSiblingRaw = resolveGetter<Node>(nodeProtos, 'nextSibling');
  const getTagName = resolveGetter<Element>(elementProtos, 'tagName');
  const getAttributes = resolveGetter<Element>(elementProtos, 'attributes');

  const removeChild = resolveMethod<Node, [Node]>(nodeProtos, 'removeChild');
  const insertBefore = resolveMethod<Node, [Node, Node | null]>(nodeProtos, 'insertBefore');
  const removeAttribute = resolveMethod<Element, [string]>(elementProtos, 'removeAttribute');

  const accessors: DomAccessors = {
    getNodeType,
    getChildNodes,
    getFirstChild: (node: Node) => (getFirstChildRaw(node) as Node | null) ?? null,
    getNextSibling: (node: Node) => (getNextSiblingRaw(node) as Node | null) ?? null,
    getTagName,
    getAttributes,
    removeChild,
    insertBefore,
    removeAttribute,
  };

  if (cacheKey !== null && typeof cacheKey === 'object') {
    domAccessorsCache.set(cacheKey, accessors);
  }

  return accessors;
}

function isArrayLike<T>(value: unknown): value is ArrayLike<T> {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { length?: unknown }).length === 'number'
  );
}

function processHtmlNode(
  node: Element,
  allowedTags: ReadonlySet<string>,
  allowedAttributes: AllowedAttributesSetMap,
  dom: DomAccessors,
): boolean {
  let rawChildren: unknown;
  try {
    rawChildren = dom.getChildNodes(node);
  } catch {
    return false;
  }

  if (!isArrayLike<Node>(rawChildren)) {
    return false;
  }

  const children = Array.from(rawChildren);

  for (const child of children) {
    let nodeType: unknown;
    try {
      nodeType = dom.getNodeType(child);
    } catch {
      dom.removeChild(node, child);
      continue;
    }

    if (typeof nodeType !== 'number') {
      dom.removeChild(node, child);
      continue;
    }

    if (nodeType !== ELEMENT_NODE_TYPE) continue;

    const element = child as Element;
    let rawTagName: unknown;
    try {
      rawTagName = dom.getTagName(element);
    } catch {
      dom.removeChild(node, element);
      continue;
    }

    if (typeof rawTagName !== 'string' || rawTagName.length === 0) {
      dom.removeChild(node, element);
      continue;
    }

    const tagName = rawTagName.toLowerCase();

    if (!allowedTags.has(tagName)) {
      if (STRIP_SUBTREE_TAGS.has(tagName)) {
        dom.removeChild(node, element);
      } else {
        const processed = processHtmlNode(element, allowedTags, allowedAttributes, dom);
        if (!processed) {
          dom.removeChild(node, element);
          continue;
        }
        let childToMove = dom.getFirstChild(element);
        while (childToMove) {
          const nextToMove = dom.getNextSibling(childToMove);
          dom.insertBefore(node, childToMove, element);
          childToMove = nextToMove;
        }
        dom.removeChild(node, element);
      }
      continue;
    }

    if (!sanitizeElementAttributes(element, tagName, allowedAttributes, dom)) {
      dom.removeChild(node, element);
      continue;
    }

    if (!processHtmlNode(element, allowedTags, allowedAttributes, dom)) {
      dom.removeChild(node, element);
    }
  }

  return true;
}

function sanitizeElementAttributes(
  element: Element,
  tagName: string,
  allowedAttributes: AllowedAttributesSetMap,
  dom: DomAccessors,
): boolean {
  let attrs: unknown;
  try {
    attrs = dom.getAttributes(element);
  } catch {
    return false;
  }

  if (!isArrayLike<Attr>(attrs)) {
    return false;
  }

  const attrCount = attrs.length;
  if (attrCount === 0) return true;

  const allowed = allowedAttributes[tagName];
  let attrsToRemove: string[] | undefined;

  for (let i = 0; i < attrCount; i++) {
    const attr = attrs[i];
    if (!attr || typeof attr.name !== 'string') continue;

    const attrName = attr.name.toLowerCase();

    if (
      attrName.startsWith('on') ||
      !allowed?.has(attrName) ||
      (URL_ATTRIBUTES.has(attrName) && sanitizeUrlString(attr.value) === null)
    ) {
      if (!attrsToRemove) {
        attrsToRemove = [attr.name];
      } else {
        attrsToRemove.push(attr.name);
      }
    }
  }

  if (attrsToRemove) {
    for (let i = 0; i < attrsToRemove.length; i++) {
      dom.removeAttribute(element, attrsToRemove[i]);
    }
  }

  return true;
}

/**
 * Walks an element subtree using prototype-bound DOM accessors and removes any
 * URL-bearing attribute (`URL_ATTRIBUTES`) whose value fails `sanitizeUrlString()`.
 * Throws on unexpected DOM errors so callers can fall back to `sanitizeHtmlString()`.
 */
export function sanitizeUrlAttributesInSubtree(root: Element, sourceDocument?: Document): void {
  const doc = sourceDocument ?? root.ownerDocument;
  const dom = resolveDomAccessors(doc, sourceDocument, root);
  stripUnsafeUrlAttributes(root, dom);
}

function stripUnsafeUrlAttributes(node: Element, dom: DomAccessors): void {
  const rawChildren = dom.getChildNodes(node);
  if (!isArrayLike<Node>(rawChildren)) {
    throw new Error('Unexpected DOM childNodes structure during URL sanitization');
  }

  const children = Array.from(rawChildren);

  for (const child of children) {
    const nodeType = dom.getNodeType(child);
    if (typeof nodeType !== 'number') {
      throw new Error('Unexpected DOM nodeType during URL sanitization');
    }

    if (nodeType !== ELEMENT_NODE_TYPE) continue;

    const element = child as Element;
    const attrs = dom.getAttributes(element);
    if (!isArrayLike<Attr>(attrs)) {
      throw new Error('Unexpected DOM attributes structure during URL sanitization');
    }

    const attrCount = attrs.length;
    if (attrCount > 0) {
      let attrsToRemove: string[] | undefined;

      for (let i = 0; i < attrCount; i++) {
        const attr = attrs[i];
        if (!attr || typeof attr.name !== 'string') continue;

        const attrName = attr.name.toLowerCase();
        if (
          URL_ATTRIBUTES.has(attrName) &&
          (typeof attr.value !== 'string' || sanitizeUrlString(attr.value) === null)
        ) {
          if (!attrsToRemove) {
            attrsToRemove = [attr.name];
          } else {
            attrsToRemove.push(attr.name);
          }
        }
      }

      if (attrsToRemove) {
        for (let i = 0; i < attrsToRemove.length; i++) {
          dom.removeAttribute(element, attrsToRemove[i]);
        }
      }
    }

    stripUnsafeUrlAttributes(element, dom);
  }
}
