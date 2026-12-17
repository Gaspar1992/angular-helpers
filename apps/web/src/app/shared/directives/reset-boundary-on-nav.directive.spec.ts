import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, NavigationStart, Router, type Event } from '@angular/router';
import { Subject } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ResetBoundaryOnNavDirective } from './reset-boundary-on-nav.directive';

@Component({
  imports: [ResetBoundaryOnNavDirective],
  template: `<div [appResetBoundaryOnNav]="resetFn"></div>`,
})
class HostComponent {
  readonly calls = signal(0);
  readonly spy = vi.fn(() => {
    this.calls.update((c) => c + 1);
  });
  readonly resetFn = () => this.spy();
}

describe('ResetBoundaryOnNavDirective', () => {
  let events$: Subject<Event>;

  beforeEach(async () => {
    events$ = new Subject<Event>();
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: Router, useValue: { events: events$.asObservable() } }],
    }).compileComponents();
  });

  it('calls reset callback on NavigationEnd and ignores non-NavigationEnd events', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    events$.next(new NavigationStart(1, '/docs/core'));
    expect(fixture.componentInstance.spy).not.toHaveBeenCalled();

    events$.next(new NavigationEnd(1, '/docs/core', '/docs/core'));
    expect(fixture.componentInstance.spy).toHaveBeenCalledTimes(1);

    fixture.destroy();
    events$.next(new NavigationEnd(2, '/docs/security', '/docs/security'));
    expect(fixture.componentInstance.spy).toHaveBeenCalledTimes(1);
  });
});
