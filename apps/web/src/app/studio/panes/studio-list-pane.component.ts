import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import type { StudioTaskPriority } from '../studio.models';
import { StudioWorkspaceService } from '../studio-workspace.service';

type TaskFilter = 'all' | 'open' | 'done';

@Component({
  selector: 'app-studio-list-pane',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective],
  template: `
    @if (list(); as current) {
      <div class="flex h-full flex-col bg-base-100 text-base-content">
        <div class="border-b border-base-300 bg-base-200 px-4 py-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold m-0">{{ current.title }}</h2>
              <p class="text-xs text-base-content/75 m-0 mt-0.5">
                {{ doneCount() }} of {{ current.items.length }} completed
              </p>
            </div>
            <div class="flex items-center gap-1" role="group" aria-label="Filter tasks">
              @for (option of filters; track option.id) {
                <button
                  type="button"
                  class="btn btn-xs"
                  [class.btn-primary]="filter() === option.id"
                  [class.btn-ghost]="filter() !== option.id"
                  [attr.aria-pressed]="filter() === option.id"
                  (click)="filter.set(option.id)"
                >
                  {{ option.label }}
                </button>
              }
            </div>
          </div>
          <progress
            class="progress progress-primary mt-2 h-1.5 w-full"
            [value]="doneCount()"
            [max]="current.items.length || 1"
            [attr.aria-label]="current.title + ' completion progress'"
          ></progress>
        </div>

        <form
          class="flex flex-wrap items-center gap-2 border-b border-base-300 px-4 py-2.5"
          (submit)="submitNewTask($event, current.id)"
        >
          <label class="sr-only" [attr.for]="'new-task-' + current.id">New task title</label>
          <input
            [id]="'new-task-' + current.id"
            type="text"
            class="input input-sm input-bordered min-w-0 flex-1 bg-base-100"
            placeholder="Add a task item…"
            [value]="newTaskTitle()"
            (input)="newTaskTitle.set($any($event.target).value)"
          />
          <label class="sr-only" [attr.for]="'new-priority-' + current.id">Task priority</label>
          <select
            [id]="'new-priority-' + current.id"
            class="select select-sm select-bordered bg-base-100"
            [value]="newTaskPriority()"
            (change)="setPriority($any($event.target).value)"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
          <button type="submit" class="btn btn-sm btn-primary" [disabled]="!newTaskTitle().trim()">
            Add
          </button>
        </form>

        <div appScrollableRegion class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          @if (filteredItems().length === 0) {
            <p class="px-3 py-6 text-center text-xs text-base-content/75">
              No tasks match this filter yet.
            </p>
          } @else {
            <ul class="space-y-1 p-0 m-0 list-none">
              @for (item of filteredItems(); track item.id) {
                <li
                  class="flex items-center gap-2.5 rounded-lg border border-base-300 bg-base-200 px-3 py-2"
                >
                  <input
                    type="checkbox"
                    class="checkbox checkbox-sm checkbox-primary shrink-0"
                    [checked]="item.done"
                    [attr.aria-label]="
                      'Mark ' + item.title + ' as ' + (item.done ? 'open' : 'done')
                    "
                    (change)="workspace.toggleTask(current.id, item.id)"
                  />
                  <span
                    class="min-w-0 flex-1 text-sm break-words"
                    [class.line-through]="item.done"
                    [class.text-base-content/70]="item.done"
                  >
                    {{ item.title }}
                  </span>
                  <span
                    class="badge badge-xs shrink-0 uppercase"
                    [class.badge-error]="item.priority === 'high'"
                    [class.badge-warning]="item.priority === 'medium'"
                    [class.badge-ghost]="item.priority === 'low'"
                  >
                    {{ item.priority }}
                  </span>
                  @if (item.docId) {
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost shrink-0 focus-visible:outline-2 focus-visible:outline-primary"
                      aria-label="Open linked document in split pane"
                      title="Open linked doc in split pane"
                      (click)="workspace.openItem('doc', item.docId!, { split: true })"
                    >
                      Doc
                    </button>
                  }
                  <button
                    type="button"
                    class="btn btn-xs btn-ghost shrink-0 text-base-content/75 hover:text-error focus-visible:outline-2 focus-visible:outline-primary"
                    [attr.aria-label]="'Delete ' + item.title"
                    (click)="workspace.deleteTask(current.id, item.id)"
                  >
                    ✕
                  </button>
                </li>
              }
            </ul>
          }
        </div>
      </div>
    } @else {
      <div class="flex h-full items-center justify-center p-6 text-sm text-base-content/75">
        Task list not found.
      </div>
    }
  `,
})
export class StudioListPaneComponent {
  readonly workspace = inject(StudioWorkspaceService);
  readonly listId = input.required<string>();

  readonly filter = signal<TaskFilter>('all');
  readonly newTaskTitle = signal('');
  readonly newTaskPriority = signal<StudioTaskPriority>('medium');

  readonly filters: readonly { id: TaskFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'open', label: 'Open' },
    { id: 'done', label: 'Done' },
  ];

  readonly list = computed(() => this.workspace.getListById(this.listId()));

  readonly doneCount = computed(() => this.list()?.items.filter((i) => i.done).length ?? 0);

  readonly filteredItems = computed(() => {
    const items = this.list()?.items ?? [];
    const currentFilter = this.filter();
    if (currentFilter === 'open') return items.filter((i) => !i.done);
    if (currentFilter === 'done') return items.filter((i) => i.done);
    return items;
  });

  setPriority(value: string): void {
    if (value === 'low' || value === 'medium' || value === 'high') {
      this.newTaskPriority.set(value);
    }
  }

  submitNewTask(event: Event, listId: string): void {
    event.preventDefault();
    const title = this.newTaskTitle().trim();
    if (!title) return;
    this.workspace.addTask(listId, title, this.newTaskPriority());
    this.newTaskTitle.set('');
  }
}
