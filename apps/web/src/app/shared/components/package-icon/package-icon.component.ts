import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type PackageIconKey =
  | 'core'
  | 'browser-web-apis'
  | 'security'
  | 'worker-http'
  | 'storage'
  | 'openlayers'
  | 'yjs'
  | 'ai'
  | 'testing'
  | 'schematics'
  | 'getting-started'
  | 'api-explorer'
  | 'home';

let nextUid = 0;

function normalizePackageKey(raw: string): PackageIconKey {
  const cleaned = raw
    .toLowerCase()
    .replace(/^@angular-helpers\//, '')
    .replace(/\/.*$/, '')
    .trim();

  switch (cleaned) {
    case 'core':
      return 'core';
    case 'browser-web-apis':
    case 'browser-apis':
      return 'browser-web-apis';
    case 'security':
      return 'security';
    case 'worker-http':
    case 'worker-http-benchmark':
      return 'worker-http';
    case 'storage':
      return 'storage';
    case 'openlayers':
      return 'openlayers';
    case 'yjs':
      return 'yjs';
    case 'ai':
      return 'ai';
    case 'testing':
      return 'testing';
    case 'schematics':
      return 'schematics';
    case 'getting-started':
    case 'guide':
      return 'getting-started';
    case 'api-explorer':
    case 'compass':
      return 'api-explorer';
    default:
      return 'home';
  }
}

@Component({
  selector: 'app-package-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      [attr.width]="size()"
      [attr.height]="size()"
      fill="none"
      aria-hidden="true"
      class="ah-pkg-icon shrink-0 inline-block"
    >
      <defs>
        <linearGradient
          [attr.id]="gradA"
          x1="2"
          y1="30"
          x2="30"
          y2="2"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stop-color="#8b5cf6" />
          <stop offset="52%" stop-color="#3b82f6" />
          <stop offset="100%" stop-color="#22d3ee" />
        </linearGradient>
        <linearGradient
          [attr.id]="gradB"
          x1="30"
          y1="30"
          x2="2"
          y2="2"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stop-color="#3b82f6" />
          <stop offset="55%" stop-color="#22d3ee" />
          <stop offset="100%" stop-color="#a5f3fc" />
        </linearGradient>
      </defs>

      @switch (iconKey()) {
        @case ('core') {
          <!-- Faceted lightning / signal prism -->
          <polygon points="18,3 7,17 15,17 14,29 25,14 17,14" [attr.fill]="'url(#' + gradA + ')'" />
          <polygon points="18,3 15,17 17,14" fill="#a5f3fc" opacity="0.7" />
        }

        @case ('browser-web-apis') {
          <!-- Faceted geometric globe -->
          <circle cx="16" cy="16" r="11" [attr.stroke]="'url(#' + gradA + ')'" stroke-width="2.2" />
          <ellipse
            cx="16"
            cy="16"
            rx="5.2"
            ry="11"
            [attr.stroke]="'url(#' + gradB + ')'"
            stroke-width="1.8"
          />
          <line
            x1="5.5"
            y1="16"
            x2="26.5"
            y2="16"
            [attr.stroke]="'url(#' + gradA + ')'"
            stroke-width="1.8"
          />
          <circle cx="22.5" cy="9.5" r="2.2" fill="#22d3ee" />
        }

        @case ('security') {
          <!-- Faceted hexagonal shield with inner prism -->
          <polygon
            points="16,3 27,7.5 27,16.5 16,29 5,16.5 5,7.5"
            [attr.fill]="'url(#' + gradA + ')'"
            opacity="0.22"
            [attr.stroke]="'url(#' + gradA + ')'"
            stroke-width="2"
            stroke-linejoin="round"
          />
          <polygon
            points="16,8 22,11 22,16.5 16,23.5 10,16.5 10,11"
            [attr.fill]="'url(#' + gradB + ')'"
          />
          <polygon points="16,8 22,11 16,15.5" fill="#a5f3fc" opacity="0.55" />
        }

        @case ('worker-http') {
          <!-- Off-thread dual-chevron stream prism -->
          <polygon points="5,10 15,16 5,22 8.5,16" [attr.fill]="'url(#' + gradA + ')'" />
          <polygon points="14,7 27,16 14,25 18.5,16" [attr.fill]="'url(#' + gradB + ')'" />
          <polygon points="14,7 27,16 18.5,16" fill="#a5f3fc" opacity="0.55" />
        }

        @case ('storage') {
          <!-- 3-layer isometric crystalline database stack -->
          <polygon points="16,4 27,9.5 16,15 5,9.5" [attr.fill]="'url(#' + gradB + ')'" />
          <polygon
            points="5,14.5 16,20 27,14.5 27,17.5 16,23 5,17.5"
            [attr.fill]="'url(#' + gradA + ')'"
          />
          <polygon
            points="5,20.5 16,26 27,20.5 27,23.5 16,29 5,23.5"
            [attr.fill]="'url(#' + gradA + ')'"
            opacity="0.78"
          />
        }

        @case ('openlayers') {
          <!-- Isometric layered map plane + cyan pin facet -->
          <polygon
            points="4,22 12,17 20,20 28,15 28,24 20,28 12,25 4,28"
            [attr.fill]="'url(#' + gradA + ')'"
            opacity="0.35"
            [attr.stroke]="'url(#' + gradA + ')'"
            stroke-width="1.6"
            stroke-linejoin="round"
          />
          <path
            d="M16 4C12.7 4 10 6.7 10 10C10 14.5 16 21 16 21C16 21 22 14.5 22 10C22 6.7 19.3 4 16 4Z"
            [attr.fill]="'url(#' + gradB + ')'"
          />
          <circle cx="16" cy="10" r="2.4" fill="#09090b" />
        }

        @case ('yjs') {
          <!-- Interlocking dual-node CRDT sync rings -->
          <circle
            cx="11.5"
            cy="16"
            r="7"
            [attr.stroke]="'url(#' + gradA + ')'"
            stroke-width="2.4"
          />
          <circle
            cx="20.5"
            cy="16"
            r="7"
            [attr.stroke]="'url(#' + gradB + ')'"
            stroke-width="2.4"
          />
          <circle cx="16" cy="16" r="2.3" fill="#22d3ee" />
        }

        @case ('ai') {
          <!-- Faceted 4-point neural sparkle prism -->
          <path
            d="M16 3L19.4 12.6L29 16L19.4 19.4L16 29L12.6 19.4L3 16L12.6 12.6L16 3Z"
            [attr.fill]="'url(#' + gradA + ')'"
          />
          <path d="M16 3L19.4 12.6L16 16L12.6 12.6L16 3Z" fill="#a5f3fc" opacity="0.55" />
          <circle cx="24.5" cy="7.5" r="2" [attr.fill]="'url(#' + gradB + ')'" />
        }

        @case ('testing') {
          <!-- Geometric prism flask / verification crystal -->
          <path
            d="M12 4H20M14 4V11.5L6.5 24.5C5.9 25.6 6.7 27 8 27H24C25.3 27 26.1 25.6 25.5 24.5L18 11.5V4"
            [attr.stroke]="'url(#' + gradA + ')'"
            stroke-width="2.1"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <polygon points="9.2,24 22.8,24 19.3,18 12.7,18" [attr.fill]="'url(#' + gradB + ')'" />
        }

        @case ('schematics') {
          <!-- Modular interlocking blueprint cubes -->
          <polygon points="16,4 24,8.5 16,13 8,8.5" [attr.fill]="'url(#' + gradB + ')'" />
          <polygon points="7,14.5 15,19 15,28 7,23.5" [attr.fill]="'url(#' + gradA + ')'" />
          <polygon
            points="25,14.5 17,19 17,28 25,23.5"
            [attr.fill]="'url(#' + gradB + ')'"
            opacity="0.85"
          />
        }

        @case ('getting-started') {
          <!-- Geometric open guide book -->
          <path
            d="M16 9C13.6 7.4 10.6 6.8 7 7.2V23.2C10.6 22.8 13.6 23.4 16 25C18.4 23.4 21.4 22.8 25 23.2V7.2C21.4 6.8 18.4 7.4 16 9Z"
            [attr.fill]="'url(#' + gradA + ')'"
            opacity="0.2"
            [attr.stroke]="'url(#' + gradA + ')'"
            stroke-width="2"
            stroke-linejoin="round"
          />
          <line
            x1="16"
            y1="9"
            x2="16"
            y2="25"
            [attr.stroke]="'url(#' + gradB + ')'"
            stroke-width="2"
            stroke-linecap="round"
          />
        }

        @case ('api-explorer') {
          <!-- Geometric navigation compass -->
          <circle cx="16" cy="16" r="11" [attr.stroke]="'url(#' + gradA + ')'" stroke-width="2.2" />
          <polygon
            points="21.5,10.5 18.2,18.2 10.5,21.5 13.8,13.8"
            [attr.fill]="'url(#' + gradB + ')'"
          />
          <polygon points="21.5,10.5 18.2,18.2 13.8,13.8" fill="#a5f3fc" opacity="0.6" />
        }

        @default {
          <!-- Mini prismatic "A" emblem -->
          <polygon points="16,4 5,26 9.5,26 16,12" [attr.fill]="'url(#' + gradA + ')'" />
          <polygon points="16,4 27,26 22.5,26 16,12" [attr.fill]="'url(#' + gradB + ')'" />
          <polygon points="11.5,18.5 20.5,18.5 22,22 10,22" [attr.fill]="'url(#' + gradA + ')'" />
        }
      }
    </svg>
  `,
  styles: [
    `
      @media (forced-colors: active) {
        .ah-pkg-icon * {
          stroke: currentColor;
        }
      }
    `,
  ],
})
export class PackageIconComponent {
  readonly pkg = input.required<string>();
  readonly size = input<number>(24);

  protected readonly iconKey = computed(() => normalizePackageKey(this.pkg()));

  private readonly uid = `ah-pi-${++nextUid}`;
  protected readonly gradA = `${this.uid}-a`;
  protected readonly gradB = `${this.uid}-b`;
}
