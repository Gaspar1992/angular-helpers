import { Injectable, signal } from '@angular/core';
import type { GuideNavItem } from '../config/getting-started.data';

export type GuideSectionId = GuideNavItem['id'];

@Injectable({
  providedIn: 'root',
})
export class GettingStartedSectionService {
  private readonly activeSectionState = signal<GuideSectionId | null>(null);
  readonly activeSection = this.activeSectionState.asReadonly();

  setActiveSection(section: GuideSectionId | null): void {
    this.activeSectionState.set(section);
  }

  clear(): void {
    this.activeSectionState.set(null);
  }
}
