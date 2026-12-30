import { TestBed } from '@angular/core/testing';
import { DOCUMENT, Injector, PLATFORM_ID } from '@angular/core';
import { vi, describe, beforeEach, afterEach, it, expect } from 'vitest';
import { InputSanitizerService, SANITIZER_CONFIG } from './input-sanitizer.service';

describe('InputSanitizerService', () => {
  let service: InputSanitizerService;

  describe('without Trusted Types support', () => {
    let originalTT: any;

    beforeEach(() => {
      originalTT = (window as any).trustedTypes;
      delete (window as any).trustedTypes;
      delete (window as any).__ttPolicies;

      TestBed.configureTestingModule({
        providers: [InputSanitizerService, { provide: PLATFORM_ID, useValue: 'browser' }],
      });
      service = TestBed.inject(InputSanitizerService);
    });

    afterEach(() => {
      if (originalTT) {
        (window as any).trustedTypes = originalTT;
      }
      delete (window as any).__ttPolicies;
    });

    it('should be created', () => {
      expect(service).toBeTruthy();
    });

    it('should return sanitized string from getTrustedHtml', () => {
      const html = '<div><b>hello</b><script>alert(1)</script></div>';
      expect(service.getTrustedHtml(html)).toBe('<b>hello</b>');
    });

    it('isSupported returns true in browser and in SSR when DOCUMENT is injected', () => {
      expect(service.isSupported()).toBe(true);

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [InputSanitizerService, { provide: PLATFORM_ID, useValue: 'server' }],
      });
      const ssrService = TestBed.inject(InputSanitizerService);
      expect(ssrService.isSupported()).toBe(true);
    });

    it('isSupported returns false in SSR when DOCUMENT is missing or lacks createHTMLDocument', () => {
      const missingDocInjector = Injector.create({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: InputSanitizerService, useClass: InputSanitizerService, deps: [] },
        ],
      });
      const ssrMissingDocService = missingDocInjector.get(InputSanitizerService);
      expect(ssrMissingDocService.isSupported()).toBe(false);

      const nullDocInjector = Injector.create({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: DOCUMENT, useValue: null },
          { provide: InputSanitizerService, useClass: InputSanitizerService, deps: [] },
        ],
      });
      const ssrNullDocService = nullDocInjector.get(InputSanitizerService);
      expect(ssrNullDocService.isSupported()).toBe(false);

      const invalidDocInjector = Injector.create({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: DOCUMENT, useValue: {} },
          { provide: InputSanitizerService, useClass: InputSanitizerService, deps: [] },
        ],
      });
      const ssrInvalidDocService = invalidDocInjector.get(InputSanitizerService);
      expect(ssrInvalidDocService.isSupported()).toBe(false);
    });

    it('sanitizeHtml uses DOMParser fallback', () => {
      const dirty = '<p>Test <b>bold</b><script>alert(1)</script></p>';
      const clean = service.sanitizeHtml(dirty);
      expect(clean).toBe('<p>Test <b>bold</b></p>');
    });

    it('sanitizeHtml and getTrustedHtml resist DOM clobbering form payloads', () => {
      const clobberedChildNodes =
        '<form><input name="childNodes"><img src="x" data-unsanitized="true"></form>';
      expect(service.sanitizeHtml(clobberedChildNodes)).toBe('');
      expect(service.getTrustedHtml(clobberedChildNodes)).toBe('');

      const clobberedTagName = '<form><input name="tagName"></form>';
      expect(() => service.sanitizeHtml(clobberedTagName)).not.toThrow();
      expect(service.sanitizeHtml(clobberedTagName)).toBe('');
    });

    it('sanitizeHtml sanitizes HTML on SSR using injected DOCUMENT without global DOMParser or browser APIs', () => {
      const originalParser = globalThis.DOMParser;
      const originalSetHTML = (Element.prototype as any).setHTML;
      const originalSanitizer = (window as any).Sanitizer;
      const setHTMLSpy = vi.fn();
      const sanitizerSpy = vi.fn();

      try {
        delete (globalThis as any).DOMParser;
        Object.defineProperty(Element.prototype, 'setHTML', {
          value: setHTMLSpy,
          configurable: true,
          writable: true,
        });
        (window as any).Sanitizer = sanitizerSpy;

        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [
            InputSanitizerService,
            { provide: PLATFORM_ID, useValue: 'server' },
            { provide: DOCUMENT, useValue: document },
          ],
        });
        const ssrService = TestBed.inject(InputSanitizerService);

        expect(ssrService.isSupported()).toBe(true);
        const clean = ssrService.sanitizeHtml(
          '<div><p onclick="alert(1)">SSR <b>safe</b><script>alert(1)</script></p></div>',
        );
        expect(clean).toBe('<p>SSR <b>safe</b></p>');
        expect(ssrService.getTrustedHtml('<b>ok</b><script>x()</script>')).toBe('<b>ok</b>');
        expect(setHTMLSpy).not.toHaveBeenCalled();
        expect(sanitizerSpy).not.toHaveBeenCalled();
      } finally {
        globalThis.DOMParser = originalParser;
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        } else {
          delete (Element.prototype as any).setHTML;
        }
        if (originalSanitizer) {
          (window as any).Sanitizer = originalSanitizer;
        } else {
          delete (window as any).Sanitizer;
        }
      }
    });

    it('sanitizeHtml throws when not supported in SSR without DOCUMENT', () => {
      const missingDocInjector = Injector.create({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: InputSanitizerService, useClass: InputSanitizerService, deps: [] },
        ],
      });
      const ssrService = missingDocInjector.get(InputSanitizerService);
      expect(() => ssrService.sanitizeHtml('<div></div>')).toThrow(
        /requires a browser environment/,
      );
    });

    it('sanitizeHtml passes W3C SanitizerConfig to Element.prototype.setHTML and strips disallowed tags', () => {
      const originalSetHTML = (Element.prototype as any).setHTML;
      const receivedConfigs: any[] = [];

      try {
        Object.defineProperty(Element.prototype, 'setHTML', {
          value: function (this: HTMLElement, input: string, options?: { sanitizer?: any }) {
            const sanitizer = options?.sanitizer;
            receivedConfigs.push(sanitizer);

            // W3C-compliant mock: only recognizes `elements` and `attributes`
            const elementMap = new Map<string, Set<string>>();
            const globalAttrs = new Set<string>(
              Array.isArray(sanitizer?.attributes) ? sanitizer.attributes : [],
            );

            if (Array.isArray(sanitizer?.elements)) {
              for (const entry of sanitizer.elements) {
                if (typeof entry === 'string') {
                  elementMap.set(entry.toLowerCase(), new Set(globalAttrs));
                } else if (entry && typeof entry.name === 'string') {
                  const allowed = new Set<string>(globalAttrs);
                  if (Array.isArray(entry.attributes)) {
                    for (const attr of entry.attributes) {
                      allowed.add(attr);
                    }
                  }
                  elementMap.set(entry.name.toLowerCase(), allowed);
                }
              }
            }

            const doc = new DOMParser().parseFromString(input, 'text/html');
            const filterNode = (parent: Element) => {
              for (const child of Array.from(parent.childNodes)) {
                if (child.nodeType !== Node.ELEMENT_NODE) continue;
                const el = child as Element;
                const tag = el.tagName.toLowerCase();
                const allowedAttrs = elementMap.get(tag);
                if (!allowedAttrs) {
                  el.remove();
                  continue;
                }
                for (const attr of Array.from(el.attributes)) {
                  if (!allowedAttrs.has(attr.name)) {
                    el.removeAttribute(attr.name);
                  }
                }
                filterNode(el);
              }
            };

            filterNode(doc.body);
            this.innerHTML = doc.body.innerHTML;
          },
          configurable: true,
          writable: true,
        });

        const html = service.sanitizeHtml(
          '<form action="https://example.invalid"><input name="marker"></form><b>ok</b><a href="https://example.com" onclick="alert(1)">link</a>',
        );

        expect(receivedConfigs).toHaveLength(1);
        expect(receivedConfigs[0]).toEqual({
          elements: expect.arrayContaining([
            { name: 'b' },
            { name: 'a', attributes: ['href'] },
            { name: 'p' },
          ]),
          attributes: [],
        });
        expect(receivedConfigs[0]).not.toHaveProperty('allowElements');
        expect(receivedConfigs[0]).not.toHaveProperty('allowAttributes');

        expect(html).not.toContain('<form');
        expect(html).not.toContain('<input');
        expect(html).toContain('<b>ok</b>');
        expect(html).toContain('<a href="https://example.com">link</a>');
        expect(html).not.toContain('onclick');
      } finally {
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        } else {
          delete (Element.prototype as any).setHTML;
        }
      }
    });

    it('sanitizeHtml translates custom allowedTags and allowedAttributes for Element.prototype.setHTML', () => {
      const originalSetHTML = (Element.prototype as any).setHTML;
      let capturedConfig: any;

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          InputSanitizerService,
          { provide: PLATFORM_ID, useValue: 'browser' },
          {
            provide: SANITIZER_CONFIG,
            useValue: {
              allowedTags: ['span', 'a'],
              allowedAttributes: { a: ['href', 'title'], span: ['class'] },
            },
          },
        ],
      });
      const customService = TestBed.inject(InputSanitizerService);

      try {
        Object.defineProperty(Element.prototype, 'setHTML', {
          value: function (this: HTMLElement, _input: string, options?: { sanitizer?: any }) {
            capturedConfig = options?.sanitizer;
            this.innerHTML = '<span class="ok">hi</span>';
          },
          configurable: true,
          writable: true,
        });

        const result = customService.sanitizeHtml('<span class="ok">hi</span>');
        expect(result).toBe('<span class="ok">hi</span>');
        expect(capturedConfig).toEqual({
          elements: [
            { name: 'span', attributes: ['class'] },
            { name: 'a', attributes: ['href', 'title'] },
          ],
          attributes: [],
        });
      } finally {
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        } else {
          delete (Element.prototype as any).setHTML;
        }
      }
    });

    it('sanitizeHtml falls back to DOMParser allowlist when setHTML with config throws', () => {
      const originalSetHTML = (Element.prototype as any).setHTML;
      const setHTMLSpy = vi.fn().mockImplementation(() => {
        throw new TypeError('Unsupported sanitizer config');
      });
      try {
        Object.defineProperty(Element.prototype, 'setHTML', {
          value: setHTMLSpy,
          configurable: true,
          writable: true,
        });

        const result = service.sanitizeHtml('<p>Safe</p><script>alert(1)</script>');
        expect(setHTMLSpy).toHaveBeenCalledTimes(1);
        expect(result).toBe('<p>Safe</p>');
      } finally {
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        } else {
          delete (Element.prototype as any).setHTML;
        }
      }
    });

    it('sanitizeHtml uses window.Sanitizer with inverted allowAttributes when setHTML is unavailable', () => {
      const originalSetHTML = (Element.prototype as any).setHTML;
      const originalSanitizer = (window as any).Sanitizer;
      let capturedConfig: any;

      try {
        delete (Element.prototype as any).setHTML;

        class MockSanitizer {
          constructor(public config: any) {
            capturedConfig = config;
          }
          sanitizeToString(_input: string) {
            return '<p>sanitized via Sanitizer API</p>';
          }
        }
        (window as any).Sanitizer = MockSanitizer;

        const result = service.sanitizeHtml('<p>test</p>');
        expect(result).toBe('<p>sanitized via Sanitizer API</p>');
        expect(capturedConfig.allowElements).toContain('a');
        expect(capturedConfig.allowAttributes).toEqual({ href: ['a'] });
      } finally {
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        }
        if (originalSanitizer) {
          (window as any).Sanitizer = originalSanitizer;
        } else {
          delete (window as any).Sanitizer;
        }
      }
    });

    it('reuses cached W3C SanitizerConfig and scratch div across setHTML calls and clears scratch div', () => {
      const originalSetHTML = (Element.prototype as any).setHTML;
      const seenConfigs: unknown[] = [];
      const seenElements: HTMLElement[] = [];

      try {
        Object.defineProperty(Element.prototype, 'setHTML', {
          value: function (this: HTMLElement, input: string, options?: { sanitizer?: unknown }) {
            seenConfigs.push(options?.sanitizer);
            seenElements.push(this);
            this.innerHTML = input;
          },
          configurable: true,
          writable: true,
        });

        expect(service.sanitizeHtml('<b>first</b>')).toBe('<b>first</b>');
        expect(service.sanitizeHtml('<i>second</i>')).toBe('<i>second</i>');

        expect(seenConfigs).toHaveLength(2);
        expect(seenConfigs[0]).toBe(seenConfigs[1]);
        expect(seenElements[0]).toBe(seenElements[1]);
        expect(seenElements[0].innerHTML).toBe('');
      } finally {
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        } else {
          delete (Element.prototype as any).setHTML;
        }
      }
    });

    it('reuses cached legacy Sanitizer instance and clears scratch div even when sanitizeToString throws', () => {
      const originalSetHTML = (Element.prototype as any).setHTML;
      const originalSanitizer = (window as any).Sanitizer;
      let ctorCalls = 0;

      try {
        delete (Element.prototype as any).setHTML;

        class MockSanitizer {
          constructor(public config: unknown) {
            ctorCalls++;
          }
          sanitizeToString(input: string) {
            if (input.includes('boom')) {
              throw new Error('sanitize failure');
            }
            return input;
          }
        }
        (window as any).Sanitizer = MockSanitizer;

        expect(service.sanitizeHtml('<b>one</b>')).toBe('<b>one</b>');
        expect(service.sanitizeHtml('<i>two</i>')).toBe('<i>two</i>');
        expect(ctorCalls).toBe(1);

        // Falls back to DOMParser when sanitizeToString throws
        expect(service.sanitizeHtml('<p>boom<script>alert(1)</script></p>')).toBe('<p>boom</p>');
      } finally {
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        }
        if (originalSanitizer) {
          (window as any).Sanitizer = originalSanitizer;
        } else {
          delete (window as any).Sanitizer;
        }
      }
    });

    it('strips disallowed URL schemes on Element.prototype.setHTML branch for sanitizeHtml and getTrustedHtml', () => {
      const originalSetHTML = (Element.prototype as any).setHTML;

      try {
        Object.defineProperty(Element.prototype, 'setHTML', {
          value: function (this: HTMLElement, input: string) {
            // Simulate a native setHTML implementation that permits URL attributes without scheme filtering
            this.innerHTML = input;
          },
          configurable: true,
          writable: true,
        });

        expect(service.sanitizeHtml('<a href="javascript:void(0)">Link</a>')).toBe('<a>Link</a>');
        expect(service.sanitizeHtml('<a href="data:text/html,marker">Link</a>')).toBe(
          '<a>Link</a>',
        );
        expect(service.sanitizeHtml('<a href="vbscript:void(0)">Link</a>')).toBe('<a>Link</a>');
        expect(service.sanitizeHtml('<a href="blob:https://example.com/id">Link</a>')).toBe(
          '<a>Link</a>',
        );
        expect(service.sanitizeHtml('<a href="file:///etc/passwd">Link</a>')).toBe('<a>Link</a>');
        expect(service.sanitizeHtml('<a HREF=" \t\njavascript:alert(1)">Link</a>')).toBe(
          '<a>Link</a>',
        );
        expect(service.sanitizeHtml('<a href="\u0000javascript:alert(1)">Link</a>')).toBe(
          '<a>Link</a>',
        );
        expect(service.getTrustedHtml('<a href="data:text/html,marker">Link</a>')).toBe(
          '<a>Link</a>',
        );

        expect(service.sanitizeHtml('<a href="https://example.com/safe">Safe</a>')).toBe(
          '<a href="https://example.com/safe">Safe</a>',
        );
        expect(service.sanitizeHtml('<a href="http://example.com/safe">Safe</a>')).toBe(
          '<a href="http://example.com/safe">Safe</a>',
        );
      } finally {
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        } else {
          delete (Element.prototype as any).setHTML;
        }
      }
    });

    it('strips disallowed URL schemes on custom-allowed URL attributes and resists DOM clobbering on setHTML branch', () => {
      const originalSetHTML = (Element.prototype as any).setHTML;

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          InputSanitizerService,
          { provide: PLATFORM_ID, useValue: 'browser' },
          {
            provide: SANITIZER_CONFIG,
            useValue: {
              allowedTags: ['a', 'img', 'form', 'input', 'button', 'object', 'video'],
              allowedAttributes: {
                a: ['href'],
                img: ['src', 'alt'],
                form: ['action'],
                input: ['name'],
                button: ['formaction'],
                object: ['data'],
                video: ['poster'],
              },
            },
          },
        ],
      });
      const customService = TestBed.inject(InputSanitizerService);

      try {
        Object.defineProperty(Element.prototype, 'setHTML', {
          value: function (this: HTMLElement, input: string) {
            this.innerHTML = input;
          },
          configurable: true,
          writable: true,
        });

        expect(customService.sanitizeHtml('<img src="javascript:alert(1)" alt="pic">')).toBe(
          '<img alt="pic">',
        );
        expect(
          customService.sanitizeHtml('<img src="https://example.com/pic.png" alt="pic">'),
        ).toBe('<img src="https://example.com/pic.png" alt="pic">');

        expect(
          customService.sanitizeHtml(
            '<form action="vbscript:msgbox(1)"><button formaction="data:text/html,x">Go</button></form>',
          ),
        ).toBe('<form><button>Go</button></form>');
        expect(
          customService.sanitizeHtml(
            '<form action="https://example.com/submit"><button formaction="http://example.com/alt">Go</button></form>',
          ),
        ).toBe(
          '<form action="https://example.com/submit"><button formaction="http://example.com/alt">Go</button></form>',
        );

        expect(
          customService.sanitizeHtml(
            '<object data="data:text/html,x"></object><video poster="javascript:alert(1)"></video>',
          ),
        ).toBe('<object></object><video></video>');

        // DOM clobbering payload inside tempDiv must not bypass URL attribute stripping
        const clobbered =
          '<form action="javascript:alert(1)"><input name="attributes"><input name="removeAttribute"><input name="childNodes"><a href="data:text/html,marker">Link</a></form>';
        expect(customService.sanitizeHtml(clobbered)).toBe(
          '<form><input name="attributes"><input name="removeAttribute"><input name="childNodes"><a>Link</a></form>',
        );
      } finally {
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        } else {
          delete (Element.prototype as any).setHTML;
        }
      }
    });

    it('strips disallowed URL schemes on legacy window.Sanitizer branch for sanitizeHtml, getTrustedHtml, and custom attributes', () => {
      const originalSetHTML = (Element.prototype as any).setHTML;
      const originalSanitizer = (window as any).Sanitizer;

      try {
        delete (Element.prototype as any).setHTML;

        class MockSanitizer {
          constructor(public config: unknown) {}
          sanitizeToString(input: string) {
            return input;
          }
        }
        (window as any).Sanitizer = MockSanitizer;

        expect(service.sanitizeHtml('<a href="javascript:void(0)">Link</a>')).toBe('<a>Link</a>');
        expect(service.sanitizeHtml('<a href="data:text/html,marker">Link</a>')).toBe(
          '<a>Link</a>',
        );
        expect(service.sanitizeHtml('<a href="vbscript:void(0)">Link</a>')).toBe('<a>Link</a>');
        expect(service.sanitizeHtml('<a HREF="  javascript:alert(1)">Link</a>')).toBe(
          '<a>Link</a>',
        );
        expect(service.getTrustedHtml('<a href="javascript:void(0)">Link</a>')).toBe('<a>Link</a>');
        expect(service.sanitizeHtml('<a href="https://example.com/ok">Ok</a>')).toBe(
          '<a href="https://example.com/ok">Ok</a>',
        );

        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [
            InputSanitizerService,
            { provide: PLATFORM_ID, useValue: 'browser' },
            {
              provide: SANITIZER_CONFIG,
              useValue: {
                allowedTags: ['img', 'form', 'input'],
                allowedAttributes: {
                  img: ['src'],
                  form: ['action'],
                  input: ['name'],
                },
              },
            },
          ],
        });
        const customService = TestBed.inject(InputSanitizerService);

        expect(
          customService.sanitizeHtml(
            '<img src="data:image/svg+xml,<svg/>"><form action="javascript:alert(1)"><input name="attributes"></form>',
          ),
        ).toBe('<img><form><input name="attributes"></form>');
        expect(
          customService.sanitizeHtml(
            '<img src="https://example.com/a.png"><form action="http://example.com/post"></form>',
          ),
        ).toBe(
          '<img src="https://example.com/a.png"><form action="http://example.com/post"></form>',
        );
      } finally {
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        }
        if (originalSanitizer) {
          (window as any).Sanitizer = originalSanitizer;
        } else {
          delete (window as any).Sanitizer;
        }
      }
    });

    it('falls back to sanitizeHtmlString when URL post-sanitization encounters an unexpected DOM error', () => {
      const originalSetHTML = (Element.prototype as any).setHTML;
      let setHTMLCalled = false;
      const brokenScratchDiv = {
        innerHTML: '',
        childNodes: null,
        setHTML(input: string) {
          setHTMLCalled = true;
          this.innerHTML = input;
        },
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          InputSanitizerService,
          { provide: PLATFORM_ID, useValue: 'browser' },
          {
            provide: DOCUMENT,
            useValue: {
              createElement: () => brokenScratchDiv,
              implementation: document.implementation,
            },
          },
        ],
      });
      const fallbackService = TestBed.inject(InputSanitizerService);

      try {
        Object.defineProperty(Element.prototype, 'setHTML', {
          value: function () {
            // Presence check only; brokenScratchDiv.setHTML is invoked
          },
          configurable: true,
          writable: true,
        });

        const result = fallbackService.sanitizeHtml(
          '<a href="javascript:alert(1)">Link</a><script>alert(1)</script>',
        );
        expect(setHTMLCalled).toBe(true);
        expect(brokenScratchDiv.innerHTML).toBe('');
        expect(result).toBe('<a>Link</a>');
      } finally {
        if (originalSetHTML) {
          Object.defineProperty(Element.prototype, 'setHTML', {
            value: originalSetHTML,
            configurable: true,
            writable: true,
          });
        } else {
          delete (Element.prototype as any).setHTML;
        }
      }
    });

    it('sanitizeUrl delegates to pure url sanitizer', () => {
      expect(service.sanitizeUrl('https://example.com')).toBe('https://example.com/');
      expect(service.sanitizeUrl('javascript:alert(1)')).toBeNull();
    });

    it('escapeHtml escapes HTML entities', () => {
      expect(service.escapeHtml('')).toBe('');
      expect(service.escapeHtml('Tom & Jerry <script>"quoted" \'single\'</script>')).toBe(
        'Tom &amp; Jerry &lt;script&gt;&quot;quoted&quot; &#x27;single&#x27;&lt;/script&gt;',
      );
    });

    it('sanitizeJson safely parses JSON and returns null for invalid input', () => {
      expect(service.sanitizeJson('')).toBeNull();
      expect(service.sanitizeJson('{"valid": true}')).toEqual({ valid: true });
      expect(service.sanitizeJson('invalid json {')).toBeNull();
    });
  });

  describe('with Trusted Types support', () => {
    let mockTT: any;
    let createdPolicies: Map<string, any>;
    let originalTT: any;

    beforeEach(() => {
      originalTT = (window as any).trustedTypes;
      createdPolicies = new Map();
      mockTT = {
        getPolicy: vi.fn().mockImplementation((name: string) => {
          return createdPolicies.get(name);
        }),
        createPolicy: vi.fn().mockImplementation((name: string, rules: any) => {
          const policy: any = {
            name,
          };
          if (rules.createHTML) {
            policy.createHTML = vi.fn().mockImplementation((input: string) => {
              const sanitized = rules.createHTML(input);
              return {
                toString: () => sanitized,
                type: 'TrustedHTML',
              };
            });
          }
          if (rules.createScript) {
            policy.createScript = vi.fn().mockImplementation((input: string) => {
              const sanitized = rules.createScript(input);
              return {
                toString: () => sanitized,
                type: 'TrustedScript',
              };
            });
          }
          if (rules.createScriptURL) {
            policy.createScriptURL = vi.fn().mockImplementation((input: string) => {
              const sanitized = rules.createScriptURL(input);
              return {
                toString: () => sanitized,
                type: 'TrustedScriptURL',
              };
            });
          }
          createdPolicies.set(name, policy);
          return policy;
        }),
      };

      (window as any).trustedTypes = mockTT;
      delete (window as any).__ttPolicies;
    });

    afterEach(() => {
      if (originalTT) {
        (window as any).trustedTypes = originalTT;
      } else {
        delete (window as any).trustedTypes;
      }
      delete (window as any).__ttPolicies;
    });

    it('should create policy with default name @angular-helpers/security', () => {
      TestBed.configureTestingModule({
        providers: [InputSanitizerService],
      });
      service = TestBed.inject(InputSanitizerService);

      expect(mockTT.createPolicy).toHaveBeenCalledWith(
        '@angular-helpers/security',
        expect.any(Object),
      );

      const res = service.getTrustedHtml('<span>test</span>');
      expect(res.toString()).toBe('<span>test</span>');
    });

    it('should create policy with name default and restrict createScriptURL to same-origin by default', () => {
      TestBed.configureTestingModule({
        providers: [
          InputSanitizerService,
          {
            provide: SANITIZER_CONFIG,
            useValue: { enableDefaultTrustedTypesPolicy: true },
          },
        ],
      });
      service = TestBed.inject(InputSanitizerService);

      expect(mockTT.createPolicy).toHaveBeenCalledWith('default', expect.any(Object));

      const defaultPolicy = createdPolicies.get('default');
      const origin = window.location.origin;

      expect(() => defaultPolicy.createScript('alert(1)')).toThrow(TypeError);
      expect(defaultPolicy.createScriptURL(`${origin}/app.js`).toString()).toBe(`${origin}/app.js`);
      expect(defaultPolicy.createScriptURL('/assets/chunk.js').toString()).toBe(
        `${origin}/assets/chunk.js`,
      );
      expect(defaultPolicy.createScriptURL('./worker.js').toString()).toBe(`${origin}/worker.js`);

      expect(() => defaultPolicy.createScriptURL('https://untrusted.example/marker.js')).toThrow(
        TypeError,
      );
      expect(() => defaultPolicy.createScriptURL('//untrusted.example/marker.js')).toThrow(
        TypeError,
      );
      expect(() => defaultPolicy.createScriptURL('javascript:alert(1)')).toThrow(TypeError);
      expect(() => defaultPolicy.createScriptURL('data:text/javascript,alert(1)')).toThrow(
        TypeError,
      );
      expect(() => defaultPolicy.createScriptURL('')).toThrow(TypeError);
    });

    it('should allow explicitly allowlisted https script origins in default Trusted Types policy', () => {
      TestBed.configureTestingModule({
        providers: [
          InputSanitizerService,
          {
            provide: SANITIZER_CONFIG,
            useValue: {
              enableDefaultTrustedTypesPolicy: true,
              allowedScriptOrigins: [
                'https://cdn.example.com/',
                'http://insecure.example.com',
                'not-a-valid-origin',
              ],
            },
          },
        ],
      });
      service = TestBed.inject(InputSanitizerService);

      const defaultPolicy = createdPolicies.get('default');
      expect(defaultPolicy.createScriptURL('https://cdn.example.com/lib.js').toString()).toBe(
        'https://cdn.example.com/lib.js',
      );
      expect(() => defaultPolicy.createScriptURL('https://untrusted.example/marker.js')).toThrow(
        TypeError,
      );
      expect(() => defaultPolicy.createScriptURL('http://cdn.example.com/lib.js')).toThrow(
        TypeError,
      );
      expect(() => defaultPolicy.createScriptURL('http://insecure.example.com/lib.js')).toThrow(
        TypeError,
      );
    });

    it('should reuse existing policy from __ttPolicies map if already registered', () => {
      const existingPolicy = {
        name: '@angular-helpers/security',
        createHTML: vi.fn().mockReturnValue('reused'),
      };
      (window as any).__ttPolicies = new Map([['@angular-helpers/security', existingPolicy]]);

      TestBed.configureTestingModule({
        providers: [InputSanitizerService],
      });
      service = TestBed.inject(InputSanitizerService);

      expect(mockTT.createPolicy).not.toHaveBeenCalled();
      expect(service.getTrustedHtml('test')).toBe('reused');
    });

    it('should sanitize HTML in the Trusted Types policy', () => {
      TestBed.configureTestingModule({
        providers: [InputSanitizerService],
      });
      service = TestBed.inject(InputSanitizerService);

      const policy = createdPolicies.get('@angular-helpers/security');
      const createHTMLSpy = vi.spyOn(policy, 'createHTML');

      const dirty = '<script>alert(1)</script><b>hello</b>';
      const res = service.getTrustedHtml(dirty);

      expect(createHTMLSpy).toHaveBeenCalledWith(dirty);
      expect(res.toString()).toBe('<b>hello</b>');
    });
  });
});
