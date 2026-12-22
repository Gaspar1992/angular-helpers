import {
  inject,
  InjectionToken,
  type AbstractType,
  type EnvironmentProviders,
  type InjectOptions,
  type Provider,
  type Type,
} from '@angular/core';
import { assertInjector, type InjectorOptions } from './assert-injector';

export type CreateInjectionTokenDep<TTokenType> =
  | Type<TTokenType>
  | AbstractType<TTokenType>
  | InjectionToken<TTokenType>;

export type CreateInjectionTokenDeps<
  TFactory extends (...args: any[]) => any,
  TFactoryDeps extends Parameters<TFactory> = Parameters<TFactory>,
> = {
  [Index in keyof TFactoryDeps]: CreateInjectionTokenDep<TFactoryDeps[Index]>;
};

export interface InjectTokenOptions extends InjectOptions, InjectorOptions {}

export interface CreateInjectionTokenOptions<
  TFactory extends (...args: any[]) => any,
  TFactoryDeps extends Parameters<TFactory> = Parameters<TFactory>,
  TMulti extends boolean = false,
> {
  /**
   * Whether the token is provided in `'root'` by default. Defaults to `true`.
   * Set to `false` when the token must be explicitly provided via `provideFn`.
   */
  isRoot?: boolean;
  /**
   * Whether the token is a multi-provider token. Defaults to `false`.
   */
  multi?: TMulti;
  /**
   * Optional description for the created `InjectionToken`.
   */
  description?: string;
  /**
   * Optional pre-existing `InjectionToken` to wrap instead of creating a new one.
   */
  token?: InjectionToken<TMulti extends true ? ReturnType<TFactory>[] : ReturnType<TFactory>>;
  /**
   * Optional extra providers returned alongside the token provider by `provideFn`.
   */
  extraProviders?: Provider | EnvironmentProviders | Array<Provider | EnvironmentProviders>;
  /**
   * Dependency tokens corresponding to `factory` parameters.
   */
  deps?: CreateInjectionTokenDeps<TFactory, TFactoryDeps>;
}

export interface InjectTokenFn<TValue> {
  (options: InjectTokenOptions & { optional: true }): TValue | null;
  (options?: InjectTokenOptions): TValue;
}

export type ProvideTokenReturn<THasExtra extends boolean> = THasExtra extends true
  ? Array<Provider | EnvironmentProviders>
  : Provider;

export type ProvideTokenFn<TFactoryReturn, THasExtra extends boolean = false> = (
  value?: TFactoryReturn,
) => ProvideTokenReturn<THasExtra>;

export type CreateInjectionTokenReturn<
  TFactoryReturn,
  TMulti extends boolean = false,
  THasExtra extends boolean = false,
> = readonly [
  injectFn: InjectTokenFn<TMulti extends true ? TFactoryReturn[] : TFactoryReturn>,
  provideFn: ProvideTokenFn<TFactoryReturn, THasExtra>,
  token: InjectionToken<TMulti extends true ? TFactoryReturn[] : TFactoryReturn>,
];

type HasExtraProviders<TOptions> = TOptions extends {
  extraProviders: Provider | EnvironmentProviders | Array<Provider | EnvironmentProviders>;
}
  ? true
  : false;

/**
 * Creates a strongly typed Angular `InjectionToken` along with matching `inject` and `provide`
 * helper functions.
 *
 * The generated `inject` function accepts an optional `{ injector }` (plus standard Angular
 * `InjectOptions` like `optional`, `self`, `skipSelf`, `host`) so it can be called inside or
 * outside an injection context.
 *
 * @returns A readonly tuple `[injectFn, provideFn, token]`.
 */
export function createInjectionToken<
  TFactory extends (...args: any[]) => any,
  TMulti extends boolean = false,
  TOptions extends CreateInjectionTokenOptions<TFactory, Parameters<TFactory>, TMulti> =
    CreateInjectionTokenOptions<TFactory, Parameters<TFactory>, TMulti>,
>(
  factory: TFactory,
  options?: TOptions,
): CreateInjectionTokenReturn<ReturnType<TFactory>, TMulti, HasExtraProviders<TOptions>> {
  type TFactoryReturn = ReturnType<TFactory>;
  type TTokenValue = TMulti extends true ? TFactoryReturn[] : TFactoryReturn;

  const isRoot = options?.isRoot ?? true;
  const multi = Boolean(options?.multi);
  const deps = (options?.deps ?? []) as CreateInjectionTokenDep<unknown>[];
  const description =
    options?.description ?? `InjectionToken ${factory.name || 'createInjectionToken'}`;

  const token: InjectionToken<TTokenValue> =
    options?.token ??
    (isRoot && !multi
      ? new InjectionToken<TTokenValue>(description, {
          providedIn: 'root',
          factory: () => {
            const resolvedDeps = deps.map((dep) => inject(dep));
            return factory(...resolvedDeps) as TTokenValue;
          },
        })
      : new InjectionToken<TTokenValue>(description));

  function injectTokenValue(
    injectOptions: InjectTokenOptions & { optional: true },
  ): TTokenValue | null;
  function injectTokenValue(injectOptions?: InjectTokenOptions): TTokenValue;
  function injectTokenValue(injectOptions?: InjectTokenOptions): TTokenValue | null {
    const { injector, ...angularInjectOptions } = injectOptions ?? {};
    return assertInjector(injectTokenValue, injector, () => {
      if (angularInjectOptions.optional) {
        return inject(token, angularInjectOptions as InjectOptions & { optional: true });
      }
      return inject(token, angularInjectOptions);
    });
  }

  const extraProviders = options?.extraProviders
    ? Array.isArray(options.extraProviders)
      ? options.extraProviders
      : [options.extraProviders]
    : null;

  const provideFn = ((value?: TFactoryReturn) => {
    const provider: Provider =
      value !== undefined
        ? {
            provide: token,
            useValue: value,
            ...(multi ? { multi: true } : {}),
          }
        : {
            provide: token,
            useFactory: factory,
            deps,
            ...(multi ? { multi: true } : {}),
          };

    if (extraProviders) {
      return [provider, ...extraProviders];
    }

    return provider;
  }) as ProvideTokenFn<TFactoryReturn, HasExtraProviders<TOptions>>;

  return [injectTokenValue, provideFn, token] as const;
}
