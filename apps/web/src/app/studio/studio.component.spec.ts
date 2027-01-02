import { TestBed } from '@angular/core/testing';
import { YjsDocService } from '@angular-helpers/yjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { provideAiDemo } from '../demo/ai/ai-demo-fallback.provider';
import { StudioComponent } from './studio.component';
import { STUDIO_STORAGE_KEY, StudioWorkspaceService } from './studio-workspace.service';

describe('StudioComponent', () => {
  beforeEach(() => {
    globalThis.localStorage?.removeItem(STUDIO_STORAGE_KEY);
    TestBed.configureTestingModule({
      imports: [StudioComponent],
      providers: [provideAiDemo(), YjsDocService, StudioWorkspaceService],
    });
  });

  it('renders the VS Code-style multi-pane workbench with 2 panes by default', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('main#main-content')).not.toBeNull();
    expect(host.querySelectorAll('[data-pane-id]').length).toBe(2);
    expect(host.querySelectorAll('[role="tab"]').length).toBe(4);
  });

  it('opens AI Copilot tab when clicked in the Explorer and toggles split direction', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    const workspace = TestBed.inject(StudioWorkspaceService);
    fixture.detectChanges();

    workspace.openItem('ai', 'copilot');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-studio-ai-pane')).not.toBeNull();

    workspace.toggleSplitDirection();
    fixture.detectChanges();
    expect(workspace.splitDirection()).toBe('vertical');
  });

  it('splits into a third pane and hides/shows the Explorer sidebar', () => {
    const fixture = TestBed.createComponent(StudioComponent);
    const workspace = TestBed.inject(StudioWorkspaceService);
    fixture.detectChanges();

    workspace.splitActivePane();
    workspace.toggleSidebar();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-pane-id]').length).toBe(3);
    expect(host.querySelector('#studio-explorer-sidebar')).toBeNull();
  });
});
