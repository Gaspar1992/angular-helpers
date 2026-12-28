import type { Rule } from '@angular-devkit/schematics';
import { createImportRelocationMigration } from '../../../../../scripts/schematics/migration-utils';

const SOURCE_MODULE = '@angular-helpers/testing';

const RELOCATED_EXPORTS: Readonly<Record<string, string>> = {
  provideMockRouter: '@angular-helpers/testing/router',
  MockRouterOptions: '@angular-helpers/testing/router',
  MockActivatedRoute: '@angular-helpers/testing/router',
  MockActivatedRouteOptions: '@angular-helpers/testing/router',
  provideMockActivatedRoute: '@angular-helpers/testing/router',
};

/**
 * Migration schematic for `@angular-helpers/testing@22.5.0`.
 *
 * Relocates router mock exports (`provideMockRouter`, `MockRouterOptions`,
 * `MockActivatedRoute`, `MockActivatedRouteOptions`, `provideMockActivatedRoute`)
 * from `@angular-helpers/testing` to `@angular-helpers/testing/router`.
 */
export function migrate(): Rule {
  return createImportRelocationMigration({
    sourceModule: SOURCE_MODULE,
    relocatedExports: RELOCATED_EXPORTS,
    summaryLabel: '@angular-helpers/testing@22.5.0 router-mock imports',
  });
}
