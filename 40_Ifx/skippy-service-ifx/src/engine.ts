import { makeContract, makeLayer, makeSucceed } from "./kind";

/**
 * Engines encapsulate complex business rules (rules engines, calculations) that a manager would
 * otherwise grow too large to hold. An engine may call other engines and utilities.
 *
 * Name them `<Activity>Engine`, with a noun (a gerund is allowed) for the activity: `FormattingEngine`.
 */
export const Contract = makeContract("engine");

/** Implements an engine contract. The build effect may require only engines and utilities. */
export const layer = makeLayer("engine");

/** Implements an engine contract that has no dependencies. */
export const succeed = makeSucceed("engine");
