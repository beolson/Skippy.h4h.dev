import { ResourceAccess } from "@h4hkit/service-ifx";
import { type Effect, Schema } from "effect";

export const MessageStatus = Schema.Literals(["pending", "delivered"]);
export type MessageStatus = typeof MessageStatus.Type;

/** A stored message. */
export const MessageRecord = Schema.Struct({
  id: Schema.String,
  recipient: Schema.String,
  text: Schema.String,
  status: MessageStatus,
});
export type MessageRecord = typeof MessageRecord.Type;

/**
 * Messages could not be read or written. `message` says what failed; `cause`, when there is one,
 * is the underlying error, for logs and traces only.
 */
export class MessageAccessError extends Schema.TaggedError<MessageAccessError>()(
  "MessageAccessError",
  { message: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {}

/** Where messages are kept. Its operations are atomic business verbs over that resource. */
export class MessageAccess extends ResourceAccess.Contract<
  MessageAccess,
  {
    /** Brings the resource's storage up to date. Run at startup, before anything else uses it. */
    migrate(): Effect.Effect<void, MessageAccessError>;
    store(message: MessageRecord): Effect.Effect<void, MessageAccessError>;
    markDelivered(id: string): Effect.Effect<void, MessageAccessError>;
    /** The most recently stored messages, newest first. */
    listRecent(limit: number): Effect.Effect<ReadonlyArray<MessageRecord>, MessageAccessError>;
  }
>()("@h4hkit/skippy-message-access-contract/message-access") {}
