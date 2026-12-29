const MODE_STRUCTURAL = 0;
const MODE_IN_STRING = 1;
const MODE_IN_NUMBER = 2;
const MODE_IN_LITERAL = 3;
const MODE_COMPLETE = 4;
const MODE_INVALID = 5;

const STATE_OBJ_START = 0;
const STATE_OBJ_AFTER_KEY = 1;
const STATE_OBJ_EXPECT_VALUE = 2;
const STATE_OBJ_AFTER_VALUE = 3;
const STATE_OBJ_EXPECT_KEY = 4;
const STATE_ARR_START = 5;
const STATE_ARR_AFTER_VALUE = 6;
const STATE_ARR_EXPECT_VALUE = 7;

const ESC_NONE = 0;
const ESC_BACKSLASH = 1;
const ESC_UNICODE = 2;

const NUM_MINUS = 0;
const NUM_ZERO = 1;
const NUM_INT = 2;
const NUM_DOT = 3;
const NUM_FRAC = 4;
const NUM_EXP = 5;
const NUM_EXP_SIGN = 6;
const NUM_EXP_DIGITS = 7;

interface StackFrame {
  readonly type: 'object' | 'array';
  state: number;
  obj: Record<string, unknown> | null;
  arr: unknown[] | null;
  pendingKey: string;
  readonly parentKey: string;
  readonly parentIndex: number;
  shared: boolean;
}

/**
 * Stateful incremental JSON stream parser for progressive structured outputs.
 * Scans only newly appended characters on each `push(chunk)` call and yields
 * immutable partial snapshots using structural sharing along unchanged subtrees.
 */
export interface PartialJsonStreamParser<T> {
  /**
   * Feeds the next chunk into the parser and returns the latest partial snapshot,
   * or `undefined` when no valid value can be produced yet or after entering a
   * permanent invalid state.
   *
   * Returns a fresh reference whenever the partial value changes, and returns
   * the previous reference when a chunk does not change the snapshot.
   */
  push(chunk: string): T | undefined;
}

function isWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function isNumberDelimiter(code: number): boolean {
  return isWhitespace(code) || code === 0x2c || code === 0x7d || code === 0x5d;
}

function hexValue(code: number): number {
  if (code >= 0x30 && code <= 0x39) {
    return code - 0x30;
  }
  if (code >= 0x41 && code <= 0x46) {
    return code - 0x37;
  }
  if (code >= 0x61 && code <= 0x66) {
    return code - 0x57;
  }
  return -1;
}

function setObjectProperty(obj: Record<string, unknown>, key: string, value: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(obj, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  } else {
    obj[key] = value;
  }
}

/**
 * Creates a stateful incremental JSON parser that processes streamed chunks in
 * linear time without reparsing previously consumed characters.
 */
export function createPartialJsonStreamParser<T>(): PartialJsonStreamParser<T> {
  let mode = MODE_STRUCTURAL;
  const stack: StackFrame[] = [];

  let hasRoot = false;
  let rootValue: unknown = undefined;
  let lastSnapshot: unknown = undefined;
  let hasSnapshot = false;
  let dirty = false;

  let activeCommitted = false;
  let activeArrayIndex = -1;
  let activeCommittedValue: unknown = undefined;

  let stringIsKey = false;
  let strBuf = '';
  let strEscState = ESC_NONE;
  let unicodeCode = 0;
  let unicodeDigits = 0;

  let numState = NUM_INT;
  let numBuf = '';
  let numValidLen = 0;

  let litTarget = '';
  let litIndex = 0;
  let litValue: boolean | null = null;

  function fail(): undefined {
    mode = MODE_INVALID;
    hasRoot = false;
    rootValue = undefined;
    lastSnapshot = undefined;
    hasSnapshot = false;
    dirty = false;
    stack.length = 0;
    return undefined;
  }

  function ensureMutable(index: number): void {
    const frame = stack[index];
    if (!frame.shared) {
      return;
    }

    if (frame.type === 'array') {
      const cloned = frame.arr!.slice();
      frame.arr = cloned;
      frame.shared = false;
      if (index === 0) {
        rootValue = cloned;
      } else {
        ensureMutable(index - 1);
        const parent = stack[index - 1];
        if (parent.type === 'array') {
          parent.arr![frame.parentIndex] = cloned;
        } else {
          setObjectProperty(parent.obj!, frame.parentKey, cloned);
        }
      }
    } else {
      const cloned = { ...frame.obj! };
      frame.obj = cloned;
      frame.shared = false;
      if (index === 0) {
        rootValue = cloned;
      } else {
        ensureMutable(index - 1);
        const parent = stack[index - 1];
        if (parent.type === 'array') {
          parent.arr![frame.parentIndex] = cloned;
        } else {
          setObjectProperty(parent.obj!, frame.parentKey, cloned);
        }
      }
    }
  }

  function commitValue(value: unknown, isUpdate: boolean): void {
    if (stack.length === 0) {
      if (!hasRoot || !Object.is(rootValue, value)) {
        rootValue = value;
        hasRoot = true;
        dirty = true;
      }
    } else {
      const topIdx = stack.length - 1;
      const top = stack[topIdx];
      if (top.type === 'object') {
        if (!isUpdate || !Object.is(activeCommittedValue, value)) {
          ensureMutable(topIdx);
          setObjectProperty(top.obj!, top.pendingKey, value);
          dirty = true;
        }
      } else if (isUpdate) {
        if (!Object.is(activeCommittedValue, value)) {
          ensureMutable(topIdx);
          top.arr![activeArrayIndex] = value;
          dirty = true;
        }
      } else {
        ensureMutable(topIdx);
        activeArrayIndex = top.arr!.length;
        top.arr!.push(value);
        dirty = true;
      }
    }

    activeCommitted = true;
    activeCommittedValue = value;
  }

  function finishValue(): void {
    activeCommitted = false;
    activeArrayIndex = -1;
    activeCommittedValue = undefined;
    if (stack.length === 0) {
      mode = MODE_COMPLETE;
    } else {
      const top = stack[stack.length - 1];
      top.state = top.type === 'object' ? STATE_OBJ_AFTER_VALUE : STATE_ARR_AFTER_VALUE;
      mode = MODE_STRUCTURAL;
    }
  }

  function openContainer(type: 'object' | 'array'): void {
    const obj = type === 'object' ? ({} as Record<string, unknown>) : null;
    const arr = type === 'array' ? ([] as unknown[]) : null;
    const containerValue = type === 'object' ? obj : arr;
    let parentKey = '';
    let parentIndex = -1;

    if (stack.length === 0) {
      rootValue = containerValue;
      hasRoot = true;
      dirty = true;
    } else {
      const topIdx = stack.length - 1;
      const top = stack[topIdx];
      ensureMutable(topIdx);
      if (top.type === 'object') {
        parentKey = top.pendingKey;
        setObjectProperty(top.obj!, parentKey, containerValue);
      } else {
        parentIndex = top.arr!.length;
        top.arr!.push(containerValue);
      }
      dirty = true;
    }

    stack.push({
      type,
      state: type === 'object' ? STATE_OBJ_START : STATE_ARR_START,
      obj,
      arr,
      pendingKey: '',
      parentKey,
      parentIndex,
      shared: false,
    });
    mode = MODE_STRUCTURAL;
  }

  function startValue(code: number): boolean {
    if (code === 0x7b) {
      openContainer('object');
      return true;
    }
    if (code === 0x5b) {
      openContainer('array');
      return true;
    }
    if (code === 0x22) {
      stringIsKey = false;
      strBuf = '';
      strEscState = ESC_NONE;
      activeCommitted = false;
      commitValue('', false);
      mode = MODE_IN_STRING;
      return true;
    }
    if (code === 0x2d) {
      numBuf = '-';
      numValidLen = 0;
      numState = NUM_MINUS;
      activeCommitted = false;
      mode = MODE_IN_NUMBER;
      return true;
    }
    if (code === 0x30) {
      numBuf = '0';
      numValidLen = 1;
      numState = NUM_ZERO;
      activeCommitted = false;
      mode = MODE_IN_NUMBER;
      return true;
    }
    if (code >= 0x31 && code <= 0x39) {
      numBuf = String.fromCharCode(code);
      numValidLen = 1;
      numState = NUM_INT;
      activeCommitted = false;
      mode = MODE_IN_NUMBER;
      return true;
    }
    if (code === 0x74) {
      litTarget = 'true';
      litIndex = 1;
      litValue = true;
      mode = MODE_IN_LITERAL;
      return true;
    }
    if (code === 0x66) {
      litTarget = 'false';
      litIndex = 1;
      litValue = false;
      mode = MODE_IN_LITERAL;
      return true;
    }
    if (code === 0x6e) {
      litTarget = 'null';
      litIndex = 1;
      litValue = null;
      mode = MODE_IN_LITERAL;
      return true;
    }
    return false;
  }

  return {
    push(chunk: string): T | undefined {
      if (mode === MODE_INVALID) {
        return undefined;
      }

      const len = chunk.length;
      let i = 0;

      while (i < len) {
        if (mode === MODE_IN_STRING) {
          if (strEscState === ESC_NONE) {
            const start = i;
            while (i < len) {
              const code = chunk.charCodeAt(i);
              if (code === 0x22 || code === 0x5c || code < 0x20) {
                break;
              }
              i++;
            }
            if (i > start) {
              strBuf += chunk.slice(start, i);
            }
            if (i >= len) {
              break;
            }
            const code = chunk.charCodeAt(i);
            if (code === 0x22) {
              i++;
              if (stringIsKey) {
                const top = stack[stack.length - 1];
                top.pendingKey = strBuf;
                top.state = STATE_OBJ_AFTER_KEY;
                mode = MODE_STRUCTURAL;
              } else {
                commitValue(strBuf, activeCommitted);
                finishValue();
              }
            } else if (code === 0x5c) {
              i++;
              strEscState = ESC_BACKSLASH;
            } else {
              return fail();
            }
          } else if (strEscState === ESC_BACKSLASH) {
            const code = chunk.charCodeAt(i++);
            switch (code) {
              case 0x22:
                strBuf += '"';
                strEscState = ESC_NONE;
                break;
              case 0x5c:
                strBuf += '\\';
                strEscState = ESC_NONE;
                break;
              case 0x2f:
                strBuf += '/';
                strEscState = ESC_NONE;
                break;
              case 0x62:
                strBuf += '\b';
                strEscState = ESC_NONE;
                break;
              case 0x66:
                strBuf += '\f';
                strEscState = ESC_NONE;
                break;
              case 0x6e:
                strBuf += '\n';
                strEscState = ESC_NONE;
                break;
              case 0x72:
                strBuf += '\r';
                strEscState = ESC_NONE;
                break;
              case 0x74:
                strBuf += '\t';
                strEscState = ESC_NONE;
                break;
              case 0x75:
                strEscState = ESC_UNICODE;
                unicodeCode = 0;
                unicodeDigits = 0;
                break;
              default:
                return fail();
            }
          } else {
            const digit = hexValue(chunk.charCodeAt(i++));
            if (digit === -1) {
              return fail();
            }
            unicodeCode = (unicodeCode << 4) | digit;
            unicodeDigits++;
            if (unicodeDigits === 4) {
              strBuf += String.fromCharCode(unicodeCode);
              strEscState = ESC_NONE;
            }
          }
          continue;
        }

        if (mode === MODE_IN_NUMBER) {
          const code = chunk.charCodeAt(i);
          if (numState === NUM_MINUS) {
            if (code === 0x30) {
              numBuf += '0';
              numValidLen = numBuf.length;
              numState = NUM_ZERO;
              i++;
            } else if (code >= 0x31 && code <= 0x39) {
              numBuf += chunk[i];
              numValidLen = numBuf.length;
              numState = NUM_INT;
              i++;
            } else {
              return fail();
            }
          } else if (numState === NUM_ZERO) {
            if (code === 0x2e) {
              numBuf += '.';
              numState = NUM_DOT;
              i++;
            } else if (code === 0x65 || code === 0x45) {
              numBuf += chunk[i];
              numState = NUM_EXP;
              i++;
            } else if (isNumberDelimiter(code)) {
              commitValue(Number(numBuf), activeCommitted);
              finishValue();
            } else {
              return fail();
            }
          } else if (numState === NUM_INT) {
            if (code >= 0x30 && code <= 0x39) {
              numBuf += chunk[i];
              numValidLen = numBuf.length;
              i++;
            } else if (code === 0x2e) {
              numBuf += '.';
              numState = NUM_DOT;
              i++;
            } else if (code === 0x65 || code === 0x45) {
              numBuf += chunk[i];
              numState = NUM_EXP;
              i++;
            } else if (isNumberDelimiter(code)) {
              commitValue(Number(numBuf), activeCommitted);
              finishValue();
            } else {
              return fail();
            }
          } else if (numState === NUM_DOT) {
            if (code >= 0x30 && code <= 0x39) {
              numBuf += chunk[i];
              numValidLen = numBuf.length;
              numState = NUM_FRAC;
              i++;
            } else {
              return fail();
            }
          } else if (numState === NUM_FRAC) {
            if (code >= 0x30 && code <= 0x39) {
              numBuf += chunk[i];
              numValidLen = numBuf.length;
              i++;
            } else if (code === 0x65 || code === 0x45) {
              numBuf += chunk[i];
              numState = NUM_EXP;
              i++;
            } else if (isNumberDelimiter(code)) {
              commitValue(Number(numBuf), activeCommitted);
              finishValue();
            } else {
              return fail();
            }
          } else if (numState === NUM_EXP) {
            if (code === 0x2b || code === 0x2d) {
              numBuf += chunk[i];
              numState = NUM_EXP_SIGN;
              i++;
            } else if (code >= 0x30 && code <= 0x39) {
              numBuf += chunk[i];
              numValidLen = numBuf.length;
              numState = NUM_EXP_DIGITS;
              i++;
            } else {
              return fail();
            }
          } else if (numState === NUM_EXP_SIGN) {
            if (code >= 0x30 && code <= 0x39) {
              numBuf += chunk[i];
              numValidLen = numBuf.length;
              numState = NUM_EXP_DIGITS;
              i++;
            } else {
              return fail();
            }
          } else {
            if (code >= 0x30 && code <= 0x39) {
              numBuf += chunk[i];
              numValidLen = numBuf.length;
              i++;
            } else if (isNumberDelimiter(code)) {
              commitValue(Number(numBuf), activeCommitted);
              finishValue();
            } else {
              return fail();
            }
          }
          continue;
        }

        if (mode === MODE_IN_LITERAL) {
          if (chunk.charCodeAt(i) !== litTarget.charCodeAt(litIndex)) {
            return fail();
          }
          i++;
          litIndex++;
          if (litIndex === litTarget.length) {
            commitValue(litValue, false);
            finishValue();
          }
          continue;
        }

        const code = chunk.charCodeAt(i);
        if (isWhitespace(code)) {
          i++;
          continue;
        }

        if (mode === MODE_COMPLETE) {
          return fail();
        }

        i++;

        if (stack.length === 0) {
          if (!startValue(code)) {
            return fail();
          }
          continue;
        }

        const top = stack[stack.length - 1];
        switch (top.state) {
          case STATE_OBJ_START:
            if (code === 0x7d) {
              stack.pop();
              finishValue();
            } else if (code === 0x22) {
              stringIsKey = true;
              strBuf = '';
              strEscState = ESC_NONE;
              mode = MODE_IN_STRING;
            } else {
              return fail();
            }
            break;
          case STATE_OBJ_AFTER_KEY:
            if (code === 0x3a) {
              top.state = STATE_OBJ_EXPECT_VALUE;
            } else {
              return fail();
            }
            break;
          case STATE_OBJ_EXPECT_VALUE:
            if (!startValue(code)) {
              return fail();
            }
            break;
          case STATE_OBJ_AFTER_VALUE:
            if (code === 0x2c) {
              top.state = STATE_OBJ_EXPECT_KEY;
            } else if (code === 0x7d) {
              stack.pop();
              finishValue();
            } else {
              return fail();
            }
            break;
          case STATE_OBJ_EXPECT_KEY:
            if (code === 0x22) {
              stringIsKey = true;
              strBuf = '';
              strEscState = ESC_NONE;
              mode = MODE_IN_STRING;
            } else {
              return fail();
            }
            break;
          case STATE_ARR_START:
            if (code === 0x5d) {
              stack.pop();
              finishValue();
            } else if (!startValue(code)) {
              return fail();
            }
            break;
          case STATE_ARR_AFTER_VALUE:
            if (code === 0x2c) {
              top.state = STATE_ARR_EXPECT_VALUE;
            } else if (code === 0x5d) {
              stack.pop();
              finishValue();
            } else {
              return fail();
            }
            break;
          case STATE_ARR_EXPECT_VALUE:
            if (!startValue(code)) {
              return fail();
            }
            break;
        }
      }

      if (mode === MODE_IN_STRING && !stringIsKey) {
        commitValue(strBuf, activeCommitted);
      } else if (mode === MODE_IN_NUMBER && numValidLen > 0) {
        const val = Number(numValidLen === numBuf.length ? numBuf : numBuf.slice(0, numValidLen));
        commitValue(val, activeCommitted);
      }

      if (!hasRoot) {
        return undefined;
      }

      if (dirty) {
        for (let s = 0; s < stack.length; s++) {
          stack[s].shared = true;
        }
        lastSnapshot = rootValue;
        hasSnapshot = true;
        dirty = false;
      }

      return hasSnapshot ? (lastSnapshot as T) : undefined;
    },
  };
}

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
 * Attempts to parse complete or partial JSON in linear time by repairing truncated
 * strings, trailing commas, incomplete object properties, partial numbers/literals,
 * and unclosed containers.
 *
 * Returns `undefined` when the input cannot yet be parsed into a valid JSON value.
 */
export function parsePartialJson<T>(raw: string): T | undefined {
  const trimmed = raw.trim();
  if (!trimmed || !hasValidJsonPrefix(trimmed)) {
    return undefined;
  }
  return createPartialJsonStreamParser<T>().push(trimmed);
}
