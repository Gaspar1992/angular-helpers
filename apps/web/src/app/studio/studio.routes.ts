import type { Routes } from '@angular/router';
import { withControls } from '@angular-helpers/openlayers/controls';
import { provideOpenLayers } from '@angular-helpers/openlayers/core';
import { withLayers } from '@angular-helpers/openlayers/layers';
import { provideInputSanitizer } from '@angular-helpers/security/sanitization';
import { YjsDocService } from '@angular-helpers/yjs';
import { provideAiDemo } from '../demo/ai/ai-demo-fallback.provider';
import { StudioWorkspaceService } from './studio-workspace.service';

export const STUDIO_ROUTES: Routes = [
  {
    path: '',
    title: 'AI Studio — Angular Helpers',
    providers: [
      provideAiDemo(),
      provideOpenLayers(withLayers(), withControls()),
      provideInputSanitizer(),
      YjsDocService,
      StudioWorkspaceService,
    ],
    loadComponent: () => import('./studio.component').then((m) => m.StudioComponent),
  },
];
