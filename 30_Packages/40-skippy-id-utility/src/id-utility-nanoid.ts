import { IdUtility } from "@h4hkit/skippy-id-utility-contract";
import { Utility } from "@h4hkit/skippy-service-ifx";
import { Effect } from "effect";
import { nanoid } from "nanoid";

/** `IdUtility` backed by the `nanoid` library. */
export const IdUtilityNanoid = Utility.succeed(IdUtility, {
  next: () => Effect.sync(() => nanoid()),
});
