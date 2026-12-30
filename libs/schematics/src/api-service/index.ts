import {
  type Rule,
  type SchematicContext,
  type Tree,
  apply,
  applyTemplates,
  filter,
  mergeWith,
  move,
  noop,
  SchematicsException,
  url,
} from '@angular-devkit/schematics';
import { normalize, strings } from '@angular-devkit/core';
import { BROWSER_WEB_APIS_PKG, getPackageVersion } from '../utils/versions.js';
import { addPackageJsonDependency, getProjectSourceRoot, readJson } from '../utils/workspace.js';
import type { BrowserApiPreset, Schema } from './schema.js';

interface PresetConfig {
  injectFn: string | null;
  importPath: string | null;
  refPropName: string;
  description: string;
}

const SENSORS_ENTRY_POINT = `${BROWSER_WEB_APIS_PKG}/sensors`;
const CLIPBOARD_ENTRY_POINT = `${BROWSER_WEB_APIS_PKG}/clipboard`;
const SYSTEM_ENTRY_POINT = `${BROWSER_WEB_APIS_PKG}/system`;

export const API_PRESETS: Record<BrowserApiPreset, PresetConfig> = {
  custom: {
    injectFn: null,
    importPath: null,
    refPropName: 'state',
    description: 'SSR-safe, signal-based Browser Web API wrapper service',
  },
  geolocation: {
    injectFn: 'injectGeolocation',
    importPath: SENSORS_ENTRY_POINT,
    refPropName: 'geolocation',
    description: 'Signal-based Geolocation API wrapper service',
  },
  clipboard: {
    injectFn: 'injectClipboard',
    importPath: CLIPBOARD_ENTRY_POINT,
    refPropName: 'clipboard',
    description: 'Signal-based Clipboard API wrapper service',
  },
  battery: {
    injectFn: 'injectBattery',
    importPath: SENSORS_ENTRY_POINT,
    refPropName: 'battery',
    description: 'Signal-based Battery Status API wrapper service',
  },
  notifications: {
    injectFn: 'injectNotifications',
    importPath: SYSTEM_ENTRY_POINT,
    refPropName: 'notifications',
    description: 'Signal-based Notifications API wrapper service',
  },
  fullscreen: {
    injectFn: 'injectFullscreen',
    importPath: SYSTEM_ENTRY_POINT,
    refPropName: 'fullscreen',
    description: 'Signal-based Fullscreen API wrapper service',
  },
  'wake-lock': {
    injectFn: 'injectWakeLock',
    importPath: SENSORS_ENTRY_POINT,
    refPropName: 'wakeLock',
    description: 'Signal-based Screen Wake Lock API wrapper service',
  },
  'web-share': {
    injectFn: 'injectWebShare',
    importPath: SYSTEM_ENTRY_POINT,
    refPropName: 'webShare',
    description: 'Signal-based Web Share API wrapper service',
  },
};

const VALID_NAME_REGEX = /^[a-zA-Z][a-zA-Z0-9-_]*$/;

export function apiService(options: Schema): Rule {
  return (tree: Tree, context: SchematicContext) => {
    const rawName = options.name?.trim();
    if (!rawName || !VALID_NAME_REGEX.test(rawName)) {
      throw new SchematicsException(
        `Invalid service name: "${options.name ?? ''}". Name must start with a letter and contain only letters, numbers, hyphens, or underscores.`,
      );
    }

    const dasherizedName = strings.dasherize(rawName);
    const presetKey: BrowserApiPreset = options.api ?? 'custom';
    const preset = API_PRESETS[presetKey];
    if (!preset) {
      throw new SchematicsException(
        `Unknown api preset "${presetKey}". Allowed values: ${Object.keys(API_PRESETS).join(', ')}.`,
      );
    }

    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const basePath = options.path ? options.path.replace(/\/$/, '') : `${sourceRoot}/app/services`;
    const targetDir = normalize(options.flat ? basePath : `${basePath}/${dasherizedName}`);
    const serviceFilePath = `${targetDir}/${dasherizedName}.service.ts`;

    if (tree.exists(serviceFilePath)) {
      throw new SchematicsException(`Service file "${serviceFilePath}" already exists.`);
    }

    if (preset.injectFn) {
      const pkg = readJson<Record<string, unknown>>(tree, 'package.json');
      if (!pkg) {
        context.logger.info(
          `Could not read package.json. Ensure ${BROWSER_WEB_APIS_PKG} is installed to use ${preset.injectFn}() from ${preset.importPath ?? BROWSER_WEB_APIS_PKG} (e.g. ng add ${BROWSER_WEB_APIS_PKG}).`,
        );
      } else {
        const browserWebApisVersion = getPackageVersion(BROWSER_WEB_APIS_PKG);
        const addedDep = addPackageJsonDependency(tree, {
          name: BROWSER_WEB_APIS_PKG,
          version: browserWebApisVersion,
          type: 'dependencies',
        });
        if (addedDep) {
          context.logger.info(
            `Added ${BROWSER_WEB_APIS_PKG}@${browserWebApisVersion} to package.json dependencies. Run your package manager install command to install it.`,
          );
        }
      }
    }

    const templateSource = apply(url('./files'), [
      options.skipTests ? filter((filePath) => !filePath.endsWith('.spec.ts.template')) : noop(),
      applyTemplates({
        ...strings,
        name: dasherizedName,
        api: presetKey,
        injectFn: preset.injectFn,
        importPath: preset.importPath,
        refPropName: preset.refPropName,
        description: preset.description,
      }),
      move(targetDir),
    ]);

    return mergeWith(templateSource);
  };
}
