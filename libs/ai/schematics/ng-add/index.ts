import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import * as path from 'node:path';
import {
  addRootProviderRule,
  checkAngularPeerDependency,
  getProjectSourceRoot,
  readJson,
  schedulePackageInstall,
  type AdditionalImportRuleSpec,
} from '../../../../scripts/schematics/ng-add-utils';
import type { AiFeatureOption, Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/ai';
const WEBMCP_ENTRY_POINT = '@angular-helpers/ai/webmcp';
const WEBMCP_MIN_ANGULAR_MAJOR = 22;

const DEFAULT_FEATURES: AiFeatureOption[] = ['built-in-prompt', 'tool-registry'];

function getAngularCoreMajorVersion(tree: Tree): {
  major: number | null;
  declaredVersion: string | null;
} {
  const pkg = readJson<Record<string, unknown>>(tree, 'package.json');
  if (!pkg) {
    return { major: null, declaredVersion: null };
  }

  const deps = (pkg['dependencies'] as Record<string, string> | undefined) ?? {};
  const devDeps = (pkg['devDependencies'] as Record<string, string> | undefined) ?? {};
  const declaredVersion = deps['@angular/core'] ?? devDeps['@angular/core'] ?? null;
  if (!declaredVersion) {
    return { major: null, declaredVersion: null };
  }

  const majorMatches = [...declaredVersion.trim().matchAll(/(?:^|[\s|^~>=<])(\d+)(?:\.\d+)?/g)]
    .map((match) => Number.parseInt(match[1], 10))
    .filter((num) => !Number.isNaN(num));

  if (majorMatches.length === 0) {
    return { major: null, declaredVersion };
  }

  return { major: Math.min(...majorMatches), declaredVersion };
}

function computeRelativeImportPath(filePath: string, targetFilePath: string): string {
  const normalizedFile = filePath.replace(/^\/+/, '').replace(/\.ts$/, '');
  const normalizedTargetDir = path.posix.dirname(targetFilePath.replace(/^\/+/, ''));
  const rel = path.posix.relative(normalizedTargetDir, normalizedFile);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function createFallbackProviderStubContent(): string {
  return `import {
  promptInputToText,
  type AiAvailability,
  type AiPromptInput,
  type AiPromptOptions,
  type AiProvider,
  type AiSession,
  type AiSessionOptions,
} from '@angular-helpers/ai';

/**
 * Fallback \`AiProvider\` used when the browser-native Prompt API is unavailable
 * (for example on Firefox, Safari, SSR, or devices without on-device weights).
 *
 * Replace the placeholder session methods below with calls to your backend LLM proxy.
 */
export function createFallbackAiProvider(): AiProvider {
  return {
    kind: 'fallback',
    async availability(): Promise<AiAvailability> {
      return 'available';
    },
    async createSession(_options: AiSessionOptions): Promise<AiSession> {
      return {
        async prompt(input: AiPromptInput, _promptOptions?: AiPromptOptions): Promise<string> {
          const text = promptInputToText(input);
          throw new Error(
            \`Fallback AI provider is not connected to a backend yet (received prompt: "\${text.slice(0, 60)}").\`,
          );
        },
        async *promptStreaming(
          input: AiPromptInput,
          promptOptions?: AiPromptOptions,
        ): AsyncIterable<string> {
          yield await this.prompt(input, promptOptions);
        },
        async promptStructured<T>(
          input: AiPromptInput,
          _responseConstraint: object,
          promptOptions?: AiPromptOptions,
        ): Promise<T> {
          const raw = await this.prompt(input, promptOptions);
          return JSON.parse(raw) as T;
        },
        destroy(): void {
          // Release any open connections or abort controllers here.
        },
      };
    },
  };
}
`;
}

/**
 * ng-add schematic for @angular-helpers/ai.
 *
 * Prompts for tree-shakable with*() feature functions and wires provideAi(...)
 * into the application root using stable core exports, optional fallback provider
 * scaffolding, and Angular 22+ WebMCP bridging.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext): Rule => {
    checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });

    const selectedFeatures = new Set<AiFeatureOption>(options.features ?? DEFAULT_FEATURES);
    const includeBuiltInPrompt = selectedFeatures.has('built-in-prompt');
    const includeFallbackProvider = selectedFeatures.has('fallback-provider');
    const includeToolRegistry = selectedFeatures.has('tool-registry');
    const requestedWebMcp = selectedFeatures.has('webmcp');

    let includeWebMcp = false;
    if (requestedWebMcp) {
      const { major, declaredVersion } = getAngularCoreMajorVersion(tree);
      if (major !== null && major >= WEBMCP_MIN_ANGULAR_MAJOR) {
        includeWebMcp = true;
      } else {
        const versionLabel = declaredVersion ?? 'unknown';
        context.logger.warn(
          `Skipping withWebMcpBridge() (${WEBMCP_ENTRY_POINT}): Angular ${WEBMCP_MIN_ANGULAR_MAJOR} or newer is required (detected @angular/core "${versionLabel}"). Upgrade to Angular ${WEBMCP_MIN_ANGULAR_MAJOR}+ to enable WebMCP tool bridging.`,
        );
      }
    }

    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const fallbackProviderPath = `${sourceRoot}/app/ai/fallback-ai.provider.ts`;

    if (includeFallbackProvider) {
      if (tree.exists(fallbackProviderPath)) {
        context.logger.info(`Skipping ${fallbackProviderPath} - file already exists.`);
      } else {
        tree.create(fallbackProviderPath, createFallbackProviderStubContent());
        context.logger.info(`Created fallback AI provider stub at ${fallbackProviderPath}.`);
      }
    }

    const coreImportSymbols = ['provideAi'];
    const featureCalls: string[] = [];
    const additionalImports: AdditionalImportRuleSpec[] = [];

    if (includeBuiltInPrompt) {
      coreImportSymbols.push('withBuiltInPrompt');
      featureCalls.push('withBuiltInPrompt()');
    }

    if (includeFallbackProvider) {
      coreImportSymbols.push('withFallbackProvider');
      featureCalls.push('withFallbackProvider(() => createFallbackAiProvider())');
      additionalImports.push({
        importPath: (targetFilePath) =>
          computeRelativeImportPath(fallbackProviderPath, targetFilePath),
        importSymbols: ['createFallbackAiProvider'],
      });
    }

    if (includeToolRegistry) {
      coreImportSymbols.push('withToolRegistry');
      featureCalls.push('withToolRegistry()');
    }

    if (includeWebMcp) {
      featureCalls.push('withWebMcpBridge()');
      additionalImports.push({
        importPath: WEBMCP_ENTRY_POINT,
        importSymbols: ['withWebMcpBridge'],
      });
    }

    const providerExpression =
      featureCalls.length > 0 ? `provideAi(${featureCalls.join(', ')})` : 'provideAi()';

    return chain([
      addRootProviderRule({
        project: options.project,
        importPath: PACKAGE_NAME,
        importSymbols: coreImportSymbols,
        additionalImports,
        providerExpression,
        alreadyConfiguredToken: 'provideAi',
      }),
      (updatedTree: Tree, updatedContext: SchematicContext) => {
        schedulePackageInstall(updatedContext, options.skipInstall, PACKAGE_NAME);

        updatedContext.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
        if (includeFallbackProvider) {
          updatedContext.logger.info(`  Fallback provider stub: ${fallbackProviderPath}`);
        }
        updatedContext.logger.info('  Next steps:');
        updatedContext.logger.info(
          '  1. Inject injectLanguageModel(), injectChat(), or injectStructuredObject() in your components and customize provideAi(...) at any time',
        );
        updatedContext.logger.info(
          '  2. Configure a custom fallback backend with withFallbackProvider() or scaffold one with: ng generate @angular-helpers/ai:ai-provider <name>',
        );
        updatedContext.logger.info(
          '  3. Scaffold typed AI tools with: ng generate @angular-helpers/ai:ai-tool <name> (and on Angular 22+, opt into @angular-helpers/ai/webmcp with withWebMcpBridge())',
        );

        return updatedTree;
      },
    ]);
  };
}
