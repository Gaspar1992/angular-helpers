import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  injectYjsUndoManager,
  YjsDocService,
  yjsSignal,
  YjsTextDirective,
} from '@angular-helpers/yjs';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { YJS_SNIPPETS } from '../yjs.snippets';

export const DEFAULT_YJS_DOC_CONTENT =
  'Architect reactive Angular applications with CRDT state management. Signals and directives automatically synchronize across users with zero feedback loops.';

@Component({
  selector: 'app-yjs-collaborative-doc-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [YjsTextDirective, DemoCardComponent, ScrollableRegionDirective],
  host: { class: 'block' },
  template: `
    <app-demo-card [demo]="demo">
      <ng-container demo-badges>
        <span class="badge badge-sm badge-accent font-mono">Y.Map &amp; Y.Text</span>
      </ng-container>
      <div class="space-y-4">
        <div
          class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-base-300"
        >
          <span class="text-xs font-semibold uppercase tracking-wider text-base-content/65">
            History Stack
          </span>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-border-control bg-base-200/80 px-2.5 py-1 text-xs font-mono font-semibold text-base-content hover:bg-base-300 transition-colors disabled:opacity-100 disabled:bg-base-200/50 disabled:border-base-content/20 disabled:text-base-content/70 disabled:cursor-not-allowed"
              [disabled]="!undoRef.canUndo()"
              (click)="undoRef.undo()"
              title="Undo last CRDT mutation"
            >
              <span aria-hidden="true">↺</span> Undo
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-border-control bg-base-200/80 px-2.5 py-1 text-xs font-mono font-semibold text-base-content hover:bg-base-300 transition-colors disabled:opacity-100 disabled:bg-base-200/50 disabled:border-base-content/20 disabled:text-base-content/70 disabled:cursor-not-allowed"
              [disabled]="!undoRef.canRedo()"
              (click)="undoRef.redo()"
              title="Redo CRDT mutation"
            >
              <span aria-hidden="true">↻</span> Redo
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-border-control-error bg-base-200/80 px-2.5 py-1 text-xs font-mono font-semibold text-error hover:bg-error/10 transition-colors disabled:opacity-100 disabled:bg-base-200/50 disabled:border-base-content/20 disabled:text-base-content/70 disabled:cursor-not-allowed"
              [disabled]="!undoRef.canUndo() && !undoRef.canRedo()"
              (click)="undoRef.clear()"
            >
              Clear Stack
            </button>
          </div>
        </div>

        <div class="space-y-4">
          <div>
            <label
              for="yjs-doc-title"
              class="block text-xs font-semibold text-base-content/70 uppercase tracking-wider mb-2"
            >
              Document Title (yjsSignal key: 'title')
            </label>
            <input
              id="yjs-doc-title"
              type="text"
              [value]="title()"
              (input)="onTitleInput($event)"
              placeholder="Enter document title..."
              class="input input-bordered w-full font-bold text-lg bg-base-100/70 focus:outline-primary"
            />
          </div>

          <div>
            <label
              for="yjs-doc-body"
              class="block text-xs font-semibold text-base-content/70 uppercase tracking-wider mb-2"
            >
              Content Body ([yjsText] Directive with Cursor Preservation)
            </label>
            <textarea
              id="yjs-doc-body"
              rows="5"
              [yjsText]="yText"
              placeholder="Start typing collaborative notes..."
              class="textarea textarea-bordered w-full font-mono text-sm bg-base-100/70 focus:outline-primary"
            ></textarea>
          </div>
        </div>

        <div class="bg-base-300/40 rounded-2xl p-4 space-y-2 border border-base-300">
          <div
            class="text-xs font-semibold uppercase tracking-wider text-base-content/60 flex items-center justify-between"
          >
            <span>Live State Snapshot</span>
            <span class="badge badge-xs badge-accent">Reactive Signals</span>
          </div>
          <pre
            class="text-xs font-mono bg-base-100/80 p-3 rounded-xl overflow-x-auto text-primary"
            [appScrollableRegion]="'Live State Snapshot JSON'"
            >{{ liveSnapshot() }}
          </pre>
        </div>
      </div>
    </app-demo-card>
  `,
})
export class YjsCollaborativeDocWidgetComponent {
  protected readonly demo = YJS_SNIPPETS.collaborativeDocument;

  readonly deferDefaultSeed = input<boolean>(false);

  private readonly yjs = inject(YjsDocService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly yMap = this.yjs.doc.getMap<string>('doc_properties');
  readonly yText = this.yjs.doc.getText('doc_content');
  readonly textLength = signal(this.yText.length);
  readonly title = yjsSignal<string>(this.yMap, {
    key: 'title',
    initialValue: 'Collaborative Strategy Roadmap',
  });
  protected readonly liveSnapshot = computed(() =>
    JSON.stringify({ title: this.title(), textLength: this.textLength() }, null, 2),
  );
  readonly undoRef = injectYjsUndoManager([this.yMap, this.yText]);

  constructor() {
    const handleTextChange = () => {
      this.textLength.set(this.yText.length);
    };
    this.yText.observe(handleTextChange);
    this.destroyRef.onDestroy(() => {
      this.yText.unobserve(handleTextChange);
    });

    afterNextRender(() => {
      if (!this.deferDefaultSeed() && this.yText.length === 0) {
        this.yText.insert(0, DEFAULT_YJS_DOC_CONTENT);
      }
    });
  }

  protected onTitleInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    if (target) {
      this.title.set(target.value);
    }
  }
}
