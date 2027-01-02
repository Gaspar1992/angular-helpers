import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { DocsTocItem } from './docs-toc.utils';

@Component({
  selector: 'app-docs-toc',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (items().length > 0) {
      @if (variant() === 'mobile') {
        <details
          #mobileDetails
          class="mb-6 rounded-xl border border-border-subtle bg-base-200/60 group"
          [class.lg:hidden]="mobileBreakpoint() === 'lg'"
          [class.xl:hidden]="mobileBreakpoint() === 'xl'"
          data-purpose="mobile-toc"
        >
          <summary
            class="flex items-center justify-between cursor-pointer list-none px-4 py-2.5 text-xs font-mono font-bold uppercase tracking-widest text-text-muted hover:text-base-content select-none min-h-10 rounded-xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
          >
            <span
              >{{ locale() === 'es' ? 'En esta página' : 'On this page' }} ({{
                items().length
              }})</span
            >
            <span
              aria-hidden="true"
              class="transition-transform duration-200 group-open:rotate-180"
            >
              ▾
            </span>
          </summary>
          <ul
            class="list-none px-4 pb-3 pt-2 m-0 flex flex-col gap-0.5 text-xs border-t border-border-subtle"
          >
            @for (item of items(); track item.id) {
              <li [class.pl-3.5]="item.level === 3">
                <a
                  [routerLink]="[]"
                  [fragment]="item.id"
                  queryParamsHandling="preserve"
                  [attr.aria-current]="activeId() === item.id ? 'location' : null"
                  [attr.aria-label]="(locale() === 'es' ? 'Ir a ' : 'Jump to ') + item.label"
                  (click)="onMobileSelect(item.id)"
                  class="block py-1.5 pl-2.5 border-l-2 no-underline transition-colors rounded-r-md focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  [class.border-primary]="activeId() === item.id"
                  [class.text-primary]="activeId() === item.id"
                  [class.font-semibold]="activeId() === item.id"
                  [class.border-transparent]="activeId() !== item.id"
                  [class.text-base-content/80]="activeId() !== item.id && item.level === 2"
                  [class.text-text-muted]="activeId() !== item.id && item.level === 3"
                  [class.hover:text-primary]="activeId() !== item.id"
                >
                  {{ item.label }}
                </a>
              </li>
            }
          </ul>
        </details>
      } @else {
        <nav
          [attr.aria-label]="locale() === 'es' ? 'En esta página' : 'On this page'"
          class="rounded-xl border border-border-subtle bg-base-200/70 p-4"
          data-purpose="table-of-contents"
        >
          <p
            class="mb-3 font-mono text-[11px] font-bold uppercase tracking-widest text-text-muted m-0"
          >
            {{ locale() === 'es' ? 'En esta página' : 'On this page' }}
          </p>
          <ul
            class="list-none p-0 m-0 flex flex-col border-l border-border-subtle text-[13px] overflow-y-auto no-scrollbar"
            [style.max-height]="desktopMaxHeight()"
          >
            @for (item of items(); track item.id) {
              <li>
                <a
                  [routerLink]="[]"
                  [fragment]="item.id"
                  queryParamsHandling="preserve"
                  [attr.aria-current]="activeId() === item.id ? 'location' : null"
                  [attr.aria-label]="(locale() === 'es' ? 'Ir a ' : 'Jump to ') + item.label"
                  (click)="onDesktopSelect(item.id)"
                  class="block py-1.5 -ml-px border-l-2 no-underline transition-colors leading-snug break-words focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  [class.pl-3]="item.level === 2"
                  [class.pl-6]="item.level === 3"
                  [class.border-primary]="activeId() === item.id"
                  [class.text-primary]="activeId() === item.id"
                  [class.font-semibold]="activeId() === item.id"
                  [class.border-transparent]="activeId() !== item.id"
                  [class.text-base-content/75]="activeId() !== item.id && item.level === 2"
                  [class.text-text-muted]="activeId() !== item.id && item.level === 3"
                  [class.hover:text-base-content]="activeId() !== item.id"
                  [class.hover:border-border]="activeId() !== item.id"
                >
                  {{ item.label }}
                </a>
              </li>
            }
          </ul>
        </nav>
      }
    }
  `,
})
export class DocsTocComponent {
  readonly items = input.required<readonly DocsTocItem[]>();
  readonly activeId = input<string | null>(null);
  readonly variant = input<'desktop' | 'mobile'>('desktop');
  readonly mobileBreakpoint = input<'lg' | 'xl'>('xl');
  readonly desktopMaxHeight = input<string>('calc(100dvh - 12rem)');
  readonly locale = input<'en' | 'es'>('en');
  readonly itemSelect = output<string>();

  private readonly mobileDetails = viewChild<ElementRef<HTMLDetailsElement>>('mobileDetails');

  protected onDesktopSelect(id: string): void {
    this.itemSelect.emit(id);
  }

  protected onMobileSelect(id: string): void {
    const details = this.mobileDetails()?.nativeElement;
    if (details) {
      details.open = false;
    }
    this.itemSelect.emit(id);
  }
}
