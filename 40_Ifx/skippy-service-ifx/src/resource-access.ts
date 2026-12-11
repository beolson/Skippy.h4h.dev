import { makeContract, makeLayer, makeSucceed } from "./kind";

/**
 * ResourceAccess services are how the system reaches resources: a database, an external API. They
 * expose atomic business verbs over the resource. A contract can have several implementations, one
 * per backend. ResourceAccess may call only utilities.
 *
 * Name them `<Resource>Access`, with a noun for the resource or the data it provides: `MessageAccess`.
 */
export const Contract = makeContract("resource-access");

/** Implements a ResourceAccess contract. The build effect may require only utilities. */
export const layer = makeLayer("resource-access");

/** Implements a ResourceAccess contract that has no dependencies. */
export const succeed = makeSucceed("resource-access");
