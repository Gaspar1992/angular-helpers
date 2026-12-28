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
  if (el.attributes.length === 0) {
    return '';
  }
  const parts: string[] = [];
  for (const attr of Array.from(el.attributes)) {
    if (attr.value === '') {
      parts.push(attr.name);
    } else {
      parts.push(`${attr.name}="${escapeAttributeValue(attr.value)}"`);
    }
  }
  return ` ${parts.join(' ')}`;
}

function formatNode(node: Node, depth: number): string {
  const indent = '  '.repeat(depth);

  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    return text ? `${indent}${text}` : '';
  }

  if (node.nodeType === Node.COMMENT_NODE) {
    const comment = (node.textContent ?? '').trim();
    return comment ? `${indent}<!-- ${comment} -->` : '';
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const attrs = formatAttributes(el);

  if (VOID_ELEMENTS.has(tag)) {
    return `${indent}<${tag}${attrs} />`;
  }

  const children = Array.from(el.childNodes)
    .map((child) => formatNode(child, depth + 1))
    .filter((line) => line.length > 0);

  if (children.length === 0) {
    return `${indent}<${tag}${attrs} />`;
  }

  if (children.length === 1 && el.children.length === 0 && !children[0].includes('\n')) {
    const inlineText = children[0].trim();
    return `${indent}<${tag}${attrs}>${inlineText}</${tag}>`;
  }

  return `${indent}<${tag}${attrs}>\n${children.join('\n')}\n${indent}</${tag}>`;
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

  const formatted = formatNode(target, 0);
  if (formatted.length > maxLength) {
    return `${formatted.slice(0, maxLength)}...`;
  }
  return formatted;
}
