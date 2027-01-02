import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  computed,
  inject,
  Injector,
  input,
  type OnInit,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { disabled, form, FormField, FormRoot, required } from '@angular/forms/signals';
import { injectEntityStore } from '@angular-helpers/storage/entity-store';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { STORAGE_SNIPPETS } from '../storage.snippets';

export interface TaskEntity {
  id: string;
  title: string;
  category: string;
  priority: 'low' | 'medium' | 'high';
  completed: boolean;
}

export class StorageEntitiesState {
  readonly taskStore = injectEntityStore<string, TaskEntity>({
    idKey: 'id',
    persistKey: 'tasks_list',
    storageOptions: {
      storageType: 'indexeddb',
      dbName: 'ah_db',
      storeName: 'kv',
    },
  });

  readonly taskModel = signal({
    id: '',
    title: '',
    category: 'Work',
    priority: 'medium' as 'low' | 'medium' | 'high',
    completed: false,
  });

  readonly taskForm = form(this.taskModel, (p) => {
    required(p.id);
    required(p.title);
    required(p.category);
    required(p.priority);
    disabled(p.id, { when: () => true });
  });

  readonly selectedTaskId = signal<string | null>(null);
  readonly selectedTaskSignal = computed(() => {
    const id = this.selectedTaskId();
    return id ? this.taskStore.entitySignal(id)() : undefined;
  });

  constructor(private readonly onToast?: (message: string) => void) {}

  generateNewTaskId(): void {
    this.taskModel.update((m) => ({
      ...m,
      id: 'task_' + Math.random().toString(36).substring(2, 7),
    }));
  }

  addTask(): void {
    const val = this.taskModel();
    if (!val.id || !val.title || !val.category || !val.priority) return;

    const task: TaskEntity = {
      id: val.id,
      title: val.title,
      category: val.category,
      priority: val.priority,
      completed: !!val.completed,
    };

    this.taskStore.setOne(task);
    this.onToast?.(`Task "${task.title}" saved reactively in EntityStore!`);

    this.taskForm().reset();
    this.taskModel.set({
      id: '',
      title: '',
      category: 'Work',
      priority: 'medium',
      completed: false,
    });
    this.generateNewTaskId();
  }

  addSampleTasks(): void {
    const samples: TaskEntity[] = [
      {
        id: 'task_sample_1',
        title: 'Implement Hexagonal Architecture',
        category: 'Dev',
        priority: 'high',
        completed: true,
      },
      {
        id: 'task_sample_2',
        title: 'Optimize Web Workers Latency',
        category: 'Perf',
        priority: 'high',
        completed: false,
      },
      {
        id: 'task_sample_3',
        title: 'Refactor standalone UI Components',
        category: 'Design',
        priority: 'medium',
        completed: false,
      },
      {
        id: 'task_sample_4',
        title: 'Verify WCAG AA Compliance',
        category: 'QA',
        priority: 'low',
        completed: true,
      },
    ];
    this.taskStore.setMany(samples);
    this.onToast?.('Loaded 4 sample entities into the Reactive Store!');
  }

  deleteTask(id: string): void {
    this.taskStore.deleteOne(id);
    if (this.selectedTaskId() === id) {
      this.selectedTaskId.set(null);
    }
    this.onToast?.(`Task "${id}" deleted.`);
  }

  clearStore(): void {
    this.taskStore.clear();
    this.selectedTaskId.set(null);
    this.onToast?.('Entity Store cleared.');
  }

  toggleTaskCompletion(task: TaskEntity): void {
    const updated = { ...task, completed: !task.completed };
    this.taskStore.setOne(updated);
  }

  selectTaskForTelemetry(id: string): void {
    this.selectedTaskId.set(this.selectedTaskId() === id ? null : id);
  }
}

@Component({
  selector: 'app-storage-entities-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormField, FormRoot, DemoCardComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo">
      <div class="flex flex-col justify-between flex-1">
        <div>
          <form
            [formRoot]="current().taskForm"
            (submit)="current().addTask()"
            class="flex flex-col gap-4"
          >
            <div class="form-control">
              <label class="label text-xs font-black uppercase text-text-muted mb-1" for="task-id"
                >Entity ID</label
              >
              <div class="flex gap-2">
                <input
                  id="task-id"
                  type="text"
                  class="input input-bordered focus:border-border-control-primary text-sm font-mono flex-1 bg-base-200/50"
                  [formField]="current().taskForm.id"
                  placeholder="task_123"
                />
                <button
                  type="button"
                  class="btn btn-outline btn-sm font-bold text-xs"
                  (click)="current().generateNewTaskId()"
                >
                  🔄 New
                </button>
              </div>
            </div>

            <div class="form-control">
              <label
                class="label text-xs font-black uppercase text-text-muted mb-1"
                for="task-title"
                >Title / Name</label
              >
              <input
                id="task-title"
                type="text"
                class="input input-bordered focus:border-border-control-primary text-sm"
                [formField]="current().taskForm.title"
                placeholder="Finish coding Storage Package"
              />
            </div>

            <div class="grid grid-cols-2 gap-4">
              <div class="form-control">
                <label
                  class="label text-xs font-black uppercase text-text-muted mb-1"
                  for="task-category"
                  >Category</label
                >
                <input
                  id="task-category"
                  type="text"
                  class="input input-bordered focus:border-border-control-primary text-sm"
                  [formField]="current().taskForm.category"
                  placeholder="e.g. Work, Perf"
                />
              </div>

              <div class="form-control">
                <label
                  class="label text-xs font-black uppercase text-text-muted mb-1"
                  for="task-priority"
                  >Priority</label
                >
                <select
                  id="task-priority"
                  class="select select-bordered text-sm focus:border-border-control-primary"
                  [formField]="current().taskForm.priority"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
            </div>

            <div class="form-control mt-2 flex flex-row items-center gap-2 cursor-pointer">
              <input
                id="task-completed"
                type="checkbox"
                class="checkbox checkbox-primary"
                [formField]="current().taskForm.completed"
              />
              <label
                class="text-xs font-black uppercase text-base-content/60 cursor-pointer"
                for="task-completed"
              >
                Mark as Completed
              </label>
            </div>

            <button
              type="submit"
              class="btn btn-primary mt-4"
              [disabled]="current().taskForm().invalid()"
            >
              ➕ Add Reactive Entity
            </button>
          </form>
        </div>

        <div class="border-t border-border-subtle mt-6 pt-6 flex flex-col gap-2">
          <span class="text-xs font-black uppercase tracking-wider text-text-muted"
            >Batch operations</span
          >
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              class="btn btn-outline btn-sm font-bold text-xs"
              (click)="current().addSampleTasks()"
            >
              📥 Load Sample Tasks
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm font-bold text-xs text-error hover:bg-error/10"
              (click)="current().clearStore()"
            >
              🗑️ Clear Store
            </button>
          </div>
        </div>

        @if (showInlineList()) {
          <div class="border-t border-border-subtle mt-5 pt-4 flex flex-col gap-2">
            <span class="text-xs font-black uppercase tracking-wider text-text-muted">
              Live Entities ({{ current().taskStore.size() }})
            </span>
            @for (task of current().taskStore.list(); track task.id) {
              <div
                class="px-3 py-2 rounded-xl bg-base-content/5 border border-base-content/10 flex items-center justify-between gap-2 text-xs"
              >
                <span class="font-medium truncate" [class.line-through]="task.completed">{{
                  task.title
                }}</span>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs text-text-muted hover:text-error"
                  [attr.aria-label]="'Delete task ' + task.title"
                  (click)="current().deleteTask(task.id)"
                >
                  ✕
                </button>
              </div>
            } @empty {
              <p class="text-xs text-text-muted italic">
                No entities yet. Add one above or load sample tasks.
              </p>
            }
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class StorageEntitiesWidgetComponent implements OnInit {
  protected readonly demo = STORAGE_SNIPPETS.entities;
  private readonly injector = inject(Injector);

  readonly state = input<StorageEntitiesState | undefined>(undefined);
  readonly showInlineList = input<boolean>(true);

  private fallbackState: StorageEntitiesState | null = null;

  constructor() {
    afterNextRender(() => {
      if (!this.state()) {
        this.getFallbackState().generateNewTaskId();
      }
    });
  }

  ngOnInit(): void {
    if (!this.state()) {
      this.getFallbackState();
    }
  }

  private getFallbackState(): StorageEntitiesState {
    if (!this.fallbackState) {
      this.fallbackState = runInInjectionContext(this.injector, () => new StorageEntitiesState());
    }
    return this.fallbackState;
  }

  protected current(): StorageEntitiesState {
    return this.state() ?? this.getFallbackState();
  }
}
