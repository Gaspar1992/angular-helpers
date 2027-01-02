import { SecurityContext } from '@angular/core';
import type { DomSanitizer } from '@angular/platform-browser';
import { marked } from 'marked';

/**
 * Parses GitHub-flavored Markdown into HTML and sanitizes it via Angular's `DomSanitizer`.
 */
export function renderStudioMarkdown(content: string, sanitizer: DomSanitizer): string {
  const rawHtml = marked.parse(content, {
    async: false,
    gfm: true,
    breaks: true,
  }) as string;
  return sanitizer.sanitize(SecurityContext.HTML, rawHtml) ?? '';
}
