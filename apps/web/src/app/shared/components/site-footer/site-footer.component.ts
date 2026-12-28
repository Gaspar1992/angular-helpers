import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgOptimizedImage } from '@angular/common';

@Component({
  selector: 'app-site-footer',
  imports: [RouterLink, NgOptimizedImage],
  template: `
    <footer class="py-12 border-t border-base-content/5 bg-base-100">
      <div
        class="max-width-container flex flex-col items-center gap-6 text-center xl:flex-row xl:justify-between xl:text-left"
      >
        <div
          class="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-sm font-bold text-base-content/70"
        >
          <img
            ngSrc="icon.webp"
            alt="Angular Helpers"
            width="24"
            height="24"
            class="shrink-0 opacity-80"
          />
          <span class="tracking-tight">Angular Helpers</span>
        </div>

        <nav
          class="flex flex-wrap gap-x-3 gap-y-1 xl:gap-x-4 justify-center"
          aria-label="Footer navigation"
        >
          <a
            routerLink="/docs"
            class="inline-flex items-center justify-center min-h-11 min-w-11 px-2 text-sm text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            >Docs</a
          >
          <a
            routerLink="/demo"
            class="inline-flex items-center justify-center min-h-11 min-w-11 px-2 text-sm text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            >Demo</a
          >
          <a
            routerLink="/blog"
            class="inline-flex items-center justify-center min-h-11 min-w-11 px-2 text-sm text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            >Blog</a
          >
          <a
            routerLink="/es"
            hreflang="es"
            class="inline-flex items-center justify-center min-h-11 min-w-11 px-2 text-sm text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            >Español</a
          >
          <a
            href="https://github.com/Gaspar1992/angular-helpers/blob/main/README.es.md"
            target="_blank"
            rel="noopener noreferrer"
            hreflang="es"
            class="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-2 text-sm text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            >README.es.md <span aria-hidden="true" class="text-xs opacity-75">↗</span></a
          >
          <a
            href="https://github.com/Gaspar1992/angular-helpers"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-2 text-sm text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            >GitHub <span aria-hidden="true" class="text-xs opacity-75">↗</span></a
          >
          <a
            href="https://www.linkedin.com/in/grodriguez1992"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-2 text-sm text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            >LinkedIn <span aria-hidden="true" class="text-xs opacity-75">↗</span></a
          >
          <a
            href="rss.xml"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-2 text-sm text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
            aria-label="RSS feed"
            >RSS <span aria-hidden="true" class="text-xs opacity-75">↗</span></a
          >
          <a
            href="https://github.com/Gaspar1992/angular-helpers/issues/new"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-2 text-sm text-base-content/75 no-underline rounded-md transition-colors hover:text-base-content font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary"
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
export class SiteFooterComponent {}
