import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import {
  AI_DEMO_FALLBACK_CORE_PATH,
  AI_DEMO_FALLBACK_CORE_REL_PATH,
  STACKBLITZ_AI_FALLBACK_OUTPUT_PATH,
  normalizeLineEndings,
  renderStackBlitzAiFallbackModule,
} from './generate-stackblitz-ai-fallback.ts';
import { formatContentWithOxfmt } from './lib/format-with-oxfmt.ts';

describe('generate-stackblitz-ai-fallback', () => {
  it('renders a deterministic generated module exporting AI_DEMO_FALLBACK_PROVIDER_SOURCE', () => {
    const sampleSource =
      "import { type AiProvider } from '@angular-helpers/ai';\r\nexport const x = 1;\r\n";
    const rendered = renderStackBlitzAiFallbackModule(sampleSource);

    assert.match(rendered, /^\/\/ AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY\./);
    assert.ok(rendered.includes(AI_DEMO_FALLBACK_CORE_REL_PATH));
    assert.ok(
      rendered.includes(
        `export const AI_DEMO_FALLBACK_PROVIDER_SOURCE = ${JSON.stringify(normalizeLineEndings(sampleSource))};`,
      ),
    );
  });

  it('matches the canonical ai-demo-fallback.core.ts source file verbatim', () => {
    const canonicalSource = fs.readFileSync(AI_DEMO_FALLBACK_CORE_PATH, 'utf8');
    const expectedFormatted = formatContentWithOxfmt(
      renderStackBlitzAiFallbackModule(canonicalSource),
      STACKBLITZ_AI_FALLBACK_OUTPUT_PATH,
    );
    const actualGenerated = fs.readFileSync(STACKBLITZ_AI_FALLBACK_OUTPUT_PATH, 'utf8');

    assert.equal(
      actualGenerated,
      expectedFormatted,
      'stackblitz-ai-fallback.generated.ts is out of sync with ai-demo-fallback.core.ts. Run: pnpm nx run web:generate-stackblitz-ai-fallback',
    );
  });
});
