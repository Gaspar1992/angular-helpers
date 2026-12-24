import { Directive, ElementRef, Renderer2, effect, inject, input } from '@angular/core';
import { InputSanitizerService } from '../services/input-sanitizer.service';

@Directive({
  selector: '[safeHtml]',
})
export class SafeHtmlDirective {
  private readonly elementRef = inject(ElementRef);
  private readonly renderer = inject(Renderer2);
  private readonly sanitizer = inject(InputSanitizerService);

  readonly safeHtml = input<string | null>(null);

  constructor() {
    effect(() => {
      const htmlVal = this.safeHtml();
      if (htmlVal === null || htmlVal === undefined) {
        this.renderer.setProperty(this.elementRef.nativeElement, 'innerHTML', '');
        return;
      }

      if (this.sanitizer.isSupported()) {
        const sanitized = this.sanitizer.sanitizeHtml(htmlVal);
        const trusted = this.sanitizer.getTrustedHtml(sanitized);
        this.renderer.setProperty(this.elementRef.nativeElement, 'innerHTML', trusted);
      } else {
        this.renderer.setProperty(this.elementRef.nativeElement, 'innerHTML', '');
      }
    });
  }
}
