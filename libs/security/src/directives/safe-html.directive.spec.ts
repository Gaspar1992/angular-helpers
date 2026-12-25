import { Component, DOCUMENT, PLATFORM_ID, signal } from '@angular/core';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { vi, describe, beforeEach, it, expect } from 'vitest';
import { SafeHtmlDirective } from './safe-html.directive';
import { InputSanitizerService } from '../services/input-sanitizer.service';

@Component({
  template: `<div [safeHtml]="htmlValue()"></div>`,
  imports: [SafeHtmlDirective],
})
class TestComponent {
  readonly htmlValue = signal<string | null>(null);
}

describe('SafeHtmlDirective', () => {
  let fixture: ComponentFixture<TestComponent>;
  let component: TestComponent;
  let element: HTMLElement;
  let sanitizer: InputSanitizerService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TestComponent],
      providers: [InputSanitizerService],
    });

    fixture = TestBed.createComponent(TestComponent);
    component = fixture.componentInstance;
    element = fixture.nativeElement.querySelector('div');
    sanitizer = TestBed.inject(InputSanitizerService);

    fixture.detectChanges();
  });

  it('should render empty string when htmlValue is null', () => {
    component.htmlValue.set(null);
    fixture.detectChanges();
    expect(element.innerHTML).toBe('');
  });

  it('should render sanitized HTML', () => {
    component.htmlValue.set('<p>Hello <script>alert(1)</script>World</p>');
    fixture.detectChanges();
    expect(element.innerHTML).toBe('<p>Hello World</p>');
  });

  it('should utilize getTrustedHtml when rendering', () => {
    const getTrustedHtmlSpy = vi.spyOn(sanitizer, 'getTrustedHtml');
    component.htmlValue.set('<b>Bold</b>');
    fixture.detectChanges();

    expect(getTrustedHtmlSpy).toHaveBeenCalledWith('<b>Bold</b>');
    expect(element.innerHTML).toBe('<b>Bold</b>');
  });

  it('should trigger only one sanitization pass per update in browser mode', () => {
    const sanitizeHtmlSpy = vi.spyOn(sanitizer, 'sanitizeHtml');
    const getTrustedHtmlSpy = vi.spyOn(sanitizer, 'getTrustedHtml');

    component.htmlValue.set('<p>Single <b>pass</b><script>alert(1)</script></p>');
    fixture.detectChanges();

    expect(getTrustedHtmlSpy).toHaveBeenCalledTimes(1);
    expect(getTrustedHtmlSpy).toHaveBeenCalledWith(
      '<p>Single <b>pass</b><script>alert(1)</script></p>',
    );
    expect(sanitizeHtmlSpy).toHaveBeenCalledTimes(1);
    expect(element.innerHTML).toBe('<p>Single <b>pass</b></p>');
  });

  it('should trigger only one sanitization pass per update when Trusted Types is available', () => {
    const originalTT = (window as unknown as { trustedTypes?: unknown }).trustedTypes;
    const originalPolicies = (window as unknown as { __ttPolicies?: unknown }).__ttPolicies;
    const createHTMLCalls: string[] = [];

    try {
      delete (window as unknown as { __ttPolicies?: unknown }).__ttPolicies;
      (window as unknown as { trustedTypes: unknown }).trustedTypes = {
        createPolicy: vi.fn(
          (
            _name: string,
            rules: {
              createHTML?: (input: string) => string;
              createScript?: (input: string) => string;
            },
          ) => ({
            createHTML: rules.createHTML
              ? vi.fn((input: string) => {
                  createHTMLCalls.push(input);
                  return rules.createHTML!(input);
                })
              : undefined,
            createScript: rules.createScript
              ? vi.fn((input: string) => rules.createScript!(input))
              : undefined,
          }),
        ),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [TestComponent],
        providers: [InputSanitizerService],
      });

      const ttFixture = TestBed.createComponent(TestComponent);
      const ttComponent = ttFixture.componentInstance;
      const ttElement: HTMLElement = ttFixture.nativeElement.querySelector('div');
      const ttSanitizer = TestBed.inject(InputSanitizerService);

      const sanitizeHtmlSpy = vi.spyOn(ttSanitizer, 'sanitizeHtml');
      const getTrustedHtmlSpy = vi.spyOn(ttSanitizer, 'getTrustedHtml');

      ttComponent.htmlValue.set('<p>Trusted <script>alert(1)</script><b>HTML</b></p>');
      ttFixture.detectChanges();

      expect(getTrustedHtmlSpy).toHaveBeenCalledTimes(1);
      expect(sanitizeHtmlSpy).not.toHaveBeenCalled();
      expect(createHTMLCalls).toEqual(['<p>Trusted <script>alert(1)</script><b>HTML</b></p>']);
      expect(ttElement.innerHTML).toBe('<p>Trusted <b>HTML</b></p>');
    } finally {
      if (originalTT !== undefined) {
        (window as unknown as { trustedTypes?: unknown }).trustedTypes = originalTT;
      } else {
        delete (window as unknown as { trustedTypes?: unknown }).trustedTypes;
      }
      if (originalPolicies !== undefined) {
        (window as unknown as { __ttPolicies?: unknown }).__ttPolicies = originalPolicies;
      } else {
        delete (window as unknown as { __ttPolicies?: unknown }).__ttPolicies;
      }
    }
  });

  it('should trigger only one sanitization pass per update in SSR mode', () => {
    const originalParser = globalThis.DOMParser;
    try {
      delete (globalThis as unknown as { DOMParser?: typeof DOMParser }).DOMParser;

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [TestComponent],
        providers: [
          InputSanitizerService,
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: DOCUMENT, useValue: document },
        ],
      });

      const ssrFixture = TestBed.createComponent(TestComponent);
      const ssrComponent = ssrFixture.componentInstance;
      const ssrElement: HTMLElement = ssrFixture.nativeElement.querySelector('div');
      const ssrSanitizer = TestBed.inject(InputSanitizerService);

      const sanitizeHtmlSpy = vi.spyOn(ssrSanitizer, 'sanitizeHtml');
      const getTrustedHtmlSpy = vi.spyOn(ssrSanitizer, 'getTrustedHtml');

      ssrComponent.htmlValue.set('<p>SSR <script>alert(1)</script><b>Single</b></p>');
      ssrFixture.detectChanges();

      expect(getTrustedHtmlSpy).toHaveBeenCalledTimes(1);
      expect(sanitizeHtmlSpy).toHaveBeenCalledTimes(1);
      expect(ssrElement.innerHTML).toBe('<p>SSR <b>Single</b></p>');
    } finally {
      globalThis.DOMParser = originalParser;
    }
  });

  it('should fail closed and render empty string when sanitizer is not supported', () => {
    vi.spyOn(sanitizer, 'isSupported').mockReturnValue(false);
    component.htmlValue.set('<img src=x onerror=alert(1)>');
    fixture.detectChanges();

    expect(element.innerHTML).toBe('');
  });

  it('should sanitize and render HTML on SSR using injected DOCUMENT when DOMParser is unavailable', () => {
    const originalParser = globalThis.DOMParser;
    try {
      delete (globalThis as any).DOMParser;

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [TestComponent],
        providers: [
          InputSanitizerService,
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: DOCUMENT, useValue: document },
        ],
      });

      const ssrFixture = TestBed.createComponent(TestComponent);
      const ssrComponent = ssrFixture.componentInstance;
      const ssrElement: HTMLElement = ssrFixture.nativeElement.querySelector('div');

      ssrComponent.htmlValue.set('<p>SSR <script>alert(1)</script><b>Rendered</b></p>');
      ssrFixture.detectChanges();

      expect(ssrElement.innerHTML).toBe('<p>SSR <b>Rendered</b></p>');
    } finally {
      globalThis.DOMParser = originalParser;
    }
  });

  it('should fail closed on SSR when DOCUMENT lacks createHTMLDocument', () => {
    const originalParser = globalThis.DOMParser;
    const originalCreateHTMLDocument = document.implementation.createHTMLDocument;
    try {
      delete (globalThis as any).DOMParser;
      Object.defineProperty(document.implementation, 'createHTMLDocument', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [TestComponent],
        providers: [
          InputSanitizerService,
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: DOCUMENT, useValue: document },
        ],
      });

      const ssrFixture = TestBed.createComponent(TestComponent);
      const ssrComponent = ssrFixture.componentInstance;
      const ssrElement: HTMLElement = ssrFixture.nativeElement.querySelector('div');

      ssrComponent.htmlValue.set('<p>Should fail closed</p>');
      ssrFixture.detectChanges();

      expect(ssrElement.innerHTML).toBe('');
    } finally {
      globalThis.DOMParser = originalParser;
      Object.defineProperty(document.implementation, 'createHTMLDocument', {
        value: originalCreateHTMLDocument,
        configurable: true,
        writable: true,
      });
    }
  });
});
