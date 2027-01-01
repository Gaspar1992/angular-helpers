import { Injectable, signal } from '@angular/core';
import type { PackageInfo } from '../../core/config/packages.data';
import { formatInstallCommand } from '../../core/config/release-channel';
import type { OverviewConfig } from '../feature/unified-overview/unified-overview.component';
import type { ServiceDetailConfig } from '../feature/unified-service-detail/unified-service-detail.component';
import {
  getNpmPackageUrl,
  type AngularVersionSupportRow,
  type PackageCompatibilityEntry,
  type V22ApiGroup,
} from '../config/getting-started.data';

export interface LandingMarkdownData {
  readonly kind: 'landing';
  readonly title: string;
  readonly description: string;
  readonly packages: readonly PackageInfo[];
  readonly integrationTitle: string;
  readonly integrationDescription: string;
  readonly integrationFilename: string;
  readonly integrationCode: string;
}

export interface OverviewMarkdownData {
  readonly kind: 'overview';
  readonly config: OverviewConfig;
}

export interface ServiceDetailMarkdownData {
  readonly kind: 'service-detail';
  readonly config: ServiceDetailConfig;
}

export interface GettingStartedMarkdownData {
  readonly kind: 'getting-started';
  readonly title: string;
  readonly description: string;
  readonly activeVersion: string;
  readonly installCommand: string;
  readonly appConfigCode: string;
  readonly angularVersions: readonly AngularVersionSupportRow[];
  readonly compatibilityMatrix: readonly PackageCompatibilityEntry[];
  readonly ssrZonelessCode: string;
  readonly migrationCode: string;
  readonly v22ApiGroups: readonly V22ApiGroup[];
}

export type DocsMarkdownPage =
  | LandingMarkdownData
  | OverviewMarkdownData
  | ServiceDetailMarkdownData
  | GettingStartedMarkdownData;

function stripHtmlAnchors(text: string): string {
  return text.replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1');
}

function escapeTableCell(value: string): string {
  return stripHtmlAnchors(value)
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

function extractNpmPackageName(importPath: string): string {
  if (importPath.startsWith('@')) {
    const parts = importPath.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : importPath;
  }
  return importPath.split('/')[0] ?? importPath;
}

function buildMarkdownTable(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  const headerLine = `| ${headers.join(' | ')} |`;
  const separatorLine = `| ${headers.map(() => '---').join(' | ')} |`;
  const bodyLines = rows.map((row) => `| ${row.map(escapeTableCell).join(' | ')} |`);
  return [headerLine, separatorLine, ...bodyLines].join('\n');
}

function serializeLanding(data: LandingMarkdownData, url?: string): string {
  const sections: string[] = [`# ${data.title}`, '', data.description];

  if (url) {
    sections.push('', `- URL: ${url}`);
  }

  sections.push('', '## Available Packages');

  for (const pkg of data.packages) {
    const heading = pkg.title ?? pkg.name;
    sections.push(
      '',
      `### ${heading} (\`${pkg.npmPackage}\`)`,
      '',
      pkg.description,
      '',
      '```bash',
      pkg.installCmd,
      '```',
    );

    if (pkg.highlights.length > 0) {
      sections.push('', ...pkg.highlights.map((item) => `- ${item}`));
    }
  }

  sections.push(
    '',
    `## ${data.integrationTitle}`,
    '',
    data.integrationDescription,
    '',
    `### \`${data.integrationFilename}\``,
    '',
    '```ts',
    data.integrationCode.trim(),
    '```',
  );

  return `${sections.join('\n')}\n`;
}

function serializeOverview(data: OverviewMarkdownData, url?: string): string {
  const { config } = data;
  const sections: string[] = [
    `# ${config.packageName}`,
    '',
    config.lead,
    '',
    `- Package: \`${config.npmPackage}\``,
  ];

  if (url) {
    sections.push(`- URL: ${url}`);
  }

  sections.push(
    '',
    '## Installation',
    '',
    '```bash',
    formatInstallCommand(config.npmPackage, 'pnpm add', config.releaseChannel),
    '```',
    '',
    '## Setup',
    '',
    `\`\`\`${config.providerLanguage ?? 'ts'}`,
    config.providerExample.trim(),
    '```',
  );

  for (const group of config.serviceGroups) {
    sections.push('', `## ${group.label}`, '');
    const rows = group.items.map((item) => [
      `\`${item.name}\`${item.experimental ? ' (Experimental)' : ''}`,
      stripHtmlAnchors(item.description),
    ]);
    sections.push(buildMarkdownTable(['API', 'Description'], rows));
  }

  return `${sections.join('\n')}\n`;
}

function serializeServiceDetail(data: ServiceDetailMarkdownData, url?: string): string {
  const { service, interfaces } = data.config;
  const npmPackage = extractNpmPackageName(service.importPath);
  const sections: string[] = [
    `# ${service.name}`,
    '',
    stripHtmlAnchors(service.description),
    '',
    `- Package: \`${service.importPath}\``,
  ];

  if (url) {
    sections.push(`- URL: ${url}`);
  }
  if (service.browserSupport) {
    sections.push(`- Browser Support: ${service.browserSupport}`);
  }
  if (typeof service.requiresSecureContext === 'boolean') {
    sections.push(`- Requires Secure Context: ${service.requiresSecureContext ? 'Yes' : 'No'}`);
  }

  sections.push(
    '',
    '## Installation',
    '',
    '```bash',
    formatInstallCommand(npmPackage, 'pnpm add', service.releaseChannel),
    '```',
    '',
    '## Import',
    '',
    '```ts',
    `import { ${service.name} } from '${service.importPath}';`,
    '```',
  );

  if (service.inputs && service.inputs.length > 0) {
    sections.push(
      '',
      '## Inputs',
      '',
      buildMarkdownTable(
        ['Input', 'Type', 'Default', 'Description'],
        service.inputs.map((inp) => [
          `\`${inp.name}\``,
          `\`${inp.type}\``,
          inp.defaultValue ? `\`${inp.defaultValue}\`` : '-',
          inp.description,
        ]),
      ),
    );
  }

  if (service.outputs && service.outputs.length > 0) {
    sections.push(
      '',
      '## Outputs',
      '',
      buildMarkdownTable(
        ['Output', 'Type', 'Description'],
        service.outputs.map((out) => [`\`${out.name}\``, `\`${out.type}\``, out.description]),
      ),
    );
  }

  if (service.methods && service.methods.length > 0) {
    sections.push(
      '',
      '## Methods',
      '',
      buildMarkdownTable(
        ['Method', 'Signature', 'Returns', 'Description'],
        service.methods.map((method) => [
          `\`${method.name || method.signature}\``,
          `\`${method.signature}\``,
          `\`${method.returns}\``,
          method.description,
        ]),
      ),
    );
  }

  if (service.example) {
    sections.push('', '## Example', '', '```ts', service.example.trim(), '```');
  }

  if (service.fnVersion) {
    const fn = service.fnVersion;
    sections.push('', `## Functional API: \`${fn.name}\``);

    if (fn.description) {
      sections.push('', stripHtmlAnchors(fn.description));
    }

    sections.push('', '```ts', `import { ${fn.name} } from '${fn.importPath}';`, '```');

    if (fn.fields && fn.fields.length > 0) {
      sections.push(
        '',
        buildMarkdownTable(
          ['Field', 'Type', 'Description'],
          fn.fields.map((field) => {
            const fieldName = field.name || (field as unknown as { field?: string }).field || '';
            return [`\`${fieldName}\``, `\`${field.type}\``, field.description];
          }),
        ),
      );
    }

    if (fn.example) {
      sections.push('', '### Example', '', '```ts', fn.example.trim(), '```');
    }
  }

  if (interfaces && interfaces.length > 0) {
    sections.push('', '## Interfaces');
    for (const iface of interfaces) {
      sections.push('', `### ${iface.name}`);
      if (iface.description) {
        sections.push('', stripHtmlAnchors(iface.description));
      }
      if (iface.properties.length > 0) {
        sections.push(
          '',
          buildMarkdownTable(
            ['Property', 'Type', 'Description'],
            iface.properties.map((prop) => [
              `\`${prop.name}\``,
              `\`${prop.type}\``,
              prop.description,
            ]),
          ),
        );
      }
    }
  }

  if (service.guides && service.guides.length > 0) {
    sections.push('', '## Guides & Patterns');
    for (const guide of service.guides) {
      sections.push('', `### ${guide.title}`);
      if (guide.description) {
        sections.push('', stripHtmlAnchors(guide.description));
      }
      if (guide.files && guide.files.length > 0) {
        for (const file of guide.files) {
          sections.push(
            '',
            `#### \`${file.name}\``,
            '',
            `\`\`\`${file.language || 'ts'}`,
            file.content.trim(),
            '```',
          );
        }
      } else if (guide.code) {
        sections.push('', '```ts', guide.code.trim(), '```');
      }
    }
  }

  if (service.notes && service.notes.length > 0) {
    sections.push(
      '',
      '## Notes',
      '',
      ...service.notes.map((note) => `- ${stripHtmlAnchors(note)}`),
    );
  }

  return `${sections.join('\n')}\n`;
}

function serializeGettingStarted(data: GettingStartedMarkdownData, url?: string): string {
  const totalV22Apis = data.v22ApiGroups.reduce((sum, group) => sum + group.items.length, 0);
  const sections: string[] = [
    `# ${data.title}`,
    '',
    data.description,
    '',
    `- Active Documentation Version: Angular ${data.activeVersion}`,
  ];

  if (url) {
    sections.push(`- URL: ${url}`);
  }

  sections.push(
    '',
    '## Installation',
    '',
    '```bash',
    data.installCommand,
    '```',
    '',
    '### `app.config.ts`',
    '',
    '```ts',
    data.appConfigCode.trim(),
    '```',
    '',
    '## Angular Version Support',
    '',
    buildMarkdownTable(
      ['Angular', 'Status', 'Package Support', 'Notes'],
      data.angularVersions.map((row) => [row.angular, row.status, row.packageSupport, row.notes]),
    ),
    '',
    '## Compatibility & Peer Dependencies',
    '',
    buildMarkdownTable(
      ['Package', 'Angular', 'External Peers', 'Registry'],
      data.compatibilityMatrix.map((entry) => {
        const peers =
          entry.externalPeers.length === 0
            ? 'None'
            : entry.externalPeers
                .map(
                  (peer) => `\`${peer.name} ${peer.range}\`${peer.optional ? ' (optional)' : ''}`,
                )
                .join(', ');
        return [
          `\`${entry.npmPackage}\``,
          entry.angularRange,
          peers,
          getNpmPackageUrl(entry.npmPackage),
        ];
      }),
    ),
    '',
    '## SSR & Zoneless Setup',
    '',
    'Every browser helper uses `injectPlatform()` for SSR safety and runs without Zone.js in zoneless Angular applications.',
    '',
    '```ts',
    data.ssrZonelessCode.trim(),
    '```',
    '',
    '## Angular v21 to v22 Migration',
    '',
    `Angular v22 introduces ${totalV22Apis} new signal, platform, storage, security, and testing APIs with zero breaking changes for existing standalone providers.`,
    '',
    '```bash',
    data.migrationCode.trim(),
    '```',
  );

  for (const group of data.v22ApiGroups) {
    sections.push(
      '',
      `### New in v22 — ${group.libraryLabel}`,
      '',
      ...group.items.map((item) => `- \`${item.label}\` (${item.route})`),
    );
  }

  return `${sections.join('\n')}\n`;
}

@Injectable({ providedIn: 'root' })
export class DocsMarkdownService {
  private readonly page = signal<DocsMarkdownPage | null>(null);

  readonly currentPage = this.page.asReadonly();

  register(page: DocsMarkdownPage): void {
    this.page.set(page);
  }

  clear(expected?: DocsMarkdownPage): void {
    this.page.update((current) => (!expected || current === expected ? null : current));
  }

  toMarkdown(url?: string): string | null {
    const active = this.page();
    if (!active) return null;

    switch (active.kind) {
      case 'landing':
        return serializeLanding(active, url);
      case 'overview':
        return serializeOverview(active, url);
      case 'service-detail':
        return serializeServiceDetail(active, url);
      case 'getting-started':
        return serializeGettingStarted(active, url);
    }
  }
}
