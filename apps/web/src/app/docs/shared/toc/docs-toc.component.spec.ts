import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DocsTocComponent } from './docs-toc.component';
import type { DocsTocItem } from './docs-toc.utils';

describe('DocsTocComponent', () => {
  let fixture: ComponentFixture<DocsTocComponent>;

  const sampleItems: DocsTocItem[] = [
    { id: 'inputs', label: 'Inputs', level: 2 },
    { id: 'methods', label: 'Methods', level: 2 },
    { id: 'battery-info', label: 'BatteryInfo', level: 3 },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DocsTocComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(DocsTocComponent);
  });

  it('renders nothing when items is empty', () => {
    fixture.componentRef.setInput('items', []);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('nav')).toBeNull();
    expect(fixture.nativeElement.querySelector('details')).toBeNull();
  });

  it('renders desktop right-rail navigation with active aria-current and indentation for level 3', () => {
    fixture.componentRef.setInput('items', sampleItems);
    fixture.componentRef.setInput('activeId', 'methods');
    fixture.componentRef.setInput('variant', 'desktop');
    fixture.detectChanges();

    const nav = fixture.nativeElement.querySelector('nav[aria-label="On this page"]');
    expect(nav).not.toBeNull();

    const links = Array.from(nav.querySelectorAll('a')) as HTMLAnchorElement[];
    expect(links.length).toBe(3);
    expect(links[0].getAttribute('aria-current')).toBeNull();
    expect(links[1].getAttribute('aria-current')).toBe('location');
    expect(links[1].className).toContain('border-primary');
    expect(links[2].className).toContain('pl-6');
  });

  it('emits itemSelect when clicking a desktop TOC link', () => {
    const spy = vi.fn();
    fixture.componentInstance.itemSelect.subscribe(spy);
    fixture.componentRef.setInput('items', sampleItems);
    fixture.componentRef.setInput('variant', 'desktop');
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector(
      'a[href*="#battery-info"]',
    ) as HTMLAnchorElement;
    link.click();

    expect(spy).toHaveBeenCalledWith('battery-info');
  });

  it('renders collapsible mobile disclosure bar and closes it when selecting a link', () => {
    const spy = vi.fn();
    fixture.componentInstance.itemSelect.subscribe(spy);
    fixture.componentRef.setInput('items', sampleItems);
    fixture.componentRef.setInput('activeId', 'inputs');
    fixture.componentRef.setInput('variant', 'mobile');
    fixture.detectChanges();

    const details = fixture.nativeElement.querySelector(
      'details[data-purpose="mobile-toc"]',
    ) as HTMLDetailsElement;
    expect(details).not.toBeNull();
    expect(details.querySelector('summary')?.textContent).toContain('On this page (3)');

    details.open = true;
    const link = details.querySelector('a[href*="#methods"]') as HTMLAnchorElement;
    link.click();

    expect(spy).toHaveBeenCalledWith('methods');
    expect(details.open).toBe(false);
  });

  it('defaults mobile visibility to xl:hidden and switches to lg:hidden when mobileBreakpoint is lg', () => {
    fixture.componentRef.setInput('items', sampleItems);
    fixture.componentRef.setInput('variant', 'mobile');
    fixture.detectChanges();

    const details = fixture.nativeElement.querySelector(
      'details[data-purpose="mobile-toc"]',
    ) as HTMLDetailsElement;
    expect(details.classList.contains('xl:hidden')).toBe(true);
    expect(details.classList.contains('lg:hidden')).toBe(false);

    fixture.componentRef.setInput('mobileBreakpoint', 'lg');
    fixture.detectChanges();

    expect(details.classList.contains('lg:hidden')).toBe(true);
    expect(details.classList.contains('xl:hidden')).toBe(false);
  });

  it('defaults desktop list max-height to calc(100dvh - 12rem) and accepts desktopMaxHeight overrides', () => {
    fixture.componentRef.setInput('items', sampleItems);
    fixture.componentRef.setInput('variant', 'desktop');
    fixture.detectChanges();

    const list = fixture.nativeElement.querySelector(
      'nav[data-purpose="table-of-contents"] ul',
    ) as HTMLUListElement;
    expect(list.style.maxHeight).toBe('calc(100dvh - 12rem)');

    fixture.componentRef.setInput('desktopMaxHeight', 'calc(100dvh - 22rem)');
    fixture.detectChanges();

    expect(list.style.maxHeight).toBe('calc(100dvh - 22rem)');
  });
});
