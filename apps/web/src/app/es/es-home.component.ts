import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LocaleService } from '../core/services/locale.service';
import { isNextChannel } from '../core/config/release-channel';
import { SeoService } from '../core/services/seo.service';
import { GENERATED_METADATA } from '../core/config/packages.generated';
import { ExternalLinkIconComponent } from '../shared/components/external-link-icon/external-link-icon.component';
import { PackageIconComponent } from '../shared/components/package-icon/package-icon.component';
import { PackageInstallCommandComponent } from '../shared/components/package-install-command/package-install-command.component';
import {
  PackageManagerSwitcherComponent,
  type PackageInstallOption,
} from '../shared/components/package-manager-switcher/package-manager-switcher.component';
import { ShareActionsComponent } from '../shared/components/share-actions/share-actions.component';
import { SiteFooterComponent } from '../shared/components/site-footer/site-footer.component';
import { ES_PACKAGES, README_ES_GITHUB_URL } from './es-packages.data';

@Component({
  selector: 'app-es-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ExternalLinkIconComponent,
    PackageIconComponent,
    PackageInstallCommandComponent,
    PackageManagerSwitcherComponent,
    ShareActionsComponent,
    SiteFooterComponent,
  ],
  template: `
    <main id="main-content" class="min-h-dvh overflow-x-clip bg-base-100">
      <!-- HERO SECTION -->
      <section
        class="relative overflow-hidden pt-4 sm:pt-8 lg:pt-12 pb-10 sm:pb-12 lg:pb-16 border-b border-base-300"
      >
        <div
          class="max-width-container grid grid-cols-1 lg:grid-cols-[minmax(0,11fr)_minmax(0,13fr)] items-center gap-5 sm:gap-8 lg:gap-12 min-w-0 relative z-10"
        >
          <header class="w-full min-w-0 flex flex-col items-start text-left gap-3 sm:gap-5">
            <div
              class="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary shadow-sm"
            >
              <span class="w-2 h-2 rounded-full bg-primary" aria-hidden="true"></span>
              <span class="text-[11px] font-bold uppercase tracking-widest">
                Angular 20–22 · Zoneless
              </span>
            </div>

            <h1
              class="text-4xl sm:text-5xl lg:text-[3.15rem] font-black leading-[1.08] tracking-tight text-balance text-base-content m-0"
            >
              El toolkit modular para
              <span class="block text-gradient-display mt-1">Angular moderno.</span>
            </h1>

            <p
              class="text-sm sm:text-base text-base-content/75 font-medium max-w-xl m-0 leading-relaxed"
            >
              Suite de {{ packages.length }} librerías enfocadas y orientadas a Signals para
              aplicaciones zoneless: APIs del navegador, seguridad cliente tree-shakable,
              almacenamiento L1/L2, HTTP en Web Workers, OpenLayers, CRDTs con Yjs, utilidades de
              IA, primitivas Core, testing y schematics.
            </p>

            <div class="flex flex-wrap items-center gap-2 sm:gap-3 pt-1">
              <a
                routerLink="/docs"
                class="btn btn-primary min-h-11 h-11 shadow-lg shadow-primary/20 hover:shadow-xl hover:shadow-primary/30 transition-all font-bold px-3 sm:px-6 text-xs sm:text-sm rounded-xl border-none focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                Explorar documentación
              </a>
              <a
                routerLink="/demo"
                class="btn btn-outline min-h-11 h-11 gap-1.5 sm:gap-2 border-border-control hover:border-primary/40 hover:bg-primary/10 text-base-content font-bold px-3 sm:px-5 text-xs sm:text-sm rounded-xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                <svg
                  aria-hidden="true"
                  class="w-3 h-3 fill-current shrink-0 text-primary"
                  viewBox="0 0 16 16"
                >
                  <path
                    d="M4 3.2v9.6a.6.6 0 0 0 .92.5l7.4-4.8a.6.6 0 0 0 0-1L4.92 2.7A.6.6 0 0 0 4 3.2z"
                  ></path>
                </svg>
                <span>Probar demos</span>
              </a>
            </div>
          </header>

          <!-- Interactive Quick-Start Install Switcher -->
          <div class="w-full min-w-0 flex flex-col gap-3">
            <div class="demo-card p-5 sm:p-6 flex flex-col gap-4">
              <div class="flex items-center justify-between gap-3">
                <div>
                  <p class="text-xs font-bold uppercase tracking-widest text-primary m-0">
                    Inicio rápido con Angular CLI
                  </p>
                  <h2 class="text-lg sm:text-xl font-black text-base-content m-0 mt-1">
                    Instala cualquier paquete en un comando
                  </h2>
                </div>
                <span
                  class="px-2.5 py-1 rounded-lg bg-primary/10 border border-primary/20 font-mono text-xs font-bold text-primary shrink-0"
                >
                  ng add
                </span>
              </div>

              <p class="text-xs sm:text-sm text-base-content/75 m-0 leading-relaxed">
                Cada uno de los {{ packages.length }} paquetes publicados incluye su propio
                schematic <code class="font-mono text-primary">ng-add</code> y soporte para
                <code class="font-mono">pnpm</code>, <code class="font-mono">npm</code>,
                <code class="font-mono">yarn</code> y <code class="font-mono">bun</code>.
              </p>

              <app-package-manager-switcher
                [pkg]="selectedPackage()"
                [packages]="packageOptions"
                [compact]="true"
                commandTestId="es-install-command"
                (pkgChange)="selectedPackage.set($event)"
              />

              <div
                class="grid grid-cols-3 gap-2.5 pt-2 border-t border-base-content/10 text-center"
              >
                <div class="rounded-xl bg-base-100/70 border border-base-content/10 p-2.5">
                  <div class="text-lg font-black text-base-content">{{ packages.length }}</div>
                  <div class="text-[11px] font-semibold text-base-content/70">Paquetes MIT</div>
                </div>
                <div class="rounded-xl bg-base-100/70 border border-base-content/10 p-2.5">
                  <div class="text-lg font-black text-base-content">
                    {{ browserApiServiceCount }}
                  </div>
                  <div class="text-[11px] font-semibold text-base-content/70">APIs navegador</div>
                </div>
                <div class="rounded-xl bg-base-100/70 border border-base-content/10 p-2.5">
                  <div class="text-lg font-black text-base-content">20–22</div>
                  <div class="text-[11px] font-semibold text-base-content/70">Angular LTS</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Secondary links & share utility bar -->
        <div
          class="max-width-container relative z-10 mt-6 lg:mt-8 pt-5 border-t border-base-content/10"
        >
          <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div class="flex flex-wrap items-center gap-2 sm:gap-3">
              <a
                routerLink="/blog"
                [queryParams]="{ lang: 'es' }"
                class="btn btn-ghost min-h-11 h-11 text-base-content/80 hover:text-base-content hover:bg-base-content/5 font-semibold px-3 sm:px-4 rounded-xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                <span>Leer el blog</span>
              </a>
              <a
                [href]="readmeEsUrl"
                target="_blank"
                rel="noopener noreferrer"
                hreflang="es"
                class="btn btn-ghost min-h-11 h-11 text-base-content/80 hover:text-base-content hover:bg-base-content/5 font-semibold px-3 sm:px-4 rounded-xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                <span>README.es.md</span>
                <app-external-link-icon class="opacity-75" />
              </a>
            </div>

            <app-share-actions
              title="Angular Helpers — Suite modular para Angular 20–22"
              url="/es"
              subject="página en español"
              locale="es"
              utmCampaign="es-hub-share"
            />
          </div>
        </div>
      </section>

      <!-- ANGULAR COMPATIBILITY SUMMARY -->
      <section
        aria-labelledby="es-compat-title"
        class="py-10 sm:py-12 border-b border-base-300 bg-base-200/40"
      >
        <div class="max-width-container flex flex-col gap-6">
          <div class="max-w-3xl">
            <p class="text-xs font-bold uppercase tracking-widest text-primary m-0 mb-1.5">
              Compatibilidad verificada en CI
            </p>
            <h2
              id="es-compat-title"
              class="text-2xl sm:text-3xl font-black tracking-tight text-base-content m-0 mb-2"
            >
              Soporte oficial para Angular 20, 21 y 22
            </h2>
            <p class="text-sm text-base-content/75 m-0 leading-relaxed">
              Los {{ packages.length }} paquetes declaran peer dependencies
              <code
                class="font-mono text-xs px-1.5 py-0.5 rounded bg-base-100 border border-base-300"
                >^20.0.0 || ^21.0.0 || ^22.0.0</code
              >
              y están verificados en aplicaciones zoneless con tree-shaking estricto.
            </p>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div class="rounded-xl bg-base-100 border border-base-300 px-4 py-3.5 min-w-0">
              <div class="text-xs font-bold uppercase tracking-wider text-primary">
                Angular 20 (LTS)
              </div>
              <p class="text-xs sm:text-sm text-base-content/75 m-0 mt-1.5 leading-relaxed">
                Soporte completo en los {{ packages.length }} paquetes principales y puntos de
                entrada secundarios.
              </p>
            </div>
            <div class="rounded-xl bg-base-100 border border-base-300 px-4 py-3.5 min-w-0">
              <div class="text-xs font-bold uppercase tracking-wider text-primary">
                Angular 21 (LTS)
              </div>
              <p class="text-xs sm:text-sm text-base-content/75 m-0 mt-1.5 leading-relaxed">
                Incluye el punto de entrada opcional
                <code class="font-mono text-xs">/security/signal-forms</code>.
              </p>
            </div>
            <div class="rounded-xl bg-base-100 border border-base-300 px-4 py-3.5 min-w-0">
              <div class="text-xs font-bold uppercase tracking-wider text-primary">
                Angular 22 (Activa)
              </div>
              <p class="text-xs sm:text-sm text-base-content/75 m-0 mt-1.5 leading-relaxed">
                Soporte completo incluyendo
                <code class="font-mono text-xs">WorkerHttpClient.query()</code>.
              </p>
            </div>
          </div>
        </div>
      </section>

      <!-- ALL PACKAGES SECTION -->
      <section aria-labelledby="es-packages-title" class="py-14 sm:py-20 border-b border-base-300">
        <div class="max-width-container">
          <div class="text-center max-w-2xl mx-auto mb-10 sm:mb-12">
            <div
              class="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-bold uppercase tracking-widest mb-3"
            >
              Arquitectura modular
            </div>
            <h2
              id="es-packages-title"
              class="text-3xl sm:text-4xl font-black tracking-tight text-base-content m-0 mb-3"
            >
              Los {{ packages.length }} paquetes de @angular-helpers
            </h2>
            <p class="text-sm sm:text-base text-base-content/75 m-0 leading-relaxed">
              Instala solo las librerías que necesites. La documentación técnica detallada y las
              demos interactivas están disponibles en inglés desde cada tarjeta.
            </p>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            @for (pkg of packages; track pkg.npmPackage) {
              @if (pkg.name === 'schematics') {
                <article
                  class="demo-card demo-card-interactive flex flex-col gap-3.5 xl:gap-5 p-5 xl:p-6 h-full min-w-0 xl:col-span-3"
                  data-testid="es-package-card"
                >
                  <div
                    class="grid grid-cols-1 xl:grid-cols-2 gap-3.5 xl:gap-8 xl:items-start min-w-0"
                    data-testid="es-schematics-banner-grid"
                  >
                    <div class="flex flex-col gap-3.5 min-w-0">
                      <div class="flex items-start gap-3 min-w-0">
                        <div
                          class="p-2 bg-base-100/70 rounded-xl border border-base-content/10 shadow-sm shrink-0"
                        >
                          <app-package-icon [pkg]="pkg.name" [size]="26" />
                        </div>
                        <div class="min-w-0">
                          <h3
                            class="text-lg xl:text-xl font-black text-base-content m-0 leading-snug break-words flex flex-wrap items-center gap-2"
                          >
                            {{ pkg.title }}
                            @if (isNextChannel(pkg.npmPackage)) {
                              <span
                                class="badge badge-sm badge-warning font-mono shrink-0"
                                data-testid="es-package-channel-badge"
                                title="Prelanzamiento (@next)"
                              >
                                Prelanzamiento (&#64;next)
                              </span>
                            }
                          </h3>
                          <code
                            class="inline-block mt-1 max-w-full rounded-md border border-primary/20 bg-primary/10 px-2 py-0.5 font-mono text-[11px] text-primary break-words"
                          >
                            {{ pkg.npmPackage }}
                          </code>
                        </div>
                      </div>

                      @if (pkg.tags.length) {
                        <div class="flex flex-wrap gap-1.5">
                          @for (tag of pkg.tags; track tag) {
                            <span
                              class="inline-flex items-center whitespace-nowrap rounded-full border border-base-content/10 bg-base-content/5 px-2.5 py-0.5 text-xs font-medium text-base-content/80"
                            >
                              {{ tag }}
                            </span>
                          }
                        </div>
                      }

                      <p class="text-sm text-base-content/80 leading-relaxed m-0 max-w-prose">
                        {{ pkg.description }}
                      </p>
                    </div>

                    <div
                      class="flex flex-col gap-3.5 min-w-0 xl:rounded-2xl xl:border xl:border-base-content/10 xl:bg-base-100/60 xl:p-5"
                      data-testid="es-schematics-highlights-panel"
                    >
                      <h4
                        class="hidden xl:block text-xs font-bold uppercase tracking-wider text-base-content/70 m-0"
                      >
                        Generadores incluidos
                      </h4>
                      <ul
                        class="list-none m-0 p-0 space-y-1.5 xl:space-y-2 text-xs xl:text-sm text-base-content/75"
                      >
                        @for (item of pkg.highlights; track item) {
                          <li class="flex items-start gap-2 min-w-0">
                            <span
                              class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                              aria-hidden="true"
                            ></span>
                            <span class="min-w-0 break-words">{{ item }}</span>
                          </li>
                        }
                      </ul>

                      <app-package-install-command
                        [npmPackage]="pkg.npmPackage"
                        variant="card"
                        locale="es"
                        commandTestId="es-package-install-cmd"
                        buttonTestId="es-package-copy-btn"
                        analyticsSource="es-package-card"
                      />
                    </div>
                  </div>

                  <div
                    class="mt-auto pt-3 border-t border-base-content/10 flex flex-wrap items-center justify-between gap-2"
                    data-testid="es-schematics-card-footer"
                  >
                    <a
                      [routerLink]="pkg.docsLink"
                      class="inline-flex items-center gap-1 min-h-11 sm:min-h-9 px-2 -ml-2 rounded-lg text-xs sm:text-sm font-semibold text-base-content/80 hover:text-base-content hover:bg-base-content/5 no-underline whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                    >
                      <span>Documentación</span>
                      <span aria-hidden="true">→</span>
                    </a>
                    @if (pkg.demoLink) {
                      <a
                        [routerLink]="pkg.demoLink"
                        class="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-3 py-1.5 rounded-lg text-xs font-bold bg-primary/10 text-primary border border-primary/25 hover:bg-primary/20 no-underline whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                      >
                        <svg
                          aria-hidden="true"
                          class="w-3 h-3 fill-current shrink-0"
                          viewBox="0 0 16 16"
                        >
                          <path
                            d="M4 3.2v9.6a.6.6 0 0 0 .92.5l7.4-4.8a.6.6 0 0 0 0-1L4.92 2.7A.6.6 0 0 0 4 3.2z"
                          ></path>
                        </svg>
                        <span>Demo</span>
                      </a>
                    }
                  </div>
                </article>
              } @else {
                <article
                  class="demo-card demo-card-interactive flex flex-col gap-3.5 p-5 h-full min-w-0"
                  data-testid="es-package-card"
                >
                  <div class="flex items-start gap-3 min-w-0">
                    <div
                      class="p-2 bg-base-100/70 rounded-xl border border-base-content/10 shadow-sm shrink-0"
                    >
                      <app-package-icon [pkg]="pkg.name" [size]="26" />
                    </div>
                    <div class="min-w-0">
                      <h3
                        class="text-lg font-black text-base-content m-0 leading-snug break-words flex flex-wrap items-center gap-2"
                      >
                        {{ pkg.title }}
                        @if (isNextChannel(pkg.npmPackage)) {
                          <span
                            class="badge badge-sm badge-warning font-mono shrink-0"
                            data-testid="es-package-channel-badge"
                            title="Prelanzamiento (@next)"
                          >
                            Prelanzamiento (&#64;next)
                          </span>
                        }
                      </h3>
                      <code
                        class="inline-block mt-1 max-w-full rounded-md border border-primary/20 bg-primary/10 px-2 py-0.5 font-mono text-[11px] text-primary break-words"
                      >
                        {{ pkg.npmPackage }}
                      </code>
                    </div>
                  </div>

                  @if (pkg.tags.length) {
                    <div class="flex flex-wrap gap-1.5">
                      @for (tag of pkg.tags; track tag) {
                        <span
                          class="inline-flex items-center whitespace-nowrap rounded-full border border-base-content/10 bg-base-content/5 px-2.5 py-0.5 text-xs font-medium text-base-content/80"
                        >
                          {{ tag }}
                        </span>
                      }
                    </div>
                  }

                  <p class="text-sm text-base-content/80 leading-relaxed m-0">
                    {{ pkg.description }}
                  </p>

                  <ul class="list-none m-0 p-0 space-y-1.5 text-xs text-base-content/75">
                    @for (item of pkg.highlights; track item) {
                      <li class="flex items-start gap-2 min-w-0">
                        <span
                          class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                          aria-hidden="true"
                        ></span>
                        <span class="min-w-0 break-words">{{ item }}</span>
                      </li>
                    }
                  </ul>

                  <div class="mt-auto pt-3 border-t border-base-content/10 flex flex-col gap-2.5">
                    <app-package-install-command
                      [npmPackage]="pkg.npmPackage"
                      variant="card"
                      locale="es"
                      commandTestId="es-package-install-cmd"
                      buttonTestId="es-package-copy-btn"
                      analyticsSource="es-package-card"
                    />

                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <a
                        [routerLink]="pkg.docsLink"
                        class="inline-flex items-center gap-1 min-h-11 sm:min-h-9 px-2 -ml-2 rounded-lg text-xs sm:text-sm font-semibold text-base-content/80 hover:text-base-content hover:bg-base-content/5 no-underline whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                      >
                        <span>Documentación</span>
                        <span aria-hidden="true">→</span>
                      </a>
                      @if (pkg.demoLink) {
                        <a
                          [routerLink]="pkg.demoLink"
                          class="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-3 py-1.5 rounded-lg text-xs font-bold bg-primary/10 text-primary border border-primary/25 hover:bg-primary/20 no-underline whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                        >
                          <svg
                            aria-hidden="true"
                            class="w-3 h-3 fill-current shrink-0"
                            viewBox="0 0 16 16"
                          >
                            <path
                              d="M4 3.2v9.6a.6.6 0 0 0 .92.5l7.4-4.8a.6.6 0 0 0 0-1L4.92 2.7A.6.6 0 0 0 4 3.2z"
                            ></path>
                          </svg>
                          <span>Demo</span>
                        </a>
                      }
                    </div>
                  </div>
                </article>
              }
            }
          </div>
        </div>
      </section>

      <!-- BOTTOM CTA -->
      <section aria-labelledby="es-cta-title" class="py-16 sm:py-20 px-4 sm:px-6 bg-base-100">
        <div
          class="demo-card max-w-3xl mx-auto p-8 sm:p-12 text-center flex flex-col items-center gap-5"
        >
          <h2
            id="es-cta-title"
            class="text-2xl sm:text-4xl font-black tracking-tight text-base-content m-0"
          >
            ¿Listo para probar Angular Helpers?
          </h2>
          <p class="text-sm sm:text-base text-base-content/75 m-0 max-w-xl leading-relaxed">
            Consulta la guía completa en español en GitHub o explora las demos interactivas y la
            referencia de APIs.
          </p>
          <div class="flex flex-wrap justify-center gap-3 pt-1">
            <a
              routerLink="/docs"
              class="btn btn-primary min-h-11 px-6 rounded-xl font-bold border-none focus-visible:outline-2 focus-visible:outline-primary"
            >
              Ir a Documentación
            </a>
            <a
              routerLink="/blog"
              [queryParams]="{ lang: 'es' }"
              class="btn btn-outline min-h-11 border-border-control hover:border-primary/40 hover:bg-primary/10 text-base-content font-bold px-6 rounded-xl focus-visible:outline-2 focus-visible:outline-primary"
            >
              Blog técnico
            </a>
            <a
              href="rss-es.xml"
              class="btn btn-ghost min-h-11 text-base-content/80 hover:text-base-content hover:bg-base-content/5 font-semibold px-5 rounded-xl focus-visible:outline-2 focus-visible:outline-primary"
            >
              Feed RSS
            </a>
            <a
              [href]="readmeEsUrl"
              target="_blank"
              rel="noopener noreferrer"
              hreflang="es"
              class="btn btn-outline min-h-11 gap-1.5 border-border-control hover:border-primary/40 hover:bg-primary/10 text-base-content font-bold px-6 rounded-xl focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span>Leer README.es.md</span>
              <app-external-link-icon class="opacity-75" />
            </a>
            <a
              routerLink="/"
              hreflang="en"
              (click)="locale.clearSpanishOrigin()"
              class="btn btn-ghost min-h-11 text-base-content/80 hover:text-base-content hover:bg-base-content/5 font-bold px-5 rounded-xl focus-visible:outline-2 focus-visible:outline-primary"
            >
              Inicio en inglés
            </a>
          </div>
        </div>
      </section>
    </main>

    <app-site-footer />
  `,
})
export class EsHomeComponent {
  private readonly seo = inject(SeoService);
  protected readonly locale = inject(LocaleService);

  protected readonly packages = ES_PACKAGES;
  protected readonly readmeEsUrl = README_ES_GITHUB_URL;
  protected readonly browserApiServiceCount = GENERATED_METADATA.browserWebApis.serviceCount;
  protected readonly packageOptions: readonly PackageInstallOption[] = ES_PACKAGES.map((pkg) => ({
    label: pkg.title,
    npmPackage: pkg.npmPackage,
  }));
  protected readonly selectedPackage = signal(ES_PACKAGES[0].npmPackage);
  protected readonly isNextChannel = isNextChannel;

  constructor() {
    this.seo.updateMetadata({
      title: 'Suite modular de utilidades para Angular 20–22',
      description: `${ES_PACKAGES.length} librerías enfocadas y orientadas a Signals para APIs del navegador, seguridad, almacenamiento reactivo, HTTP en Web Workers, OpenLayers, Yjs CRDT, IA (Prompt API y WebMCP), Core, Testing y Schematics.`,
      keywords:
        'Angular en español, Angular Signals, Web Workers, WebCrypto, OpenLayers, Yjs, CRDT, IA, Prompt API, WebMCP, almacenamiento reactivo, seguridad Angular',
      image: '/og-card-es.png',
      imageWidth: '1200',
      imageHeight: '627',
      imageAlt: `Angular Helpers — Suite modular de ${ES_PACKAGES.length} librerías orientadas a Signals para Angular 20–22`,
      url: '/es',
      locale: 'es_ES',
      alternates: [
        { hreflang: 'en', url: '/' },
        { hreflang: 'es', url: '/es' },
        { hreflang: 'x-default', url: '/' },
      ],
    });
  }
}
