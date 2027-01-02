import { PACKAGES } from '../core/config/packages.data';
import { DOCS_NAV_LIBRARIES } from '../docs/config/docs-nav.data';

export interface StudioKnowledgeEntry {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly route: string;
  readonly source: 'angular-helpers-docs';
}

/**
 * Builds searchable RAG knowledge entries directly from the site's live package
 * catalog and docs navigation so AI Studio can answer real Angular Helpers
 * questions with `/docs/*` route citations without duplicating markdown files.
 */
export function buildAngularHelpersKnowledgeEntries(): readonly StudioKnowledgeEntry[] {
  const entries: StudioKnowledgeEntry[] = [];

  for (const pkg of PACKAGES) {
    const navLib = DOCS_NAV_LIBRARIES.find((lib) => lib.id === pkg.name);
    const apiNames = navLib
      ? navLib.sections.flatMap((section) => section.items.map((item) => item.label)).slice(0, 24)
      : [];

    const lines = [
      `# ${pkg.npmPackage}`,
      pkg.tagline,
      pkg.description,
      `Install: ${pkg.installCmd}`,
      `Docs: ${pkg.docsLink}`,
      ...(pkg.highlights.length > 0 ? ['Highlights:', ...pkg.highlights.map((h) => `- ${h}`)] : []),
      ...(apiNames.length > 0 ? [`Key APIs: ${apiNames.join(', ')}`] : []),
    ];

    entries.push({
      id: `ah-docs:${pkg.name}`,
      title: `${pkg.npmPackage} Documentation`,
      content: lines.join('\n'),
      route: pkg.docsLink,
      source: 'angular-helpers-docs',
    });
  }

  return entries;
}
