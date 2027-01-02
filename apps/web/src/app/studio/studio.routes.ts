import type { Routes } from '@angular/router';
import { YjsDocService } from '@angular-helpers/yjs';
import { provideAiDemo } from '../demo/ai/ai-demo-fallback.provider';
import { StudioWorkspaceService } from './studio-workspace.service';

export const STUDIO_ROUTES: Routes = [
  {
    path: '',
    title: 'AI Studio — Angular Helpers',
    providers: [provideAiDemo(), YjsDocService, StudioWorkspaceService],
    loadComponent: () => import('./studio.component').then((m) => m.StudioComponent),
  },
];
