export interface Schema {
  /** The name of the signal store to generate. */
  name: string;
  /** Optional TypeScript interface name for items managed by the store. */
  entity?: string;
  /** The directory path where the store should be created. */
  path?: string;
  /** The name of the Angular project. */
  project?: string;
  /** Create files directly in the target path without a subdirectory. */
  flat?: boolean;
  /** Do not generate a unit test (.spec.ts) file. */
  skipTests?: boolean;
}
