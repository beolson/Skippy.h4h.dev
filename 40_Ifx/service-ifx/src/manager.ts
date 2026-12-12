import { Effect, Layer, type Option, type Schema, type Scope } from "effect";
import { type Workflow, WorkflowEngine } from "effect/workflow";
import {
  type AnyContract,
  type CheckDependencies,
  makeBase,
  makeContract,
  makeLayer,
  makeSucceed,
} from "./kind";

/**
 * Managers encapsulate the volatility in the order and timing of calls: they are the use cases and
 * workflows of the system. A manager may call ResourceAccess, engines and utilities. It may call another
 * manager only by queueing a job (see `Job`); clients may call only managers.
 *
 * Name them `<Noun>Manager`, with a noun for the volatility they encapsulate: `WelcomeManager`.
 */
export const Contract = makeContract("manager");

/** Implements a manager contract. The build effect may require ResourceAccess, engines, utilities and job clients. */
export const layer = makeLayer("manager");

/** Implements a manager contract that has no dependencies. */
export const succeed = makeSucceed("manager");

/**
 * An abstract base class for manager implementations that share code: `abstract class XBase extends
 * Manager.Base(XContract) implements Context.Service.Shape<typeof XContract>`. Subclasses fill in what differs, and each is
 * exported as a layer: `Manager.layer(XContract, Effect.map(deps, (d) => new X(d)))`. Dependencies
 * reach the class through its constructor, so the layer rules are checked where the layer is built.
 */
export const Base = makeBase("manager");

type WorkflowServices<Tag extends string> =
  | WorkflowEngine.WorkflowEngine
  | WorkflowEngine.WorkflowInstance
  | Workflow.Execution<Tag>
  | Scope.Scope;

/** Runs the workflow from inside the manager's methods, without exposing `WorkflowEngine`. */
export interface WorkflowHandle<
  Payload extends Workflow.AnyStructSchema,
  Success extends Schema.Top,
  Error extends Schema.Top,
> {
  /** Runs the workflow and waits for its result. */
  readonly execute: (
    payload: Payload["~type.make.in"],
  ) => Effect.Effect<Success["Type"], Error["Type"]>;
  /** Starts the workflow and returns its execution id without waiting. */
  readonly start: (payload: Payload["~type.make.in"]) => Effect.Effect<string>;
  /** Reads the result of an execution, if it has finished. */
  readonly poll: (
    executionId: string,
  ) => Effect.Effect<Option.Option<Workflow.Result<Success["Type"], Error["Type"]>>>;
}

/**
 * Implements a manager contract as a durable `effect/workflow` workflow.
 *
 * `body` is the workflow itself. It is held to the manager rules: through activities it may call
 * ResourceAccess, engines, utilities and job clients, never another manager. `make` builds the contract's
 * methods from a handle that runs the workflow. It may return them directly, or as an effect that
 * takes the dependencies of operations that aren't the workflow, held to the same rules.
 *
 * The app chooses the workflow engine by providing `WorkflowEngine`: the cluster engine on
 * Postgres in a worker app, `WorkflowEngine.layerMemory` in tests.
 *
 * Schemas used by the workflow must not require services to encode or decode.
 */
export const workflow = <
  Self,
  Shape,
  Tag extends string,
  Payload extends Workflow.AnyStructSchema,
  Success extends Schema.Top,
  Error extends Schema.Top,
  R,
  RMake = never,
>(
  contract: AnyContract<"manager", Self, Shape>,
  options: {
    readonly workflow: Workflow.Workflow<Tag, Payload, Success, Error>;
    readonly body: (
      payload: Payload["Type"],
      executionId: string,
    ) => Effect.Effect<Success["Type"], Error["Type"], R> &
      CheckDependencies<"manager", Exclude<R, WorkflowServices<Tag>>>;
    readonly make: (
      handle: WorkflowHandle<Payload, Success, Error>,
    ) => Shape | (Effect.Effect<Shape, never, RMake> & CheckDependencies<"manager", RMake>);
  },
): Layer.Layer<
  Self,
  never,
  WorkflowEngine.WorkflowEngine | Exclude<R, WorkflowServices<Tag>> | Exclude<RMake, Scope.Scope>
> => {
  const { workflow: wf } = options;
  const registration = wf.toLayer(
    options.body as (
      payload: Payload["Type"],
      executionId: string,
    ) => Effect.Effect<Success["Type"], Error["Type"], R>,
  );
  const implementation = Layer.effect(
    contract,
    Effect.gen(function* () {
      const engine = yield* WorkflowEngine.WorkflowEngine;
      const provide = <A, E>(effect: Effect.Effect<A, E, any>) =>
        Effect.provideService(effect, WorkflowEngine.WorkflowEngine, engine) as Effect.Effect<A, E>;
      const made = options.make({
        execute: (payload) => provide(wf.execute(payload)),
        start: (payload) => provide(wf.execute(payload, { discard: true })),
        poll: (executionId) => provide(wf.poll(executionId)),
      });
      return Effect.isEffect(made) ? yield* made as Effect.Effect<Shape, never, RMake> : made;
    }),
  );
  return Layer.merge(implementation, registration) as Layer.Layer<
    Self,
    never,
    WorkflowEngine.WorkflowEngine | Exclude<R, WorkflowServices<Tag>> | Exclude<RMake, Scope.Scope>
  >;
};
