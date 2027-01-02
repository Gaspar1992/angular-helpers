import { describe, it, expect } from 'vitest';
import { sanitizeReturnUrl } from './return-url';

describe('sanitizeReturnUrl', () => {
  it('accepts safe relative paths with optional query strings and fragments', () => {
    expect(sanitizeReturnUrl('/')).toBe('/');
    expect(sanitizeReturnUrl('/dashboard')).toBe('/dashboard');
    expect(sanitizeReturnUrl('/admin/users?tab=active&page=2#top')).toBe(
      '/admin/users?tab=active&page=2#top',
    );
    expect(sanitizeReturnUrl('  /account/settings  ')).toBe('/account/settings');
  });

  it('rejects external URLs, protocol-relative URLs, dangerous schemes, backslashes, and control characters', () => {
    expect(sanitizeReturnUrl(null)).toBeNull();
    expect(sanitizeReturnUrl(undefined)).toBeNull();
    expect(sanitizeReturnUrl('')).toBeNull();
    expect(sanitizeReturnUrl('   ')).toBeNull();
    expect(sanitizeReturnUrl('https://evil.example/login')).toBeNull();
    expect(sanitizeReturnUrl('http://evil.example')).toBeNull();
    expect(sanitizeReturnUrl('//evil.example/path')).toBeNull();
    expect(sanitizeReturnUrl('/\\evil.example')).toBeNull();
    expect(sanitizeReturnUrl('\\/evil.example')).toBeNull();
    expect(sanitizeReturnUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeReturnUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeReturnUrl('dashboard')).toBeNull();
    expect(sanitizeReturnUrl('/admin\r\nSet-Cookie: a=b')).toBeNull();
    expect(sanitizeReturnUrl('/admin\0/secret')).toBeNull();
  });
});
