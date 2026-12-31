import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-external-link-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'inline-flex items-center shrink-0',
    'aria-hidden': 'true',
  },
  template: `
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      [attr.width]="size()"
      [attr.height]="size()"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      [class]="svgClass()"
    >
      <path
        d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
      />
    </svg>
  `,
})
export class ExternalLinkIconComponent {
  readonly size = input<number | string>(12);
  readonly iconClass = input<string>('');

  protected readonly svgClass = computed(() => {
    const extra = this.iconClass().trim();
    return extra ? `shrink-0 ${extra}` : 'shrink-0';
  });
}
