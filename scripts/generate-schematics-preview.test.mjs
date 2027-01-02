import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import {
  SCHEMATICS_PREVIEW_OUTPUT_PATH,
  WORKSPACE_ROOT,
  collectSchematicsPreviewBundle,
  renderSchematicsPreviewModule,
} from './generate-schematics-preview.ts';
import { formatContentWithOxfmt } from './lib/format-with-oxfmt.ts';

describe('generate-schematics-preview', () => {
  it('collects all canonical schematic templates, presets, defaults, and managed versions', () => {
    const bundle = collectSchematicsPreviewBundle(WORKSPACE_ROOT);

    assert.equal(bundle.apiPresetOrder.length, 8);
    assert.ok(bundle.apiPresetOrder.includes('custom'));
    assert.ok(bundle.apiPresetOrder.includes('geolocation'));
    assert.equal(bundle.apiPresets['geolocation']?.injectFn, 'injectGeolocation');
    assert.equal(bundle.apiPresets['custom']?.injectFn, null);
    assert.equal(bundle.defaults.ngAdd.skipBrowserWebApis, false);
    assert.match(
      bundle.managedVersions['@angular-helpers/browser-web-apis'] ?? '',
      /^\^\d+\.\d+\.\d+/,
    );
    assert.match(bundle.managedVersions['@angular-helpers/core'] ?? '', /^\^\d+\.\d+\.\d+/);
    assert.ok(bundle.templates.apiService.service.includes('DestroyRef'));
    assert.ok(bundle.templates.signalStore.store.includes('@angular-helpers/core/state'));
  });

  it('matches the canonical schematic templates and workspace versions verbatim on disk', () => {
    const bundle = collectSchematicsPreviewBundle(WORKSPACE_ROOT);
    const expectedFormatted = formatContentWithOxfmt(
      renderSchematicsPreviewModule(bundle),
      SCHEMATICS_PREVIEW_OUTPUT_PATH,
    );
    const actualGenerated = fs.readFileSync(SCHEMATICS_PREVIEW_OUTPUT_PATH, 'utf8');

    assert.equal(
      actualGenerated,
      expectedFormatted,
      'schematics-preview.generated.ts is out of sync with libs/schematics/src/ or workspace package versions. Run: pnpm nx run web:generate-schematics-preview',
    );
  });
});
