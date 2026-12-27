const EDITABLE_TAG_NAMES = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function isElementLike(value: unknown): value is Element {
  return (
    typeof value === 'object' &&
    value !== null &&
    'tagName' in value &&
    typeof (value as Element).tagName === 'string'
  );
}

/**
 * Returns `true` when an event originated from an editable element (`INPUT`, `TEXTAREA`,
 * `SELECT`, or an element inside a `contenteditable` subtree), including across Shadow DOM
 * boundaries via `composedPath()`.
 */
export function isEditableEventTarget(event: Event): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  const rawTarget = path.length > 0 ? path[0] : event.target;

  if (!isElementLike(rawTarget)) {
    return false;
  }

  if (EDITABLE_TAG_NAMES.has(rawTarget.tagName.toUpperCase())) {
    return true;
  }

  if ((rawTarget as HTMLElement).isContentEditable === true) {
    return true;
  }

  let current: Element | null = rawTarget;
  while (current) {
    if (typeof current.getAttribute === 'function') {
      const contentEditable = current.getAttribute('contenteditable');
      if (contentEditable !== null) {
        const normalized = contentEditable.toLowerCase();
        if (normalized === 'false') {
          return false;
        }
        if (normalized === '' || normalized === 'true' || normalized === 'plaintext-only') {
          return true;
        }
      }
    }
    current = current.parentElement;
  }

  return false;
}
