import { bench, describe } from 'vitest';
import {
  assessPasswordStrength,
  containsScriptInjection,
  containsSqlInjectionHints,
  isHtmlSafe,
  isUrlSafe,
} from './validators-core';

const cleanHtml = '<p>Hello <strong>Angular</strong> world!</p>';
const maliciousHtml = '<div onclick="alert(1)"><script>fetch("https://evil.test")</script></div>';
const safeUrl = 'https://angular.dev/guide/signals?tab=overview';
const sqlInput = "admin' OR 1=1; DROP TABLE users;--";

describe('security validators-core benchmarks', () => {
  bench('assessPasswordStrength: strong passphrase', () => {
    assessPasswordStrength('C0mpl3x!Passphrase#2026');
  });

  bench('isHtmlSafe + containsScriptInjection: clean HTML', () => {
    isHtmlSafe(cleanHtml);
    containsScriptInjection(cleanHtml);
  });

  bench('isHtmlSafe + containsScriptInjection: XSS payload', () => {
    isHtmlSafe(maliciousHtml);
    containsScriptInjection(maliciousHtml);
  });

  bench('isUrlSafe + containsSqlInjectionHints', () => {
    isUrlSafe(safeUrl);
    containsSqlInjectionHints(sqlInput);
  });
});
