import { Utility } from "@h4hkit/skippy-service-ifx";
import type { Effect } from "effect";

/** Makes unique ids. */
export class IdUtility extends Utility.Contract<IdUtility, { next(): Effect.Effect<string> }>()(
  "@h4hkit/skippy-id-utility-contract/id-utility",
) {}
