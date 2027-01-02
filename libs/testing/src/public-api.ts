export * from './spy-factory';
export * from './mock-service';
export * from './pretty-dom';
export {
  configure,
  getConfig,
  getDefaultNormalizer,
  within,
  type BoundQueries,
  type ByRoleOptions,
  type ByRoleValueOptions,
  type Matcher,
  type MatcherFunction,
  type MatcherOptions,
  type NormalizerFn,
  type NormalizerOptions,
  type SelectorMatcherOptions,
  type TestingConfig,
  type TestingConfigUpdate,
} from './queries';
export { screen, type Screen } from './screen';
export {
  createEvent,
  fireEvent,
  type CreateEventFunction,
  type CreateEventMethods,
  type CreateEventObject,
  type FireEventFunction,
  type FireEventInit,
  type FireEventInitMap,
  type FireEventMethods,
  type FireEventObject,
  type FireEventTarget,
  type FireEventTargetProperties,
  type FireEventType,
} from './fire-event';
export * from './user-event';
export * from './render';
export * from './wait-for';
export * from './mock-component';
export * from './mock-pipe';
export * from './mock-http';
export * from './signal-testing';
export * from './environment-mocks';
export * from './browser-api-mocks';
export {
  ɵgetAccessibleDescription,
  ɵgetAccessibleName,
  ɵgetCheckedState,
  ɵgetCurrentState,
  ɵgetElementRoles,
  ɵgetSelectedState,
  ɵhasElementRole,
  ɵisDisabledControl,
  ɵisHiddenElement,
  ɵnormalizeCurrentOption,
} from './dom-a11y.internal';
