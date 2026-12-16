import { Context, Effect, Layer, type Scope } from "effect";

/**
 * The kinds of service in our architecture. Each contract is branded with one kind, and each
 * implementation may depend only on the kinds its own kind is allowed to call.
 */
export type ServiceKind = "manager" | "engine" | "resource-access" | "utility" | "job-client";

/** Type-only brand carried by every contract's service identifier. */
export declare const KindId: unique symbol;
export type KindId = typeof KindId;

export interface Branded<K extends ServiceKind> {
  readonly [KindId]: K;
}

/**
 * Which kinds each kind may depend on when its layer is built.
 *
 * - `scope`: Effect's `Scope`, for resources that live as long as the layer.
 * - `unbranded`: any service that is not one of ours, such as a 3rd-party client. Only utilities
 *   may depend on these, so 3rd-party libraries are always wrapped in a utility.
 * - `job-client`: the queue through which a manager hands work to another manager.
 * - `client`: not a service but an app's entry point (server function, job worker), which may
 *   call only managers.
 */
export interface AllowedDependencies {
  readonly client: "manager" | "scope";
  readonly manager: "resource-access" | "engine" | "utility" | "job-client" | "scope";
  // Engines never call each other: when two engines take part in a use case, the manager calls both.
  readonly engine: "utility" | "scope";
  readonly "resource-access": "utility" | "scope";
  readonly utility: "unbranded" | "scope";
  readonly "job-client": "utility" | "scope";
}

type DependencyKind<R> = [R] extends [Branded<infer K>]
  ? K
  : [R] extends [Scope.Scope]
    ? "scope"
    : "unbranded";

type DependencyName<R> = R extends { readonly key: infer Key extends string }
  ? Key
  : "a service that is not ours (wrap it in a utility)";

/** Who is calling: a service of some kind, or a client (an app's entry point). */
export type CallerKind = keyof AllowedDependencies;

/** The members of `R` that a caller of kind `K` is not allowed to depend on. */
export type Violations<K extends CallerKind, R> = R extends unknown
  ? DependencyKind<R> extends AllowedDependencies[K]
    ? never
    : R
  : never;

type Title<K extends string> = K extends "job-client"
  ? "Job client"
  : K extends "resource-access"
    ? "ResourceAccess"
    : Capitalize<K>;

/**
 * Resolves to `unknown` when every dependency in `R` is allowed. Otherwise resolves to an object
 * type with a required property whose name explains the violation, so the compiler reports it.
 */
export type CheckDependencies<K extends CallerKind, R> = [Violations<K, R>] extends [never]
  ? unknown
  : {
      readonly "layer rule broken": `${Title<K>} may not depend on ${Title<DependencyKind<Violations<K, R>>>} ${DependencyName<Violations<K, R>>}`;
    };

type HasRequirements<F> = F extends (...args: ReadonlyArray<any>) => infer Out
  ? HasRequirements<Out>
  : F extends Effect.Effect<any, any, infer R>
    ? [R] extends [never]
      ? false
      : true
    : false;

/**
 * A contract's shape: each member that returns an `Effect` must require nothing. Dependencies are
 * taken when the implementation's layer is built, where they are checked, never per call.
 */
export type ContractShape<Shape> = {
  readonly [M in keyof Shape]: HasRequirements<Shape[M]> extends true
    ? "contract methods must return Effect<A, E, never>: take dependencies in the layer"
    : Shape[M];
};

/** The suffix every service name of a kind must end with. */
export interface NameSuffix {
  readonly manager: "manager";
  readonly engine: "engine";
  readonly "resource-access": "access";
  readonly utility: "utility";
}
export type ContractKind = keyof NameSuffix;

type LastSegment<S extends string> = S extends `${string}/${infer Rest}` ? LastSegment<Rest> : S;

type Letter =
  | "a"
  | "b"
  | "c"
  | "d"
  | "e"
  | "f"
  | "g"
  | "h"
  | "i"
  | "j"
  | "k"
  | "l"
  | "m"
  | "n"
  | "o"
  | "p"
  | "q"
  | "r"
  | "s"
  | "t"
  | "u"
  | "v"
  | "w"
  | "x"
  | "y"
  | "z";
type IsWord<S extends string> = S extends ""
  ? false
  : S extends `${Letter}${infer Rest}`
    ? Rest extends ""
      ? true
      : IsWord<Rest>
    : false;

type TwoPart<K extends ContractKind> =
  `a two-part name in kebab case: one lowercase word, then "-${NameSuffix[K]}"`;

/**
 * Why the service name (the last `/` segment of the contract key) breaks the naming rules, or
 * `never` when it follows them (see the `system-design-rules` skill):
 *
 * - Two parts in kebab case: one lowercase word, a hyphen, then the kind's suffix.
 * - The suffix is the kind: `manager`, `engine`, `access` or `utility`.
 * - Only engines may use a gerund ("-ing") as the prefix.
 *
 * Whether a prefix is an atomic business verb can't be checked by the compiler.
 */
export type NameProblem<
  K extends ContractKind,
  Name extends string,
> = Name extends `${infer Prefix}-${NameSuffix[K]}`
  ? IsWord<Prefix> extends true
    ? K extends "engine"
      ? never
      : Prefix extends `${string}ing`
        ? `"${Name}": only engines may use a gerund as the prefix`
        : never
    : `"${Name}" must be ${TwoPart<K>}`
  : `"${Name}" must be ${TwoPart<K>}`;

/** The last two `/` segments of a key: `["account-manager", "members"]`, or `[never, S]` for one. */
type LastTwo<S extends string> = S extends `${infer Head}/${infer Rest}`
  ? Rest extends `${string}/${string}`
    ? LastTwo<Rest>
    : [LastSegment<Head>, Rest]
  : [never, S];

/** The kinds whose services may be grouped in a module: managers and ResourceAccess. */
export type ModuleKind = "manager" | "resource-access";

/**
 * Why a module kind's key breaks the naming rules, or `never`. A manager, or a ResourceAccess, may
 * be a **module** of services: one per family of use cases for a manager (`account-manager/members`),
 * one per part of the resource that varies or is used apart for an access (`calendar-access/events`).
 * A module with one service names it after the module alone (`startup-manager`). A service's name
 * is one lowercase noun after its module; no gerund.
 */
export type ModuleNameProblem<K extends ModuleKind, Id extends string> =
  NameProblem<K, LastSegment<Id>> extends never
    ? never
    : LastTwo<Id> extends [infer Module extends string, infer Service extends string]
      ? NameProblem<K, Module> extends never
        ? IsWord<Service> extends true
          ? Service extends `${string}ing`
            ? `"${Module}/${Service}": only engines may use a gerund in a name`
            : never
          : `"${Module}/${Service}": a module's service is named by one lowercase word after its module`
        : NameProblem<K, LastSegment<Id>>
      : NameProblem<K, LastSegment<Id>>;

type KeyProblem<K extends ContractKind, Id extends string> = K extends ModuleKind
  ? ModuleNameProblem<K, Id>
  : NameProblem<K, LastSegment<Id>>;

/** Resolves to `unknown` when the contract key's service name is valid, otherwise reports why. */
export type CheckName<K extends ContractKind, Id extends string> = [KeyProblem<K, Id>] extends [
  never,
]
  ? unknown
  : { readonly "naming rule broken": KeyProblem<K, Id> };

/** A contract: a `Context.Service` class whose instances (the service identifier) carry a kind. */
export interface Contract<
  Self,
  Id extends string,
  Shape,
  K extends ServiceKind,
> extends Context.Service<Self, Shape> {
  new (_: never): Context.ServiceClass.Shape<Id, Shape> & Branded<K>;
  readonly key: Id;
  readonly kind: K;
}

/** Any contract of kind `K`. */
export interface AnyContract<
  K extends ServiceKind,
  Self = any,
  Shape = any,
> extends Context.Service<Self, Shape> {
  readonly kind: K;
}

/** Builds the `Contract` constructor for one kind. */
export const makeContract =
  <K extends ContractKind>(kind: K) =>
  <Self, Shape extends ContractShape<Shape>>() =>
  <const Id extends string>(id: Id & CheckName<K, Id>): Contract<Self, Id, Shape, K> => {
    const Base = Context.Service<Self, Shape>()(id);
    return Object.assign(class extends Base {}, { kind }) as unknown as Contract<
      Self,
      Id,
      Shape,
      K
    >;
  };

/** Builds the checked `layer` constructor for one kind. */
export const makeLayer =
  <K extends ServiceKind>(kind: K) =>
  <Self, Shape, E, R>(
    contract: AnyContract<K, Self, Shape>,
    make: Effect.Effect<Shape, E, R> & CheckDependencies<K, R>,
  ): Layer.Layer<Self, E, Exclude<R, Scope.Scope>> => {
    if (contract.kind !== kind) {
      throw new Error(`${contract.key} is a ${contract.kind} contract, not a ${kind} contract`);
    }
    return Layer.effect(contract, make as Effect.Effect<Shape, E, R>);
  };

/**
 * An abstract base class for a contract's implementations: what `<Kind>.Base(contract)` returns.
 * It carries the contract and its kind, so tools can tell a base class from a stray class.
 */
export type BaseClass<K extends ContractKind, Self, Shape> = (abstract new () => object) & {
  readonly contract: AnyContract<K, Self, Shape>;
};

/**
 * Binds every method from `from`'s prototype chain down to `instance`'s own class, so a method
 * keeps its `this` when it is taken off the service: `const { pull } = yield* CalendarAccess`.
 */
const bindMethods = (instance: object, stop: object) => {
  const target = instance as Record<PropertyKey, unknown>;
  for (
    let prototype: object | null = Object.getPrototypeOf(instance);
    prototype && prototype !== stop;
    prototype = Object.getPrototypeOf(prototype)
  ) {
    for (const name of Reflect.ownKeys(prototype)) {
      if (name === "constructor" || Object.hasOwn(target, name)) continue;
      const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      if (descriptor && typeof descriptor.value === "function") {
        target[name] = (descriptor.value as (...args: Array<unknown>) => unknown).bind(instance);
      }
    }
  }
};

/** Builds the `Base` constructor for one kind. */
export const makeBase =
  <K extends ContractKind>(kind: K) =>
  <Self, Shape>(contract: AnyContract<K, Self, Shape>): BaseClass<K, Self, Shape> => {
    if (contract.kind !== kind) {
      throw new Error(`${contract.key} is a ${contract.kind} contract, not a ${kind} contract`);
    }
    abstract class Base {
      static readonly contract = contract;
      constructor() {
        bindMethods(this, Base.prototype);
      }
    }
    return Base;
  };

/** Builds the checked `succeed` constructor, for implementations with no dependencies. */
export const makeSucceed =
  <K extends ServiceKind>(kind: K) =>
  <Self, Shape>(contract: AnyContract<K, Self, Shape>, implementation: Shape): Layer.Layer<Self> =>
    makeLayer(kind)(contract, Effect.succeed(implementation));
