import { Utility } from "@h4hkit/service-ifx";
import type { Effect } from "effect";

/** Makes unique ids. */
export class IdUtility extends Utility.Contract<IdUtility, { next(): Effect.Effect<string> }>()(
  "@sample/id-utility-contract/id-utility",
) {}
