import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { injectChatThreads } from '@angular-helpers/ai';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import { StudioIconComponent } from '../studio-icon.component';
import { StudioWorkspaceService } from '../studio-workspace.service';
import { StudioAiThreadComponent } from './studio-ai-thread.component';

@Component({
  selector: 'app-studio-ai-pane',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective, StudioIconComponent, StudioAiThreadComponent],
  template: `
    <div class="flex h-full flex-col bg-base-100 text-base-content">
      <div class="border-b border-base-300 bg-base-200 px-3 py-2">
        <div class="mb-1.5 flex items-center justify-between gap-2">
          <span class="text-[11px] font-bold uppercase tracking-wider text-base-content/75">
            Threads ({{ workspace.chatThreads().length }})
          </span>
          <button
            type="button"
            data-testid="new-chat-thread"
            class="btn btn-xs btn-primary gap-1 font-medium focus-visible:outline-2 focus-visible:outline-primary"
            (click)="createThread()"
          >
            <app-studio-icon name="plus" [size]="12" />
            <span>New Chat</span>
          </button>
        </div>

        <div
          appScrollableRegion
          class="flex items-center gap-1 overflow-x-auto pb-0.5"
          role="navigation"
          aria-label="Chat threads"
        >
          @for (thread of workspace.chatThreads(); track thread.id) {
            <div
              class="flex shrink-0 items-center rounded border text-xs"
              [class.bg-base-100]="workspace.activeChatThreadId() === thread.id"
              [class.border-primary]="workspace.activeChatThreadId() === thread.id"
              [class.bg-base-200]="workspace.activeChatThreadId() !== thread.id"
              [class.border-base-300]="workspace.activeChatThreadId() !== thread.id"
            >
              <button
                type="button"
                class="max-w-36 truncate px-2.5 py-1 text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-primary"
                [attr.aria-current]="workspace.activeChatThreadId() === thread.id ? 'true' : null"
                (click)="workspace.selectChatThread(thread.id)"
              >
                {{ thread.title }}
              </button>
              @if (workspace.chatThreads().length > 1) {
                <button
                  type="button"
                  class="px-1.5 py-1 text-base-content/75 hover:text-error focus-visible:outline-2 focus-visible:outline-primary"
                  [attr.aria-label]="'Delete thread ' + thread.title"
                  (click)="deleteThread(thread.id)"
                >
                  <app-studio-icon name="close" [size]="12" />
                </button>
              }
            </div>
          }
        </div>
      </div>

      @for (activeId of [workspace.activeChatThreadId()]; track activeId) {
        <app-studio-ai-thread class="block min-h-0 flex-1" />
      }
    </div>
  `,
})
export class StudioAiPaneComponent {
  readonly workspace = inject(StudioWorkspaceService);
  readonly chatThreadsHandle = injectChatThreads();

  createThread(): void {
    this.workspace.createChatThread();
  }

  deleteThread(threadId: string): void {
    void this.chatThreadsHandle.deleteThread(threadId);
    this.workspace.deleteChatThread(threadId);
  }
}
