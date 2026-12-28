/**
 * Copies text to the clipboard using a temporary `<textarea>` and `document.execCommand('copy')`.
 * Always removes the temporary element inside a `finally` block.
 */
export function legacyCopyText(doc: Document | null | undefined, value: string): boolean {
  if (!doc?.body || typeof doc.execCommand !== 'function') {
    return false;
  }

  const textarea = doc.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';

  doc.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange?.(0, value.length);
    return doc.execCommand('copy');
  } finally {
    if (typeof textarea.remove === 'function') {
      textarea.remove();
    } else {
      textarea.parentNode?.removeChild(textarea);
    }
  }
}
