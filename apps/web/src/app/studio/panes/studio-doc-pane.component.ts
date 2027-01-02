import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { injectProofreader, injectSummarizer, injectTranslator } from '@angular-helpers/ai/tasks';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import { StudioWorkspaceService } from '../studio-workspace.service';

type DocViewMode = 'edit' | 'preview';
type ActiveTask = 'summarize' | 'translate' | 'proofread' | null;

interface PreviewBlock {
  readonly id: number;
  readonly kind: 'h1' | 'h2' | 'bullet' | 'paragraph';
  readonly text: string;
}

@Component({
  selector: 'app-studio-doc-pane',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective],
  template: `
    @if (doc(); as current) {
      <div class="flex h-full flex-col bg-base-100 text-base-content">
        <div
          class="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 bg-base-200 px-3 py-2"
        >
          <label class="sr-only" [attr.for]="'doc-title-' + current.id">Document title</label>
          <input
            [id]="'doc-title-' + current.id"
            type="text"
            class="input input-xs input-bordered min-w-0 flex-1 font-semibold bg-base-100"
            [value]="current.title"
            (input)="updateTitle(current.id, $any($event.target).value)"
          />
          <div class="flex items-center gap-1" role="group" aria-label="Editor view mode">
            <button
              type="button"
              class="btn btn-xs"
              [class.btn-primary]="viewMode() === 'edit'"
              [class.btn-ghost]="viewMode() !== 'edit'"
              [attr.aria-pressed]="viewMode() === 'edit'"
              (click)="viewMode.set('edit')"
            >
              Write
            </button>
            <button
              type="button"
              class="btn btn-xs"
              [class.btn-primary]="viewMode() === 'preview'"
              [class.btn-ghost]="viewMode() !== 'preview'"
              [attr.aria-pressed]="viewMode() === 'preview'"
              (click)="viewMode.set('preview')"
            >
              Preview
            </button>
          </div>
        </div>

        <div
          class="flex flex-wrap items-center gap-1.5 border-b border-base-300 bg-base-200 px-3 py-1.5"
        >
          <span class="text-[11px] font-semibold uppercase text-base-content/75 mr-1">
            AI Tasks:
          </span>
          <button
            type="button"
            class="btn btn-xs btn-outline"
            [disabled]="isTaskBusy() || !current.content.trim()"
            (click)="runSummarize(current.content)"
          >
            Summarize
          </button>
          <button
            type="button"
            class="btn btn-xs btn-outline"
            [disabled]="isTaskBusy() || !current.content.trim()"
            (click)="runTranslate(current.content)"
          >
            Translate EN → ES
          </button>
          <button
            type="button"
            class="btn btn-xs btn-outline"
            [disabled]="isTaskBusy() || !current.content.trim()"
            (click)="runProofread(current.content)"
          >
            Proofread
          </button>
          @if (isTaskBusy()) {
            <span
              class="loading loading-spinner loading-xs text-primary"
              aria-label="Running AI task"
            ></span>
          }
        </div>

        <div appScrollableRegion class="min-h-0 flex-1 overflow-y-auto p-3">
          @if (viewMode() === 'edit') {
            <label class="sr-only" [attr.for]="'doc-body-' + current.id">Document content</label>
            <textarea
              [id]="'doc-body-' + current.id"
              class="textarea textarea-bordered h-full min-h-48 w-full font-mono text-xs leading-relaxed bg-base-100"
              [value]="current.content"
              (input)="updateContent(current.id, $any($event.target).value)"
            ></textarea>
          } @else {
            <article class="space-y-2 text-sm leading-relaxed">
              @for (block of previewBlocks(); track block.id) {
                @switch (block.kind) {
                  @case ('h1') {
                    <h1 class="text-lg font-bold m-0">{{ block.text }}</h1>
                  }
                  @case ('h2') {
                    <h2
                      class="text-sm font-bold uppercase tracking-wide m-0 mt-3 text-base-content/85"
                    >
                      {{ block.text }}
                    </h2>
                  }
                  @case ('bullet') {
                    <p class="m-0 pl-3 text-sm">• {{ block.text }}</p>
                  }
                  @default {
                    <p class="m-0 text-sm text-base-content/85">{{ block.text }}</p>
                  }
                }
              }
            </article>
          }
        </div>

        @if (activeTask(); as task) {
          <section
            class="border-t border-base-300 bg-base-200 px-3 py-2.5 text-xs"
            aria-live="polite"
            [attr.aria-label]="'AI task output: ' + task"
          >
            <div class="flex items-center justify-between gap-2 mb-1">
              <strong class="uppercase tracking-wide text-primary"> {{ task }} output </strong>
              <div class="flex items-center gap-1">
                @if (taskOutput()) {
                  <button
                    type="button"
                    class="btn btn-xs btn-primary"
                    (click)="appendTaskOutput(current.id, current.content)"
                  >
                    Append
                  </button>
                }
                <button type="button" class="btn btn-xs btn-ghost" (click)="dismissTaskOutput()">
                  Dismiss
                </button>
              </div>
            </div>
            @if (taskError(); as err) {
              <p role="alert" class="m-0 text-error">{{ err }}</p>
            } @else {
              <p class="m-0 whitespace-pre-wrap break-words text-base-content/85">
                {{ taskOutput() || 'Running…' }}
              </p>
            }
          </section>
        }
      </div>
    } @else {
      <div class="flex h-full items-center justify-center p-6 text-sm text-base-content/75">
        Document not found.
      </div>
    }
  `,
})
export class StudioDocPaneComponent {
  private readonly workspace = inject(StudioWorkspaceService);
  readonly docId = input.required<string>();

  readonly viewMode = signal<DocViewMode>('edit');
  readonly activeTask = signal<ActiveTask>(null);

  readonly summarizer = injectSummarizer({ type: 'key-points', length: 'short' });
  readonly translator = injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' });
  readonly proofreader = injectProofreader({ includeCorrectionTypes: true });

  readonly doc = computed(() => this.workspace.getDocumentById(this.docId()));

  readonly previewBlocks = computed<readonly PreviewBlock[]>(() => {
    const content = this.doc()?.content ?? '';
    return content
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line, id): PreviewBlock => {
        if (line.startsWith('## ')) {
          return { id, kind: 'h2', text: line.slice(3) };
        }
        if (line.startsWith('# ')) {
          return { id, kind: 'h1', text: line.slice(2) };
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return { id, kind: 'bullet', text: line.slice(2) };
        }
        return { id, kind: 'paragraph', text: line };
      });
  });

  readonly isTaskBusy = computed(
    () =>
      this.summarizer.isGenerating() ||
      this.translator.isGenerating() ||
      this.proofreader.isGenerating(),
  );

  readonly taskOutput = computed(() => {
    const task = this.activeTask();
    if (task === 'summarize') return this.summarizer.text();
    if (task === 'translate') return this.translator.text();
    if (task === 'proofread') return this.proofreader.correctedInput();
    return '';
  });

  readonly taskError = computed(() => {
    const task = this.activeTask();
    const error =
      task === 'summarize'
        ? this.summarizer.error()
        : task === 'translate'
          ? this.translator.error()
          : task === 'proofread'
            ? this.proofreader.error()
            : null;
    if (!error) return null;
    return error instanceof Error ? error.message : String(error);
  });

  updateTitle(id: string, title: string): void {
    this.workspace.updateDocument(id, { title });
  }

  updateContent(id: string, content: string): void {
    this.workspace.updateDocument(id, { content });
  }

  async runSummarize(content: string): Promise<void> {
    this.activeTask.set('summarize');
    await this.summarizer.summarizeStreaming(content);
  }

  async runTranslate(content: string): Promise<void> {
    this.activeTask.set('translate');
    await this.translator.translateStreaming(content);
  }

  async runProofread(content: string): Promise<void> {
    this.activeTask.set('proofread');
    await this.proofreader.proofread(content);
  }

  appendTaskOutput(docId: string, existingContent: string): void {
    const output = this.taskOutput().trim();
    const task = this.activeTask();
    if (!output || !task) return;
    const heading =
      task === 'summarize' ? 'Summary' : task === 'translate' ? 'Translation (ES)' : 'Proofread';
    this.workspace.updateDocument(docId, {
      content: `${existingContent.trimEnd()}\n\n## ${heading}\n${output}`,
    });
    this.dismissTaskOutput();
  }

  dismissTaskOutput(): void {
    this.activeTask.set(null);
  }
}
