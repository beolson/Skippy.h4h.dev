import { makeBase, makeContract, makeLayer, makeSucceed } from "./kind";

/**
 * Utilities wrap 3rd-party libraries and platform services. They are the only kind that may
 * depend on services that are not ours, and they may not depend on managers, engines or ResourceAccess.
 *
 * Name them `<Noun>Utility`: `IdUtility`.
 */
export const Contract = makeContract("utility");

/** Implements a utility contract. The build effect may require only services that are not ours. */
export const layer = makeLayer("utility");

/** Implements a utility contract that has no dependencies. */
export const succeed = makeSucceed("utility");

/**
 * An abstract base class for utility implementations that share code: `abstract class XBase extends
 * Utility.Base(XContract) implements Context.Service.Shape<typeof XContract>`. Subclasses fill in what differs, and each is
 * exported as a layer: `Utility.layer(XContract, Effect.map(deps, (d) => new X(d)))`. Dependencies
 * reach the class through its constructor, so the layer rules are checked where the layer is built.
 */
export const Base = makeBase("utility");
