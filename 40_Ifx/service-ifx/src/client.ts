import { type Effect, type Exit, type Layer, ManagedRuntime } from "effect";
import type { CheckDependencies } from "./kind";

/** An app's runtime, through which clients (server functions, CLIs) may call only managers. */
export interface ClientRuntime<ROut, E> {
  /** Runs an effect that calls managers. Anything else it requires is a compile error. */
  readonly run: <A, E2, R extends ROut>(
    effect: Effect.Effect<A, E2, R> & CheckDependencies<"client", R>,
  ) => Promise<A>;
  /** Like `run`, but resolves to the `Exit` instead of rejecting on failure. */
  readonly runExit: <A, E2, R extends ROut>(
    effect: Effect.Effect<A, E2, R> & CheckDependencies<"client", R>,
  ) => Promise<Exit.Exit<A, E | E2>>;
  readonly dispose: () => Promise<void>;
}

/**
 * Builds an app's single runtime from its fully assembled layer. Use this in apps in place of
 * `ManagedRuntime.make`, so entry points cannot reach past the managers.
 */
export const runtime = <ROut, E>(layer: Layer.Layer<ROut, E, never>): ClientRuntime<ROut, E> => {
  const managed = ManagedRuntime.make(layer);
  return {
    run: (effect) => managed.runPromise(effect as Effect.Effect<any, any, ROut>),
    runExit: (effect) => managed.runPromiseExit(effect as Effect.Effect<any, any, ROut>),
    dispose: () => managed.dispose(),
  };
};

/**
 * Marks an effect as a client call, for entry points that don't run on a `ClientRuntime`, such as
 * CLI command handlers. It returns the effect unchanged, but compiles only if it calls just managers.
 */
export const call = <A, E, R>(
  effect: Effect.Effect<A, E, R> & CheckDependencies<"client", R>,
): Effect.Effect<A, E, R> => effect;
