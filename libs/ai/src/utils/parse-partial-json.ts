const MAX_REPAIR_STEPS = 8;

/**
 * Checks in O(1) time whether a trimmed string begins with a valid JSON value prefix
 * (`{`, `[`, `"`, `-`, a digit, or a prefix of `true`, `false`, or `null`).
 */
export function hasValidJsonPrefix(trimmed: string): boolean {
  if (!trimmed) {
    return false;
  }

  const first = trimmed[0];
  if (
    first === '{' ||
    first === '[' ||
    first === '"' ||
    first === '-' ||
    (first >= '0' && first <= '9')
  ) {
    return true;
  }

  return 'true'.startsWith(trimmed) || 'false'.startsWith(trimmed) || 'null'.startsWith(trimmed);
}

/**
 * Lightweight, zero-dependency partial JSON parser for streaming structured outputs.
 * Attempts to parse complete JSON first, and otherwise repairs truncated strings,
 * trailing commas, incomplete object properties, and unclosed containers.
 *
 * Returns `undefined` when the input cannot yet be parsed into a valid JSON value.
 */
export function parsePartialJson<T>(raw: string): T | undefined {
  const trimmed = raw.trim();
  if (!trimmed || !hasValidJsonPrefix(trimmed)) {
    return undefined;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Fall through to partial JSON repair.
  }

  const repaired = repairPartialJson(trimmed);
  if (!repaired) {
    return undefined;
  }

  try {
    return JSON.parse(repaired) as T;
  } catch {
    return undefined;
  }
}

function repairPartialJson(input: string): string | null {
  if (!hasValidJsonPrefix(input)) {
    return null;
  }

  const stack: ('{' | '[')[] = [];
  let inString = false;
  let escaped = false;
  let lastValidEnd = -1;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
        lastValidEnd = i;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
      lastValidEnd = i;
    } else if (ch === '}' || ch === ']') {
      const expected = ch === '}' ? '{' : '[';
      if (stack.length === 0 || stack[stack.length - 1] !== expected) {
        return null;
      }
      stack.pop();
      lastValidEnd = i;
    }
  }

  let candidate = input;

  if (inString) {
    candidate = trimTrailingIncompleteEscape(candidate) + '"';
  }

  // Try closing containers directly first (handles mid-string values and complete primitives).
  const direct = closeContainers(candidate, stack);
  if (tryParse(direct)) {
    return direct;
  }

  // Strip trailing incomplete tokens (dangling commas, colons, keys, or partial primitives)
  // and retry closing containers with bounded structural backtracking.
  let stripped = stripIncompleteTail(candidate, stack);
  for (let step = 0; step < MAX_REPAIR_STEPS && stripped.length > 0; step++) {
    const closed = closeContainers(stripped, computeOpenStack(stripped));
    if (tryParse(closed)) {
      return closed;
    }

    const cutIndex = findPreviousStructuralCut(stripped);
    if (cutIndex <= 0) {
      break;
    }

    const nextSlice = stripped.slice(0, cutIndex);
    const next = stripIncompleteTail(nextSlice, computeOpenStack(nextSlice));
    if (next.length >= stripped.length) {
      break;
    }
    stripped = next;
  }

  if (lastValidEnd >= 0 && lastValidEnd < input.length - 1) {
    const fallbackSlice = input.slice(0, lastValidEnd + 1);
    const fallbackClosed = closeContainers(fallbackSlice, computeOpenStack(fallbackSlice));
    if (tryParse(fallbackClosed)) {
      return fallbackClosed;
    }
  }

  return null;
}

function findPreviousStructuralCut(input: string): number {
  let inString = false;
  let escaped = false;
  let lastCut = -1;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === ',') {
      lastCut = i;
    } else if ((ch === '{' || ch === '[') && i + 1 < input.length) {
      lastCut = i + 1;
    }
  }

  return lastCut;
}

function trimTrailingIncompleteEscape(str: string): string {
  // Drop incomplete \uXXXX escape sequences at the end of an open string.
  const unicodeMatch = /\\u[0-9a-fA-F]{0,3}$/.exec(str);
  if (unicodeMatch) {
    const prefix = str.slice(0, unicodeMatch.index);
    if (countTrailingBackslashes(prefix) % 2 === 0) {
      return prefix;
    }
  }

  // Drop a lone trailing backslash (odd number of consecutive backslashes).
  if (countTrailingBackslashes(str) % 2 === 1) {
    return str.slice(0, -1);
  }

  return str;
}

function countTrailingBackslashes(str: string): number {
  let count = 0;
  for (let i = str.length - 1; i >= 0 && str[i] === '\\'; i--) {
    count++;
  }
  return count;
}

function stripIncompleteTail(input: string, openStack: readonly ('{' | '[')[]): string {
  let s = input.trimEnd();

  // If removing just a trailing comma produces a valid closed JSON value, keep it intact.
  const withoutTrailingComma = s.replace(/,\s*$/, '');
  if (
    withoutTrailingComma !== s &&
    tryParse(closeContainers(withoutTrailingComma, computeOpenStack(withoutTrailingComma)))
  ) {
    return withoutTrailingComma;
  }

  // Trim trailing decimal point on a partial number (e.g. `12.` -> `12`).
  const withoutTrailingDot = s.replace(/(\d)\.$/, '$1');
  if (
    withoutTrailingDot !== s &&
    tryParse(closeContainers(withoutTrailingDot, computeOpenStack(withoutTrailingDot)))
  ) {
    return withoutTrailingDot;
  }

  // Remove trailing comma or colon.
  s = s.replace(/[,:]\s*$/, '');

  // If we're directly inside an object and the tail is a bare key `"foo"` without a value, drop it.
  if (openStack[openStack.length - 1] === '{') {
    const withoutDanglingKey = s.replace(/(?:,\s*)?"(?:[^"\\]|\\.)*"\s*$/, '');
    if (withoutDanglingKey !== s && !withoutDanglingKey.trimEnd().endsWith(':')) {
      s = withoutDanglingKey;
    }
  }

  // Remove trailing incomplete primitive (incomplete exponent/sign or partial true/false/null) after `,` or `:` or `[`.
  s = s.replace(/([,:[]\s*)(?:-?\d+(?:\.\d*)?[eE][+-]?|-|[a-zA-Z]+)$/, (_m, prefix: string) =>
    prefix.replace(/,\s*$/, ''),
  );

  // If removing the value left a dangling `"key":`, drop the key as well.
  s = s.replace(/(?:,\s*)?"(?:[^"\\]|\\.)*"\s*:\s*$/, '');

  // Clean any leftover trailing comma.
  s = s.replace(/,\s*$/, '');

  return s.trimEnd();
}

function computeOpenStack(input: string): ('{' | '[')[] {
  const stack: ('{' | '[')[] = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' || ch === ']') {
      stack.pop();
    }
  }

  return stack;
}

function closeContainers(input: string, stack: readonly ('{' | '[')[]): string {
  let result = input;
  for (let i = stack.length - 1; i >= 0; i--) {
    result += stack[i] === '{' ? '}' : ']';
  }
  return result;
}

function tryParse(candidate: string): boolean {
  if (!candidate) {
    return false;
  }
  try {
    JSON.parse(candidate);
    return true;
  } catch {
    return false;
  }
}
