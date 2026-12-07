import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PUBLIC_DEMO_SECTIONS } from '../config/demo.config';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { PackageIconComponent } from '../../shared/components/package-icon/package-icon.component';

@Component({
  selector: 'app-demo-home',
  imports: [RouterLink, DemoHeroComponent, PackageIconComponent],
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="⚡"
        eyebrow="Interactive Demos"
        title="Explore Angular Helpers"
        subtitle="Live, interactive demonstrations built with signals, OnPush, and modern Angular patterns."
        [tags]="[
          { label: 'Angular 22+', tone: 'primary' },
          { label: 'Signals', tone: 'secondary' },
          { label: 'OnPush', tone: 'accent' },
        ]"
      />

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        @for (section of sections; track section.path) {
          <a
            [routerLink]="section.path"
            class="demo-card demo-card-interactive flex flex-col gap-5 p-7 no-underline text-base-content focus-visible:outline-2 focus-visible:outline-primary group"
          >
            <div
              class="p-3.5 bg-base-content/5 rounded-2xl border border-base-content/10 shadow-inner w-fit group-hover:scale-110 transition-transform duration-300"
            >
              <app-package-icon [pkg]="section.packageName" [size]="36" />
            </div>

            <div>
              <h2
                class="text-xl font-black text-base-content m-0 mb-2 tracking-tight group-hover:text-primary transition-colors"
              >
                {{ section.title }}
              </h2>
              <code
                class="text-[10px] font-mono text-primary/90 bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-lg"
              >
                {{ section.packageName }}
              </code>
            </div>

            <p class="text-sm text-base-content/50 leading-relaxed m-0 flex-1 font-medium">
              {{ section.description }}
            </p>

            <span
              class="text-sm font-bold text-primary flex items-center gap-1.5 mt-6 group-hover:translate-x-1 transition-transform"
            >
              <span>Open demo</span>
              <span aria-hidden="true">→</span>
            </span>
          </a>
        }
      </div>
    </div>
  `,
})
export class DemoHomeComponent {
  protected readonly sections = PUBLIC_DEMO_SECTIONS;
}
