export type AiFormKind = 'reactive' | 'signal';

/**
 * Options for the `@angular-helpers/ai:ai-form` generator schematic.
 */
export interface Schema {
  /**
   * Name of the AI form helper to generate (e.g. `ticket` or `user-profile`).
   */
  name: string;

  /**
   * Angular form flavor to target: Reactive Forms (`createAiAsyncValidator`) or
   * Signal Forms (`createAiSignalFormValidator`).
   * @default "reactive"
   */
  formKind?: AiFormKind;

  /**
   * Directory path where the AI form helper should be generated.
   * Defaults to `<sourceRoot>/app/ai/forms`.
   */
  path?: string;

  /**
   * Name of the Angular project to target.
   */
  project?: string;

  /**
   * When true, create files directly in `path` without a nested subdirectory.
   * @default false
   */
  flat?: boolean;

  /**
   * When true, skip generating the `.spec.ts` unit test file.
   * @default false
   */
  skipTests?: boolean;
}
