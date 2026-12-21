import { Component, DOCUMENT, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { AppNavComponent } from './shared/nav/app-nav.component';
import { SearchModalComponent } from './shared/components/search-modal/search-modal.component';
import { SearchService } from './core/services/search.service';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, NgTemplateOutlet, AppNavComponent, SearchModalComponent],
  host: {
    '(window:keydown)': 'onWindowKeydown($event)',
  },
  templateUrl: './app.html',
})
export class App {
  protected readonly search = inject(SearchService);
  protected readonly searchModalAttempt = signal(0);
  private readonly document = inject(DOCUMENT);

  protected skipToMain(event: Event): void {
    const main = this.document.getElementById('main-content');
    if (!main) return;
    event.preventDefault();
    if (!main.hasAttribute('tabindex')) {
      main.setAttribute('tabindex', '-1');
    }
    main.scrollIntoView({ block: 'start' });
    main.focus({ preventScroll: true });
  }

  protected retrySearchModal(): void {
    this.searchModalAttempt.update((attempt) => attempt + 1);
  }

  protected closeSearchModal(): void {
    this.search.close();
    this.searchModalAttempt.update((attempt) => attempt + 1);
  }

  protected onDeferBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closeSearchModal();
    }
  }

  constructor() {
    inject(LiveAnnouncerService);
  }

  onWindowKeydown(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.search.toggle();
    }
  }
}
