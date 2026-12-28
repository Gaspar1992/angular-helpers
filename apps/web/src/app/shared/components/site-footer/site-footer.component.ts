import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgOptimizedImage } from '@angular/common';

export type SiteFooterVariant = 'default' | 'compact';

@Component({
  selector: 'app-site-footer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, NgOptimizedImage],
  template: `
    <footer
      lang="en"
      class="border-t border-base-content/5 bg-base-100"
      [attr.data-variant]="variant()"
      [class.py-12]="variant() === 'default'"
      [class.py-4]="variant() === 'compact'"
      [class.px-4]="variant() === 'compact'"
      [class.sm:px-6]="variant() === 'compact'"
    >
      <div
        class="max-width-container flex flex-col items-center text-center xl:flex-row xl:justify-between xl:text-left"
        [class.gap-6]="variant() === 'default'"
        [class.gap-3]="variant() === 'compact'"
        [class.sm:gap-4]="variant() === 'compact'"
      >
        <div
          class="flex shrink-0 items-center whitespace-nowrap font-bold text-base-content/70"
          [class.gap-2.5]="variant() === 'default'"
          [class.text-sm]="variant() === 'default'"
          [class.gap-2]="variant() === 'compact'"
          [class.text-xs]="variant() === 'compact'"
        >
          <img
            ngSrc="icon.webp"
            alt="Angular Helpers"
            width="24"
            height="24"
            class="shrink-0 opacity-80"
            [class.w-5]="variant() === 'compact'"
            [class.h-5]="variant() === 'compact'"
          />
          <span class="tracking-tight">Angular Helpers</span>
        </div>

        <nav
          class="flex flex-wrap justify-center"
          [class.gap-x-3]="variant() === 'default'"
          [class.gap-y-1]="variant() === 'default'"
          [class.xl:gap-x-4]="variant() === 'default'"
          [class.gap-x-1.5]="variant() === 'compact'"
          [class.gap-y-0.5]="variant() === 'compact'"
          [class.sm:gap-x-3.5]="variant() === 'compact'"
          aria-label="Footer navigation"
        >
          <a
            routerLink="/docs"
            class="inline-flex items-center justify-center min-h-11 min-w-11 px-2 text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            [class.text-sm]="variant() === 'default'"
            [class.text-xs]="variant() === 'compact'"
            >Docs</a
          >
          <a
            routerLink="/demo"
            class="inline-flex items-center justify-center min-h-11 min-w-11 px-2 text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            [class.text-sm]="variant() === 'default'"
            [class.text-xs]="variant() === 'compact'"
            >Demo</a
          >
          <a
            routerLink="/blog"
            class="inline-flex items-center justify-center min-h-11 min-w-11 px-2 text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            [class.text-sm]="variant() === 'default'"
            [class.text-xs]="variant() === 'compact'"
            >Blog</a
          >
          <a
            routerLink="/es"
            hreflang="es"
            lang="es"
            class="inline-flex items-center justify-center min-h-11 min-w-11 px-2 text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            [class.text-sm]="variant() === 'default'"
            [class.text-xs]="variant() === 'compact'"
            >Español</a
          >
          <a
            href="https://github.com/Gaspar1992/angular-helpers/blob/main/README.es.md"
            target="_blank"
            rel="noopener noreferrer"
            hreflang="es"
            class="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-2 text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            [class.text-sm]="variant() === 'default'"
            [class.text-xs]="variant() === 'compact'"
            >README.es.md <span aria-hidden="true" class="text-xs opacity-75">↗</span></a
          >
          <a
            href="https://github.com/Gaspar1992/angular-helpers"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-2 text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            [class.text-sm]="variant() === 'default'"
            [class.text-xs]="variant() === 'compact'"
            >GitHub <span aria-hidden="true" class="text-xs opacity-75">↗</span></a
          >
          <a
            href="https://www.linkedin.com/in/grodriguez1992"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-2 text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            [class.text-sm]="variant() === 'default'"
            [class.text-xs]="variant() === 'compact'"
            >LinkedIn <span aria-hidden="true" class="text-xs opacity-75">↗</span></a
          >
          <a
            href="rss.xml"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-2 text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            [class.text-sm]="variant() === 'default'"
            [class.text-xs]="variant() === 'compact'"
            aria-label="RSS feed"
            >RSS <span aria-hidden="true" class="text-xs opacity-75">↗</span></a
          >
          <a
            href="https://github.com/Gaspar1992/angular-helpers/issues/new"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-2 text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            [class.text-sm]="variant() === 'default'"
            [class.text-xs]="variant() === 'compact'"
            >Report Issue <span aria-hidden="true" class="text-xs opacity-75">↗</span></a
          >
        </nav>

        <p
          class="shrink-0 whitespace-nowrap text-[10px] font-black uppercase tracking-[0.2em] text-base-content/70 m-0"
        >
          MIT License
        </p>
      </div>
    </footer>
  `,
})
export class SiteFooterComponent {
  readonly variant = input<SiteFooterVariant>('default');
}
