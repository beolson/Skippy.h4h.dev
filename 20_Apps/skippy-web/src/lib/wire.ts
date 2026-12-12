import { Schema } from "effect";

/**
 * How values cross between the browser and the server functions. A server function's result is
 * JSON, and DateTime, Option and classes are not, so each side goes through the schema's JSON
 * codec: the server encodes, the browser decodes.
 */
export const encode = <S extends Schema.Top>(schema: S, value: S["Type"]): Schema.Json =>
  Schema.encodeSync(Schema.toCodecJson(schema) as never)(value as never) as Schema.Json;

export const decode = <S extends Schema.Top>(schema: S, json: unknown): S["Type"] =>
  Schema.decodeUnknownSync(Schema.toCodecJson(schema) as never)(json) as S["Type"];

/**
 * A server function's answer: the value, or a failure the page shows. Only failures the contract
 * declares (a rejected link, a read-only event) come back this way; anything else is logged on the
 * server and reaches the browser as `ServerFunctionFailed`.
 */
export type Outcome<A> =
  | { readonly ok: true; readonly value: A }
  | {
      readonly ok: false;
      readonly tag: string;
      readonly reason?: string;
      readonly message: string;
    };

/** The message a declared failure carries, or a plain one for those that carry none. */
export const failure = (error: {
  readonly _tag: string;
  readonly reason?: string;
  readonly message?: string;
}) => ({
  ok: false as const,
  tag: error._tag,
  ...(error.reason === undefined ? {} : { reason: error.reason }),
  message:
    error.message && error.message !== ""
      ? error.message
      : error._tag === "AccountNotFound"
        ? "That account isn't yours, or no longer exists."
        : error._tag === "EventNotFound"
          ? "That event no longer exists."
          : "That didn't work.",
});
