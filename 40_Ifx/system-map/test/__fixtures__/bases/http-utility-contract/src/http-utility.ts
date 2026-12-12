import { Utility } from "@h4hkit/service-ifx";
import type { Effect } from "effect";

/** Outbound HTTP. */
export class HttpUtility extends Utility.Contract<
  HttpUtility,
  { get(url: string): Effect.Effect<string> }
>()("@bases/http-utility-contract/http-utility") {}
