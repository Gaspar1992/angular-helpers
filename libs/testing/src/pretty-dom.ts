export const DEFAULT_PRETTY_DOM_MAX_LENGTH = 7000;

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function escapeAttributeValue(value: string): string {
  return value.replace(/"/g, '&quot;');
}

function formatAttributes(el: Element): string {
  const { attributes } = el;
  if (attributes.length === 0) {
    return '';
  }
  const parts: string[] = [];
  for (let i = 0; i < attributes.length; i++) {
    const attr = attributes[i];
    if (attr.value === '') {
      parts.push(attr.name);
    } else {
      parts.push(`${attr.name}="${escapeAttributeValue(attr.value)}"`);
    }
  }
  return ` ${parts.join(' ')}`;
}

interface PrettyDomState {
  parts: string[];
  length: number;
  maxLength: number;
}

function append(state: PrettyDomState, chunk: string): void {
  state.parts.push(chunk);
  state.length += chunk.length;
}

function formatLeafContent(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\s+/g, ' ').trim();
  }
  if (node.nodeType === Node.COMMENT_NODE) {
    const comment = (node.textContent ?? '').trim();
    return comment ? `<!-- ${comment} -->` : '';
  }
  return '';
}

function formatNode(node: Node, depth: number, state: PrettyDomState): void {
  if (state.length > state.maxLength) {
    return;
  }

  const indent = '  '.repeat(depth);

  if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.COMMENT_NODE) {
    const leaf = formatLeafContent(node);
    if (leaf) {
      append(state, `${indent}${leaf}`);
    }
    return;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return;
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const attrs = formatAttributes(el);

  if (VOID_ELEMENTS.has(tag) || el.childNodes.length === 0) {
    append(state, `${indent}<${tag}${attrs} />`);
    return;
  }

  const childIndent = '  '.repeat(depth + 1);

  if (el.children.length === 0) {
    let firstLeaf: string | null = null;
    let multilineStarted = false;

    for (let child = el.firstChild; child !== null; child = child.nextSibling) {
      const leaf = formatLeafContent(child);
      if (!leaf) {
        continue;
      }

      if (firstLeaf === null) {
        firstLeaf = leaf;
        if (leaf.includes('\n')) {
          multilineStarted = true;
          append(state, `${indent}<${tag}${attrs}>\n${childIndent}${leaf}`);
          if (state.length > state.maxLength) {
            return;
          }
        }
        continue;
      }

      if (!multilineStarted) {
        multilineStarted = true;
        append(state, `${indent}<${tag}${attrs}>\n${childIndent}${firstLeaf}`);
        if (state.length > state.maxLength) {
          return;
        }
      }

      append(state, `\n${childIndent}${leaf}`);
      if (state.length > state.maxLength) {
        return;
      }
    }

    if (firstLeaf === null) {
      append(state, `${indent}<${tag}${attrs} />`);
      return;
    }

    if (!multilineStarted) {
      append(state, `${indent}<${tag}${attrs}>${firstLeaf}</${tag}>`);
      return;
    }

    append(state, `\n${indent}</${tag}>`);
    return;
  }

  append(state, `${indent}<${tag}${attrs}>`);
  if (state.length > state.maxLength) {
    return;
  }

  for (let child = el.firstChild; child !== null; child = child.nextSibling) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      append(state, '\n');
      if (state.length > state.maxLength) {
        return;
      }
      formatNode(child, depth + 1, state);
      if (state.length > state.maxLength) {
        return;
      }
    } else {
      const leaf = formatLeafContent(child);
      if (!leaf) {
        continue;
      }
      append(state, `\n${childIndent}${leaf}`);
      if (state.length > state.maxLength) {
        return;
      }
    }
  }

  append(state, `\n${indent}</${tag}>`);
}

/**
 * Formats a DOM element or document as a readable, indented HTML tree string.
 * Output is truncated to `maxLength` characters (defaults to 7000) to avoid flooding logs.
 *
 * @param element Optional DOM element or document to format. Defaults to `document.body`.
 * @param maxLength Optional maximum character length before truncating with `...`.
 * @returns Formatted HTML snapshot string.
 */
export function prettyDOM(
  element?: Element | Document | null,
  maxLength: number = DEFAULT_PRETTY_DOM_MAX_LENGTH,
): string {
  if (maxLength <= 0) {
    return '';
  }

  let target: Element | null = null;
  if (element === undefined || element === null) {
    target = typeof document !== 'undefined' ? document.body : null;
  } else if (typeof Document !== 'undefined' && element instanceof Document) {
    target = element.documentElement ?? element.body;
  } else {
    target = element as Element;
  }

  if (!target) {
    return '';
  }

  const state: PrettyDomState = {
    parts: [],
    length: 0,
    maxLength,
  };
  formatNode(target, 0, state);
  const formatted = state.parts.join('');
  if (formatted.length > maxLength) {
    return `${formatted.slice(0, maxLength)}...`;
  }
  return formatted;
}
