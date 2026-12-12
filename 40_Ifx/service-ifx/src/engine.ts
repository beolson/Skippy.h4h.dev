import { makeBase, makeContract, makeLayer, makeSucceed } from "./kind";

/**
 * Engines encapsulate complex business rules (rules engines, calculations) that a manager would
 * otherwise grow too large to hold. An engine may call utilities, never another engine: when a
 * use case needs two engines, the manager calls both.
 *
 * Name them `<Activity>Engine`, with a noun (a gerund is allowed) for the activity: `FormattingEngine`.
 */
export const Contract = makeContract("engine");

/** Implements an engine contract. The build effect may require only utilities. */
export const layer = makeLayer("engine");

/** Implements an engine contract that has no dependencies. */
export const succeed = makeSucceed("engine");

/**
 * An abstract base class for engine implementations that share code: `abstract class XBase extends
 * Engine.Base(XContract) implements Context.Service.Shape<typeof XContract>`. Subclasses fill in what differs, and each is
 * exported as a layer: `Engine.layer(XContract, Effect.map(deps, (d) => new X(d)))`. Dependencies
 * reach the class through its constructor, so the layer rules are checked where the layer is built.
 */
export const Base = makeBase("engine");
