import { TestBed } from '@angular/core/testing';
import { YjsDocService } from '@angular-helpers/yjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from '../demo/ai/ai-demo-fallback.provider';
import { STUDIO_STORAGE_KEY, StudioWorkspaceService } from './studio-workspace.service';
import { StudioQuickOpenComponent } from './studio-quick-open.component';

describe('StudioQuickOpenComponent', () => {
  beforeEach(() => {
    globalThis.localStorage?.removeItem(STUDIO_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [provideAiDemo(), YjsDocService, StudioWorkspaceService],
    });
  });

  it('filters across docs, live demos, workspace items, and actions', () => {
    const fixture = TestBed.createComponent(StudioQuickOpenComponent);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    expect(cmp.filteredEntries().length).toBeGreaterThan(0);

    cmp.onQueryInput('clipboard');
    fixture.detectChanges();
    expect(cmp.filteredEntries().some((e) => e.category === 'Live Demo')).toBe(true);
    expect(cmp.filteredEntries().some((e) => e.category === 'Docs')).toBe(true);

    cmp.onQueryInput('zzz-no-match-xyz');
    fixture.detectChanges();
    expect(cmp.filteredEntries().length).toBe(0);
    expect(fixture.nativeElement.textContent).toContain('No matching items');
  });

  it('supports keyboard navigation, Enter open, Shift+Enter split, and Escape close', () => {
    const workspace = TestBed.inject(StudioWorkspaceService);
    const fixture = TestBed.createComponent(StudioQuickOpenComponent);
    const cmp = fixture.componentInstance;
    const closedSpy = vi.spyOn(cmp.closed, 'emit');

    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();

    cmp.onKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(cmp.activeIndex()).toBe(1);
    cmp.onKeydown(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(cmp.activeIndex()).toBe(0);

    cmp.onQueryInput('Field Map');
    fixture.detectChanges();
    cmp.onKeydown(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
    expect(workspace.resolvedTabs().has('map:field-map')).toBe(true);
    expect(closedSpy).toHaveBeenCalledTimes(1);

    cmp.onKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closedSpy).toHaveBeenCalledTimes(2);
  });

  it('closes when clicking the backdrop button (not inert) or pressing document Escape', () => {
    const fixture = TestBed.createComponent(StudioQuickOpenComponent);
    const cmp = fixture.componentInstance;
    const closedSpy = vi.spyOn(cmp.closed, 'emit');

    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();

    const dismissButton = fixture.nativeElement.querySelector(
      'button[aria-label="Close Quick Open"]',
    ) as HTMLButtonElement;
    expect(dismissButton.inert).toBeFalsy();
    dismissButton.click();
    expect(closedSpy).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closedSpy).toHaveBeenCalledTimes(2);
  });
});
