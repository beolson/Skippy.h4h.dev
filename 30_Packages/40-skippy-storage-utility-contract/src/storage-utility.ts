import { Utility } from "@h4hkit/service-ifx";
import { type Effect, type Option, Schema } from "effect";

/** An object's bytes and what they are, such as `image/jpeg`. */
export class StoredObject extends Schema.Class<StoredObject>("StoredObject")({
  contentType: Schema.String,
  bytes: Schema.Uint8Array,
}) {}

/**
 * The store couldn't be reached, or refused. `message` says what failed, with the store's own
 * reason where it gave one; `cause` is for logs and traces.
 */
export class StorageError extends Schema.TaggedError<StorageError>()("StorageError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

/**
 * A bucket of objects by key. It knows nothing of what is stored, so it could serve any system.
 */
export class StorageUtility extends Utility.Contract<
  StorageUtility,
  {
    /** Creates the bucket if it is missing. Run once, at system startup. */
    migrate(): Effect.Effect<void, StorageError>;
    /** Stores an object under `key`, replacing any already there. */
    put(key: string, object: StoredObject): Effect.Effect<void, StorageError>;
    /** The object under `key`, if there is one. */
    get(key: string): Effect.Effect<Option.Option<StoredObject>, StorageError>;
  }
>()("@h4hkit/skippy-storage-utility-contract/storage-utility") {}
